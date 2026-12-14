-- =====================================================================
-- OSNO — post-quantum encryption (hybrid ECDH + ML-KEM-768)
-- Run in the Supabase SQL editor after the earlier migrations.
--
-- Every identity can carry an ML-KEM-768 public key (NIST FIPS 203), signed by the identity's
-- own signing key (kem_sig) so the server can't swap it. Apps check that signature themselves.
-- =====================================================================

alter table public.user_keys add column if not exists kem_pub text;
alter table public.user_keys add column if not exists kem_sig text;
alter table public.user_keys drop constraint if exists user_keys_kem_check;
alter table public.user_keys add constraint user_keys_kem_check check (
  (kem_pub is null and kem_sig is null)
  or (char_length(kem_pub) between 1500 and 1700 and char_length(kem_sig) between 80 and 120)
);

-- new accounts / key resets publish the post-quantum key together with the identity
drop function if exists public.publish_identity(text, text, text, jsonb);
create or replace function public.publish_identity(
  p_fp text, p_enc_pub text, p_sig_pub text, p_backup jsonb, p_kem_pub text default null, p_kem_sig text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if not public.mfa_ok() then raise exception 'Two-step verification required'; end if;
  if p_backup is null or p_backup->>'ct' is null or p_backup->>'fp' is distinct from p_fp then
    raise exception 'invalid key backup';
  end if;
  update user_keys set is_current = false where user_id = me and is_current and fp <> p_fp;
  insert into user_keys (user_id, fp, enc_pub, sig_pub, is_current, kem_pub, kem_sig)
  values (me, p_fp, p_enc_pub, p_sig_pub, true, p_kem_pub, p_kem_sig)
  on conflict (user_id, fp) do update set is_current = true,
    kem_pub = coalesce(user_keys.kem_pub, excluded.kem_pub),
    kem_sig = coalesce(user_keys.kem_sig, excluded.kem_sig);
  insert into key_backups (user_id, fp, backup) values (me, p_fp, p_backup)
  on conflict (user_id) do update set fp = excluded.fp, backup = excluded.backup, updated_at = now();
end $$;
revoke execute on function public.publish_identity(text, text, text, jsonb, text, text) from anon;

-- existing accounts: add the post-quantum key to the current identity (once) + the updated backup
create or replace function public.publish_kem_key(p_fp text, p_kem_pub text, p_kem_sig text, p_backup jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if not public.mfa_ok() then raise exception 'Two-step verification required'; end if;
  if p_backup is null or p_backup->>'ct' is null or p_backup->>'fp' is distinct from p_fp then
    raise exception 'invalid key backup';
  end if;
  update user_keys set kem_pub = p_kem_pub, kem_sig = p_kem_sig
   where user_id = me and fp = p_fp and is_current and kem_pub is null;
  if not found then raise exception 'Post-quantum key already set, or these are not your current keys'; end if;
  update key_backups set backup = p_backup, updated_at = now() where user_id = me and fp = p_fp;
end $$;
revoke execute on function public.publish_kem_key(text, text, text, jsonb) from anon;
