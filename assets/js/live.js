/* Rijndam Transit: the live map, under the network map on the maps page. Its address: maps.html?live=M4&train=405#live
 *
 * Every STEP seconds RT.positions() gives where the trains are now and STEP seconds on; in between, each frame moves
 * them from one to the other. A place is a "progress" along the trip: 3.4 is 40% of the way from stop 3 to stop 4.
 * The trains are in an svg of their own over the map, so that moving them does not repaint the map.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), el = RT.el, svg = RT.svg, esc = RT.esc;
  const STEP = 2, FRAME = 33, DAY = 86400, LATE = 60;
  const view = $("map-view"), base = $("map-base"), panel = $("live-panel");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const setHtml = (node, html) => { if (node._html !== html) { node._html = html; node.innerHTML = html; } };
  const say = (text) => { $("live-say").textContent = text; };
  const name = (loc) => (RT.stations[loc] ? RT.stations[loc].name : loc);
  const NOUNS = { tram: ["tram", "trams"] };
  const noun = (lines, n) => { const m = new Set(lines.map((l) => RT.lines[l].mode)); return ((m.size === 1 && NOUNS[[...m][0]]) || ["train", "trains"])[n === 1 ? 0 : 1]; };
  const Noun = (lines, n) => { const w = noun(lines, n); return w[0].toUpperCase() + w.slice(1); };
  const inTime = (sec, doing) => (sec < 45 ? doing : `in ${RT.duration(Math.max(60, sec))}`);

  /** Makes the children of `box` match `items`, reusing nodes so that focus and scrolling stay as they are. */
  function sync(box, items, key, make, update) {
    const old = new Map([...box.children].map((n) => [n._key, n]));
    let at = box.firstElementChild;
    for (const item of items) {
      const k = String(key(item));
      let node = old.get(k);
      if (node) old.delete(k); else { node = make(item); node._key = k; }
      while (at && at !== node && !items.some((x) => String(key(x)) === at._key)) { const gone = at; at = at.nextElementSibling; old.delete(gone._key); gone.remove(); }
      if (node === at) at = at.nextElementSibling; else box.insertBefore(node, at);
      update(node, item);
    }
    for (const n of old.values()) n.remove();
  }

  /* ------------------------------------------------------------------ state and address bar */
  const kinds = ["system", ...Object.keys(RT.maps).filter((k) => k !== "system")].filter((k) => RT.maps[k]);
  const order = Object.keys(RT.lines), linesOf = {};
  for (const k of kinds) { const on = new Set(RT.maps[k].segments.map((g) => g.line)); linesOf[k] = order.filter((l) => on.has(l)); }
  const homeOf = (line) => kinds.find((k) => linesOf[k].includes(line));
  let kind = kinds[0], line = null, chosen = null; // chosen: null, {trip} or {loc}
  let now = [];                                    // RT.positions() of the last update

  const byNo = {};
  for (const t of RT.liveTrips || RT.trips) (byNo[t.no] = byNo[t.no] || []).push(t);
  for (const no in byNo) byNo[no].sort((a, b) => a.start - b.start);
  /** The trip a train number stands for at this moment: the one running, or else the next, or else its last. */
  const tripOf = (no) => { const all = byNo[no], run = now.find((p) => p.trip.no === no), sec = RT.clock().sec; return all && (run ? run.trip : all.find((t) => t.start > sec) || all[all.length - 1]); };

  function readAddress() {
    const q = new URLSearchParams(location.search), wrong = [];
    const askedLine = (q.get("live") || "").trim().toUpperCase(), askedNo = (q.get("train") || "").trim(), askedMap = (q.get("livemap") || "").trim().toLowerCase();
    if (kinds.includes(askedMap)) kind = askedMap;
    if (askedLine) { if (homeOf(askedLine)) { line = askedLine; if (!linesOf[kind].includes(line)) kind = homeOf(line); } else wrong.push(`There is no line ${askedLine}, so all lines are shown.`); }
    if (askedNo) {
      const trip = tripOf(askedNo);
      if (trip) { chosen = { trip }; fit(trip.line); } else wrong.push(`There is no train ${askedNo}. Choose a train on the map.`);
    }
    const note = $("live-note"); note.hidden = !wrong.length; note.textContent = wrong.join(" ");
  }
  function writeAddress() {
    const u = new URL(location.href), put = (k, v) => (v ? u.searchParams.set(k, v) : u.searchParams.delete(k));
    put("livemap", kind === (line ? homeOf(line) : kinds[0]) ? null : kind); put("live", line); put("train", chosen && chosen.trip ? chosen.trip.no : null);
    try { history.replaceState(null, "", u); } catch { /* not allowed from disk in some browsers */ }
  }
  /** Makes sure that a line is on the map and not filtered out. */
  function fit(code) {
    if (line && line !== code) line = null;
    if (!linesOf[kind].includes(code)) kind = homeOf(code) || kind;
  }
  const shownLines = () => (line ? [line] : linesOf[kind]);

  /* ------------------------------------------------------------------ the map: drawing, zoom and pan */
  const over = svg("svg", { class: "map-overlay", "aria-hidden": "true" });
  view.append(over);
  let map = null, drawn = "", sheet = null, whole = { x: 0, y: 0, w: 1, h: 1 }, box = { w: 1, h: 1 };
  let cam = { x: 0, y: 0, w: 1 }, fitW = 1, scale = 1, unit = 1, moved = false, camJob = 0, glideJob = 0;

  function drawMap() {
    const want = `${kind} ${line}`;
    if (want === drawn) return;
    const other = !drawn.startsWith(kind + " ");
    drawn = want;
    map = RT.drawMap(base, kind, { line: line || undefined, onstation: (loc) => choose({ loc }, "key") });
    const v = map.svg.viewBox.baseVal;
    sheet = { x: v.x, y: v.y, w: v.width, h: v.height };
    legend(); frameMap();
    if (other) resetView(true); else setCam();
    for (const t of trains.values()) t.p = t.angle = null;
    drawHalos();
  }
  /** The size of the whole map: the drawing, and what the names need beyond it. On a small map only names that fit are kept. */
  function frameMap() {
    whole = sheet; fitW = Math.max(whole.w, (whole.h * box.w) / box.h);
    if (nameSize(box.w / fitW)) return keepNames();
    const b = map.svg.getBBox(), x = Math.min(sheet.x, b.x - 4), y = Math.min(sheet.y, b.y - 4);
    whole = { x, y, w: Math.max(sheet.x + sheet.w, b.x + b.width + 4) - x, h: Math.max(sheet.y + sheet.h, b.y + b.height + 4) - y };
    fitW = Math.max(whole.w, (whole.h * box.w) / box.h);
  }
  /** Names the ends of the lines on a small map, as far as they do not cover each other or leave the window. */
  function keepNames() {
    const h = (fitW * box.h) / box.w, r = view.getBoundingClientRect(), kept = [], names = [...map.svg.querySelectorAll(".map-name.is-terminus")].filter((n) => !n.querySelector("tspan"));
    map.svg.setAttribute("viewBox", `${whole.x - (fitW - whole.w) / 2} ${whole.y - (h - whole.h) / 2} ${fitW} ${h}`);
    for (const n of names) n.classList.add("is-named");
    for (const [n, q] of names.map((n) => [n, n.getBoundingClientRect()])) {
      if (q.left < r.left || q.right > r.right || q.top < r.top || q.bottom > r.bottom || kept.some((k) => q.left < k.right + 3 && q.right > k.left - 3 && q.top < k.bottom && q.bottom > k.top)) n.classList.remove("is-named"); else kept.push(q);
    }
  }
  /** Names grow more slowly than the map. Returns whether it is too small to name every station. */
  function nameSize(s) {
    const drawnAs = (RT.maps[kind].font || 7.5) * s, small = drawnAs < 7.6, px = small ? 9 : Math.min(drawnAs, 12.5) * Math.sqrt(Math.max(1, drawnAs / 12.5));
    view.style.setProperty("--name", `${(px / s).toFixed(2)}px`); view.style.setProperty("--name-edge", `${((px / s) * 0.32).toFixed(2)}px`);
    view.classList.toggle("is-small", small);
    return small;
  }
  function measure() {
    const r = view.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const zoom = fitW / cam.w, cx = cam.x + cam.w / 2, cy = cam.y + (cam.w * box.h) / box.w / 2;
    box = { w: r.width, h: r.height };
    frameMap();
    cam.w = fitW / zoom; cam.x = cx - cam.w / 2; cam.y = cy - (cam.w * box.h) / box.w / 2;
    setCam();
  }
  /** Keeps the map in the window, then draws it there once in the next frame. */
  function setCam() {
    cam.w = Math.min(fitW, Math.max(fitW / 8, cam.w));
    const h = (cam.w * box.h) / box.w, hold = (at, size, from, full) => (size >= full ? from + (full - size) / 2 : Math.min(from + full - size, Math.max(from, at)));
    cam.x = hold(cam.x, cam.w, whole.x, whole.w); cam.y = hold(cam.y, h, whole.y, whole.h);
    if (!camJob) camJob = requestAnimationFrame(() => {
      camJob = 0;
      const height = (cam.w * box.h) / box.w, vb = `${cam.x.toFixed(2)} ${cam.y.toFixed(2)} ${cam.w.toFixed(2)} ${height.toFixed(2)}`;
      scale = box.w / cam.w;
      unit = Math.min(2, Math.max(0.74, Math.sqrt(scale / 1.5))) / scale;
      map.svg.setAttribute("viewBox", vb); over.setAttribute("viewBox", vb);
      nameSize(scale); view.classList.toggle("is-zoomed", cam.w < fitW * 0.99);
      $("live-zoom-out").disabled = $("live-zoom-reset").disabled = cam.w >= fitW * 0.99; $("live-zoom-in").disabled = cam.w <= fitW / 7.9;
      for (const t of trains.values()) t.p = null;
      place(true);
    });
  }
  function resetView(now) { moved = false; const to = { x: whole.x + (whole.w - fitW) / 2, y: whole.y, w: fitW }; if (now) { fitW = Math.max(whole.w, (whole.h * box.w) / box.h); stopGlide(); cam = { x: whole.x, y: whole.y, w: fitW }; setCam(); } else glide(to); }
  const stopGlide = () => { cancelAnimationFrame(glideJob); glideJob = 0; };
  /** Moves the window over the map to {x, y, w} in a quarter of a second. */
  function glide(to) {
    stopGlide();
    if (calm.matches) { cam = { ...to }; return setCam(); }
    const from = { ...cam }, start = performance.now();
    const go = (t) => {
      const f = Math.min(1, Math.max(0, (t - start) / 260)), e = 1 - (1 - f) ** 3, w = from.w * (to.w / from.w) ** e, g = Math.abs(to.w - from.w) < 0.01 ? e : (w - from.w) / (to.w - from.w);
      cam = { x: from.x + (to.x - from.x) * g, y: from.y + (to.y - from.y) * g, w }; setCam();
      glideJob = f < 1 ? requestAnimationFrame(go) : 0;
    };
    glideJob = requestAnimationFrame(go);
  }
  /** Zooms by a factor around a point of the window (px); the middle when not given. */
  function zoomed(factor, px = box.w / 2, py = box.h / 2, from = cam) {
    const w = Math.min(fitW, Math.max(fitW / 8, from.w / factor)), ux = from.x + (px / box.w) * from.w, uy = from.y + (py / box.w) * from.w;
    return { x: ux - (px / box.w) * w, y: uy - (py / box.w) * w, w };
  }
  function centre(x, y) { glide({ x: x - cam.w / 2, y: y - (cam.w * box.h) / box.w / 2, w: cam.w }); }
  const touchView = () => { moved = true; stopGlide(); };

  /** The point to zoom in on (px): the chosen train, else the station nearest to the middle, as the middle may be empty. */
  function target() {
    const px = (q) => [(q.x - cam.x) * scale, (q.y - cam.y) * scale], t = chosen && chosen.trip && trains.get(chosen.trip.id);
    const seen = ([x, y]) => x > 0 && y > 0 && x < box.w && y < box.h, off = ([x, y]) => Math.hypot(x - box.w / 2, y - box.h / 2);
    if (t && t.on && seen(px(t))) return px(t);
    return RT.maps[kind].stops.filter((q) => !line || q.line === line).map(px).filter(seen).sort((a, b) => off(a) - off(b))[0] || [];
  }
  $("live-zoom-in").onclick = () => { moved = true; glide(zoomed(1.7, ...target())); };
  $("live-zoom-out").onclick = () => { moved = true; glide(zoomed(1 / 1.7)); };
  $("live-zoom-reset").onclick = () => resetView();
  const stage = $("live-stage"), full = $("live-zoom-full");
  if (!stage.requestFullscreen) full.hidden = true;
  full.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen().catch(() => {}));
  document.addEventListener("fullscreenchange", () => { const on = !!document.fullscreenElement; full.setAttribute("aria-pressed", String(on)); full.title = on ? "Leave full screen" : "Full screen"; full.setAttribute("aria-label", full.title); });

  let hintJob = 0;
  view.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey && !view.contains(document.activeElement)) {
      const hint = $("map-hint"); hint.textContent = "Hold Ctrl and scroll to zoom"; hint.classList.add("is-on");
      clearTimeout(hintJob); hintJob = setTimeout(() => hint.classList.remove("is-on"), 1100);
      return;
    }
    if (e.deltaY > 0 && cam.w >= fitW * 0.99 && !e.ctrlKey && !e.metaKey) return; // nothing to zoom out: let the page scroll
    e.preventDefault(); touchView();
    const r = view.getBoundingClientRect();
    cam = zoomed(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0018)), e.clientX - r.left, e.clientY - r.top); setCam();
  }, { passive: false });
  view.addEventListener("keydown", (e) => {
    const by = cam.w / 8, go = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (go && cam.w < fitW * 0.99) { moved = true; glide({ x: cam.x + go[0], y: cam.y + go[1], w: cam.w }); }
    else if (e.key === "+" || e.key === "=") $("live-zoom-in").click(); else if (e.key === "-") $("live-zoom-out").click(); else if (e.key === "0") resetView();
    else return;
    e.preventDefault();
  });

  // Drag with one pointer, pinch with two
  const fingers = new Map();
  let drag = null, wasDrag = false, coarse = false;
  const startDrag = () => {
    const r = view.getBoundingClientRect(), p = [...fingers.values()].map((f) => [f[0] - r.left, f[1] - r.top]);
    drag = p.length ? { cam: { ...cam }, left: r.left, top: r.top, x: (p[0][0] + (p[1] || p[0])[0]) / 2, y: (p[0][1] + (p[1] || p[0])[1]) / 2, far: p[1] ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 } : null;
  };
  view.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    coarse = e.pointerType !== "mouse"; if (!fingers.size) wasDrag = false;
    if (fingers.size < 2) { fingers.set(e.pointerId, [e.clientX, e.clientY]); startDrag(); }
  });
  view.addEventListener("pointermove", (e) => {
    if (!fingers.has(e.pointerId) || !drag) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const p = [...fingers.values()], x = (p[0][0] + (p[1] || p[0])[0]) / 2 - drag.left, y = (p[0][1] + (p[1] || p[0])[1]) / 2 - drag.top;
    if (!wasDrag) {
      if (p.length < 2 && Math.hypot(x - drag.x, y - drag.y) < (coarse ? 9 : 4)) return;
      wasDrag = true; view.classList.add("is-dragging"); touchView();
      for (const id of fingers.keys()) try { view.setPointerCapture(id); } catch { /* already up */ }
    }
    const to = zoomed(p[1] && drag.far ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) / drag.far : 1, drag.x, drag.y, drag.cam);
    cam = { x: to.x - ((x - drag.x) / box.w) * to.w, y: to.y - ((y - drag.y) / box.w) * to.w, w: to.w }; setCam();
  });
  const lift = (e) => { if (fingers.delete(e.pointerId)) { startDrag(); if (!fingers.size) view.classList.remove("is-dragging"); } };
  view.addEventListener("pointerup", lift); view.addEventListener("pointercancel", lift);

  // A click takes the nearest train; a second click on the same spot the next one there
  view.addEventListener("click", (e) => {
    if (wasDrag) { wasDrag = false; e.stopPropagation(); return; }
    const r = view.getBoundingClientRect(), x = cam.x + (e.clientX - r.left) / scale, y = cam.y + (e.clientY - r.top) / scale, station = e.target.closest(".map-station");
    const reach = e.target.closest(".map-name") ? 0 : station ? (coarse ? 15 : 11) : coarse ? 28 : 16;
    const near = [...trains.values()].filter((t) => t.on).map((t) => ({ t, far: Math.hypot(t.x - x, t.y - y) * scale })).filter((n) => n.far <= reach).sort((a, b) => a.far - b.far);
    if (near.length) {
      e.stopPropagation();
      const at = near.findIndex((n) => chosen && chosen.trip === n.t.trip);
      choose({ trip: near[(at + 1) % near.length].t.trip }, "map");
    } else if (station) { e.stopPropagation(); choose({ loc: station.dataset.loc }, "map"); }
  }, true);

  function legend() {
    const styles = new Set(RT.maps[kind].segments.map((g) => g.style)), colour = "#6d7585";
    const track = (dash, cap) => `<svg width="26" height="8" aria-hidden="true"><path d="M3 4H23" stroke="${colour}" stroke-width="4.5" stroke-dasharray="${dash}" stroke-linecap="${cap}"/></svg>`;
    const lines = linesOf[kind];
    $("map-legend").innerHTML = `<li><svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><circle class="train-body" r="7.5" fill="${colour}"/><path class="train-arrow" d="${ARROW}" fill="#fff"/></svg>Train</li>
      <li><svg width="24" height="16" viewBox="-12 -8 24 16" aria-hidden="true"><g class="train-late"><rect x="-10.5" y="-7" width="21" height="14" rx="4"/><text y="3.8">+4</text></g></svg>Minutes late</li>
      <li><svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><circle class="delay-halo" r="6.2"/></svg>Affected station</li>
      ${styles.has("rush") ? `<li>${track("4 2.6", "butt")}Rush hours</li>` : ""}${styles.has("weekend") ? `<li>${track(".01 6.6", "round")}Weekends and holidays</li>` : ""}`;
  }

  /* ------------------------------------------------------------------ the trains */
  const ARROW = "M-1.8-4L3.6 0-1.8 4Z", trains = new Map();
  const spots = new Map(); // trip id -> {loc: index of the stop}
  const progress = (p) => {
    const stops = p.trip.stops;
    if (p.a === p.b) return stops.length - 1;
    let at = spots.get(p.trip.id);
    if (!at) spots.set(p.trip.id, (at = Object.fromEntries(stops.map((s, i) => [s.loc, i]))));
    return at[p.a] + p.frac;
  };
  let from = null, ahead = [];
  /** Takes new positions when the clock has passed the last ones. */
  function sample(sec) {
    const s = Math.floor(sec / STEP) * STEP;
    if (s === from) return false;
    const here = s === from + STEP && from !== null ? ahead : RT.positions(s);
    from = s; ahead = RT.positions(s + STEP);
    const next = new Map(ahead.map((p) => [p.trip.id, p])), seen = new Set();
    for (const p of here) {
      seen.add(p.trip.id);
      let t = trains.get(p.trip.id);
      if (!t) trains.set(p.trip.id, (t = makeTrain(p.trip)));
      t.p0 = progress(p); t.p1 = next.has(p.trip.id) ? Math.max(t.p0, progress(next.get(p.trip.id))) : t.p0;
      setLate(t, p.delay);
    }
    for (const [id, t] of trains) if (!seen.has(id)) { trains.delete(id); t.g.classList.add("is-gone"); calm.matches ? t.g.remove() : setTimeout(() => t.g.remove(), 450); }
    return true;
  }
  function makeTrain(trip) {
    const line = RT.lines[trip.line], turn = svg("g", {}, svg("circle", { class: "train-body", r: 7.5, fill: line.color }), svg("path", { class: "train-arrow", d: ARROW, fill: line.text }));
    const late = svg("g", { class: "train-late", display: "none" }, svg("rect", { x: -10.5, y: -7, width: 21, height: 14, rx: 4 }), svg("text", { y: 3.8 }));
    const title = svg("title"), g = svg("g", { class: "train", "data-train": trip.no, "data-line": trip.line, display: "none" }, title, svg("circle", { class: "train-hit", r: 13 }), svg("circle", { class: "train-ring", r: 14 }), turn, late);
    over.append(g);
    return { trip, g, turn, late, title, minutes: -1, angle: null, p: null, on: false, x: 0, y: 0 };
  }
  function setLate(t, delay) {
    const m = delay >= LATE ? Math.floor(delay / 60) : 0;
    if (m === t.minutes) return;
    t.minutes = m;
    if (m) { t.late.removeAttribute("display"); t.late.lastChild.textContent = `+${m}`; } else t.late.setAttribute("display", "none");
    t.title.textContent = `${t.trip.line} train ${t.trip.no} to ${name(t.trip.dest)}: ${RT.delayText(delay).toLowerCase()}`;
  }
  let last = 0;
  /** Puts every train in its place; snap leaves out the turning. */
  function place(snap) {
    if (!map) return;
    const sec = RT.clock().sec, time = performance.now(), turned = 1 - Math.exp(-Math.min(200, time - last) / 170), codes = shownLines();
    last = time; sample(sec);
    const f = Math.min(1, Math.max(0, (sec - from) / STEP));
    for (const t of trains.values()) {
      const p = t.p0 + (t.p1 - t.p0) * f;
      if (p === t.p && t.settled) continue;
      const stops = t.trip.stops, i = Math.min(stops.length - 2, Math.floor(p));
      let at = codes.includes(t.trip.line) ? map.train(t.trip.line, stops[i].loc, stops[i + 1].loc, p - i) : null;
      if (!at && codes.includes(t.trip.line)) for (const other of Object.keys(RT.lines)) { at = map.train(other, stops[i].loc, stops[i + 1].loc, p - i); if (at) break; }
      t.p = p;
      if (!at !== !t.on) { t.on = !!at; at ? t.g.removeAttribute("display") : t.g.setAttribute("display", "none"); }
      if (!at) { t.settled = true; continue; }
      const off = t.angle === null ? 0 : ((((at.angle - t.angle) % 360) + 540) % 360) - 180;
      t.settled = snap || t.angle === null || Math.abs(off) < 0.5;
      const angle = t.settled ? at.angle : t.angle + off * turned, a = (angle * Math.PI) / 180, side = 4.9 * unit;
      // Keep to the right of the line, so that trains in opposite directions pass each other
      t.x = at.x - Math.sin(a) * side; t.y = at.y + Math.cos(a) * side;
      const move = `translate(${t.x.toFixed(2)} ${t.y.toFixed(2)}) scale(${unit.toFixed(3)})`;
      if (move !== t.move) t.g.setAttribute("transform", (t.move = move));
      if (angle !== t.angle) { t.angle = angle; t.turn.setAttribute("transform", `rotate(${angle.toFixed(1)})`); t.late.setAttribute("transform", `translate(${(-Math.sin(a) * 19).toFixed(1)} ${(Math.cos(a) * 14.5).toFixed(1)})`); }
    }
  }

  // Frames only run while the map is in sight and the tab is open
  let job = 0, inSight = true, slow = 0;
  const frame = (t) => { job = requestAnimationFrame(frame); if (t - last >= FRAME - 4) place(false); };
  function run() {
    const on = inSight && !document.hidden;
    cancelAnimationFrame(job); clearInterval(slow); job = slow = 0;
    if (!on) return;
    place(true);
    if (calm.matches) slow = setInterval(() => place(true), 3000); else job = requestAnimationFrame(frame);
  }
  document.addEventListener("visibilitychange", run); calm.addEventListener("change", run);
  new IntersectionObserver((e) => { const v = e[e.length - 1].isIntersecting; if (v !== inSight) { inSight = v; run(); } }).observe(view);

  /** Brings the chosen train into the window, unless the visitor moved the map since. */
  function follow() {
    const t = chosen && chosen.trip && trains.get(chosen.trip.id);
    if (!t || !t.on || moved || cam.w >= fitW * 0.99) return;
    const h = (cam.w * box.h) / box.w, fx = (t.x - cam.x) / cam.w, fy = (t.y - cam.y) / h;
    if (fx < 0.12 || fx > 0.88 || fy < 0.12 || fy > 0.88) centre(t.x, t.y);
  }

  /* ------------------------------------------------------------------ choosing */
  let opener = null;
  /** what: {trip}, {loc} or null. how: "map" (pointer), "key" or "panel". */
  function choose(what, how) {
    if (what && how !== "panel") opener = document.activeElement;
    chosen = what; moved = false;
    if (what && what.trip) { const before = `${kind} ${line}`; fit(what.trip.line); if (before !== `${kind} ${line}`) { controls(); drawMap(); } }
    writeAddress(); buildPanel(); mark(); update();
    if (!what) { if (opener && opener.isConnected) opener.focus({ preventScroll: true }); opener = null; return; }
    say(what.trip ? `${what.trip.line} train ${what.trip.no} to ${name(what.trip.dest)}` : `Departures from ${name(what.loc)}`);
    if (how !== "map") panel.querySelector("h2").focus({ preventScroll: true });
    // Beside the map the panel is always in sight; below it, only its top has to be
    const r = panel.getBoundingClientRect();
    if (how === "key" || how === "panel" ? r.top < 0 || r.top > innerHeight - 160 : r.top > innerHeight - 120) (how === "map" ? panel : stage).scrollIntoView({ block: how === "map" ? "center" : "start", behavior: calm.matches ? "auto" : "smooth" });
    follow();
  }
  function mark() {
    for (const t of trains.values()) { const on = !!chosen && chosen.trip === t.trip; if (on !== t.g.classList.contains("is-chosen")) { t.g.classList.toggle("is-chosen", on); if (on) over.append(t.g); } }
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && chosen && !document.fullscreenElement) choose(null); });

  /* ------------------------------------------------------------------ tabs and lines */
  function controls() {
    const names = { system: "All lines", metro: "Metro", tram: "Tram", rail: "Regional rail" };
    sync($("live-maps"), kinds, (k) => k, (k) => el("button", { type: "button", html: `${RT.modes[k] ? RT.modeIcon(k, 16) : ""}${names[k] || esc(RT.modes[k] || k)}`, onclick: () => { kind = k; if (line && !linesOf[k].includes(line)) line = null; if (chosen && chosen.trip && !linesOf[k].includes(chosen.trip.line)) { chosen = null; buildPanel(); } changed(); } }), (b, k) => b.setAttribute("aria-pressed", String(k === kind)));
    $("live-maps").hidden = kinds.length < 2;
    sync($("live-lines"), ["", ...linesOf[kind]], (l) => l, (l) => el("button", { type: "button", onclick: () => { line = l && l !== line ? l : null; if (chosen && chosen.trip && line && chosen.trip.line !== line) { chosen = null; buildPanel(); } changed(); }, html: `${l ? RT.badge(l) : "All"}<span class="n"></span>` }), (b, l) => b.setAttribute("aria-pressed", String((line || "") === l)));
  }
  function changed() { writeAddress(); controls(); drawMap(); place(true); update(); }

  /* ------------------------------------------------------------------ counts and messages */
  /** The next trip to start on any of these lines: {trip, at, first} - first when it is the first of the day. */
  function nextStart(lines) {
    const sec = RT.clock().sec; let best = null, first = Infinity;
    for (const t of RT.liveTrips || RT.trips) if (lines.includes(t.line)) { const at = t.start >= sec ? t.start : t.start + DAY; first = Math.min(first, t.start); if (!best || at < best.at) best = { trip: t, at }; }
    return best && { ...best, first: best.at % DAY === first % DAY };
  }
  const whereTo = (p) => (p.stopped && p.next.loc === p.a ? `At ${name(p.a)}` : name(p.next.loc));
  function update() {
    const c = RT.clock(), codes = shownLines();
    now = RT.positions(c.sec);
    const mine = now.filter((p) => codes.includes(p.line)), counts = {};
    for (const p of now) counts[p.line] = (counts[p.line] || 0) + 1;
    for (const b of $("live-lines").children) {
      const l = b._key, n = l ? counts[l] || 0 : linesOf[kind].reduce((s, x) => s + (counts[x] || 0), 0);
      setText(b.querySelector(".n"), String(n));
      const label = `${l ? RT.lines[l].title : "All lines"}: ${n} ${noun(l ? [l] : linesOf[kind], n)}`; if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label);
    }
    setText($("live-count"), `${mine.length} ${noun(codes, mine.length)} running${line ? ` on ${line}` : ""} at`);

    const msg = $("map-message"), n = mine.length ? null : nextStart(codes);
    msg.hidden = !n;
    if (n) setText(msg, `No ${noun(codes, 2)} ${line ? `on ${line} ` : ""}are running now. The ${n.first ? "first" : "next"} ${noun(codes, 1)} leaves ${name(n.trip.origin)} at ${RT.hm(n.at)}.`);
    updatePanel(); mark(); follow(); drawHalos();
  }

  /** Stations named by a delay or a line disruption that is going on now, on the lines in view. */
  function affectedStations() {
    const codes = new Set(shownLines()), out = new Set();
    const take = (item) => {
      if (!(item.lines || []).some((l) => codes.has(l))) return;
      if (!item.simulated && item.severity !== "major" && item.severity !== "minor") return;
      for (const loc of item.stations || []) out.add(loc);
    };
    for (const item of RT.alerts()) take(item);
    for (const item of RT.works().current) if (item.type === "closure" || item.type === "reduced") take(item);
    return out;
  }
  /** An orange circle around each affected station node. */
  function drawHalos() {
    if (!map) return;
    const want = affectedStations();
    for (const g of map.svg.querySelectorAll(".map-station")) {
      const loc = g.dataset.loc, on = want.has(loc), halo = g.querySelector(".delay-halo");
      const label = `${name(loc)}${on ? ", affected" : ""}`;
      if (g.getAttribute("aria-label") !== label) g.setAttribute("aria-label", label);
      if (!on) { halo?.remove(); continue; }
      const bar = g.querySelector(".stop-bar"), dot = g.querySelector(".stop-dot");
      const x = bar ? (+bar.getAttribute("x1") + +bar.getAttribute("x2")) / 2 : +dot.getAttribute("cx");
      const y = bar ? (+bar.getAttribute("y1") + +bar.getAttribute("y2")) / 2 : +dot.getAttribute("cy");
      const r = bar ? Math.hypot(+bar.getAttribute("x2") - +bar.getAttribute("x1"), +bar.getAttribute("y2") - +bar.getAttribute("y1")) / 2 + 6.5 : 8.5;
      const circle = halo || svg("circle", { class: "delay-halo" });
      circle.setAttribute("cx", x); circle.setAttribute("cy", y); circle.setAttribute("r", r.toFixed(2));
      if (!halo) g.insertBefore(circle, g.firstChild);
    }
  }

  /* ------------------------------------------------------------------ panel */
  let refs = {};
  const cross = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
  const head = (badge, title) => el("div.panel-head", {}, badge, el("h2", { tabindex: "-1" }, title), el("button.panel-close", { type: "button", "aria-label": "Close", title: "Close", html: cross, onclick: () => choose(null) }));
  const badgeNode = (l) => el("span", { html: RT.badge(l) });
  function buildPanel() {
    panel.scrollTop = 0; panel.classList.toggle("is-trip", !!chosen && !!chosen.trip);
    if (!chosen) {
      refs = { sum: el("p"), title: el("h2", { tabindex: "-1" }), list: el("ul.panel-list"), firstTitle: el("h3"), first: el("ul.panel-list") };
      panel.replaceChildren(refs.title, refs.sum, refs.list, refs.firstTitle, refs.first, el("p.panel-links", {}, el("a", { href: "alerts.html" }, "Service status")), el("p.muted.small", {}, "Choose a train or a station on the map for its times."));
    } else if (chosen.trip) {
      const t = chosen.trip, run = RT.run(t), calls = t.stops.filter((s, i) => run[i].calls);
      refs = { calls, pill: el("span.pill"), state: el("p"), end: el("div.note", { hidden: true }), all: false, more: el("button.btn.small.stop-more", { type: "button", hidden: true, "aria-expanded": "false", onclick: () => { refs.all = !refs.all; refs.more.setAttribute("aria-expanded", String(refs.all)); updatePanel(); } }), here: el("span.here-mark", { html: `<svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><circle class="train-body" cx="8" cy="8" r="7.5" fill="${RT.lines[t.line].color}"/><path class="train-arrow" d="M4 6.2h8L8 11.6z" fill="${RT.lines[t.line].text}"/></svg>` }) };
      refs.rows = calls.map((s, i) => el("tr", {}, el("td.stop", { html: RT.stationLink(s.loc) }), el("td.t.num", {}, RT.hm(i === calls.length - 1 ? s.arr : s.dep)), el("td.t.num")));
      panel.replaceChildren(head(badgeNode(t.line), `To ${name(t.dest)}`), el("p.row", {}, el("span", {}, `${Noun([t.line], 1)} ${t.no}`), refs.pill), refs.state, refs.end, refs.more,
        el("div.stop-scroll", {}, el("table.stop-table", { style: `--line:${RT.lines[t.line].color}` }, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Stop"), el("th.t", { scope: "col" }, "Planned"), el("th.t", { scope: "col" }, "Expected"))), el("tbody", {}, refs.rows))),
        el("p.panel-links", {}, el("a", { href: `lines.html?line=${t.line}` }, `About line ${t.line}`), el("a", { href: `timetables.html?line=${t.line}` }, "Timetable")));
    } else {
      const s = RT.stations[chosen.loc];
      refs = { list: el("ul.panel-list"), none: el("p.muted", { hidden: true }) };
      panel.replaceChildren(head(null, s.name), el("p.badges", { html: s.lines.map((l) => RT.badge(l, { link: true })).join("") }), el("h3", {}, "Next departures"), refs.none, refs.list, el("p.panel-links", {}, el("a", { href: `stations.html?s=${s.code}` }, "Station page"), el("a", { href: `plan.html?from=${s.code}` }, "Plan a trip from here")));
    }
    updatePanel();
  }
  const updatePanel = () => (!chosen ? overview() : chosen.trip ? tripPanel(chosen.trip) : stationPanel(chosen.loc));

  function overview() {
    const codes = shownLines(), mine = now.filter((p) => codes.includes(p.line)), late = mine.filter((p) => p.delay >= LATE).length;
    const bad = RT.alerts().filter((a) => a.type === "delay" && a.lines.some((l) => codes.includes(l)));
    setText(refs.title, bad.length ? "Delays now" : mine.length ? "No delays reported" : (nextStart(codes) || {}).first ? "No service now" : `No ${noun(codes, 2)} at the moment`);
    setText(refs.sum, !mine.length ? "" : late ? `${late} of ${mine.length} ${noun(codes, mine.length)} ${late === 1 ? "is" : "are"} a minute or more late.` : `All ${noun(codes, 2)} run on time.`);
    refs.sum.hidden = !mine.length;
    sync(refs.list, bad, (a) => a.id || a.title, () => el("li.delay-item", {}, el("span.badges"), el("p", {}, el("a", { href: "alerts.html" })), el("span"), el("p.small.muted")), (li, a) => {
      setHtml(li.children[0], a.lines.map((l) => RT.badge(l)).join("")); setText(li.querySelector("a"), a.title); setText(li.children[3], a.summary || "");
    });
    refs.list.hidden = !bad.length;
    // Lines without a train now: when the first or next one leaves
    const still = codes.filter((l) => !now.some((p) => p.line === l)).map((l) => ({ l, ...nextStart([l]) })).filter((x) => x.trip).sort((a, b) => a.at - b.at);
    refs.firstTitle.hidden = refs.first.hidden = !still.length;
    setText(refs.firstTitle, !mine.length ? (still.every((x) => x.first) ? "First departures" : "Next departures") : "Lines without a train now");
    sync(refs.first, still, (x) => x.l, (x) => el("li.first-item", {}, badgeNode(x.l), el("span"), el("strong.num")), (li, x) => { setText(li.children[1], `${x.first ? "First" : "Next"} from ${name(x.trip.origin)}`); setText(li.children[2], RT.hm(x.at)); });
  }

  /** When a train that has been at a stop left it: the delay it had then. */
  const leftAt = (trip, i) => { const stops = RT.run(trip), calls = trip.stops.filter((s) => s.calls), stop = stops[trip.stops.indexOf(calls[i])]; return i === calls.length - 1 ? stop.arr : stop.dep; };
  function tripPanel(trip) {
    const c = RT.clock(), pos = now.find((p) => p.trip === trip), calls = refs.calls, end = calls.length - 1, sec = c.sec;
    const run = RT.run(trip), delay = pos ? pos.delay : RT.delay(trip, sec), before = !pos && sec < run[0].dep, over = !pos && !before;
    const planned = (i) => (i === end ? calls[i].arr : calls[i].dep);
    const stopAt = (i) => trip.stops.indexOf(calls[i]);
    const due = (i) => { const stop = run[stopAt(i)]; return i === end ? stop.arr : stop.dep; };
    const pending = (i) => RT.pending(trip, stopAt(i), sec);
    const next = pos ? calls.indexOf(pos.next) : before ? 0 : end + 1, stands = pos && pos.stopped && calls[next] && calls[next].loc === pos.a;
    const ended = over || (stands && next === end);
    // Of the stops behind the train only the last one shows, until asked for the others
    const cut = Math.max(0, Math.min(next, end + 1) - 1);
    refs.more.hidden = cut < 2; setText(refs.more, refs.all ? "Hide earlier stops" : `Show ${cut} earlier stops`);
    refs.rows.forEach((tr, i) => { const hide = i < cut && cut > 1 && !refs.all; if (tr.hidden !== hide) tr.hidden = hide; });
    const pillText = over ? "Trip ended" : RT.delayText(delay), pillClass = `pill ${over ? "" : delay >= 420 ? "major" : delay >= LATE ? "minor" : "good"}`.trim();
    setText(refs.pill, pillText); if (refs.pill.className !== pillClass) refs.pill.className = pillClass;

    let text;
    if (before) text = pending(0) ? `Leaves ${name(trip.origin)}. Departure time not known yet.` : `Leaves ${name(trip.origin)} at ${RT.hm(due(0))}, ${inTime(due(0) - sec, "leaving now")}.`;
    else if (over) text = `Arrived at ${name(trip.dest)} at ${RT.hm(leftAt(trip, end))}.`;
    else if (stands) text = next === end ? `Has arrived at ${name(trip.dest)}.` : pending(next) ? `At ${name(pos.a)}. Departure time not known yet.` : `At ${name(pos.a)}. Leaves at ${RT.hm(due(next))}.`;
    else text = pending(next) ? `Next stop ${name(pos.next.loc)}. Arrival time not known yet.` : `Next stop ${name(pos.next.loc)} at ${RT.hm(due(next))}, ${inTime(pos.eta - sec, "arriving now")}.`;
    setText(refs.state, text);

    refs.rows.forEach((tr, i) => {
      const past = i < next, here = !!stands && i === next, cls = past ? "is-past" : here ? "is-here" : "", open = !past && pending(i), when = past ? leftAt(trip, i) : due(i), td = tr.children[2];
      if (tr.className !== cls) tr.className = cls;
      here ? tr.setAttribute("aria-current", "step") : tr.removeAttribute("aria-current");
      setText(td, open ? "-" : RT.hm(when)); td.classList.toggle("late", !open && when - planned(i) >= LATE);
    });
    // The mark stands at a stop, or as far between two stops as the train is
    const on = stands ? next : pos ? next - 1 : -1;
    if (on < 0) refs.here.remove();
    else {
      const cell = refs.rows[on].children[0]; if (refs.here.parentNode !== cell) cell.append(refs.here);
      const a = run[trip.stops.indexOf(calls[on])], b = calls[on + 1] && run[trip.stops.indexOf(calls[on + 1])], f = stands || !b ? 0 : Math.min(0.95, Math.max(0.05, (sec - a.dep) / Math.max(1, b.arr - a.dep)));
      refs.here.style.setProperty("--p", f.toFixed(2));
    }

    if (ended && refs.ended !== true) {
      const later = byNo[trip.no].find((t) => t.start >= trip.end), kids = [el("strong", {}, "This trip has ended.")];
      if (later) kids.push(` ${Noun([trip.line], 1)} ${trip.no} leaves ${name(later.origin)} again at ${RT.hm(later.start)}, to ${name(later.dest)}${later.line !== trip.line ? ` on ${later.line}` : ""}. `, el("p", { style: "margin:8px 0 0" }, el("button.btn.small", { type: "button", onclick: () => choose({ trip: later }, "panel") }, "Show the next trip")));
      else kids.push(` It was the last trip of ${noun([trip.line], 1)} ${trip.no} today.`);
      refs.end.replaceChildren(...kids); if (refs.ended === false) say(refs.end.firstChild.textContent + (kids[1].trim ? ` ${kids[1].trim()}` : ""));
    }
    refs.ended = ended; refs.end.hidden = !ended;
  }

  /** True while a delay or line disruption now names this station. */
  function stationAffected(loc) {
    const named = (item) => (item.stations || []).includes(loc) && (item.simulated || item.severity === "major" || item.severity === "minor");
    return RT.alerts().some(named) || RT.works().current.some((item) => (item.type === "closure" || item.type === "reduced") && named(item));
  }
  function stationPanel(loc) {
    const c = RT.clock(), plain = stationAffected(loc), deps = RT.departures(loc, { limit: 9, horizon: 3 * 3600, live: true }).sort((a, b) => (plain ? a.sched - b.sched : a.expected - b.expected));
    refs.none.hidden = deps.length > 0;
    if (!deps.length) { const later = RT.departures(loc, { limit: 1, horizon: DAY, live: true })[0]; setText(refs.none, later ? `Nothing leaves here in the next 3 hours. The first departure is ${!plain && later.pending ? "to" : `at ${RT.hm(plain ? later.sched : later.expected)}, to`} ${name(later.dest)}.` : "No departures from here in this timetable."); }
    sync(refs.list, deps, (d) => `${d.trip.id} ${d.sched}`, (d) => {
      const today = d.sched === d.trip.stops[d.k].dep, kids = [badgeNode(d.line), el("span.dep-to", {}, name(d.dest)), el("span.dep-in"), el("span.dep-sub"), el("span.dep-at")];
      return el("li", {}, today ? el("button.dep", { type: "button", onclick: () => choose({ trip: d.trip }, "panel") }, kids) : el("div.dep", {}, kids));
    }, (li, d) => {
      const [, , left, sub, at] = li.firstChild.children, when = plain ? d.sched : d.expected, wait = when - c.sec;
      setText(left, !plain && d.pending ? "-" : wait < 30 ? "Now" : RT.duration(Math.max(60, wait))); setText(at, !plain && d.pending ? "-" : RT.hm(when));
      setText(sub, plain ? (d.track ? `Platform ${d.track}` : "") : `${d.pending ? (d.delay >= LATE ? `${RT.delayText(d.delay)}, planned ${RT.hm(d.sched)}` : `Delayed, planned ${RT.hm(d.sched)}`) : d.delay >= LATE ? `${RT.delayText(d.delay)}, planned ${RT.hm(d.sched)}` : "On time"}${d.track ? `, platform ${d.track}` : ""}`);
      at.classList.toggle("late", !plain && !d.pending && d.delay >= LATE);
    });
  }

  /* ------------------------------------------------------------------ start */
  now = RT.positions();
  readAddress(); controls();
  { const r = view.getBoundingClientRect(); if (r.width) box = { w: r.width, h: r.height }; }
  drawMap(); buildPanel(); writeAddress();
  new ResizeObserver(measure).observe(view);
  run(); RT.every(STEP * 1000, update);
  RT.every(1000, () => { const n = RT.now(); $("live-time").textContent = n.toLocaleTimeString("en-GB"); });
})();
