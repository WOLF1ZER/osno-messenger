-- =====================================================================
-- OSNO — sign-in with Google / Apple, devices (sessions), two-step login
-- Run in the Supabase SQL editor after the earlier migrations.
-- =====================================================================

-- ---------------------------------------------------------------------
-- New accounts from Google / Apple: take the name they provide
-- (Apple may hide the email and only sends the name on the very first sign-in).
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  display text := nullif(trim(coalesce(meta ->> 'name', meta ->> 'full_name', meta ->> 'user_name', '')), '');
  base text := lower(regexp_replace(coalesce(meta ->> 'username', split_part(coalesce(new.email, ''), '@', 1), ''),
                                    '[^a-zA-Z0-9_]', '', 'g'));
  candidate text;
begin
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 24);
  candidate := base;
  while exists (select 1 from profiles where username = candidate) loop
    candidate := base || '_' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into profiles (id, username, name)
  values (new.id, candidate, left(coalesce(display, nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'OSNO user'), 64));
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Two-step login (authenticator app codes, Supabase MFA)
-- Once someone has turned it on, a password-only (aal1) login can't read or change anything.
-- ---------------------------------------------------------------------
create or replace function public.mfa_ok()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;

-- membership checks (used by most rules and server functions) now also require the second step
create or replace function public.is_chat_member(p_chat uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.mfa_ok() and exists (select 1 from chat_members where chat_id = p_chat and user_id = auth.uid());
$$;

do $$
declare t text;
begin
  foreach t in array array['chats', 'chat_members', 'messages', 'message_reactions', 'read_receipts', 'calls',
                           'call_participants', 'blocks', 'key_backups', 'push_subscriptions'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "require two-step login" on public.%I', t);
      execute format('create policy "require two-step login" on public.%I as restrictive for all to authenticated
                      using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t);
    end if;
  end loop;
end $$;

drop policy if exists "profiles: require two-step login to edit" on public.profiles;
create policy "profiles: require two-step login to edit" on public.profiles as restrictive for update to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));

drop policy if exists "chat-files: require two-step login" on storage.objects;
create policy "chat-files: require two-step login" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'chat-files' or (select public.mfa_ok()))
  with check (bucket_id <> 'chat-files' or (select public.mfa_ok()));

-- publishing new encryption keys also needs the second step
create or replace function public.publish_identity(p_fp text, p_enc_pub text, p_sig_pub text, p_backup jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if not public.mfa_ok() then raise exception 'Two-step verification required'; end if;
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

-- ---------------------------------------------------------------------
-- Devices: where you're logged in (Supabase sessions) and signing one out
-- ---------------------------------------------------------------------
create or replace function public.my_sessions()
returns table (id uuid, created_at timestamptz, last_active timestamptz, user_agent text, ip text, aal text, is_current boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.created_at, coalesce(s.refreshed_at, s.updated_at, s.created_at), s.user_agent, host(s.ip),
         s.aal::text, s.id::text = auth.jwt() ->> 'session_id'
  from auth.sessions s
  where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
  order by s.id::text = auth.jwt() ->> 'session_id' desc, coalesce(s.refreshed_at, s.updated_at, s.created_at) desc;
$$;

-- Sign out one device: it can't refresh its login any more (within the hour its access token expires).
create or replace function public.revoke_session(p_session uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.mfa_ok() then raise exception 'Two-step verification required'; end if;
  if p_session::text = auth.jwt() ->> 'session_id' then raise exception 'Use "Log out" for this device'; end if;
  delete from auth.sessions where id = p_session and user_id = auth.uid();
  return found;
end $$;

revoke execute on function public.my_sessions() from anon, public;
revoke execute on function public.revoke_session(uuid) from anon, public;
grant execute on function public.my_sessions() to authenticated;
grant execute on function public.revoke_session(uuid) to authenticated;
revoke execute on function public.mfa_ok() from anon;
