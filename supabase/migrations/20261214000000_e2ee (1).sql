-- =====================================================================
-- OSNO — end-to-end encryption (E2EE)
-- Run in the Supabase SQL editor after the earlier migrations.
--
-- From now on the server only stores locked messages ("enc" envelopes). Texts, captions,
-- file names and file contents are encrypted on the sender's device and can only be opened
-- by the people in the chat. The server keeps public keys and a backup of each user's
-- private keys that is itself encrypted with the user's recovery key (which the server never sees).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Public identity keys (anyone signed in may read them, to encrypt for that person).
-- Old keys are kept, so older messages can still be checked after a key reset.
-- ---------------------------------------------------------------------
create table if not exists public.user_keys (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  fp         text not null check (fp ~ '^[0-9a-f]{64}$'),  -- fingerprint (sha-256 of both public keys)
  enc_pub    text not null check (char_length(enc_pub) between 80 and 120),  -- P-256 ECDH, raw, base64
  sig_pub    text not null check (char_length(sig_pub) between 80 and 120),  -- P-256 ECDSA, raw, base64
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id, fp)
);
create unique index if not exists user_keys_one_current on public.user_keys (user_id) where is_current;

alter table public.user_keys enable row level security;
revoke all on public.user_keys from anon, authenticated;
grant select on public.user_keys to authenticated;
drop policy if exists "user_keys: read" on public.user_keys;
create policy "user_keys: read" on public.user_keys for select to authenticated using (true);

-- Encrypted backup of my private keys (only I can read it; it's useless without my recovery key)
create table if not exists public.key_backups (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  fp         text not null,
  backup     jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.key_backups enable row level security;
revoke all on public.key_backups from anon, authenticated;
grant select on public.key_backups to authenticated;
drop policy if exists "key_backups: own" on public.key_backups;
create policy "key_backups: own" on public.key_backups for select to authenticated using (user_id = auth.uid());

-- Publish a (new) identity + its encrypted backup. Replaces the current key (a "key reset").
create or replace function public.publish_identity(p_fp text, p_enc_pub text, p_sig_pub text, p_backup jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_backup is null or p_backup->>'ct' is null or p_backup->>'fp' is distinct from p_fp then
    raise exception 'invalid key backup';
  end if;
  update user_keys set is_current = false where user_id = me and is_current and fp <> p_fp;
  insert into user_keys (user_id, fp, enc_pub, sig_pub, is_current)
  values (me, p_fp, p_enc_pub, p_sig_pub, true)
  on conflict (user_id, fp) do update set is_current = true;
  insert into key_backups (user_id, fp, backup) values (me, p_fp, p_backup)
  on conflict (user_id) do update set fp = excluded.fp, backup = excluded.backup, updated_at = now();
end $$;
revoke execute on function public.publish_identity(text, text, text, jsonb) from anon;

-- ---------------------------------------------------------------------
-- Messages: the encrypted envelope
-- ---------------------------------------------------------------------
alter table public.messages add column if not exists enc jsonb;

alter table public.messages drop constraint if exists text_has_body;
alter table public.messages add constraint text_has_body
  check (type <> 'text' or deleted_at is not null or enc is not null or coalesce(char_length(trim(body)), 0) > 0);
alter table public.messages drop constraint if exists messages_enc_size;
alter table public.messages add constraint messages_enc_size check (enc is null or pg_column_size(enc) < 64000);

-- Every new message from a person must be encrypted, and must not also carry readable text.
create or replace function public.require_e2ee()
returns trigger language plpgsql as $$
begin
  if new.type = 'system' then return new; end if;
  if new.enc is null then
    raise exception 'Messages must be end-to-end encrypted. Please update OSNO.' using errcode = '22023';
  end if;
  if new.body is not null or new.file_name is not null then
    raise exception 'Encrypted messages must not contain readable text.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists messages_require_e2ee on public.messages;
create trigger messages_require_e2ee before insert on public.messages
  for each row execute function public.require_e2ee();

-- Edit = replace the envelope (re-encrypted on the device). Own text messages / captions only.
drop function if exists public.edit_message(uuid, text);
create or replace function public.edit_message(p_message uuid, p_enc jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare m messages;
begin
  select * into m from messages where id = p_message;
  if m.id is null or m.sender_id <> auth.uid() or m.deleted_at is not null then
    raise exception 'message not found';
  end if;
  if m.type not in ('text', 'image', 'file') then raise exception 'this message cannot be edited'; end if;
  if p_enc is null or p_enc->>'ct' is null then raise exception 'Edits must be end-to-end encrypted'; end if;
  if pg_column_size(p_enc) >= 64000 then raise exception 'message is too long'; end if;
  update messages set enc = p_enc, body = null, edited_at = now() where id = p_message;
end $$;
revoke execute on function public.edit_message(uuid, jsonb) from anon;

-- Delete also wipes the envelope
create or replace function public.delete_messages(p_messages uuid[])
returns text[] language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); paths text[];
begin
  if coalesce(array_length(p_messages, 1), 0) > 100 then raise exception 'too many messages'; end if;
  with gone as (
    select x.id, x.file_path from messages x
    where x.id = any(p_messages) and x.deleted_at is null and x.type <> 'system'
      and (x.sender_id = me or is_group_owner(x.chat_id))
      and is_chat_member(x.chat_id)
    for update
  ), upd as (
    update messages x
       set deleted_at = now(), body = null, enc = null, file_path = null, file_name = null,
           file_size = null, mime_type = null, duration = null, edited_at = null
      from gone where x.id = gone.id
    returning gone.file_path
  )
  select coalesce(array_agg(file_path) filter (where file_path is not null), '{}') into paths from upd;
  delete from message_reactions where message_id = any(p_messages)
    and exists (select 1 from messages x where x.id = message_id and x.deleted_at is not null);
  return paths;
end $$;
