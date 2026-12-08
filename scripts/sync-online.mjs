// Online sync for Wikihelp_Novarp.
// Source: the public monitoring API of gta5online.com (same project the original wiki
// scraped). Output: the `/api/*` JSON shapes the site's frontend expects, written as
// static snapshots that GitHub Pages can serve.
// CLI:  node sync-online.mjs <siteRoot>
//        → <siteRoot>/_api/%2Fapi%2Fmonitor.json  (+ monitor.json mirror)
//        → <siteRoot>/_api/%2Fapi%2Fhistory%3Fperiod%3D<period>.json
//        → <siteRoot>/_api/%2Fapi%2Fhistory.json   (full 24h series, default view)

export const PROJECT_ID = "9fe437a5-dd9b-4adc-815f-5f5c0aca7d0a";
export const SOURCE_URL = `https://gta5online.com/projects/${PROJECT_ID}`;
const API = `https://gta5online.com/api/public/projects/${PROJECT_ID}`;
const TIMESERIES = "https://gta5online.com/api/public/timeseries";
const PERIODS = ["24h", "7d", "30d", "all"];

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

export async function fetchHistory(servers, period) {
  const targets = servers.map((s) => ({ type: "server", id: s.id }));
  const r = await fetch(TIMESERIES, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ targets, period }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error("timeseries HTTP " + r.status + " (" + period + ")");
  const j = await r.json();
  const names = new Map(servers.map((s) => [s.id, s.name]));
  return {
    fetchedAt: new Date().toISOString(),
    error: null,
    sourceUrl: SOURCE_URL,
    level: j.level || "raw",
    series: (j.series || []).map((s) => ({
      target: { ...s.target, name: names.get(s.target.id) || s.target.id },
      points: s.points || [],
    })),
  };
}

async function writeJson(fs, file, data) {
  const next = JSON.stringify(data);
  const prev = await fs.readFile(file, "utf8").catch(() => "");
  if (prev === next) return false;
  await fs.writeFile(file, next);
  return true;
}

export async function syncAll(root) {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const dir = path.join(root, "_api");
  await fs.mkdir(dir, { recursive: true });
  const file = (apiPath) => path.join(dir, encodeURIComponent(apiPath) + ".json");

  const wrote = [];
  const monitor = await fetchMonitor();
  if (await writeJson(fs, file("/api/monitor"), monitor)) wrote.push("monitor");
  if (await writeJson(fs, path.join(dir, "monitor.json"), monitor)) wrote.push("monitor.json");

  for (const period of PERIODS) {
    try {
      const history = await fetchHistory(monitor.servers, period);
      if (!history.series.length) continue;
      if (await writeJson(fs, file(`/api/history?period=${period}`), history)) wrote.push(`history ${period}`);
      if (period === "24h" && (await writeJson(fs, file("/api/history"), history))) wrote.push("history");
    } catch (e) {
      console.warn("history " + period + " failed:", e.message);
    }
  }

  return {
    wrote,
    servers: monitor.servers.map((s) => `${s.name} ${s.currentOnline}`).join(", "),
  };
}

if (process.argv[1] && /sync-online\.mjs$/.test(process.argv[1])) {
  const root = process.argv[2] || ".";
  const res = await syncAll(root);
  console.log(res.wrote.length ? `updated: ${res.wrote.join(", ")} — ${res.servers}` : `unchanged — ${res.servers}`);
}
