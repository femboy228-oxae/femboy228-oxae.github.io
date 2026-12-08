// Online counter sync for Wikihelp_Novarp.
// Source: public monitoring API of gta5online.com (the same project the original
// wiki scraped). Output: the `/api/monitor` JSON shape the site's frontend expects.
// CLI:  node scripts/sync-online.mjs [siteRoot]   → writes <siteRoot>/_api/%2Fapi%2Fmonitor.json

export const PROJECT_ID = "9fe437a5-dd9b-4adc-815f-5f5c0aca7d0a";
export const SOURCE_URL = `https://gta5online.com/projects/${PROJECT_ID}`;
const API = `https://gta5online.com/api/public/projects/${PROJECT_ID}`;

const HEADERS = {
  Accept: "application/json",
  "Accept-Language": "ru",
  "x-lang": "ru",
  "User-Agent": "Wikihelp_Novarp online sync",
};

export async function fetchMonitor() {
  const r = await fetch(API, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error("monitor API HTTP " + r.status);
  const j = await r.json();
  return {
    fetchedAt: new Date().toISOString(),
    error: null,
    sourceUrl: SOURCE_URL,
    project: { name: j.name, currentOnline: j.currentOnline, todayPeak: j.todayPeak, allTimeRecord: j.allTimeRecord },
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
}

if (process.argv[1] && /sync-online\.mjs$/.test(process.argv[1])) {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const root = process.argv[2] || ".";
  const data = await fetchMonitor();
  const dir = path.join(root, "_api");
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, encodeURIComponent("/api/monitor") + ".json");
  const plain = path.join(dir, "monitor.json");
  const prev = await fs.readFile(file, "utf8").catch(() => "");
  const next = JSON.stringify(data);
  if (prev !== next) {
    await fs.writeFile(file, next);
    await fs.writeFile(plain, next);
    console.log("monitor updated:", data.servers.map((s) => `${s.name} ${s.currentOnline}`).join(", "));
  } else {
    await fs.writeFile(plain, next).catch(() => {});
    console.log("monitor unchanged");
  }
}
