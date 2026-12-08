/* Wikihelp_Novarp admin — edits the GitHub repository that hosts the site.
   Token stays in this browser (localStorage). Every save is a commit, so the
   site's own history doubles as the backup. */
(() => {
  const API = "https://api.github.com";
  const KEY = "wikihelp-admin";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  let savedCfg = {};
  try { savedCfg = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { localStorage.removeItem(KEY); }
  const cfg = { owner: "", repo: "", branch: "main", token: "", ...savedCfg };
  const saveCfg = () => localStorage.setItem(KEY, JSON.stringify(cfg));
  let posts = [], currentPost = null, currentPage = null, pageSha = "", pageHtml = "";

  const status = (el, msg, cls = "") => { el.textContent = msg; el.className = "admin-status " + cls; };

  async function gh(method, path, body, raw) {
    if (!cfg.token || !cfg.owner || !cfg.repo) throw new Error("Сначала подключи репозиторий.");
    let r;
    // GitHub answers with its own caching layer; a repeated read right after a commit
    // would hand back a stale sha and every write then fails with 409
    const url = API + path + (path.includes("?") ? "&" : "?") + "t=" + Date.now();
    try {
      r = await fetch(url, {
        method,
        cache: "no-store",
        headers: { Authorization: "Bearer " + cfg.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new Error(`Не удалось связаться с GitHub API (${e.message}). Проверь интернет, VPN или CORS-соединение.`);
    }
    if (r.status === 401) throw new Error("Токен не подошёл (401). Проверь токен и срок действия.");
    if (r.status === 403) throw new Error("Нет доступа (403). Нужны Contents: Read and write; для запуска workflow ещё Actions: Read and write.");
    if (r.status === 404) { const e = new Error("Не найдено (404): проверь owner/repo, ветку и путь файла."); e.notFound = true; throw e; }
    if (r.status === 409) throw new Error("Файл успели изменить между чтением и записью (409). Обнови страницу (F5) и повтори.");
    if (!r.ok) {
      const details = await r.json().catch(() => ({}));
      throw new Error("GitHub HTTP " + r.status + (details.message ? ": " + details.message : ""));
    }
    return raw ? r : r.json();
  }
  const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
  const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/\n/g, ""))));
  const repoPath = (p) => `/repos/${cfg.owner}/${cfg.repo}`;
  const contentsPath = (p) => `${repoPath()}/contents/${p.split("/").map(encodeURIComponent).join("/")}?ref=${cfg.branch}`;
  const nowMsk = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

  async function getFile(p) {
    try { const j = await gh("GET", contentsPath(p)); return { sha: j.sha, text: j.content ? unb64(j.content) : "" }; }
    catch (e) { if (e.notFound) return { sha: "", text: "" }; throw e; }
  }
  const putFile = (p, text, sha, message) => gh("PUT", repoPath() + "/contents/" + p.split("/").map(encodeURIComponent).join("/"), { message, content: b64(text), sha: sha || undefined, branch: cfg.branch });
  const delFile = (p, sha, message) => gh("DELETE", repoPath() + "/contents/" + p.split("/").map(encodeURIComponent).join("/"), { message, sha, branch: cfg.branch });

  // ---------- markdown-lite ----------
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`(.+?)`/g, "<code>$1</code>");
  function renderBody(src) {
    const out = [];
    let list = null;
    const flush = () => { if (list) { out.push("<ul>" + list.map((i) => `<li>${inline(i)}</li>`).join("") + "</ul>"); list = null; } };
    for (const block of src.trim().split(/\n\s*\n/)) {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      if (lines.every((l) => /^[-•] /.test(l))) { flush(); list = lines.map((l) => l.replace(/^[-•] /, "")); continue; }
      flush();
      if (lines[0].startsWith("## ")) { out.push(`<h2>${inline(lines[0].slice(3))}</h2>`); lines.shift(); }
      if (lines.length) out.push(`<p>${lines.map(inline).join("<br>")}</p>`);
    }
    flush();
    return out.join("\n      ");
  }
  function postPage(p, siteUrl) {
    return fetch("/admin/shell.html").then((r) => r.text()).then((shell) =>
      shell
        .replaceAll("{{TITLE}}", `${p.title} · Wikihelp_Novarp`)
        .replaceAll("{{DESCRIPTION}}", p.summary)
        .replaceAll("{{URL}}", `${siteUrl}posts/${p.slug}/`)
        .replace("{{MAIN}}", `<main id="main" tabindex="-1">
      <article class="card guide-section post-page" style="max-width:860px">
        <p class="eyebrow">${esc(p.scope || "Запись")} · ${esc(p.date)}</p>
        <h1>${esc(p.title)}</h1>
        <div class="post-body">${renderBody(p.body)}</div>
        <p class="meta"><a href="/news/">← Все изменения</a></p>
      </article>
    </main>`)
    );
  }
  const siteUrl = () => `${location.origin}/`;

  // ---------- auth ----------
  function fillAuth() {
    $("#gh-owner").value = cfg.owner; $("#gh-repo").value = cfg.repo; $("#gh-token").value = cfg.token;
  }
  $("#gh-connect").addEventListener("click", async () => {
    cfg.owner = $("#gh-owner").value.trim(); cfg.repo = $("#gh-repo").value.trim(); cfg.token = $("#gh-token").value.trim();
    const st = $("#auth-status"); status(st, "Проверяем…");
    try {
      const r = await gh("GET", repoPath());
      cfg.branch = r.default_branch || "main"; saveCfg();
      status(st, `Подключено: ${cfg.owner}/${cfg.repo} (${cfg.branch}). Нажми «Обновить» в постах/страницах.`, "ok");
      loadPosts(); loadPages();
    } catch (e) { status(st, e.message, "err"); }
  });
  [$("#gh-owner"), $("#gh-repo"), $("#gh-token")].forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") $("#gh-connect").click(); }));

  // ---------- tabs ----------
  document.querySelectorAll(".admin-tabs button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".admin-tabs button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    for (const t of ["posts", "pages", "online"]) $("#tab-" + t).hidden = t !== b.dataset.tab;
    if (b.dataset.tab === "online") loadOnline();
  }));

  // ---------- posts ----------
  const slugify = (s) => {
    const map = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
    return s.toLowerCase().split("").map((c) => map[c] ?? c).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  };
  function renderPostList() {
    const el = $("#post-list");
    if (!posts.length) { el.innerHTML = '<div class="muted">Постов пока нет — создай первый.</div>'; return; }
    el.innerHTML = [...posts].sort((a, b) => (b.date > a.date ? 1 : -1)).map((p) =>
      `<div class="admin-item" data-slug="${esc(p.slug)}" aria-current="${currentPost?.slug === p.slug}"><strong>${esc(p.title)}</strong><small>${esc(p.date)} · ${esc(p.scope || "")}${p.published ? "" : " · черновик"}</small></div>`).join("");
    el.querySelectorAll(".admin-item").forEach((i) => i.addEventListener("click", () => openPost(posts.find((p) => p.slug === i.dataset.slug))));
  }
  function openPost(p) {
    currentPost = p ? { ...p } : null;
    const f = $("#post-form");
    f.reset();
    $("#post-form-title").textContent = p ? "Редактирование: " + p.title : "Новый пост";
    if (p) for (const k of ["title", "slug", "date", "scope", "summary", "body"]) f.elements[k].value = p[k] || "";
    else { f.elements.date.value = nowMsk(); }
    f.elements.published.checked = p ? !!p.published : true;
    $("#post-delete").disabled = !p;
    renderPostList();
  }
  async function loadPosts() {
    const st = $("#post-status");
    try {
      const { text } = await getFile("_data/posts.json");
      posts = text ? JSON.parse(text) : [];
      if (!Array.isArray(posts)) posts = posts.posts || [];
      renderPostList(); openPost(currentPost && posts.find((p) => p.slug === currentPost.slug));
    } catch (e) { status(st, e.message, "err"); $("#post-list").innerHTML = ""; }
  }
  $("#post-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, st = $("#post-status");
    const p = { title: f.elements.title.value.trim(), slug: slugify(f.elements.slug.value || f.elements.title.value), date: f.elements.date.value, scope: f.elements.scope.value.trim(), summary: f.elements.summary.value.trim(), body: f.elements.body.value, published: f.elements.published.checked };
    if (!p.slug) return status(st, "Не получилось сделать адрес — укажи slug латиницей.", "err");
    if (!currentPost && posts.some((x) => x.slug === p.slug)) return status(st, "Пост с таким адресом уже есть.", "err");
    status(st, "Сохраняем…");
    try {
      const { sha } = await getFile("_data/posts.json");
      const next = currentPost ? posts.map((x) => (x.slug === currentPost.slug ? p : x)) : [p, ...posts];
      await putFile("_data/posts.json", JSON.stringify(next, null, 2), sha, `post: ${p.published ? "" : "[draft] "}${p.title}`);
      const page = await getFile(`posts/${p.slug}/index.html`);
      if (p.published) await putFile(`posts/${p.slug}/index.html`, await postPage(p, siteUrl()), page.sha, `page: ${p.title}`);
      else if (page.sha) await delFile(`posts/${p.slug}/index.html`, page.sha, `unpublish: ${p.title}`);
      if (currentPost && currentPost.slug !== p.slug) { const old = await getFile(`posts/${currentPost.slug}/index.html`); if (old.sha) await delFile(`posts/${currentPost.slug}/index.html`, old.sha, `move: ${currentPost.slug}`); }
      status(st, "Готово. Сайт пересоберётся через 1–2 минуты.", "ok");
      // refresh from local state: a re-read right after a commit hits the CDN's stale copy
      posts = currentPost ? posts.map((x) => (x.slug === currentPost.slug ? p : x)) : [p, ...posts];
      currentPost = p; openPost(p);
    } catch (err) { status(st, err.message, "err"); }
  });
  $("#post-reset").addEventListener("click", () => openPost(null));
  $("#post-delete").addEventListener("click", async () => {
    if (!currentPost || !confirm("Удалить пост «" + currentPost.title + "»?")) return;
    const st = $("#post-status");
    try {
      const { sha } = await getFile("_data/posts.json");
      await putFile("_data/posts.json", JSON.stringify(posts.filter((x) => x.slug !== currentPost.slug), null, 2), sha, `delete: ${currentPost.title}`);
      const page = await getFile(`posts/${currentPost.slug}/index.html`);
      if (page.sha) await delFile(`posts/${currentPost.slug}/index.html`, page.sha, `delete page: ${currentPost.slug}`);
      const gone = currentPost.slug;
      currentPost = null; posts = posts.filter((x) => x.slug !== gone); openPost(null); status(st, "Удалён.", "ok");
    } catch (e) { status(st, e.message, "err"); }
  });

  // ---------- pages ----------
  function renderPageList(tree) {
    const el = $("#page-list");
    const pages = tree.filter((t) => t.type === "blob" && t.path.endsWith("index.html") && !/^(admin|posts)\//.test(t.path) && !t.path.startsWith("_"));
    el.innerHTML = pages.map((t) => `<div class="admin-item" data-path="${esc(t.path)}" aria-current="${currentPage === t.path}"><strong>/${esc(t.path.replace(/index\.html$/, ""))}</strong><small>${esc(t.path)}</small></div>`).join("");
    el.querySelectorAll(".admin-item").forEach((i) => i.addEventListener("click", () => loadPage(i.dataset.path)));
  }
  async function loadPages() {
    const st = $("#page-status");
    try {
      const t = await gh("GET", `${repoPath()}/git/trees/${cfg.branch}?recursive=1`);
      renderPageList(t.tree || []);
      if (currentPage) await loadPage(currentPage); else status(st, "Выбери страницу для правки.");
    } catch (e) { status(st, e.message, "err"); }
  }
  async function loadPage(p) {
    const st = $("#page-status");
    try {
      const f = await getFile(p);
      currentPage = p; pageSha = f.sha; pageHtml = f.text;
      $("#page-editor-title").textContent = "/" + p;
      $("#page-html").value = f.text;
      status(st, "Загружено. Правь HTML и сохрани — это коммит в репозиторий.");
      document.querySelectorAll("#page-list .admin-item").forEach((i) => i.setAttribute("aria-current", String(i.dataset.path === p)));
    } catch (e) { status(st, e.message, "err"); }
  }
  $("#page-save").addEventListener("click", async () => {
    if (!currentPage) return;
    const st = $("#page-status");
    status(st, "Сохраняем…");
    try {
      await putFile(currentPage, $("#page-html").value, pageSha, `edit: ${currentPage}`);
      pageSha = ""; pageHtml = $("#page-html").value;
      const f = await getFile(currentPage); pageSha = f.sha;
      status(st, "Сохранено. Сайт пересоберётся через 1–2 минуты.", "ok");
    } catch (e) { status(st, e.message, "err"); }
  });
  $("#page-reload").addEventListener("click", () => { $("#page-html").value = pageHtml; status($("#page-status"), "Правки отменены."); });
  $("#page-html").addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); const t = e.target, s = t.selectionStart; t.setRangeText("  ", s, t.selectionEnd, "end"); } });
  $("#page-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const st = $("#page-new-status");
    let p = $("#page-new-path").value.trim().replace(/^\/+|\/+$/g, "");
    if (!p) return;
    p += "/index.html";
    try {
      const existing = await getFile(p);
      if (existing.sha) return status(st, "Такая страница уже есть.", "err");
      const title = p.split("/").filter(Boolean).at(-2) || p;
      const html = await postPage({ title: decodeURIComponent(title), slug: "", date: nowMsk(), scope: "Страница", summary: "", body: "Текст страницы." }, siteUrl());
      await putFile(p, html, "", `new page: ${p}`);
      status(st, "Создана: /" + p.replace(/index\.html$/, ""), "ok");
      $("#page-new-path").value = ""; loadPages(); loadPage(p);
    } catch (err) { status(st, err.message, "err"); }
  });

  // ---------- online ----------
  async function loadOnline() {
    const st = $("#online-status"), grid = $("#online-grid");
    try {
      const { text } = await getFile("_api/%2Fapi%2Fmonitor.json");
      const m = text ? JSON.parse(text) : null;
      grid.innerHTML = m ? (m.servers || []).map((s) => `<div><span class="muted">${esc(s.name)}</span><b>${esc(s.currentOnline)}</b><small>обновлено ${esc(new Date(m.fetchedAt).toLocaleString("ru-RU"))}</small></div>`).join("") + (m.project ? `<div><span class="muted">Всего</span><b>${esc(m.project.currentOnline)}</b><small>пик сегодня ${esc(m.project.todayPeak)}</small></div>` : "") : '<div class="muted">Снимка ещё нет — запусти синхронизацию.</div>';
      const runs = await gh("GET", `${repoPath()}/actions/runs?per_page=10`);
      const list = (runs.workflow_runs || []).filter((r) => /sync-online|online/i.test(r.name));
      const shown = (list.length ? list : (runs.workflow_runs || [])).slice(0, 5);
      $("#online-runs").innerHTML = shown.map((r) => `<div class="admin-item"><strong>${esc(r.name)} — ${esc(r.status)}${r.conclusion ? " · " + esc(r.conclusion) : ""}</strong><small>${esc(new Date(r.updated_at).toLocaleString("ru-RU"))}</small></div>`).join("") || '<div class="muted">Запусков ещё не было.</div>';
      status(st, "Данные из репозитория.", "ok");
    } catch (e) { status(st, e.message, "err"); }
  }
  $("#online-refresh").addEventListener("click", loadOnline);
  $("#online-sync-now").addEventListener("click", async () => {
    const st = $("#online-status");
    try {
      await gh("POST", `${repoPath()}/actions/workflows/sync-online.yml/dispatches`, { ref: cfg.branch });
      status(st, "Запущено. Через 1–2 минуты цифры обновятся.", "ok");
      setTimeout(loadOnline, 60_000);
    } catch (e) { status(st, e.message, "err"); }
  });

  fillAuth();
  openPost(null);
  if (cfg.token) { loadPosts(); loadPages(); }
})();
