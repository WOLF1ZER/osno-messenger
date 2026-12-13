import { isSafeUrl, parseMeta } from "./parse.ts";
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
Deno.test("blocks unsafe urls", () => {
  for (const u of ["http://localhost/x", "http://127.0.0.1", "http://10.0.0.5/a", "http://192.168.1.1", "http://172.20.1.1", "http://169.254.169.254/latest/meta-data",
    "http://[::1]/", "http://[fd00::1]/", "file:///etc/passwd", "ftp://x.com", "http://user:pw@x.com", "http://x.com:8080/", "http://2130706433/", "http://0x7f000001/",
    "https://abc.supabase.co/rest/v1", "http://intranet/", "http://printer.local/", "javascript:alert(1)"]) eq(isSafeUrl(u), null, u);
  for (const u of ["https://example.com/a?b=1", "http://news.ycombinator.com", "https://1.1.1.1/"]) if (!isSafeUrl(u)) throw new Error("should allow " + u);
});
Deno.test("parses open graph", () => {
  const html = `<html><head><title>Fallback &amp; title</title>
    <meta property="og:title" content="Hello &quot;World&quot;" />
    <meta name='description' content='Plain desc'>
    <meta property="og:description" content="OG desc &#8212; dash">
    <meta property="og:image" content="/img/cover.jpg"><meta property="og:site_name" content="Example"></head></html>`;
  const m = parseMeta(html, new URL("https://example.com/post/1"));
  eq(m, { title: 'Hello "World"', description: "OG desc — dash", siteName: "Example", image: "https://example.com/img/cover.jpg" }, "og");
  eq(parseMeta("<title>Only title</title>", new URL("https://x.com")).title, "Only title", "title fallback");
});
