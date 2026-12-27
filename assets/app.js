(() => {
  "use strict";

  function isMini(q) { return /^mini/i.test((q && q.title) || ""); }
const view = document.getElementById("view");
  const TYPES = {
    news: { key: "news", label: "News briefing", short: "News", cls: "news" },
    world: { key: "geography", label: "Country snippets", short: "Countries", cls: "world" },
    history: { key: "history", label: "World history", short: "History", cls: "hist" },
    quiz: { key: "quiz", label: "Geography quiz", short: "Quiz", cls: "quiz" },
  };
  const FLOW = ["news", "world", "history", "quiz"];
  const WPM = 230;

  let INDEX = null;
  const mdCache = new Map();

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const parseDate = (d) => { const [y, m, day] = d.split("-").map(Number); return new Date(y, m - 1, day); };
  const fmt = (d, opts) => parseDate(d).toLocaleDateString(undefined, opts);
  const longDate = (d) => fmt(d, { weekday: "long", month: "long", day: "numeric" });
  const shortDate = (d) => fmt(d, { weekday: "short", month: "short", day: "numeric" });
  const localToday = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; };
  const mins = (words) => `${Math.max(1, Math.round((words || 0) / WPM))} min`;
  const stripTitle = (t) => t.replace(/^[^\p{L}\p{N}]+/u, "").replace(/^(Daily|Morning) Briefing:\s*/i, "").replace(/^Country snippets:\s*/i, "");

  const readKey = (type, date) => `read:${type}:${date}`;
  const isRead = (type, date) => localStorage.getItem(readKey(type, date)) === "1";
  const setRead = (type, date, v = true) => v ? localStorage.setItem(readKey(type, date), "1") : localStorage.removeItem(readKey(type, date));

  const dayByDate = (d) => INDEX.days.find((x) => x.date === d);
  const dates = () => INDEX.days.map((x) => x.date); // newest first

  function defaultDate() {
    const today = localToday();
    const ds = dates();
    return ds.find((d) => d <= today) || ds[0];
  }

  function neighbor(date, dir, type) {
    // dir -1 = older, +1 = newer
    const ds = dates().filter((d) => !type || dayByDate(d)[TYPES[type].key]);
    const i = ds.indexOf(date);
    if (i === -1) return null;
    return ds[i - dir] || null;
  }

  async function loadIndex() {
    const res = await fetch("content/index.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("Couldn't load the index");
    INDEX = await res.json();
  }

  async function loadMd(path) {
    if (mdCache.has(path)) return mdCache.get(path);
    const res = await fetch(`content/${path}`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`Couldn't load ${path}`);
    const text = await res.text();
    mdCache.set(path, text);
    return text;
  }

  function renderMd(md, path) {
    const base = "content/" + path.split("/").slice(0, -1).join("/") + "/";
    const html = marked.parse(md, { gfm: true, breaks: false });
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    tpl.content.querySelectorAll("script,style,iframe,object,embed").forEach((n) => n.remove());
    tpl.content.querySelectorAll("*").forEach((n) => {
      [...n.attributes].forEach((a) => { if (/^on/i.test(a.name)) n.removeAttribute(a.name); });
    });
    tpl.content.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src") || "";
      if (!/^(https?:|data:|\/)/.test(src)) img.setAttribute("src", base + src);
      img.loading = "lazy";
    });
    tpl.content.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href");
      if (/^javascript:/i.test(href)) a.removeAttribute("href");
      else if (/^https?:/.test(href)) { a.target = "_blank"; a.rel = "noopener"; }
    });
    return tpl.innerHTML;
  }

  function setTab(tab, reading = false) {
    document.querySelectorAll(".tabbar a").forEach((a) => {
      if (a.dataset.tab === tab) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.body.classList.toggle("reading", reading);
  }

  function readMark(type, date) {
    return isRead(type, date) ? `<span class="readmark">✓ Read</span>` : "";
  }

  // ---------- Today ----------
  function renderToday(date) {
    setTab("today");
    const day = dayByDate(date);
    if (!day) { view.innerHTML = `<p class="empty">Nothing here for that day yet.</p>`; return; }
    const older = neighbor(date, -1);
    const newer = neighbor(date, +1);
    const isLatest = date === defaultDate();

    const items = FLOW.filter((t) => t !== "quiz" && day[TYPES[t].key]);
    const readCount = items.filter((t) => isRead(t, date)).length;

    let html = `
      <div class="daybar">
        <div>
          <h1>${esc(isLatest ? "Today" : shortDate(date))}</h1>
          <div class="sub">${esc(longDate(date))}</div>
        </div>
        <div class="daybar-nav">
          <a class="iconbtn" href="${older ? `#/day/${older}` : "#/"}" aria-label="Previous day" ${older ? "" : 'aria-disabled="true"'}>‹</a>
          <a class="iconbtn" href="${newer ? (newer === defaultDate() ? "#/" : `#/day/${newer}`) : "#/"}" aria-label="Next day" ${newer ? "" : 'aria-disabled="true"'}>›</a>
        </div>
      </div>
      <div class="progress">
        <div class="pips">${items.map((t) => `<span class="pip ${TYPES[t].cls} ${isRead(t, date) ? "done" : ""}"></span>`).join("")}</div>
        <span>${readCount === items.length && items.length ? "All done for this day" : `${readCount} of ${items.length} read`}</span>
      </div>
      <div class="today-grid">`;

    if (day.news) {
      const n = day.news;
      html += `
        <a class="card news" href="#/read/news/${date}">
          <div class="kicker"><span class="dot"></span>News briefing ${readMark("news", date)}</div>
          ${n.top && n.top.length ? `<ol class="top3">${n.top.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` : `<h2>${esc(stripTitle(n.title))}</h2>`}
          <div class="meta"><span>World · US · California · Tech · Bio</span><span class="go">${mins(n.words)} read →</span></div>
        </a>`;
    }
    if (day.geography) {
      const g = day.geography;
      html += `
        <a class="card world" href="#/read/world/${date}">
          <div class="kicker"><span class="dot"></span>Countries ${readMark("world", date)}</div>
          <div class="countries">
            ${g.countries.map((c) => `
              <div class="country">
                ${c.map ? `<img src="content/geography/${esc(c.map)}" alt="Map of ${esc(c.name)}" loading="lazy">` : `<div></div>`}
                <div>
                  <h3>${esc(c.flag)} ${esc(c.name)}</h3>
                  ${c.capital ? `<div class="cap">Capital: ${esc(c.capital.split(",")[0])}</div>` : ""}
                  <p class="why">${esc(c.why)}</p>
                </div>
              </div>`).join("")}
          </div>
          <div class="meta"><span></span><span class="go">${mins(g.words)} read →</span></div>
        </a>`;
    }
    if (day.history) {
      const h = day.history;
      html += `
        <a class="card hist" href="#/read/history/${date}">
          <div class="kicker"><span class="dot"></span>World history ${readMark("history", date)}</div>
          ${h.wildcard ? `<span class="badge">Sunday wildcard</span>` : ""}
          <h2>${esc(h.title.replace(/^Sunday wildcard:\s*/i, ""))}</h2>
          <p class="lede">${esc(h.lede.replace(/^(Today's anchor|In the news this week)\.?:?\s*/i, ""))}</p>
          <div class="meta"><span></span><span class="go">${mins(h.words)} read →</span></div>
        </a>`;
    }
    if (day.quiz) {
      html += `
        <a class="card quiz" href="#/read/quiz/${date}">
          <div class="kicker"><span class="dot"></span>${isMini(day.quiz) ? "Mini quiz" : "Weekly quiz"} ${readMark("quiz", date)}</div>
          <h2>${esc(day.quiz.title.replace(/^Weekly geography quiz:\s*/i, "Geography quiz: "))}</h2>
          <p class="lede">${esc(day.quiz.questions)} multiple-choice questions: spot each country on the map, then a few bonus questions.${quizBest(date)}</p>
        </a>`;
    }
    html += `</div>`;
    if (!items.length && !day.quiz) html += `<p class="empty">Nothing here for that day yet.</p>`;
    view.innerHTML = html;
  }

  function quizBest(date) {
    const b = window.Quiz && window.Quiz.best(date);
    return b ? ` Your best: ${b.best} / ${b.n}.` : "";
  }

  // ---------- Reader ----------
  function renderQuiz(date) {
    const day = dayByDate(date);
    setTab("world", true);
    if (!day || !day.quiz) { view.innerHTML = `<p class="empty">No quiz for ${esc(longDate(date))}.</p>`; return; }
    view.innerHTML = `
      <div class="reader quiz">
        <div class="readerbar">
          <a class="iconbtn" href="#/world" aria-label="Back">✕</a>
          <div class="label"><b>${isMini(day.quiz) ? "Mini quiz" : "Weekly quiz"}</b><span>${isMini(day.quiz) ? "" : "Week of "}${esc(fmt(date, { month: "long", day: "numeric" }))}</span></div>
        </div>
        <div class="quizbody"></div>
      </div>`;
    window.scrollTo(0, 0);
    window.Quiz.render(view, { date, entry: day.quiz, index: INDEX, onDone: () => setRead("quiz", date, true) });
  }

  async function renderReader(type, date) {
    if (type === "quiz") return renderQuiz(date);
    const t = TYPES[type];
    const day = dayByDate(date);
    const entry = day && day[t.key];
    setTab(type === "quiz" ? "world" : type, true);
    if (!entry) { view.innerHTML = `<p class="empty">No ${esc(t.short.toLowerCase())} for ${esc(longDate(date))}.</p>`; return; }

    const older = neighbor(date, -1, type);
    const newer = neighbor(date, +1, type);
    const nextType = FLOW.slice(FLOW.indexOf(type) + 1).find((x) => day[TYPES[x].key]);

    view.innerHTML = `
      <div class="reader ${t.cls}">
        <div class="readerbar">
          <a class="iconbtn" href="#/${date === defaultDate() ? "" : `day/${date}`}" aria-label="Back to the day">✕</a>
          <div class="label"><b>${esc(t.label)}</b><span>${esc(longDate(date))}</span></div>
          <a class="iconbtn" href="${older ? `#/read/${type}/${older}` : "#"}" aria-label="Older" ${older ? "" : 'aria-disabled="true"'}>‹</a>
          <a class="iconbtn" href="${newer ? `#/read/${type}/${newer}` : "#"}" aria-label="Newer" ${newer ? "" : 'aria-disabled="true"'}>›</a>
        </div>
        <article class="prose"><p class="empty">Loading…</p></article>
        <div class="reader-foot">
          <button class="btn ${isRead(type, date) ? "done" : ""}" id="markread">${isRead(type, date) ? "✓ Read" : "Mark as read"}</button>
          ${nextType ? `<a class="btn primary" href="#/read/${nextType}/${date}">Next: ${esc(TYPES[nextType].short)} →</a>`
                     : `<a class="btn primary" href="#/${date === defaultDate() ? "" : `day/${date}`}">Back to ${date === defaultDate() ? "today" : esc(shortDate(date))}</a>`}
        </div>
      </div>`;
    window.scrollTo(0, 0);

    const btn = document.getElementById("markread");
    btn.addEventListener("click", () => {
      const v = !isRead(type, date);
      setRead(type, date, v);
      btn.textContent = v ? "✓ Read" : "Mark as read";
      btn.classList.toggle("done", v);
    });

    try {
      const md = await loadMd(entry.path);
      const art = view.querySelector("article.prose");
      if (!art) return;
      art.innerHTML = renderMd(md, entry.path);
      // Mark as read automatically once the end of the piece comes into view.
      const foot = view.querySelector(".reader-foot");
      if ("IntersectionObserver" in window && foot) {
        const io = new IntersectionObserver((ents) => {
          if (ents.some((e) => e.isIntersecting) && art.scrollHeight > 0 && window.scrollY > 200) {
            setRead(type, date, true);
            btn.textContent = "✓ Read";
            btn.classList.add("done");
            io.disconnect();
          }
        });
        io.observe(foot);
      }
    } catch (e) {
      view.querySelector("article.prose").innerHTML = `<p class="empty">${esc(e.message)}</p>`;
    }
  }

  // ---------- Archives ----------
  function rowHtml(href, date, title, sub, read) {
    const d = parseDate(date);
    return `
      <a class="row" href="${href}">
        <div class="d"><b>${d.getDate()}</b><span>${d.toLocaleDateString(undefined, { month: "short" })}</span></div>
        <div><div class="t">${esc(title)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ""}</div>
        <div class="chk">${read ? "✓" : ""}</div>
      </a>`;
  }

  function renderNewsArchive() {
    setTab("news");
    const days = INDEX.days.filter((d) => d.news);
    view.innerHTML = `
      <div class="section-head"><h1>News</h1><p>${days.length} briefings. The top story from each day.</p></div>
      <div class="list">
        ${days.map((d) => rowHtml(`#/read/news/${d.date}`, d.date, d.news.top[0] || stripTitle(d.news.title), (d.news.top.slice(1).join(" · ")), isRead("news", d.date))).join("")}
      </div>`;
  }

  function renderWorldArchive(q = "") {
    setTab("world");
    const all = [];
    INDEX.days.forEach((d) => (d.geography ? d.geography.countries : []).forEach((c) => all.push({ ...c, date: d.date })));
    const quizzes = INDEX.days.filter((d) => d.quiz);
    const needle = q.trim().toLowerCase();
    const shown = needle ? all.filter((c) => (c.name + " " + c.capital).toLowerCase().includes(needle)) : all;
    view.innerHTML = `
      <div class="section-head"><h1>World</h1><p>${all.length} countries so far. Tap one to reread its snippet.</p></div>
      <input class="search" type="search" placeholder="Find a country or capital" value="${esc(q)}" aria-label="Find a country or capital">
      ${quizzes.length ? `<div class="subhead">Quizzes</div><div class="list">${quizzes.map((d) => rowHtml(`#/read/quiz/${d.date}`, d.date, d.quiz.title.replace(/^(Weekly )?geography quiz:\s*/i, "Quiz: ").replace(/^Mini quiz:\s*/i, "Mini quiz · "), (window.Quiz && window.Quiz.best(d.date)) ? `Best score ${window.Quiz.best(d.date).best} / ${window.Quiz.best(d.date).n}` : `${d.quiz.questions} questions · not taken yet`, isRead("quiz", d.date))).join("")}</div>` : ""}
      <div class="subhead">Your countries</div>
      <div class="passport">
        ${shown.map((c) => `
          <a class="stamp" href="#/read/world/${c.date}">
            ${c.map ? `<img src="content/geography/${esc(c.map)}" alt="" loading="lazy">` : ""}
            <div><b>${esc(c.flag)} ${esc(c.name)}</b><span>${esc(shortDate(c.date))}</span></div>
          </a>`).join("") || `<p class="empty">No matches.</p>`}
      </div>`;
    const input = view.querySelector(".search");
    input.addEventListener("input", () => {
      const pos = input.selectionStart;
      renderWorldArchive(input.value);
      const again = view.querySelector(".search");
      again.focus();
      again.setSelectionRange(pos, pos);
    });
  }

  function renderHistoryArchive() {
    setTab("history");
    const days = INDEX.days.filter((d) => d.history);
    const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
    const labelCore = (l) => norm(l.replace(/^[^:]*:\s*/, ""));
    const coveredBy = new Map();
    days.forEach((d) => {
      if (d.history.wildcard) return;
      const t = norm(d.history.title);
      INDEX.timeline.forEach((p) => p.slices.forEach((s) => {
        if (!coveredBy.has(s.n) && t.includes(labelCore(s.label))) coveredBy.set(s.n, d.date);
      }));
    });
    const total = INDEX.timeline.reduce((n, p) => n + p.slices.length, 0);
    const nextN = INDEX.timeline.flatMap((p) => p.slices).find((s) => !coveredBy.has(s.n))?.n;
    const wild = days.filter((d) => d.history.wildcard);

    view.innerHTML = `
      <div class="section-head">
        <h1>History</h1>
        <p>${coveredBy.size} of ${total} stops on the route from Sumer to today.</p>
        <div class="tl-progress"><span style="width:${total ? (100 * coveredBy.size / total).toFixed(1) : 0}%"></span></div>
      </div>
      <div class="subhead">Recent</div>
      <div class="list">${days.slice(0, 7).map((d) => rowHtml(`#/read/history/${d.date}`, d.date, d.history.title, "", isRead("history", d.date))).join("")}</div>
      ${wild.length ? `<div class="subhead">Sunday wildcards</div><div class="list">${wild.map((d) => rowHtml(`#/read/history/${d.date}`, d.date, d.history.title.replace(/^Sunday wildcard:\s*/i, ""), "", isRead("history", d.date))).join("")}</div>` : ""}
      <div class="subhead">The route</div>
      ${INDEX.timeline.map((p) => {
        const done = p.slices.filter((s) => coveredBy.has(s.n)).length;
        const open = p.slices.some((s) => s.n === nextN);
        return `
        <details class="part" ${open ? "open" : ""}>
          <summary><h2>${esc(p.part)}</h2><span>${done}/${p.slices.length}</span></summary>
          <ul class="slices">
            ${p.slices.map((s) => {
              const d = coveredBy.get(s.n);
              const cls = d ? "covered" : s.n === nextN ? "next" : "";
              const inner = `<span class="n">${d ? "✓" : s.n}</span><span>${esc(s.label)}${s.n === nextN ? " <em>· up next</em>" : ""}</span>`;
              return `<li class="${cls}">${d ? `<a class="sl" href="#/read/history/${d}">${inner}</a>` : `<div class="sl">${inner}</div>`}</li>`;
            }).join("")}
          </ul>
        </details>`;
      }).join("")}`;
  }

  // ---------- Router ----------
  async function route() {
    const hash = location.hash.replace(/^#\/?/, "");
    const parts = hash.split("/").filter(Boolean);
    try {
      if (!INDEX) await loadIndex();
    } catch (e) {
      view.innerHTML = `<p class="empty">${esc(e.message)}. Check your connection and pull to refresh.</p>`;
      return;
    }
    document.getElementById("masthead-date").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

    if (parts[0] === "read" && TYPES[parts[1]] && parts[2]) return renderReader(parts[1], parts[2]);
    if (parts[0] === "day" && parts[1]) { renderToday(parts[1]); window.scrollTo(0, 0); return; }
    if (parts[0] === "news") { renderNewsArchive(); window.scrollTo(0, 0); return; }
    if (parts[0] === "world") { renderWorldArchive(); window.scrollTo(0, 0); return; }
    if (parts[0] === "history") { renderHistoryArchive(); window.scrollTo(0, 0); return; }
    renderToday(defaultDate());
    window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", route);

  // Refresh the index when the app comes back to the foreground, so a new day shows up.
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const before = INDEX && INDEX.days[0] && INDEX.days[0].date;
      await loadIndex();
      mdCache.clear();
      if (INDEX.days[0] && INDEX.days[0].date !== before) route();
    } catch (_) { /* offline: keep what we have */ }
  });

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  route();
})();
