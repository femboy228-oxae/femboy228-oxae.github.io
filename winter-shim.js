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

  const STATIC_HOST = location.hostname !== "localhost" && location.hostname !== "127.0.0.1" && location.hostname !== "[::1]";
  const nativeFetch = window.fetch.bind(window);
  const KEEP = new Set(["mode", "page", "period"]);
  const ROOT = new URL(".", document.currentScript?.src || location.href).pathname.replace(/\/$/, "");
  const sitePath = (p) => `${ROOT}${p}` || p;
  const POSTS_FILE = sitePath("/_data/posts.json");
  const PROJECT_ID = "9fe437a5-dd9b-4adc-815f-5f5c0aca7d0a";
  const json = (status, body) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

  const reducedKeys = (p) => {
    const q = p.indexOf("?");
    if (q < 0) return [p];
    const base = p.slice(0, q);
    if (base === "/api/map/points") return [p, ...Array.from({ length: 10 }, (_, i) => `${base}?mode=standard&page=${i + 1}`), base];
    const u = new URLSearchParams(p.slice(q + 1));
    const keep = [...u].filter(([k]) => KEEP.has(k));
    const variants = [p];
    if (keep.length) {
      for (const params of [keep, [...keep].sort((a, b) => a[0].localeCompare(b[0]))]) {
        const value = new URLSearchParams(params).toString();
        variants.push(`${base}?${value}`);
      }
    }
    variants.push(base);
    return [...new Set(variants)];
  };

  // ---------- live online ----------
  let live = { at: 0, promise: null, failedAt: 0 };
  async function fetchLiveMonitor() {
    if (live.failedAt && Date.now() - live.failedAt < 10 * 60_000) return null;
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
          todayPeak: s.todayPeak ?? null,
          allTimeRecord: s.allTimeRecord ?? null,
          lastSeenAt: s.lastSeenAt,
          stale: false,
          queueStatus: s.currentQueued == null ? "unknown" : s.currentQueued > 0 ? "confirmed" : "none",
        })),
      };
    })();
    try { return await live.promise; } catch { live.failedAt = Date.now(); live.at = 0; live.promise = null; return null; }
  }

  // ---------- local posts ----------
  let postsCache = { at: 0, list: [] };
  async function localPosts() {
    if (Date.now() - postsCache.at < 60_000) return postsCache.list;
    try {
      // one-minute bucket: the CDN holds files for 10 minutes, a fresh key skips its copy
      const r = await nativeFetch(`${POSTS_FILE}?t=${Math.floor(Date.now() / 60_000)}`, { cache: "no-store" });
      const j = r.ok ? await r.json() : [];
      postsCache = { at: Date.now(), list: Array.isArray(j) ? j : j.posts || [] };
    } catch { postsCache.at = Date.now(); }
    return postsCache.list;
  }

  // Snapshot names on disk are encodeURIComponent(path) (e.g. "%2Fapi%2Fmonitor.json").
  // GitHub Pages decodes %XX once before the lookup, so the request needs a second encoding pass.
  const snapshotUrls = (key) => [
    `${ROOT}/_api/${encodeURIComponent(encodeURIComponent(key))}.json`,
    `${ROOT}/_api/${encodeURIComponent(key)}.json`,
  ];
  // The deploy writes an index of available snapshots. Knowing the exact file up front
  // skips the 404 probe chain that used to delay the map glyphs by half a second.
  let snapIndex = null;
  function snapshotIndex() {
    if (!snapIndex) {
      snapIndex = nativeFetch(`${ROOT}/_api/index.json`, { cache: "force-cache" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    }
    return snapIndex;
  }
  const snapKeyChoice = new Map();
  const snapBodies = new Map();
  async function pickSnapshotKey(p) {
    if (snapKeyChoice.has(p)) return snapKeyChoice.get(p);
    const idx = await snapshotIndex();
    let picked = null;
    if (idx && idx.files) {
      const files = idx.files;
      for (const key of reducedKeys(p)) {
        if (files[key]) { picked = key; break; }
      }
      if (!picked) {
        const base = p.split("?")[0];
        const query = p.includes("?") ? new URLSearchParams(p.slice(p.indexOf("?") + 1)) : null;
        let best = -1;
        for (const key of Object.keys(files)) {
          if (key.split("?")[0] !== base) continue;
          const params = key.includes("?") ? new URLSearchParams(key.slice(key.indexOf("?") + 1)) : new URLSearchParams();
          let fits = true;
          for (const [k, v] of params) {
            if (!query || query.get(k) !== v) { fits = false; break; }
          }
          if (fits && [...params].length > best) { best = [...params].length; picked = key; }
        }
      }
    }
    snapKeyChoice.set(p, picked);
    return picked;
  }
  async function snapshot(p) {
    const key = await pickSnapshotKey(p);
    if (key) {
      const body = snapBodies.get(key);
      if (body != null) return new Response(body, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } });
      const r = await nativeFetch(snapshotUrls(key)[0], { cache: "no-cache" });
      if (r.ok) {
        const text = await r.text();
        if (snapBodies.size > 24) snapBodies.clear();
        snapBodies.set(key, text);
        return new Response(text, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } });
      }
    }
    for (const fallbackKey of reducedKeys(p)) {
      for (const url of snapshotUrls(fallbackKey)) {
        const r = await nativeFetch(url, { cache: "no-cache" });
        if (r.ok) return r;
      }
    }
    return json(404, { error: "Нет снимка для этого запроса." });
  }

  if (STATIC_HOST) {
    window.fetch = async (input, init) => {
      const rawUrl = typeof input === "string" ? input : input.url;
      const parsed = new URL(rawUrl, location.href);
      const url = parsed.pathname + parsed.search;
      const isApiRequest = url.startsWith("/api/") || (ROOT && url.startsWith(`${ROOT}/api/`));
      if (parsed.origin !== location.origin || !isApiRequest) return nativeFetch(input, init);
      const apiUrl = ROOT && url.startsWith(`${ROOT}/api/`) ? url.slice(ROOT.length) : url;
      const method = ((init && init.method) || (typeof input !== "string" && input.method) || "GET").toUpperCase();
      if (method !== "GET") return json(501, { error: "Расчёт доступен только на сервере — в статической версии отключён." });

      if (/^\/api\/monitor(\?|$)/.test(apiUrl)) {
        const fresh = await fetchLiveMonitor();
        if (fresh) return json(200, fresh);
      }
      const res = await snapshot(apiUrl);
      if (!/^\/api\/news(?:\?|$)/.test(apiUrl)) return res;
      const u = new URLSearchParams(parsed.search);
      if (u.get("page") !== "1" || (u.get("q") || "").trim()) return res;
      if (!res.ok) return res;
      const data = await res.json();
      const posts = (await localPosts()).filter((p) => p.published);
      const items = posts.map((p) => ({ summary: p.summary, publication_msk: p.date, scope: p.scope || "Wikihelp_Novarp", url: `${location.origin}${ROOT}/posts/${p.slug}/`, local: true }));
      return json(200, { ...data, total: (data.total || 0) + items.length, items: [...items, ...(data.items || [])] });
    };
  }
})();
