// Link previews: made once on the SENDER's device, then sent inside the encrypted message.
import { supabase } from "./supabase";

const KEY = "osno:link-previews";
export const previewsEnabled = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};
export const setPreviewsEnabled = (on) => {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode */
  }
};

// http(s) links and www. addresses; trailing punctuation isn't part of the link
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const trimEnd = (u) => u.replace(/[.,!?;:)\]}'"»]+$/, "");
export const normalizeUrl = (u) => (/^www\./i.test(u) ? `https://${u}` : u);

/** Split text into plain parts and links (for clickable links). */
export const splitLinks = (text = "") => {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const raw = trimEnd(m[0]);
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: raw, href: normalizeUrl(raw) });
    last = m.index + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
};

export const firstUrl = (text = "") => {
  const m = text.match(URL_RE);
  return m ? normalizeUrl(trimEnd(m[0])) : null;
};

/** Only show what a well-formed preview can contain (it comes from another person's device). */
export const safePreview = (lp) => {
  if (!lp || typeof lp !== "object" || typeof lp.u !== "string") return null;
  let url;
  try {
    url = new URL(lp.u);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : undefined);
  const img = typeof lp.i === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(lp.i) && lp.i.length < 60_000 ? lp.i : undefined;
  return { url: url.href, host: url.hostname.replace(/^www\./, ""), title: str(lp.t, 200), description: str(lp.d, 300), site: str(lp.s, 80), image: img };
};

const MAX_IMAGE = 30_000; // characters of the data URL (the preview rides inside the encrypted message)

/** Shrink the page's image to a small JPEG thumbnail. */
const thumbnail = async ({ mime, data }) => {
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
    for (const [w, q] of [[480, 0.72], [360, 0.6], [240, 0.55]]) {
      const scale = Math.min(1, w / bmp.width, (w * 0.75) / bmp.height);
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * scale));
      c.height = Math.max(1, Math.round(bmp.height * scale));
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/jpeg", q);
      if (url.length <= MAX_IMAGE) return url;
    }
  } catch {
    /* no image */
  }
  return undefined;
};

/** Ask OSNO's preview function for this link. -> { u, t, d, s, i } or null */
export const fetchLinkPreview = async (url) => {
  const { data, error } = await supabase.functions.invoke("link-preview", { body: { url } });
  if (error || !data || data.error || (!data.title && !data.description)) return null;
  return {
    u: data.url ?? url,
    t: data.title,
    d: data.description,
    s: data.siteName,
    i: data.image ? await thumbnail(data.image) : undefined,
  };
};
