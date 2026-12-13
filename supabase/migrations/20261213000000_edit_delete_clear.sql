-- =====================================================================
-- OSNO — edit & delete messages, clear chat history
-- Run in the Supabase SQL editor after the earlier migrations.
--
-- Deleting is a "soft delete": the row stays (content wiped) so every device gets the
-- change over Realtime and removes the message. Realtime does not deliver DELETE events
-- safely with row security, UPDATE events it does.
-- =====================================================================

alter table public.messages add column if not exists edited_at  timestamptz;
alter table public.messages add column if not exists deleted_at timestamptz;

-- a deleted message has no content left
alter table public.messages drop constraint if exists text_has_body;
alter table public.messages add constraint text_has_body
  check (type <> 'text' or deleted_at is not null or coalesce(char_length(trim(body)), 0) > 0);
alter table public.messages drop constraint if exists media_has_file;
alter table public.messages add constraint media_has_file
  check (type in ('text', 'system') or deleted_at is not null or file_path is not null);

-- only through the functions below (no direct hard deletes any more)
drop policy if exists "messages: delete own" on public.messages;

-- ---------------------------------------------------------------------
-- Edit: your own text messages, or the caption of your own photo / file
-- ---------------------------------------------------------------------
create or replace function public.edit_message(p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare m messages;
begin
  select * into m from messages where id = p_message;
  if m.id is null or m.sender_id <> auth.uid() or m.deleted_at is not null then
    raise exception 'message not found';
  end if;
  if m.type not in ('text', 'image', 'file') then raise exception 'this message cannot be edited'; end if;
  p_body := nullif(trim(p_body), '');
  if m.type = 'text' and p_body is null then raise exception 'message is empty'; end if;
  if char_length(p_body) > 4000 then raise exception 'message is too long'; end if;
  if p_body is not distinct from m.body then return; end if;
  update messages set body = p_body, edited_at = now() where id = p_message;
end $$;

-- ---------------------------------------------------------------------
-- Delete for everyone: your own messages (the group owner may also delete others' in the group)
-- Returns the storage paths of deleted files, so the app can remove them.
-- ---------------------------------------------------------------------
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
       set deleted_at = now(), body = null, file_path = null, file_name = null,
           file_size = null, mime_type = null, duration = null, edited_at = null
      from gone where x.id = gone.id
    returning gone.file_path
  )
  select coalesce(array_agg(file_path) filter (where file_path is not null), '{}') into paths from upd;
  delete from message_reactions where message_id = any(p_messages)
    and exists (select 1 from messages x where x.id = message_id and x.deleted_at is not null);
  return paths;
end $$;

-- the sender may remove the file they uploaded (used right after deleting a message)
drop policy if exists "chat-files: owner delete" on storage.objects;
create policy "chat-files: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and owner_id = auth.uid()::text);

-- ---------------------------------------------------------------------
-- Clear history (the chat stays in the list)
--   for me:        hides everything up to now for me only
--   for everyone:  1:1 chats — either person; groups — only the owner.
--                  Leaves a small "cleared the chat history" note.
-- ---------------------------------------------------------------------
create or replace function public.clear_history(p_chat uuid, p_for_everyone boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_group boolean;
begin
  select is_group into v_group from chats where id = p_chat;
  if v_group is null or not is_chat_member(p_chat) then raise exception 'chat not found'; end if;

  if not p_for_everyone then
    update chat_members set cleared_at = now() where chat_id = p_chat and user_id = me;
    return;
  end if;

  if v_group and not is_group_owner(p_chat) then
    raise exception 'Only the group creator can clear the history for everyone';
  end if;
  -- (a hair before now, so the note below — stamped "now" — stays visible)
  update chat_members set cleared_at = now() - interval '1 millisecond' where chat_id = p_chat;
  insert into messages (chat_id, sender_id, type, body)
  values (p_chat, me, 'system', 'cleared the chat history');
end $$;

revoke execute on function public.edit_message(uuid, text) from anon;
revoke execute on function public.delete_messages(uuid[]) from anon;
revoke execute on function public.clear_history(uuid, boolean) from anon;

-- ---------------------------------------------------------------------
-- Chat list: deleted messages don't count as unread or as the last message
-- ---------------------------------------------------------------------
drop function if exists public.my_chats();
create function public.my_chats()
returns table (
  chat_id         uuid,
  is_group        boolean,
  title           text,
  pinned          boolean,
  muted           boolean,
  private_mode    boolean,
  last_message_at timestamptz,
  unread          integer,
  blocked_by_me   boolean,
  my_role         text,
  owner_id        uuid,
  member_ids      uuid[],
  other_id        uuid,
  other_username  text,
  other_name      text,
  other_avatar    text,
  other_last_seen timestamptz,
  last_message    jsonb
) language sql stable security invoker set search_path = public as $$
  select
    c.id, c.is_group, c.title, m.pinned, m.muted, c.private_mode, c.last_message_at,
    (select count(*)::int from messages x
      where x.chat_id = c.id and x.sender_id <> auth.uid() and x.type <> 'system'
        and x.deleted_at is null
        and x.created_at > m.last_read_at
        and x.created_at > coalesce(m.cleared_at, '-infinity')
        and (x.expires_at is null or x.expires_at > now())),
    case when c.is_group then false
         else exists (select 1 from blocks b where b.blocker_id = auth.uid() and b.blocked_id = o.id) end,
    m.role,
    (select x.user_id from chat_members x where x.chat_id = c.id and x.role = 'owner' limit 1),
    (select array_agg(x.user_id order by x.joined_at) from chat_members x where x.chat_id = c.id),
    o.id, o.username, o.name, o.avatar_url, o.last_seen,
    (select to_jsonb(x) from messages x
      where x.chat_id = c.id
        and x.deleted_at is null
        and x.created_at > coalesce(m.cleared_at, '-infinity')
        and (x.expires_at is null or x.expires_at > now())
      order by x.created_at desc limit 1)
  from chat_members m
  join chats c on c.id = m.chat_id
  left join lateral (
    select p.* from chat_members om join profiles p on p.id = om.user_id
    where om.chat_id = c.id and om.user_id <> m.user_id and not c.is_group
    limit 1
  ) o on true
  where m.user_id = auth.uid() and not m.hidden
  order by m.pinned desc, c.last_message_at desc;
$$;
