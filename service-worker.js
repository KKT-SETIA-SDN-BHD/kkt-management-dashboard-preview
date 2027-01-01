// This worker keeps no local response cache, tokens, requests or offline writes.
// Only recover from network failure on a plain dashboard navigation. In particular,
// let authentication callbacks, responses with an HTTP error, and all APIs pass.
const root = new URL(self.registration.scope);
const paths = new Set([root.pathname, new URL("index.html", root).pathname]);

self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== root.origin || !paths.has(url.pathname) || url.search ||
      request.headers.has("Authorization")) return;
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Offline · KKT Dashboard</title>
<style>
body{margin:0;background:#111d29;color:#fff;font:1rem/1.55 system-ui,sans-serif}
main{max-width:28rem;margin:15vh auto;padding:1.75rem}
strong{letter-spacing:.08em;color:#c4f0de}h1{line-height:1.2}p{color:#dae5ed}
a{display:inline-block;background:#c4f0de;color:#111d29;font-weight:700;padding:.8rem 1.2rem;border-radius:.6rem;text-decoration:none}
a:focus-visible{outline:.2rem solid white;outline-offset:.25rem}
</style></head>
<body><main><strong>KKT DASHBOARD</strong>
<h1>Connection unavailable</h1>
<p>Reconnect to view current records. This page stores no business data and queues no changes.</p>
<p lang="zh">连接中断。请联网后重试。此页不保存业务数据，也不会自动提交操作。</p>
<p lang="ms">Sambungan terputus. Sambung semula untuk melihat rekod terkini.</p>
<a href="./">Try again</a></main></body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    }
  })));
});
