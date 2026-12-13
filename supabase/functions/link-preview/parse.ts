// Pure helpers for the link-preview function (kept separate so they can be unit-tested).

/** Only public http(s) addresses: no internal hosts, private IPs, odd ports or credentials. */
export const isSafeUrl = (raw: string): URL | null => {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") && !host.includes(":")) return null; // "localhost", "intranet", ...
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(host)) return null;
  if (host.endsWith(".supabase.co") || host.endsWith(".supabase.in")) return null; // never call our own backend
  // IPv4 literals in private / special ranges
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0 || a >= 224) return null;
    if (a === 169 && b === 254) return null;
    if (a === 172 && b >= 16 && b <= 31) return null;
    if (a === 192 && b === 168) return null;
    if (a === 100 && b >= 64 && b <= 127) return null;
  }
  // IPv6 literals: loopback, link-local, unique-local, mapped IPv4
  if (host.includes(":")) {
    if (host === "::1" || host === "::" || /^(fe8|fe9|fea|feb|fc|fd)/.test(host) || host.startsWith("::ffff:")) return null;
  }
  if (/^\d+$/.test(host) || /^0x/i.test(host)) return null; // decimal / hex IP tricks
  return u;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

const clean = (s: string | undefined, max: number) =>
  s ? decodeEntities(s).replace(/\s+/g, " ").trim().slice(0, max) || undefined : undefined;

/** Title / description / image / site name from a page's HTML (Open Graph, Twitter cards, <title>). */
export const parseMeta = (html: string, base: URL) => {
  const head = html.slice(0, 300_000);
  const metas: Record<string, string> = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
    const key = attr("property") ?? attr("name");
    const val = attr("content");
    if (!key || !val) continue;
    const k = (key[2] ?? key[3] ?? key[4] ?? "").toLowerCase();
    if (!(k in metas)) metas[k] = val[2] ?? val[3] ?? val[4] ?? "";
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  let image: string | undefined = metas["og:image:secure_url"] ?? metas["og:image"] ?? metas["og:image:url"] ?? metas["twitter:image"] ?? metas["twitter:image:src"];
  if (image) {
    try {
      image = new URL(decodeEntities(image), base).href;
    } catch {
      image = undefined;
    }
  }
  return {
    title: clean(metas["og:title"] ?? metas["twitter:title"] ?? titleTag, 200),
    description: clean(metas["og:description"] ?? metas["twitter:description"] ?? metas["description"], 300),
    siteName: clean(metas["og:site_name"] ?? metas["application-name"], 80),
    image,
  };
};
