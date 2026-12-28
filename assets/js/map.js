/* Rijndam Transit: draws a network map as SVG. Needs core.js.
 *
 *   const map = RT.drawMap(container, "metro", {line: "M1", onstation: (loc) => ...});
 *
 * kind:    a key of RT.maps ("metro", "tram", "rail", or "system" from data/system-map.js)
 * options: line (highlight one line and fade the others), onstation(loc), labels (default true),
 *          icons (default false): the networks to change to, as icons after the names
 * returns: {svg, train(line, a, b, frac) -> {x, y, angle} or null, layer} - put moving things in the <g> layer
 *
 * A map is {w, h, lane, segments: [{line, a, b, style: solid|rush|weekend, pts: [[x, y], ...]}],
 *           stops: [{line, loc, x, y, side, terminus}]}. side is where the name goes: r l beside, t b above/below,
 * u slanted up, br below right. Optional:
 *   view    [x, y, w, h], the part of the canvas to show (default all of it)
 *   labels  {loc: {side, dx, dy}} another side for a name, for all lines, moved by dx, dy; or {loc: {x, y, anchor, turn}} at a
 *           fixed point. wrap: n puts the first n words on a line of their own, above the rest.
 *           leader: true draws a thin line from the station mark to the name, for a name that sits away from its node.
 *   widths  {line: width} for lines that are not as wide as lane
 *   cased   [line, ...] drawn as an outline with a white core
 *   font    size of the names (default 7.5, from theme.css)
 */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); e.append(...kids); return e; };
  const DEPTH = { rail: 0, tram: 1, shuttle: 2, metro: 2 }, STYLE = { weekend: 0, rush: 1, solid: 2 };
  let count = 0;

  RT.drawMap = (box, kind, options = {}) => {
    const map = RT.maps[kind], n = ++count, cased = map.cased || [], places = map.labels || {}, size = map.font || 7.5;
    const wide = (line) => (map.widths && map.widths[line]) || map.lane;
    const svg = s("svg", { viewBox: (map.view || [0, 0, map.w, map.h]).join(" "), class: "network-map", role: "group", "aria-label": `${RT.modes[kind] || "System"} map` });
    const tracks = s("g", { class: "map-tracks", fill: "none", "stroke-width": map.lane, "stroke-linejoin": "round" }), dots = s("g", { class: "map-stops" }), names = s("g", { class: "map-names" }), layer = s("g", { class: "map-trains" });
    const dim = (line) => (options.line && line !== options.line ? " is-dim" : "");
    // Each line is a group of its own, so that a faded line is even where its parts overlap. Dashed lines go under solid ones.
    const own = {};
    for (const g of map.segments) (own[g.line] = own[g.line] || []).push(g);
    const depth = (line) => (line === options.line ? 100 : 0) + (DEPTH[RT.lines[line].mode] ?? 2) * 10 + (own[line].some((g) => g.style === "rush") ? 0 : 1);
    for (const line of Object.keys(own).sort((a, b) => depth(a) - depth(b))) {
      const w = wide(line), group = s("g", { class: `track${dim(line)}` }), path = (g, more) => s("path", { d: "M" + g.pts.map((q) => q.join(" ")).join("L"), "data-line": line, "stroke-linecap": "round", ...more });
      for (const g of own[line].sort((a, b) => STYLE[a.style] - STYLE[b.style])) {
        const dash = g.style === "rush" ? { "stroke-dasharray": `${w * 0.65} ${w * 0.425}`, "stroke-linecap": "butt" } : g.style === "weekend" ? { "stroke-dasharray": `.01 ${w * 1.5}` } : {};
        group.append(path(g, { stroke: RT.lines[line].color, "stroke-width": w, class: `track track-${g.style}`, ...dash }));
      }
      if (cased.includes(line)) for (const g of own[line]) group.append(path(g, { stroke: "#fff", "stroke-width": w * 0.36, class: "track-core" }));
      tracks.append(group);
    }
    // One mark and one name per station, over all of its lines that lie close together
    const groups = {}, marked = [];
    for (const q of map.stops) (groups[q.loc] = groups[q.loc] || []).push(q);
    for (const [loc, all] of Object.entries(groups)) {
      const station = RT.stations[loc], mine = all.filter((q) => q.line === options.line), main = mine[0] || all[0];
      const g = s("g", { class: `map-station${options.line && !mine.length ? " is-dim" : ""}`, "data-loc": loc, tabindex: options.onstation ? 0 : -1, role: options.onstation ? "button" : "img", "aria-label": station.name });
      const xs = all.map((q) => q.x), ys = all.map((q) => q.y), far = (v) => Math.max(...v) - Math.min(...v);
      if (all.length > 1 && far(xs) + far(ys) > 1) { // a bar across the lines that call here
        let a = all[0], b = all[0], d = -1;
        for (const p of all) for (const q of all) { const e = Math.hypot(p.x - q.x, p.y - q.y); if (e > d) [a, b, d] = [p, q, e]; }
        const ends = { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
        if (dy < dx * 0.6) ends.y1 = ends.y2 = (a.y + b.y) / 2; else if (dx < dy * 0.6) ends.x1 = ends.x2 = (a.x + b.x) / 2; // straight, also at a bend
        g.append(s("line", { ...ends, class: "stop-bar-edge" }), s("line", { ...ends, class: "stop-bar" }), s("line", { ...ends, class: "stop-hit", stroke: "transparent", "stroke-width": 15, "stroke-linecap": "round" }));
      } else g.append(s("circle", { cx: main.x, cy: main.y, r: 3, class: "stop-dot" }));
      if (options.access && window.RT_ACCESS && (window.RT_ACCESS.stepFree || []).includes(loc)) {
        const bar = g.querySelector(".stop-bar"), cx = bar ? (+bar.getAttribute("x1") + +bar.getAttribute("x2")) / 2 : main.x, cy = bar ? (+bar.getAttribute("y1") + +bar.getAttribute("y2")) / 2 : main.y, side = bar ? 3.4 : 3.8;
        const i = s("svg", { x: cx - side / 2, y: cy - side / 2, width: side, height: side, viewBox: "0 0 24 24", class: "map-chair", "aria-hidden": "true" });
        i.append(s("circle", { cx: 12, cy: 4, r: 2 }), s("path", { d: "M19 13v-2c-1.54.02-3.09-.75-4.07-1.83l-1.29-1.43c-.17-.19-.38-.34-.61-.45H13c-.35-.2-.75-.3-1.19-.26C10.76 7.11 10 8.04 10 9.09V15c0 1.1.9 2 2 2h5v5h2v-5.5c0-1.1-.9-2-2-2h-3v-3.45c1.29 1.07 3.25 1.94 5 1.95zm-6.17 5c-.41 1.16-1.52 2-2.83 2-1.66 0-3-1.34-3-3 0-1.31.84-2.41 2-2.83V12.1c-2.28.46-4 2.48-4 4.9 0 2.76 2.24 5 5 5 2.42 0 4.44-1.72 4.9-4h-2.07z" }));
        g.append(i);
      }
      g.append(s("circle", { cx: main.x, cy: main.y, r: 8, class: "stop-hit" }));
      if (options.labels !== false) {
        const own = places[loc] || {}, side = own.side || main.side, top = Math.min(...ys), low = Math.max(...ys), left = Math.min(...xs), right = Math.max(...xs);
        let [x, y, anchor, turn] = { r: [right + 7, main.y + 2.6, "start", 0], l: [left - 7, main.y + 2.6, "end", 0], t: [main.x, top - 8, "middle", 0], b: [main.x, low + 13, "middle", 0], u: [main.x + 1.5, top - 6, "start", -45], br: [main.x + 5, low + 12, "start", 0] }[side] || [right + 7, main.y + 2.6, "start", 0];
        if (own.x !== undefined) [x, y, anchor, turn] = [own.x, own.y, own.anchor || "start", own.turn || 0];
        x += own.dx || 0; y += own.dy || 0;
        const words = station.name.split(" "), rows = own.wrap ? [words.slice(0, own.wrap).join(" "), words.slice(own.wrap).join(" ")] : [station.name];
        const t = s("text", { x, y, "text-anchor": anchor, class: `map-name${all.some((q) => q.terminus) ? " is-terminus" : ""}`, ...(turn ? { transform: `rotate(${turn} ${x} ${y})` } : {}) });
        if (map.font) t.style.fontSize = `var(--name, ${size}px)`; // a page can set --name itself
        if (rows.length === 1) t.textContent = rows[0];
        else rows.forEach((r, i) => t.append(s("tspan", { x, y: y + i * size * 1.1 }, r)));
        if (own.leader) {
          const bar = g.querySelector(".stop-bar"), nx = bar ? (+bar.getAttribute("x1") + +bar.getAttribute("x2")) / 2 : main.x, ny = bar ? (+bar.getAttribute("y1") + +bar.getAttribute("y2")) / 2 : main.y;
          const tx = anchor === "end" ? x + 2.5 : anchor === "start" ? x - 2.5 : x, ty = y - size * 0.35 + (rows.length - 1) * size * 0.55;
          const dx = tx - nx, dy = ty - ny, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
          // Stay clear of the station mark: a bar reaches farther along its own direction than a dot does.
          const half = bar ? Math.hypot(+bar.getAttribute("x2") - +bar.getAttribute("x1"), +bar.getAttribute("y2") - +bar.getAttribute("y1")) / 2 : 0;
          const along = bar ? Math.abs(ux * (+bar.getAttribute("x2") - +bar.getAttribute("x1")) + uy * (+bar.getAttribute("y2") - +bar.getAttribute("y1"))) / (2 * (half || 1)) : 0;
          const near = (bar ? 3.65 : 3.65) + half * along + 2.4, far = 2.2;
          const ends = { x1: nx + ux * near, y1: ny + uy * near, x2: tx - ux * far, y2: ty - uy * far };
          g.prepend(s("line", { ...ends, class: "map-leader-edge" }), s("line", { ...ends, class: "map-leader" }));
        }
        g.append(t);
        const kinds = options.icons && station.modes.length > 1 ? Object.keys(RT.modes).filter((m) => m !== kind && station.modes.includes(m)) : [];
        if (kinds.length) marked.push({ g, t, x, y: y + (rows.length - 1) * size * 1.1, anchor, turn, pivot: `${x} ${y}`, kinds });
      }
      if (options.onstation) { g.addEventListener("click", () => options.onstation(loc)); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); options.onstation(loc); } }); }
      dots.append(g);
    }
    svg.append(tracks, dots, names, layer);
    box.replaceChildren(svg);
    // Icons go right after the name. The two together keep the place of the name: its start, middle or end.
    for (const { g, t, x, y, anchor, turn, pivot, kinds } of marked) {
      const high = size * 0.95, gap = size * 0.3, last = t.lastElementChild || t, long = last.getComputedTextLength(), marks = s("g", { class: "map-icons", ...(turn ? { transform: `rotate(${turn} ${pivot})` } : {}) });
      const icons = kinds.map((m) => { const i = RT.el("span", { html: RT.modeIcon(m, high) }).querySelector("svg"), [, , w, h] = i.getAttribute("viewBox").split(" ").map(Number); return { i, w: (high * w) / h }; });
      const extra = icons.reduce((n, q) => n + gap + q.w, 0), shift = anchor === "end" ? -extra : anchor === "middle" ? -extra / 2 : 0;
      for (const n of t.children.length ? t.children : [t]) n.setAttribute("x", x + shift);
      let at = x + shift + (anchor === "end" ? 0 : anchor === "middle" ? long / 2 : long);
      for (const { i, w } of icons) { at += gap; for (const [k, v] of Object.entries({ x: at.toFixed(2), y: (y - size * 0.36 - high / 2).toFixed(2), width: w.toFixed(2), height: high.toFixed(2) })) i.setAttribute(k, v); marks.append(i); at += w; }
      g.append(marks);
    }

    const ways = {};
    for (const g of map.segments) { ways[`${g.line} ${g.a} ${g.b}`] = g.pts; ways[`${g.line} ${g.b} ${g.a}`] = [...g.pts].reverse(); }
    const spot = {};
    for (const q of map.stops) spot[`${q.line} ${q.loc}`] = q;
    const train = (line, a, b, frac) => {
      const pts = ways[`${line} ${a} ${b}`];
      if (!pts) { const q = spot[`${line} ${a}`]; return q ? { x: q.x, y: q.y, angle: 0 } : null; }
      const long = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
      let left = frac * long.reduce((x, y) => x + y, 0), i = 0;
      while (i < long.length - 1 && left > long[i]) left -= long[i++];
      const [p, q] = [pts[i], pts[i + 1]], f = long[i] ? Math.min(1, left / long[i]) : 0;
      return { x: p[0] + (q[0] - p[0]) * f, y: p[1] + (q[1] - p[1]) * f, angle: (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI };
    };
    return { svg, layer, train, id: n };
  };
  RT.svg = s;
})();
