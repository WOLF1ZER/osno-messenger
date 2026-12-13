-- =====================================================================
-- OSNO — end-to-end encrypted calls + metadata protection
-- Run in the Supabase SQL editor after the earlier migrations.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Calls: every call carries its media key, locked for the chat members
--    (an E2EE envelope made by the caller). Calls without it are refused.
-- ---------------------------------------------------------------------
alter table public.calls add column if not exists e2ee jsonb;
alter table public.calls drop constraint if exists calls_e2ee_size;
alter table public.calls add constraint calls_e2ee_size check (e2ee is null or pg_column_size(e2ee) < 32000);

create or replace function public.require_call_e2ee()
returns trigger language plpgsql as $$
begin
  if new.e2ee is null or new.e2ee ->> 'ct' is null or new.e2ee ->> 'sig' is null then
    raise exception 'Calls must be end-to-end encrypted. Please update OSNO.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists calls_require_e2ee on public.calls;
create trigger calls_require_e2ee before insert on public.calls
  for each row execute function public.require_call_e2ee();

-- ---------------------------------------------------------------------
-- 2. Privacy settings
--    show_last_seen = false: nobody sees your online status or last seen ("last seen recently")
--    read_receipts  = false: others don't see when you've read their messages
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists show_last_seen boolean not null default true;
alter table public.profiles add column if not exists read_receipts boolean not null default true;
grant update (show_last_seen, read_receipts) on public.profiles to authenticated;

-- hidden last seen: the server keeps no real value at all
create or replace function public.hide_last_seen()
returns trigger language plpgsql as $$
begin
  if not new.show_last_seen then new.last_seen := 'epoch'; end if;
  return new;
end $$;
drop trigger if exists profiles_hide_last_seen on public.profiles;
create trigger profiles_hide_last_seen before insert or update on public.profiles
  for each row execute function public.hide_last_seen();
update public.profiles set last_seen = 'epoch' where not show_last_seen;

-- read receipts off: "seen" stops updating for others (your unread counts still work)
create or replace function public.sync_read_receipt()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from read_receipts where chat_id = old.chat_id and user_id = old.user_id;
    return old;
  end if;
  if exists (select 1 from profiles where id = new.user_id and not read_receipts) then
    return new;
  end if;
  insert into read_receipts (chat_id, user_id, read_at)
  values (new.chat_id, new.user_id, new.last_read_at)
  on conflict (chat_id, user_id) do update set read_at = excluded.read_at
  where read_receipts.read_at is distinct from excluded.read_at;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 3. Online status only for people you share a chat with
--    Each person announces themselves on their own private channel "presence:<user id>".
--    Only that person may announce there, and only people who share a chat with them
--    (and only if they show their last seen) may listen. Uses Supabase Realtime Authorization.
-- ---------------------------------------------------------------------
create or replace function public.can_see_presence(p_topic text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare target uuid;
begin
  if p_topic !~ '^presence:[0-9a-f-]{36}$' then return false; end if;
  target := substring(p_topic from 10)::uuid;
  if target = auth.uid() then return true; end if;
  return public.mfa_ok()
     and exists (select 1 from profiles where id = target and show_last_seen)
     and exists (select 1 from chat_members a join chat_members b on b.chat_id = a.chat_id
                 where a.user_id = auth.uid() and b.user_id = target)
     and not exists (select 1 from blocks where blocker_id = target and blocked_id = auth.uid());
end $$;
revoke execute on function public.can_see_presence(text) from anon;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "osno presence: contacts can see" on realtime.messages';
    execute $p$create policy "osno presence: contacts can see" on realtime.messages for select to authenticated
             using (realtime.messages.extension = 'presence' and public.can_see_presence(realtime.topic()))$p$;
    execute 'drop policy if exists "osno presence: announce yourself" on realtime.messages';
    execute $p$create policy "osno presence: announce yourself" on realtime.messages for insert to authenticated
             with check (realtime.messages.extension = 'presence'
                         and realtime.topic() = 'presence:' || auth.uid()::text
                         and exists (select 1 from public.profiles where id = auth.uid() and show_last_seen))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4. Keep less history about people: cleanup runs every 10 minutes (existing job)
--    - expired private-mode messages (as before)
--    - deleted messages: the empty row (who / when) is removed after 1 day
--    - call history older than 90 days
-- ---------------------------------------------------------------------
create or replace function public.purge_expired_messages()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer; m integer; c integer;
begin
  delete from messages where expires_at is not null and expires_at < now();
  get diagnostics n = row_count;
  delete from messages where deleted_at is not null and deleted_at < now() - interval '1 day';
  get diagnostics m = row_count;
  delete from calls where created_at < now() - interval '90 days';
  get diagnostics c = row_count;
  return n + m + c;
end $$;
revoke execute on function public.purge_expired_messages() from public, anon, authenticated;
