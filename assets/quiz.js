// Interactive weekly geography quiz.
// Part 1: one question per country, with the overview map on top and a zoomed map of the
// country (neighbors labeled) plus four choices. Part 2: multiple-choice bonus questions.
(() => {
  "use strict";

  const LIBS = ["vendor/d3-array.min.js", "vendor/d3-geo.min.js", "vendor/topojson-client.min.js"];
  const DISPLAY = {
    "Bosnia and Herz.": "Bosnia and Herzegovina",
    "Central African Rep.": "Central African Republic",
    "Dem. Rep. Congo": "DR Congo",
    "Dominican Rep.": "Dominican Republic",
    "Eq. Guinea": "Equatorial Guinea",
    "S. Sudan": "South Sudan",
    "Solomon Is.": "Solomon Islands",
    "W. Sahara": "Western Sahara",
    "eSwatini": "Eswatini",
    "Macedonia": "North Macedonia",
    "United States of America": "United States",
  };
  const ALIASES = { "UAE": "United Arab Emirates", "United States": "United States of America", "USA": "United States of America", "North Macedonia": "Macedonia", "South Sudan": "S. Sudan", "DR Congo": "Dem. Rep. Congo", "Bosnia and Herzegovina": "Bosnia and Herz.", "Czech Republic": "Czechia", "Dominican Republic": "Dominican Rep.", "Central African Republic": "Central African Rep.", "Eswatini": "eSwatini", "Ivory Coast": "Côte d'Ivoire" };
  // Places that make poor answer choices (territories, uninhabited land).
  const NOT_CHOICES = /Antarctica|Fr\. S\. Antarctic|Heard I\.|Br\. Indian|Ashmore|Coral Sea|Clipperton|Siachen|Indian Ocean Ter|S\. Geo\.|Falkland|Faeroe|Åland|Jersey|Guernsey|Isle of Man|Gibraltar|Bermuda|Cayman|Montserrat|Anguilla|Turks|Virgin|Puerto Rico|Guam|N\. Mariana|American Samoa|Wallis|Niue|Cook Is|Pitcairn|Norfolk|Saint Helena|St-Barthélemy|St-Martin|Sint Maarten|Curaçao|Aruba|St\. Pierre|Fr\. Polynesia|New Caledonia|Greenland|Macao|Hong Kong|W\. Sahara|N\. Cyprus|Somaliland|Kosovo|Vatican|Monaco|San Marino|Liechtenstein|Andorra|U\.S\. Minor|Bajo Nuevo|Serranilla|Scarborough|Spratly|Cyprus U\.N\./;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const show = (n) => DISPLAY[n] || n;

  let libsReady = null;
  let WORLD = null; // { features, byName }

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src; s.onload = res; s.onerror = () => rej(new Error(`Couldn't load ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ready() {
    if (!libsReady) {
      libsReady = (async () => {
        for (const src of LIBS) await loadScript(src);
        const topo = await (await fetch("vendor/countries-50m.json")).json();
        const fc = topojson.feature(topo, topo.objects.countries);
        const features = fc.features.filter((f) => f.geometry);
        const byName = new Map(features.map((f) => [f.properties.name, f]));
        features.forEach((f) => { f.centroid = d3.geoCentroid(f); f.area = d3.geoArea(f); });
        WORLD = { features, byName };
      })();
    }
    return libsReady;
  }

  function feature(name) {
    return WORLD.byName.get(name) || WORLD.byName.get(ALIASES[name]) || null;
  }

  // ---------- randomness that stays the same for a given quiz ----------
  function seeded(seedStr) {
    let h = 1779033703 ^ seedStr.length;
    for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }
  function shuffle(arr, rnd) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // One nearby country (plausible), two from countries she has studied, else anywhere.
  function choicesFor(name, studied, rnd) {
    const f = feature(name);
    const ok = (n) => n !== f.properties.name && !NOT_CHOICES.test(n) && WORLD.byName.has(n);
    const near = WORLD.features
      .filter((g) => ok(g.properties.name) && g.area > 2e-6)
      .map((g) => ({ n: g.properties.name, d: d3.geoDistance(f.centroid, g.centroid) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 5);
    const picks = new Set();
    if (near.length) picks.add(near[Math.floor(rnd() * Math.min(3, near.length))].n);
    const pool = shuffle(studied.filter((n) => ok(n) && !picks.has(n)), rnd);
    for (const n of pool) { if (picks.size >= 3) break; picks.add(n); }
    const rest = shuffle(WORLD.features.map((g) => g.properties.name).filter((n) => ok(n) && !picks.has(n) && WORLD.byName.get(n).area > 2e-5), rnd);
    for (const n of rest) { if (picks.size >= 3) break; picks.add(n); }
    const all = shuffle([f.properties.name, ...picks], rnd);
    return { choices: all.map(show), answer: all.indexOf(f.properties.name) };
  }

  // ---------- maps ----------
  const NS = "http://www.w3.org/2000/svg";
  function svgEl(w, h, cls) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", `0 0 ${w} ${h}`);
    s.setAttribute("class", cls);
    s.setAttribute("role", "img");
    return s;
  }
  const add = (parent, tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent.appendChild(e);
    return e;
  };

  function drawOverview(host, names, current, answered) {
    const w = 640, h = 330;
    const feats = names.map(feature);
    const fc = { type: "FeatureCollection", features: feats.filter(Boolean) };
    const center = d3.geoCentroid(fc);
    const proj = d3.geoEqualEarth().rotate([-center[0], 0]).fitExtent([[24, 24], [w - 24, h - 24]], fc);
    const path = d3.geoPath(proj);
    const svg = svgEl(w, h, "qmap overview");
    svg.setAttribute("aria-label", "Overview map of this week's quiz countries");
    add(svg, "path", { d: path({ type: "Sphere" }), class: "sea" });
    const quizSet = new Set(feats.filter(Boolean).map((f) => f.properties.name));
    for (const f of WORLD.features) {
      const d = path(f);
      if (!d) continue;
      add(svg, "path", { d, class: quizSet.has(f.properties.name) ? "land quizland" : "land" });
    }
    feats.forEach((f, i) => {
      if (!f) return;
      const p = proj(f.centroid);
      if (!p || isNaN(p[0])) return;
      const cls = i === current ? "pin current" : answered[i] === true ? "pin right" : answered[i] === false ? "pin wrong" : "pin";
      const g = add(svg, "g", { class: cls, transform: `translate(${p[0].toFixed(1)},${p[1].toFixed(1)})` });
      add(g, "circle", { r: i === current ? 16 : 12.5 });
      add(g, "text", { "text-anchor": "middle", dy: "0.35em" }, String(i + 1));
    });
    host.replaceChildren(svg);
  }

  function drawZoom(host, name) {
    const w = 640, h = 400;
    const f = feature(name);
    // Radius (degrees) that holds the whole country, then some room for its neighbors.
    let maxD = 0;
    d3.geoStream(f, { point(x, y) { const d = d3.geoDistance(f.centroid, [x, y]); if (d > maxD) maxD = d; }, lineStart() {}, lineEnd() {}, polygonStart() {}, polygonEnd() {}, sphere() {} });
    const r = Math.min(70, Math.max(6, (maxD * 180 / Math.PI) * 2.1));
    const proj = d3.geoAzimuthalEqualArea()
      .rotate([-f.centroid[0], -f.centroid[1]])
      .clipAngle(Math.min(150, r * 2.2))
      .fitExtent([[10, 10], [w - 10, h - 10]], d3.geoCircle().center(f.centroid).radius(r)());
    const path = d3.geoPath(proj);
    const svg = svgEl(w, h, "qmap zoom");
    svg.setAttribute("aria-label", "Zoomed map of the mystery country, with its neighbors labeled");
    add(svg, "rect", { x: 0, y: 0, width: w, height: h, class: "sea" });
    const labels = [];
    for (const g of WORLD.features) {
      const d = path(g);
      if (!d) continue;
      const isT = g === f;
      add(svg, "path", { d, class: isT ? "land target" : "land" });
      if (!isT && !NOT_CHOICES.test(g.properties.name)) {
        // Label at the middle of the part of the country that's on screen.
        const b = path.bounds(g);
        const x0 = Math.max(b[0][0], 0), y0 = Math.max(b[0][1], 0), x1 = Math.min(b[1][0], w), y1 = Math.min(b[1][1], h);
        const c = proj(g.centroid);
        const inView = c && c[0] > 40 && c[0] < w - 40 && c[1] > 16 && c[1] < h - 16;
        const vis = Math.min(x1 - x0, y1 - y0);
        if (vis > 34) {
          const pt = inView ? c : [(x0 + x1) / 2, (y0 + y1) / 2];
          const half = show(g.properties.name).length * 5.8 + 6;
          labels.push({ x: Math.min(w - half, Math.max(half, pt[0])), y: Math.min(h - 16, Math.max(16, pt[1])), t: show(g.properties.name), size: (x1 - x0) * (y1 - y0) });
        }
      }
    }
    // Small target: ring it so it's easy to spot.
    const tb = path.bounds(f);
    const tsize = Math.max(tb[1][0] - tb[0][0], tb[1][1] - tb[0][1]);
    if (tsize < 40) {
      const c = proj(f.centroid);
      add(svg, "circle", { cx: c[0], cy: c[1], r: Math.max(16, tsize * 0.9), class: "ring" });
    }
    labels.sort((a, b) => b.size - a.size);
    const placed = [];
    for (const l of labels) {
      const wEst = l.t.length * 11.5 + 10, hEst = 24;
      const box = [l.x - wEst / 2, l.y - hEst / 2, l.x + wEst / 2, l.y + hEst / 2];
      if (placed.some((p) => !(box[2] < p[0] || box[0] > p[2] || box[3] < p[1] || box[1] > p[3]))) continue;
      placed.push(box);
      add(svg, "text", { x: l.x.toFixed(1), y: l.y.toFixed(1), class: "nlabel", "text-anchor": "middle", dy: "0.35em" }, l.t);
    }
    host.replaceChildren(svg);
  }

  // ---------- quiz flow ----------
  const KEY = (date) => `quiz:${date}`;
  const loadState = (date) => { try { return JSON.parse(localStorage.getItem(KEY(date))) || null; } catch (_) { return null; } };
  const saveState = (date, st) => { try { localStorage.setItem(KEY(date), JSON.stringify(st)); } catch (_) { /* private mode */ } };

  function hookFor(name, quiz, info) {
    const disp = show((feature(name) || { properties: { name } }).properties.name);
    if (quiz.notes && (quiz.notes[name] || quiz.notes[disp])) return quiz.notes[name] || quiz.notes[disp];
    const c = info.get(name) || info.get(disp);
    if (!c) return "";
    return [c.capital ? `Capital: ${c.capital.split(",")[0]}.` : "", c.why || ""].filter(Boolean).join(" ");
  }

  async function render(view, opts) {
    const { date, entry, index, onDone } = opts;
    view.querySelector(".quizbody").innerHTML = `<p class="empty">Loading the maps…</p>`;
    let quiz;
    try {
      await ready();
      quiz = await (await fetch(`content/${entry.path}`, { cache: "no-cache" })).json();
    } catch (e) {
      view.querySelector(".quizbody").innerHTML = `<p class="empty">${esc(e.message)}</p>`;
      return;
    }

    const info = new Map();
    const studied = [];
    index.days.forEach((d) => (d.geography ? d.geography.countries : []).forEach((c) => {
      info.set(c.name, c);
      const f = feature(c.name);
      if (f) studied.push(f.properties.name);
    }));
    const rnd = seeded(date);
    const countries = quiz.countries.filter((n) => feature(n));
    const questions = [
      ...countries.map((n) => ({ kind: "map", name: n, ...choicesFor(n, studied, rnd), hook: hookFor(n, quiz, info) })),
      ...(quiz.bonus || []).filter((b) => Array.isArray(b.choices) && Number.isInteger(b.answer)).map((b) => ({ kind: "bonus", q: b.q, choices: b.choices, answer: b.answer, hook: b.explain || "" })),
    ];
    const nMap = countries.length;

    let st = loadState(date);
    if (!st || st.n !== questions.length) st = { n: questions.length, picks: [], best: null };
    const fresh = () => { st.picks = []; saveState(date, st); };

    const body = view.querySelector(".quizbody");

    function answeredFlags() {
      return countries.map((_, i) => (st.picks[i] == null ? null : st.picks[i] === questions[i].answer));
    }
    function score() { return st.picks.filter((p, i) => p === questions[i].answer).length; }

    function step(i) {
      if (i >= questions.length) return summary();
      const q = questions[i];
      const picked = st.picks[i];
      const done = picked != null;
      const part = q.kind === "map" ? `Part 1 · Country ${i + 1} of ${nMap}` : `Part 2 · Bonus ${i - nMap + 1} of ${questions.length - nMap}`;
      body.innerHTML = `
        <div class="qhead">
          <div class="qprog"><span style="width:${(100 * i / questions.length).toFixed(1)}%"></span></div>
          <div class="qmeta"><span>${esc(part)}</span><span>Score ${score()} / ${st.picks.filter((p) => p != null).length}</span></div>
        </div>
        ${q.kind === "map" ? `<figure class="qfig overview-fig"></figure>` : ""}
        <div class="qcard">
          <h2>${q.kind === "map" ? `Which country is <span class="numchip">${i + 1}</span>?` : esc(q.q)}</h2>
          ${q.kind === "map" ? `<figure class="qfig zoom-fig"></figure><p class="qhint">It's the red country. Neighbors are labeled to help you.</p>` : ""}
          <div class="choices" role="group" aria-label="Answer choices">
            ${q.choices.map((c, k) => {
              const cls = !done ? "" : k === q.answer ? "right" : k === picked ? "wrong" : "dim";
              return `<button class="choice ${cls}" data-k="${k}" ${done ? "disabled" : ""}><span class="ck">${"ABCD"[k]}</span><span>${esc(c)}</span></button>`;
            }).join("")}
          </div>
          <div class="feedback" aria-live="polite">${done ? feedback(q, picked) : ""}</div>
        </div>
        <div class="qnav">
          <button class="btn" data-go="${i - 1}" ${i === 0 ? "disabled" : ""}>‹ Back</button>
          <button class="btn primary" data-go="${i + 1}" ${done ? "" : "disabled"}>${i + 1 >= questions.length ? "See my score" : "Next ›"}</button>
        </div>`;
      if (q.kind === "map") {
        drawOverview(body.querySelector(".overview-fig"), countries, i, answeredFlags());
        drawZoom(body.querySelector(".zoom-fig"), q.name);
      }
      body.querySelectorAll(".choice").forEach((b) => b.addEventListener("click", () => {
        st.picks[i] = Number(b.dataset.k);
        saveState(date, st);
        step(i);
      }));
      body.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => {
        step(Number(b.dataset.go));
        view.querySelector(".quizbody").scrollIntoView({ block: "start" });
        window.scrollTo(0, 0);
      }));
    }

    function feedback(q, picked) {
      const right = picked === q.answer;
      const head = right ? `<b class="ok">Correct.</b>` : `<b class="no">Not quite.</b> It's <b>${esc(q.choices[q.answer])}</b>.`;
      return `<p>${head} ${esc(q.hook)}</p>`;
    }

    function summary() {
      const s = score();
      if (st.best == null || s > st.best) st.best = s;
      st.finished = true;
      saveState(date, st);
      if (onDone) onDone(s, questions.length);
      const misses = questions.map((q, i) => ({ q, i })).filter(({ q, i }) => st.picks[i] !== q.answer);
      body.innerHTML = `
        <div class="qcard summary">
          <div class="bigscore">${s}<span>/ ${questions.length}</span></div>
          <h2>${s === questions.length ? "A perfect round." : s >= questions.length * 0.75 ? "Nicely done." : s >= questions.length * 0.5 ? "Good progress." : "Worth another go."}</h2>
          ${st.best > s ? `<p class="qhint">Your best on this quiz: ${st.best} / ${questions.length}</p>` : ""}
        </div>
        <figure class="qfig overview-fig"></figure>
        ${misses.length ? `<div class="subhead">To remember</div><div class="list misses">
          ${misses.map(({ q, i }) => `
            <button class="row missrow" data-go="${i}">
              <div class="d"><b>${i + 1}</b><span>${q.kind === "map" ? "map" : "bonus"}</span></div>
              <div><div class="t">${esc(q.kind === "map" ? q.choices[q.answer] : q.q)}</div><div class="s">${q.kind === "map" ? esc(q.hook) : `Answer: ${esc(q.choices[q.answer])}`}</div></div>
              <div class="chk"></div>
            </button>`).join("")}</div>` : ""}
        <div class="qnav"><button class="btn" id="retake">Take it again</button><a class="btn primary" href="#/world">Done</a></div>`;
      drawOverview(body.querySelector(".overview-fig"), countries, -1, answeredFlags());
      body.querySelector("#retake").addEventListener("click", () => { fresh(); step(0); window.scrollTo(0, 0); });
      body.querySelectorAll(".missrow").forEach((b) => b.addEventListener("click", () => step(Number(b.dataset.go))));
    }

    // Resume where you left off.
    const firstOpen = questions.findIndex((_, i) => st.picks[i] == null);
    if (firstOpen === -1) summary(); else step(firstOpen);
  }

  window.Quiz = {
    render,
    best(date) { const s = loadState(date); return s && s.best != null ? { best: s.best, n: s.n } : null; },
  };
})();
