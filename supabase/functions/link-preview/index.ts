// Supabase Edge Function: builds a link preview for the SENDER of a message.
// The page is fetched here (browsers can't read other sites), nothing is stored or logged,
// and the result goes into the sender's end-to-end encrypted message — recipients never
// contact the website. Requires a signed-in user (deploy WITH JWT verification).
import { isSafeUrl, parseMeta } from "./parse.ts";

const HTML_LIMIT = 600_000; // bytes read from a page
const IMAGE_LIMIT = 1_500_000; // bytes for the preview image
const TIMEOUT_MS = 6000;
const UA = "Mozilla/5.0 (compatible; OSNO-LinkPreview/1.0; +https://osno-messanger.vercel.app)";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** fetch with a time limit; redirects are followed by hand so every hop is checked again. */
async function safeFetch(raw: string, accept: string): Promise<Response | null> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const safe = isSafeUrl(url);
    if (!safe) return null;
    const res = await fetch(safe.href, {
      redirect: "manual",
      headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "en,*;q=0.5" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) return null;
      url = new URL(loc, safe).href;
      continue;
    }
    return res;
  }
  return null;
}

/** Read at most `limit` bytes of a body. */
async function readLimited(res: Response, limit: number): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < limit) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.length;
  }
  await reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(total, limit));
  let o = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.min(c.length, out.length - o));
    out.set(part, o);
    o += part.length;
    if (o >= out.length) break;
  }
  return out;
}

const b64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let target: URL | null = null;
  try {
    const { url } = await req.json();
    target = typeof url === "string" && url.length <= 2048 ? isSafeUrl(url) : null;
  } catch {
    /* bad body */
  }
  if (!target) return json({ error: "This link can't be previewed." }, 400);

  try {
    const page = await safeFetch(target.href, "text/html,application/xhtml+xml");
    if (!page || !page.ok) return json({ error: "No preview available." }, 404);
    const type = page.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml/i.test(type)) {
      await page.body?.cancel();
      return json({ error: "No preview available." }, 404);
    }
    const charset = type.match(/charset=([\w-]+)/i)?.[1] ?? "utf-8";
    let html: string;
    try {
      html = new TextDecoder(charset).decode(await readLimited(page, HTML_LIMIT));
    } catch {
      html = new TextDecoder().decode(await readLimited(page, HTML_LIMIT));
    }
    const finalUrl = new URL(page.url || target.href);
    const meta = parseMeta(html, finalUrl);
    if (!meta.title && !meta.description) return json({ error: "No preview available." }, 404);

    let image: { mime: string; data: string } | undefined;
    if (meta.image) {
      try {
        const img = await safeFetch(meta.image, "image/avif,image/webp,image/png,image/jpeg,image/*");
        const mime = img?.headers.get("content-type")?.split(";")[0].trim() ?? "";
        if (img?.ok && /^image\/(png|jpeg|webp|gif|avif)$/.test(mime)) {
          const len = Number(img.headers.get("content-length") ?? 0);
          if (!len || len <= IMAGE_LIMIT) {
            const bytes = await readLimited(img, IMAGE_LIMIT + 1);
            if (bytes.length <= IMAGE_LIMIT) image = { mime, data: b64(bytes) };
          } else await img.body?.cancel();
        } else await img?.body?.cancel();
      } catch {
        /* preview without image */
      }
    }
    return json({ url: target.href, title: meta.title, description: meta.description, siteName: meta.siteName, image });
  } catch {
    return json({ error: "No preview available." }, 404);
  }
});
