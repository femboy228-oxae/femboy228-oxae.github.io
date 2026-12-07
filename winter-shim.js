/* Wikihelp_Novarp — runtime layer.
   1. The mirror has no account backend: the optional account bridge resolves quietly
      (the resale journal lives in IndexedDB anyway).
   2. On static hosting (GitHub Pages) `/api/*` is answered from `/_api/*.json` snapshots,
      server-side calculators are reported as unavailable, and local posts are merged
      into the news feed.
   3. The online counter is refreshed straight from the public monitoring API
      (gta5online.com) when the browser is allowed to; otherwise the latest snapshot
      written by the sync workflow is used. */
(() => {
  if (!window.ABWAccount) {
    const anon = { signedIn: false, preferences: {} };
    window.ABWAccount = {
      get: () => Promise.resolve(anon),
      send: () => Promise.resolve({ ok: true, local: true }),
      changeSetting: () => Promise.resolve({ ok: true, local: true }),
    };
  }

  const STATIC_HOST = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const nativeFetch = window.fetch.bind(window);
  const KEEP = new Set(["mode", "page", "period"]);
  const POSTS_FILE = "/_data/posts.json";
  const PROJECT_ID = "9fe437a5-dd9b-4adc-815f-5f5c0aca7d0a";
  const json = (status, body) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

  const reducedKeys = (p) => {
    const q = p.indexOf("?");
    if (q < 0) return [p];
    const u = new URLSearchParams(p.slice(q + 1));
    const keep = [...u].filter(([k]) => KEEP.has(k)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return [p, keep.length ? `${p.slice(0, q)}?${keep.map(([k, v]) => `${k}=${v}`).join("&")}` : p.slice(0, q)];
  };

  // ---------- live online ----------
  let live = { at: 0, promise: null };
  async function fetchLiveMonitor() {
    if (Date.now() - live.at < 60_000 && live.promise) return live.promise;
    live.promise = (async () => {
      live.at = Date.now();
      const headers = { Accept: "application/json", "Accept-Language": "ru", "x-lang": "ru" };
      const r = await nativeFetch(`https://gta5online.com/api/public/projects/${PROJECT_ID}`, { headers, mode: "cors" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      return {
        fetchedAt: new Date().toISOString(),
        error: null,
        sourceUrl: `https://gta5online.com/projects/${PROJECT_ID}`,
        servers: (j.servers || []).map((s) => ({
          id: s.id,
          name: s.name,
          currentOnline: s.currentOnline,
          currentQueued: s.currentQueued,
          lastSeenAt: s.lastSeenAt,
          stale: false,
          queueStatus: s.currentQueued == null ? "unknown" : s.currentQueued > 0 ? "confirmed" : "none",
        })),
      };
    })();
    try { return await live.promise; } catch { live.at = 0; return null; }
  }

  // ---------- local posts ----------
  let postsCache = { at: 0, list: [] };
  async function localPosts() {
    if (Date.now() - postsCache.at < 60_000) return postsCache.list;
    try {
      const r = await nativeFetch(POSTS_FILE, { cache: "no-store" });
      const j = r.ok ? await r.json() : [];
      postsCache = { at: Date.now(), list: Array.isArray(j) ? j : j.posts || [] };
    } catch { postsCache.at = Date.now(); }
    return postsCache.list;
  }

  async function snapshot(p) {
    for (const key of reducedKeys(p)) {
      const r = await nativeFetch(`/_api/${encodeURIComponent(key)}.json`, { cache: "no-cache" });
      if (r.ok) return r;
    }
    return json(404, { error: "Нет снимка для этого запроса." });
  }

  if (STATIC_HOST) {
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      if (!url.startsWith("/api/")) return nativeFetch(input, init);
      const method = ((init && init.method) || (typeof input !== "string" && input.method) || "GET").toUpperCase();
      if (method !== "GET") return json(501, { error: "Расчёт доступен только на сервере — в статической версии отключён." });

      if (/^\/api\/monitor(\?|$)/.test(url)) {
        const fresh = await fetchLiveMonitor();
        if (fresh) return json(200, fresh);
      }
      const res = await snapshot(url);
      if (!/^\/api\/news\?/.test(url)) return res;
      const u = new URLSearchParams(url.split("?")[1] || "");
      if (u.get("page") !== "1" || (u.get("q") || "").trim()) return res;
      if (!res.ok) return res;
      const data = await res.json();
      const posts = (await localPosts()).filter((p) => p.published);
      const items = posts.map((p) => ({ summary: p.summary, publication_msk: p.date, scope: p.scope || "Wikihelp_Novarp", url: `posts/${p.slug}/`, local: true }));
      return json(200, { ...data, total: (data.total || 0) + items.length, items: [...items, ...(data.items || [])] });
    };
  }
})();
