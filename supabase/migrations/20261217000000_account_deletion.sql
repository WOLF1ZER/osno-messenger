-- =====================================================================
-- OSNO — delete account
-- Used only by the "delete-account" Edge Function (service role), never by the app directly.
-- Run in the Supabase SQL editor after the earlier migrations.
-- =====================================================================

-- Gets a user's data ready for deletion and returns the storage files to remove
-- ("bucket/path"). Deleting the auth user afterwards removes everything else
-- (profile, messages, reactions, keys, backups, sessions, push subscriptions) by cascade.
create or replace function public.prepare_account_deletion(p_user uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  g record;
  files text[] := '{}';
  direct uuid[];
begin
  -- groups: leave; if they owned it, the longest-standing member becomes owner; empty groups go
  for g in select m.chat_id, m.role from chat_members m join chats c on c.id = m.chat_id
           where m.user_id = p_user and c.is_group loop
    delete from chat_members where chat_id = g.chat_id and user_id = p_user;
    if not exists (select 1 from chat_members where chat_id = g.chat_id) then
      select files || coalesce(array_agg('chat-files/' || o.name), '{}') into files
        from storage.objects o where o.bucket_id = 'chat-files' and (storage.foldername(o.name))[1] = g.chat_id::text;
      select files || coalesce(array_agg('avatars/' || o.name), '{}') into files
        from storage.objects o where o.bucket_id = 'avatars' and o.name like 'groups/' || g.chat_id || '/%';
      delete from chats where id = g.chat_id;
    elsif g.role = 'owner' then
      update chat_members set role = 'owner'
       where chat_id = g.chat_id
         and user_id = (select user_id from chat_members where chat_id = g.chat_id order by joined_at limit 1);
    end if;
  end loop;

  -- 1:1 chats: the whole conversation (both sides) and its files are deleted
  select coalesce(array_agg(c.id), '{}') into direct
    from chats c join chat_members m on m.chat_id = c.id
   where m.user_id = p_user and not c.is_group;
  select files || coalesce(array_agg('chat-files/' || o.name), '{}') into files
    from storage.objects o where o.bucket_id = 'chat-files' and (storage.foldername(o.name))[1] = any(direct::text[]);
  delete from chats where id = any(direct);

  -- files this user sent into groups, and their profile photos
  select files || coalesce(array_agg('chat-files/' || o.name), '{}') into files
    from storage.objects o where o.bucket_id = 'chat-files' and o.owner_id = p_user::text;
  select files || coalesce(array_agg('avatars/' || o.name), '{}') into files
    from storage.objects o where o.bucket_id = 'avatars' and (storage.foldername(o.name))[1] = p_user::text;

  return (select coalesce(array_agg(distinct f), '{}') from unnest(files) f);
end $$;

revoke execute on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
