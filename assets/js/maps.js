/* Rijndam Transit: the maps page. The map is zoomed and moved by changing the viewBox, so it stays sharp. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), el = RT.el, svg = RT.svg, esc = RT.esc;
  const TABS = { system: "System", metro: "Metro", tram: "Tram", rail: "Regional Rail" }, MODES = ["metro", "tram", "rail", "shuttle"];
  const RUSH = "Rush hours only", WEEKEND = "Weekends and holidays only", ACCESS = "Wheelchair accessible", INTERCHANGE = "Interchange";
  const CHAIR = "M19 13v-2c-1.54.02-3.09-.75-4.07-1.83l-1.29-1.43c-.17-.19-.38-.34-.61-.45H13c-.35-.2-.75-.3-1.19-.26C10.76 7.11 10 8.04 10 9.09V15c0 1.1.9 2 2 2h5v5h2v-5.5c0-1.1-.9-2-2-2h-3v-3.45c1.29 1.07 3.25 1.94 5 1.95zm-6.17 5c-.41 1.16-1.52 2-2.83 2-1.66 0-3-1.34-3-3 0-1.31.84-2.41 2-2.83V12.1c-2.28.46-4 2.48-4 4.9 0 2.76 2.24 5 5 5 2.42 0 4.44-1.72 4.9-4h-2.07z";
  const kinds = Object.keys(TABS).filter((k) => RT.maps[k]), linesOf = {};
  for (const k of kinds) { const on = new Set(RT.maps[k].segments.map((g) => g.line)); linesOf[k] = Object.keys(RT.lines).filter((l) => on.has(l)); }
  const homeOf = (line) => kinds.find((k) => linesOf[k].includes(line));
  const view = $("maps-view"), panel = $("maps-station"), calm = matchMedia("(prefers-reduced-motion: reduce)");
  let kind = kinds[0], line = null, chosen = null, map = null;

  /* ------------------------------------------------------------------ address bar */
  function readAddress() {
    const q = new URLSearchParams(location.search), k = (q.get("map") || "").trim().toLowerCase(), l = (q.get("line") || "").trim().toUpperCase(), wrong = [];
    kind = kinds[0]; line = null;
    if (kinds.includes(k)) kind = k; else if (k) wrong.push(`There is no map called "${k}". This is the ${TABS[kind].toLowerCase()} map.`);
    if (l && homeOf(l)) { line = l; if (!linesOf[kind].includes(l)) kind = homeOf(l); } else if (l) wrong.push(`There is no line ${l}, so all lines are shown.`);
    $("maps-note").textContent = wrong.join(" "); $("maps-note").hidden = !wrong.length;
  }
  function writeAddress(add) {
    const u = new URL(location.href);
    u.searchParams.set("map", kind); line ? u.searchParams.set("line", line) : u.searchParams.delete("line");
    try { history[add ? "pushState" : "replaceState"](null, "", u); } catch { /* not allowed from disk in some browsers */ }
  }

  /* ------------------------------------------------------------------ zoom and pan. cam: the part of the map in the window */
  let cam = { x: 0, y: 0, w: 1 }, box = { w: 1, h: 1 }, whole = { x: 0, y: 0, w: 1, h: 1 }, fitW = 1, minW = 1, job = 0;
  const high = (w = cam.w) => (w * box.h) / box.w, font = () => RT.maps[kind].font || 7.5;
  function setCam(to) {
    const w = Math.min(fitW, Math.max(minW, to.w)), h = high(w);
    const hold = (at, size, from, full) => (size >= full ? from + (full - size) / 2 : Math.min(from + full - size, Math.max(from, at)));
    cam = { x: hold(to.x, w, whole.x, whole.w), y: hold(to.y, h, whole.y, whole.h), w };
    map.svg.setAttribute("viewBox", [cam.x, cam.y, w, h].map((v) => v.toFixed(2)).join(" "));
    $("zoom-out").disabled = $("zoom-all").disabled = w > fitW * 0.995; $("zoom-in").disabled = w < minW * 1.005;
  }
  function stop() { cancelAnimationFrame(job); job = 0; }
  function glide(to) {
    stop();
    if (calm.matches) return setCam(to);
    const from = { ...cam }, start = performance.now();
    const go = (t) => { const f = Math.min(1, Math.max(0, (t - start) / 240)), e = 1 - (1 - f) ** 3, m = (k) => from[k] + (to[k] - from[k]) * e; setCam({ x: m("x"), y: m("y"), w: m("w") }); job = f < 1 ? requestAnimationFrame(go) : 0; };
    job = requestAnimationFrame(go);
  }
  const around = (x, y, w) => ({ x: x - w / 2, y: y - high(w) / 2, w });
  const wholeMap = () => around(whole.x + whole.w / 2, whole.y + whole.h / 2, fitW);
  /** Zoom by a factor; the point px, py of the window stays where it is. */
  function zoomed(factor, px = box.w / 2, py = box.h / 2, from = cam) {
    const w = Math.min(fitW, Math.max(minW, from.w / factor)), k = (from.w - w) / box.w;
    return { x: from.x + px * k, y: from.y + py * k, w };
  }
  /** The whole map if its names can be read, else the part around Centraal Station. */
  function startView() {
    const w = (box.w * font()) / (box.w < 700 ? 12 : 11), c = RT.maps[kind].stops.find((q) => q.loc === "RCS") || { x: whole.x + whole.w / 2, y: whole.y + whole.h / 2 };
    return w < fitW ? around(c.x, c.y - high(w) * 0.12, w) : wholeMap();
  }
  function measure() {
    const r = view.getBoundingClientRect(), v = RT.maps[kind].view || [0, 0, RT.maps[kind].w, RT.maps[kind].h];
    if (!r.width || !r.height) return false;
    box = { w: r.width, h: r.height }; whole = { x: v[0], y: v[1], w: v[2], h: v[3] };
    fitW = Math.max(whole.w, (whole.h * box.w) / box.h); minW = Math.min(fitW, box.w / 5);
    return true;
  }
  /** When only a part is in the window, go to the chosen line. */
  function showLine() {
    if (!line || cam.w > fitW * 0.995) return;
    const pts = RT.maps[kind].segments.filter((g) => g.line === line).flatMap((g) => g.pts), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    glide(around((x0 + x1) / 2, (y0 + y1) / 2, Math.min(fitW, Math.max(startView().w, x1 - x0 + 110, ((y1 - y0 + 60) * box.w) / box.h))));
  }

  $("zoom-in").onclick = () => glide(zoomed(1.6)); $("zoom-out").onclick = () => glide(zoomed(1 / 1.6)); $("zoom-all").onclick = () => glide(wholeMap());
  let hint = 0;
  view.addEventListener("wheel", (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl && !view.contains(document.activeElement)) {
      $("maps-hint").classList.add("is-on"); clearTimeout(hint); hint = setTimeout(() => $("maps-hint").classList.remove("is-on"), 1100);
      return;
    }
    if (!ctrl && e.deltaY > 0 && cam.w > fitW * 0.995) return; // nothing left to zoom out: the page scrolls
    e.preventDefault(); stop();
    const r = view.getBoundingClientRect();
    setCam(zoomed(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0018)), e.clientX - r.left, e.clientY - r.top));
  }, { passive: false });
  view.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const by = cam.w / 7, go = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    if (go) { if (cam.w > fitW * 0.995) return; glide({ x: cam.x + go[0], y: cam.y + go[1], w: cam.w }); }
    else if (e.key === "+" || e.key === "=") $("zoom-in").click(); else if (e.key === "-") $("zoom-out").click(); else if (e.key === "0") $("zoom-all").click();
    else return;
    e.preventDefault();
  });
  // A station reached with the Tab key comes into the window
  view.addEventListener("focusin", (e) => {
    const g = e.target.closest(".map-station"); if (!g || !g.matches(":focus-visible")) return;
    view.scrollLeft = view.scrollTop = 0;
    const p = spot(g.dataset.loc), h = high();
    if (p.x < cam.x + 20 || p.x > cam.x + cam.w - 20 || p.y < cam.y + 15 || p.y > cam.y + h - 15) glide(around(p.x, p.y, cam.w));
  });

  const fingers = new Map();
  let drag = null, dragged = false;
  const middle = () => { const r = view.getBoundingClientRect(), p = [...fingers.values()], q = p[1] || p[0]; return { x: (p[0][0] + q[0]) / 2 - r.left, y: (p[0][1] + q[1]) / 2 - r.top, far: Math.hypot(p[0][0] - q[0], p[0][1] - q[1]) }; };
  const grab = () => { drag = fingers.size ? { ...middle(), cam: { ...cam } } : null; };
  view.addEventListener("pointerdown", (e) => { if (e.button || fingers.size > 1) return; if (!fingers.size) dragged = false; stop(); fingers.set(e.pointerId, [e.clientX, e.clientY]); grab(); });
  view.addEventListener("pointermove", (e) => {
    if (!fingers.has(e.pointerId) || !drag) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const m = middle();
    if (!dragged) {
      if (fingers.size < 2 && Math.hypot(m.x - drag.x, m.y - drag.y) < (e.pointerType === "mouse" ? 4 : 9)) return;
      dragged = true; view.classList.add("is-dragging");
      for (const id of fingers.keys()) try { view.setPointerCapture(id); } catch { /* already up */ }
    }
    const to = zoomed(drag.far && m.far ? m.far / drag.far : 1, drag.x, drag.y, drag.cam), k = to.w / box.w;
    setCam({ x: to.x - (m.x - drag.x) * k, y: to.y - (m.y - drag.y) * k, w: to.w });
  });
  const lift = (e) => { if (fingers.delete(e.pointerId)) { grab(); if (!fingers.size) view.classList.remove("is-dragging"); } };
  view.addEventListener("pointerup", lift); view.addEventListener("pointercancel", lift);
  view.addEventListener("click", (e) => {
    if (dragged) { dragged = false; e.stopPropagation(); }
    else if (!e.target.closest(".map-station")) close();
  }, true);

  /* ------------------------------------------------------------------ station panel */
  const spot = (loc) => { const q = RT.maps[kind].stops.filter((s) => s.loc === loc), mid = (k) => (Math.min(...q.map((s) => s[k])) + Math.max(...q.map((s) => s[k]))) / 2; return { x: mid("x"), y: mid("y") }; };
  function ring() {
    map.layer.replaceChildren();
    if (!chosen) return;
    const g = view.querySelector(`.map-station[data-loc="${chosen}"]`), mark = g.querySelector(".stop-bar-edge, .stop-dot"), b = mark.getBBox(), pad = mark.tagName === "line" ? 6.4 : 3.2;
    if (mark.tagName === "line") { // around the bar, whatever its angle
      const v = (k) => +mark.getAttribute(k), [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map(v), long = Math.hypot(x2 - x1, y2 - y1), turn = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      map.layer.append(svg("rect", { x: -long / 2 - pad, y: -pad, width: long + 2 * pad, height: 2 * pad, rx: pad, transform: `translate(${(x1 + x2) / 2} ${(y1 + y2) / 2}) rotate(${turn})`, class: "maps-ring" }));
    } else map.layer.append(svg("circle", { cx: b.x + b.width / 2, cy: b.y + b.height / 2, r: b.width / 2 + pad, class: "maps-ring" }));
  }
  function choose(loc) {
    const s = RT.stations[loc], byKey = !!view.querySelector(".map-station:focus-visible");
    chosen = loc;
    const other = s.railName && s.railName !== s.name && (kind === "system" || kind === "rail") ? `<p class="small muted">Regional Rail: ${esc(s.railName)}</p>` : "";
    panel.innerHTML = `<h2 id="maps-station-name" tabindex="-1">${esc(s.name)}</h2>${other}<div class="badges">${s.lines.map((l) => RT.badge(l, { link: true })).join("")}</div>
      <div class="maps-links"><a class="btn small primary" href="plan.html?from=${loc}">Plan from here</a><a class="btn small" href="stations.html?s=${loc}">Station Info</a></div>
      <button class="maps-close" type="button" aria-label="Close"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg></button>`;
    panel.hidden = false;
    panel.querySelector(".maps-close").onclick = () => close(true);
    ring();
    if (byKey) $("maps-station-name").focus({ preventScroll: true });
    // Not under the panel
    const r = view.getBoundingClientRect(), p = panel.getBoundingClientRect(), k = box.w / cam.w, at = spot(loc), x = r.left + (at.x - cam.x) * k, y = r.top + (at.y - cam.y) * k;
    if (x > p.left - 30 && x < p.right + 30 && y > p.top - 24) {
      const up = (y - p.top + 50) / k, room = whole.y + whole.h - cam.y - high();
      if (up <= room) glide({ x: cam.x, y: cam.y + up, w: cam.w }); else panel.classList.add("is-top");
    }
  }
  function close(back) {
    if (!chosen) return;
    const loc = chosen; chosen = null; panel.hidden = true; panel.classList.remove("is-top"); ring();
    if (back) view.querySelector(`.map-station[data-loc="${loc}"]`)?.focus({ preventScroll: true });
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && chosen) close(panel.contains(document.activeElement)); });

  /* ------------------------------------------------------------------ legend */
  const route = (l) => RT.lines[l].termini.map((s) => RT.stations[s].name).join(" \u2013 ");
  const dashOf = (style, w) => (style === "rush" ? `${w * 0.65} ${w * 0.425}` : style === "weekend" ? `.01 ${w * 1.5}` : "none");
  const widthOf = (l) => { const m = RT.maps[kind]; return (m.widths && m.widths[l]) || m.lane; };
  const isCased = (l) => (RT.maps[kind].cased || []).includes(l);
  function sample(l, x = 3, y = 6, x2 = 23) {
    const d = `M${x} ${y}H${x2}`, w = widthOf(l), a = { d, fill: "none", "stroke-linecap": "round" };
    return [svg("path", { ...a, stroke: RT.lines[l].color, "stroke-width": w }), ...(isCased(l) ? [svg("path", { ...a, stroke: "#fff", "stroke-width": w * 0.36 })] : [])];
  }
  /** Parts that do not always have trains: [{line, style}] */
  function parts() {
    const out = [];
    for (const style of ["rush", "weekend"]) for (const l of linesOf[kind]) if (RT.maps[kind].segments.some((g) => g.line === l && g.style === style)) out.push({ line: l, style });
    return out;
  }
  const hasBars = () => { const seen = {}; return RT.maps[kind].stops.some((q) => { const o = seen[q.loc]; seen[q.loc] = o || q; return o && Math.abs(o.x - q.x) + Math.abs(o.y - q.y) > 1; }); };
  const groups = () => MODES.map((m) => ({ mode: m, lines: linesOf[kind].filter((l) => RT.lines[l].mode === m) })).filter((g) => g.lines.length);
  const icon = (...kids) => svg("svg", { width: 26, height: 12, viewBox: "0 0 26 12", "aria-hidden": "true" }, ...kids);
  const dashed = (p) => svg("path", { d: "M3 6H23", fill: "none", stroke: RT.lines[p.line].color, "stroke-width": 5, "stroke-dasharray": dashOf(p.style, 5), "stroke-linecap": p.style === "rush" ? "butt" : "round" });
  const chair = (cx, cy, side) => svg("svg", { x: cx - side / 2, y: cy - side / 2, width: side, height: side, viewBox: "0 0 24 24", class: "map-chair", "aria-hidden": "true" }, svg("circle", { cx: 12, cy: 4, r: 2 }), svg("path", { d: CHAIR }));
  const accessNode = (cx = 13, cy = 6) => [svg("circle", { cx, cy, r: 5, class: "stop-dot" }), chair(cx, cy, 6.4)];

  function legend() {
    const box = $("maps-legend"), at = document.activeElement, focus = box.contains(at) ? at.dataset.line : null;
    const row = (l) => el("li", {}, el("button.maps-line", { type: "button", "data-line": l, "aria-pressed": String(l === line), onclick: () => pick(l === line ? null : l) }, icon(...sample(l)), el("span", { html: RT.badge(l) }), el("span", {}, route(l))),
      l === line ? el("a.maps-more", { href: `lines.html?line=${l}` }, `Stations and times of ${RT.lineName(l)}`) : null);
    const key = [
      ...parts().map((p) => el("li", {}, icon(dashed(p)), el("span", {}, p.style === "rush" ? RUSH : WEEKEND))),
      hasBars() && el("li", {}, icon(svg("path", { d: "M8 6H18", class: "stop-bar-edge" }), svg("path", { d: "M8 6H18", class: "stop-bar" })), el("span", {}, INTERCHANGE)),
      el("li", {}, icon(...accessNode()), el("span", {}, ACCESS)),
      el("li", {}, el("b", { "aria-hidden": "true" }, "Aa"), el("span", {}, "Last station of a line")),
    ];
    box.replaceChildren(
      el("button.btn.small.maps-all", { type: "button", "data-line": "all", disabled: !line, onclick: () => pick(null) }, "Show all lines"),
      ...groups().map((g) => el("section", {}, el("h2", { html: `${RT.modeIcon(g.mode, 16)}${esc(RT.modes[g.mode])}` }), el("ul", {}, ...g.lines.map(row)))));
    $("maps-key").replaceChildren(...key.filter(Boolean));
    if (focus) (box.querySelector(`[data-line="${focus}"]:not(:disabled)`) || box.querySelector(".maps-line")).focus({ preventScroll: true });
  }
  function pick(l) {
    line = l; writeAddress(); draw(); legend(); showLine();
    if (l && innerWidth <= 1000) $("maps-panel").scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" });
  }

  /* ------------------------------------------------------------------ the map on its own: for paper and as a file */
  const KEEP = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity", "paint-order", "font-size", "font-weight", "font-family", "text-anchor"];
  function sheet() {
    const hidden = el("div", { style: "position:absolute;left:-9999px;top:0;width:1200px" });
    document.body.append(hidden);
    const m = RT.maps[kind], s = RT.drawMap(hidden, kind, { icons: kind !== "system", access: true, line: line || undefined }).svg, [vx, vy, vw, vh] = m.view || [0, 0, m.w, m.h];
    const text = (x, y, size, bold, fill, words) => { const t = svg("text", { x, y }, words); t.style.cssText = `font-size:${size}px;font-weight:${bold ? 700 : 400};fill:${fill}`; return t; };
    const INK = "#10151f", GREY = "#4a5262", g = svg("g"), left = vx + 12, top = vy - 38, COL = 222;
    g.append(text(left, top + 18, 15, true, INK, `${RT.net.agency}: ${TABS[kind].toLowerCase()} map`), text(left, top + 30, 8, false, GREY, [line ? `${RT.lines[line].title} highlighted.` : "", `${RT.info.days} timetable. ${RT.info.effective}.`].join(" ").trim()));
    // Legend under the map, in as many columns as fit
    const blocks = groups().map((b) => [["head", RT.modes[b.mode]], ...b.lines.map((l) => ["line", l])]);
    blocks.push([["head", "On the map"], ...parts().map((p) => ["part", p]), ...(hasBars() ? [["mark", INTERCHANGE]] : []), ["access", ACCESS], ["bold", "Last station of a line"]]);
    const cols = Math.max(1, Math.min(blocks.length, Math.floor((vw - 12) / COL))), total = blocks.reduce((n, b) => n + b.length + 0.6, 0), base = vy + vh + 14;
    let col = 0, y = base, low = base;
    blocks.forEach((b, i) => {
      if (i && col < cols - 1 && (y - base) / 12 + b.length / 2 > total / cols) { col++; y = base; }
      const x = left + col * COL;
      for (const [what, v] of b) {
        if (what === "head") g.append(text(x, y, 8.5, true, INK, v));
        else if (what === "line") {
          const l = RT.lines[v], badge = text(x + 38, y, 7, true, l.text, RT.lineLabel(v)); badge.style.textAnchor = "middle";
          g.append(...sample(v, x + 3, y - 2.6, x + 19), svg("rect", { x: x + 25, y: y - 7.4, width: 26, height: 9.6, rx: 2, fill: l.color }), badge, text(x + 56, y, 7.5, false, INK, route(v)));
        } else if (what === "part") g.append(svg("path", { d: `M${x + 3} ${y - 2.6}H${x + 21}`, fill: "none", stroke: RT.lines[v.line].color, "stroke-width": 5, "stroke-dasharray": dashOf(v.style, 5), "stroke-linecap": v.style === "rush" ? "butt" : "round" }), text(x + 28, y, 7.5, false, INK, v.style === "rush" ? RUSH : WEEKEND));
        else if (what === "mark") { const d = { d: `M${x + 7} ${y - 2.6}H${x + 16}`, "stroke-linecap": "round" }; g.append(svg("path", { ...d, stroke: INK, "stroke-width": 7.3 }), svg("path", { ...d, stroke: "#fff", "stroke-width": 4.7 }), text(x + 28, y, 7.5, false, INK, v)); }
        else if (what === "access") g.append(...accessNode(x + 11, y - 2.6), text(x + 28, y, 7.5, false, INK, v));
        else g.append(text(x + 6, y, 7.5, true, INK, "Aa"), text(x + 28, y, 7.5, false, INK, v));
        y += 12;
      }
      low = Math.max(low, y); y += 7;
    });
    s.append(g);
    s.querySelectorAll(".stop-hit, .map-names, .map-trains").forEach((n) => n.remove());
    for (const n of s.querySelectorAll("*")) {
      const c = getComputedStyle(n), isText = n.tagName === "text";
      if (n.tagName !== "g" && n.tagName !== "tspan") for (const k of KEEP) {
        if (/^(font|text|paint)/.test(k) && !isText) continue;
        const v = c.getPropertyValue(k).replace(/"/g, "'");
        if (v && !(k === "opacity" && v === "1") && !(k === "stroke-dasharray" && v === "none")) n.setAttribute(k, v);
      }
      if (n.tagName === "g" && n.classList.contains("is-dim")) n.setAttribute("opacity", c.opacity);
      for (const k of ["class", "style", "tabindex", "role", "aria-label", "data-loc", "data-line"]) n.removeAttribute(k);
    }
    const all = [vx, top, vw, low + 4 - top];
    s.prepend(svg("title", {}, `${RT.net.agency}: ${TABS[kind].toLowerCase()} map`), svg("rect", { x: all[0], y: all[1], width: all[2], height: all[3], fill: "#fff" }));
    for (const k of ["class", "role", "aria-label"]) s.removeAttribute(k);
    s.setAttribute("viewBox", all.join(" ")); s.setAttribute("width", Math.round(all[2] * 2)); s.setAttribute("height", Math.round(all[3] * 2));
    hidden.remove();
    return s;
  }
  const fileText = () => `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(sheet())}`;
  $("maps-download").onclick = () => {
    const url = URL.createObjectURL(new Blob([fileText()], { type: "image/svg+xml" })), a = el("a", { href: url, download: `rijndam-transit-${kind}-map${line ? `-${line.toLowerCase()}` : ""}.svg` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  $("maps-print").onclick = () => window.print();
  addEventListener("beforeprint", () => $("maps-paper").replaceChildren(sheet()));
  addEventListener("afterprint", () => $("maps-paper").replaceChildren());

  /* ------------------------------------------------------------------ drawing and tabs */
  function draw() {
    map = RT.drawMap(view, kind, { icons: kind !== "system", access: true, line: line || undefined, onstation: choose });
    setCam(cam); if (chosen) ring();
  }
  function tabs() {
    for (const b of $("maps-tabs").children) { const on = b.dataset.kind === kind; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; if (on) $("maps-panel").setAttribute("aria-labelledby", b.id); }
    document.title = `${TABS[kind]} map - ${RT.net.agency}`;
  }
  /** Shows the map of `kind` from the start. */
  function open() { close(); tabs(); map = RT.drawMap(view, kind, { icons: kind !== "system", access: true, line: line || undefined, onstation: choose }); measure(); stop(); setCam(startView()); legend(); if (line) showLine(); }
  function go(k) { if (k === kind) return; kind = k; if (line && !linesOf[k].includes(line)) line = null; $("maps-note").hidden = true; writeAddress(true); open(); }
  $("maps-tabs").append(...kinds.map((k) => el("button", { type: "button", role: "tab", id: `tab-${k}`, "data-kind": k, "aria-controls": "maps-panel", onclick: () => go(k), html: `${RT.modes[k] ? RT.modeIcon(k, 16) : ""}${TABS[k]}` })));
  $("maps-tabs").addEventListener("keydown", (e) => {
    const i = kinds.indexOf(kind), to = { ArrowRight: i + 1, ArrowLeft: i - 1 + kinds.length, Home: 0, End: kinds.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); go(kinds[to % kinds.length]); $(`tab-${kind}`).focus();
  });
  addEventListener("popstate", () => { readAddress(); open(); });

  readAddress(); open();
  new ResizeObserver(() => {
    const was = { ...box }, full = cam.w > fitW * 0.995, scale = box.w / cam.w, cx = cam.x + cam.w / 2, cy = cam.y + high() / 2;
    if (!measure() || (Math.abs(was.w - box.w) < 1 && Math.abs(was.h - box.h) < 1)) return;
    stop(); setCam(full ? startView() : around(cx, cy, box.w / scale));
  }).observe(view);
})();
