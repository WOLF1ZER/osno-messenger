// Supabase Edge Function: permanently deletes the calling user's account and data.
// Deploy WITH JWT verification. Requires {"confirm":"DELETE"} and, when two-step login is on,
// a session that passed it (aal2).
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const jwtClaims = (token: string) => {
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return {};
  }
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  const user = auth?.user;
  if (authError || !user) return json({ error: "Please sign in again." }, 401);

  let body: { confirm?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty */
  }
  if (body.confirm !== "DELETE") return json({ error: 'Type DELETE to confirm.' }, 400);

  // two-step login on? then this session must have passed it
  const verified = (user.factors ?? []).some((f) => f.status === "verified");
  if (verified && jwtClaims(token).aal !== "aal2") {
    return json({ error: "Enter your two-step login code first (log out and in again)." }, 403);
  }

  try {
    const { data: files, error: prepError } = await admin.rpc("prepare_account_deletion", { p_user: user.id });
    if (prepError) throw prepError;

    // remove stored files (best effort, in batches)
    const byBucket = new Map<string, string[]>();
    for (const f of (files ?? []) as string[]) {
      const i = f.indexOf("/");
      const bucket = f.slice(0, i), path = f.slice(i + 1);
      byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), path]);
    }
    for (const [bucket, paths] of byBucket) {
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
        if (error) console.error("storage remove", bucket, error.message);
      }
    }

    // the login itself; profile, messages, keys, sessions… follow by cascade
    const { error: delError } = await admin.auth.admin.deleteUser(user.id);
    if (delError) throw delError;
    return json({ deleted: true, files: (files ?? []).length });
  } catch (e) {
    console.error("delete-account", (e as Error).message);
    return json({ error: "Couldn't delete the account. Please try again or contact support." }, 500);
  }
});
