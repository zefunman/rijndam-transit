/* Rijndam Transit: overview of the lines, and a page for each line. Needs core.js, map.js and timetables.js (RT.service). */
(function () {
  "use strict";
  const RT = window.RT, S = RT.service, esc = RT.esc, name = S.name, main = document.querySelector("main"), { asked, line } = S.lineParam();
  if (line) page(); else overview();

  /** "Every 3–4 min", and for a line with a quieter part what happens there. */
  function nowHTML(l, sec) {
    const parts = S.sections(l).map((x) => ({ x, now: S.now(l, x, sec) })), most = Math.max(...parts.map((p) => p.x.load)), busy = parts.find((p) => p.x.load === most);
    const rest = parts.filter((p) => p !== busy && p.now.text !== busy.now.text);
    if (!rest.length) return `<strong>${esc(busy.now.text)}</strong>`;
    return [busy, ...rest].map((p) => `<span><strong>${esc(p.now.text)}</strong> <span class="small muted">${esc(name(p.x.a))} – ${esc(name(p.x.b))}</span></span>`).join("");
  }

  /* ------------------------------------------------------------------ all lines */
  function overview() {
    main.innerHTML = `
      <div class="page-head"><h1>Lines</h1>${asked ? `<p class="note">There is no line "${esc(asked)}". Choose one of the lines below.</p>` : ""}</div>
      ${S.networks().map((g) => `
      <section class="ln-network"><h2>${RT.modeIcon(g.mode, 22)} ${esc(g.title)}</h2>
        <div class="card ln-card"><table class="ln-table">
          <thead><tr><th scope="col">Line</th><th scope="col">Status</th><th scope="col">Now</th><th scope="col">First and last ${S.words(g.lines[0])[0]}</th><th scope="col"><span class="sr-only">Links</span></th></tr></thead>
          <tbody>${g.lines.map((l) => `<tr>
            <th scope="row"><a class="ln-name" href="lines.html?line=${l}">${RT.badge(l, { large: true })}<span><strong>${esc(RT.lines[l].title)}</strong><span class="muted">${esc(S.route(l))}</span></span></a></th>
            <td class="ln-status" data-status="${l}"></td>
            <td class="ln-now" data-now="${l}"></td>
            <td class="ln-first">${S.directions(l).map((d) => { const f = S.firstLast(d); return `<span><span class="muted">To ${esc(name(d.dest))}</span> <span class="num">${RT.hm(f.first.t)} – ${RT.hm(f.last.t)}</span></span>`; }).join("")}</td>
            <td class="ln-links"><a href="timetables.html?line=${l}" aria-label="Timetable for ${esc(RT.lines[l].title)}">Timetable</a> <a href="maps.html?live=${l}#live" aria-label="Live map for ${esc(RT.lines[l].title)}">Live map</a> <a href="${esc(RT.lines[l].pdf)}" target="_blank" rel="noopener" aria-label="Current PDF timetable for ${esc(RT.lines[l].title)}, opens in a new tab">PDF</a>${RT.lines[l].pdfNext ? ` <a href="${esc(RT.lines[l].pdfNext)}" target="_blank" rel="noopener" aria-label="${esc(RT.info.nextEffective)} PDF timetable for ${esc(RT.lines[l].title)}, opens in a new tab">${esc(RT.info.nextEffective)}</a>` : ""}</td></tr>`).join("")}</tbody></table></div>
      </section>`).join("")}`;
    RT.every(15000, () => {
      const sec = RT.clock().sec;
      for (const e of main.querySelectorAll("[data-status]")) S.put(e, S.pill(e.dataset.status, sec));
      for (const e of main.querySelectorAll("[data-now]")) S.put(e, nowHTML(e.dataset.now, sec));
    });
  }

  /* ------------------------------------------------------------------ one line */
  function page() {
    const l = RT.lines[line], words = S.words(line), dirs = S.directions(line), sections = S.sections(line);
    const Many = words[1][0].toUpperCase() + words[1].slice(1);
    document.title = `${l.title} - ${RT.net.agency}`;
    main.innerHTML = `
      <nav class="ln-crumb" aria-label="Breadcrumb"><a href="lines.html">All lines</a></nav>
      <div class="ln-head"><div class="ln-title">${RT.badge(line, { large: true })}<div><h1>${esc(l.title)}</h1><p class="muted">${esc(S.route(line))}</p></div></div>
        <div class="row"><a class="btn primary" href="timetables.html?line=${line}">Timetable</a><a class="btn" href="maps.html?live=${line}#live">Live map</a></div></div>
      <div class="ln-live"><span id="ln-pill"></span><span id="ln-now" class="ln-now"></span></div>
      <section id="ln-notices" aria-label="Notices and works"></section>
      <div class="ln-grid">
        <section class="card ln-stations"><h2>Stations</h2>${diagram()}</section>
        <div class="ln-side">
          <section class="card"><h2>How often</h2>${frequency()}</section>
          <section class="card"><h2>First and last ${words[1]}</h2>${firstLast()}</section>
          <section class="card"><div class="row between ln-maphead"><h2>Map</h2><a href="maps.html?live=${line}#live">${Many} on the live map</a></div><div id="ln-map"></div>
            <p class="small muted">Choose a station to see its departures.</p></section>
          <section class="card"><h2>Printed timetable</h2><p>Weekday and weekend times, in both directions, and the departures from every station. ${esc(l.effective || RT.info.effective)}.</p>
            <div class="row"><a class="btn" href="${esc(l.pdf)}" target="_blank" rel="noopener" aria-label="View the current PDF timetable for ${esc(l.title)}, opens in a new tab">View PDF</a><a class="btn" href="${esc(l.pdf)}" download="Rijndam Transit ${line}.pdf">Download PDF</a></div>
            ${l.pdfNext ? `<p class="ln-next">${esc(RT.info.nextEffective)}.</p><div class="row"><a class="btn" href="${esc(l.pdfNext)}" target="_blank" rel="noopener" aria-label="View the ${esc(RT.info.nextEffective)} PDF timetable for ${esc(l.title)}, opens in a new tab">View PDF</a><a class="btn" href="${esc(l.pdfNext)}" download="Rijndam Transit ${line}, from 3 January 2027.pdf">Download PDF</a></div>` : ""}</section>
        </div>
      </div>`;

    const own = Object.keys(RT.maps).filter((k) => k !== "system"), kind = own.find((k) => RT.maps[k].stops.some((s) => s.line === line)) || Object.keys(RT.maps)[0];
    RT.drawMap(main.querySelector("#ln-map"), kind, { line, onstation: (loc) => { location.href = `stations.html?s=${loc}`; } });

    RT.every(15000, () => {
      const sec = RT.clock().sec;
      S.put(main.querySelector("#ln-pill"), S.pill(line, sec));
      S.put(main.querySelector("#ln-now"), nowHTML(line, sec));
      S.put(main.querySelector("#ln-notices"), S.notices([line]));
    });
    RT.every(1000, trains);
    addEventListener("resize", trains);

    /* the stations, from the first terminus to the last */
    function diagram() {
      const branch = l.branch || l.weekendOnly, rows = dirs[0].main, all = l.stations.filter((s) => !branch.includes(s)), stops = Object.values(RT.maps).flatMap((m) => m.stops).filter((s) => s.line === line && s.terminus).map((s) => s.loc);
      const bold = new Set([...l.termini, ...stops]), rush = new Set(l.rushOnly), kinds = new Set();
      const minutes = (a, b) => { // from one departure to the next, as in the timetable
        for (const t of dirs[0].trips) { const c = S.calls(t), i = c.findIndex((s) => s.loc === a); if (i >= 0 && c[i + 1] && c[i + 1].loc === b) return Math.max(1, Math.round((c[i + 1].dep - c[i].dep) / 60)); }
        return null;
      };
      const branches = {};
      for (const g of Object.values(RT.maps).flatMap((m) => m.segments)) if (g.line === line) for (const [a, b] of [[g.a, g.b], [g.b, g.a]]) if (branch.includes(b)) (branches[a] = branches[a] || new Set()).add(b);
      const label = (loc) => {
        const st = RT.stations[loc], near = (m) => m === l.mode || (m !== "tram" && m !== "rail" && l.mode !== "tram" && l.mode !== "rail"), others = st.lines.filter((x) => x !== line);
        const groups = st.modes.map((m) => [m, others.filter((x) => RT.lines[x].mode === m)]).filter((g) => g[1].length);
        return `<a class="ln-stop${bold.has(loc) ? " is-end" : ""}" href="stations.html?s=${loc}">${esc(st.name)}</a>${groups.length ? `<span class="ln-change"><span class="sr-only">Change here for</span>${groups.map(([m, ls]) => { if (!near(m)) kinds.add(m); return `${near(m) ? "" : RT.modeIcon(m, 17)}${ls.map((x) => RT.badge(x, { link: true })).join("")}`; }).join("")}</span>` : ""}`;
      };
      const firstRush = all.find((s) => rush.has(s)), endRush = all.find((s, i) => !rush.has(s) && i > 0 && rush.has(all[i - 1])) || [...all].reverse().find((s) => rush.has(s));
      const items = rows.map((loc, i) => {
        const next = rows[i + 1], style = next && (rush.has(loc) || rush.has(next)) ? " seg-rush" : "", m = next ? minutes(loc, next) : null;
        return `<li class="${next ? "has-next" : ""}${style}" data-loc="${loc}"><div class="ln-row">${label(loc)}</div>
          ${loc === firstRush ? `<p class="ln-only">Rush hours only between ${esc(name(firstRush))} and ${esc(name(endRush))}</p>` : ""}
          ${branches[loc] ? `<ul class="ln-branch">${[...branches[loc]].map((b) => `<li><div class="ln-row">${label(b)}</div>${l.weekendOnly.includes(b) ? `<p class="ln-only">Weekends and holidays only</p>` : ""}</li>`).join("")}</ul>` : ""}
          ${m ? `<span class="ln-min">${m} min</span>` : ""}</li>`;
      });
      const longest = dirs[0].trips.reduce((a, t) => (S.calls(t).length > S.calls(a).length ? t : a));
      return `<p class="small muted">${rows.length} stations, ${RT.duration(longest.end - longest.start)} from end to end. Minutes are towards ${esc(name(dirs[0].dest))}.</p>
        <p class="small ln-count" id="ln-count"></p>
        <div class="ln-diagram" style="--line:${l.color}"><ol>${items.join("")}</ol><div class="ln-trains" aria-hidden="true"></div></div>
        ${kinds.size ? `<p class="small muted ln-kinds">${[...kinds].map((m) => `<span>${RT.modeIcon(m, 16)} ${esc(RT.modes[m])}</span>`).join("")}</p>` : ""}`;
    }

    function trains() {
      const box = main.querySelector(".ln-diagram"), layer = box.querySelector(".ln-trains"), sec = RT.clock().sec, top = box.getBoundingClientRect().top, y = {}, seen = new Set(), n = dirs.map(() => 0);
      for (const li of box.querySelectorAll("li[data-loc]")) y[li.dataset.loc] = li.getBoundingClientRect().top - top + 14;
      for (const p of RT.positions(sec)) {
        if (p.line !== line) continue;
        const stops = p.trip.stops, at = sec - p.delay, k = Math.max(0, stops.findIndex((s) => s.loc === p.a)), on = (s) => s.calls && s.loc in y;
        let i = k, j = k + 1;
        while (i > 0 && !on(stops[i])) i--;
        while (j < stops.length - 1 && !on(stops[j])) j++;
        const a = stops[i], b = stops[j];
        if (!on(a)) continue;
        const f = b && on(b) && at > a.dep ? Math.min(1, (at - a.dep) / Math.max(1, b.arr - a.dep)) : 0, down = dirs[0].trips.includes(p.trip), id = `t${p.trip.id}`;
        n[down ? 0 : 1]++; seen.add(id);
        let e = layer.querySelector(`[data-id=${id}]`);
        if (!e) { e = RT.el(`span.ln-train.${down ? "is-down" : "is-up"}`, { "data-id": id, html: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="7.5"/><path d="M4 6.2h8L8 11.6z"/></svg>' }); layer.append(e); }
        e.style.top = `${y[a.loc] + (f ? (y[b.loc] - y[a.loc]) * f : 0)}px`;
        e.title = `${words[0]} ${p.trip.no} to ${name(p.trip.dest)}, next ${name(p.next.loc)} ${RT.hm(p.eta)}, ${RT.delayText(p.delay).toLowerCase()}`;
      }
      for (const e of [...layer.children]) if (!seen.has(e.dataset.id)) e.remove();
      const total = n.reduce((a, b) => a + b, 0);
      S.put(main.querySelector("#ln-count"), total ? `Arrows show the ${words[1]} now: ${dirs.map((d, i) => `${n[i] || "none"} towards ${esc(name(d.dest))}`).join(", ")}.` : `No ${words[1]} on the line at the moment.`);
    }

    /* how often, per period and direction, and per part of the line if they differ */
    function frequency() {
      const cell = (f) => `<td><span class="${f.none ? "muted" : "ln-freq"}">${esc(f.text)}</span>${f.note ? `<span class="small muted">${esc(f.note)}</span>` : ""}</td>`;
      const when = (from, to, i) => (i === 0 ? `Until ${RT.hm(to)}` : i === S.PERIODS.length - 1 ? `From ${RT.hm(from)}` : `${RT.hm(from)} – ${RT.hm(to)}`);
      return `<div class="table-scroll"><table class="ln-often"><thead><tr><th scope="col">${esc(RT.info.days)}</th>${dirs.map((d) => `<th scope="col">Towards ${esc(name(d.dest))}</th>`).join("")}</tr></thead>
        ${sections.map((x) => `<tbody>${sections.length > 1 ? `<tr class="ln-part"><th colspan="${dirs.length + 1}" scope="rowgroup">${esc(name(x.a))} – ${esc(name(x.b))}</th></tr>` : ""}
          ${S.PERIODS.map(([title, from, to], i) => `<tr><th scope="row">${title}<span class="small muted">${when(from, to, i)}</span></th>${dirs.map((d) => cell(S.frequency(S.sectionTimes(d, x), from, to, words))).join("")}</tr>`).join("")}</tbody>`).join("")}</table></div>
        <p class="small muted ln-foot">Times are for the first station of ${sections.length > 1 ? "each part of the line, in the direction of travel" : "each direction"}.</p>`;
    }

    function firstLast() {
      const show = (d, x) => `<strong class="num">${RT.hm(x.t)}</strong><span class="small muted">from ${esc(name(x.trip.origin))}${x.trip.dest !== d.dest ? ` to ${esc(name(x.trip.dest))}` : ""}</span>`;
      return `<div class="table-scroll"><table class="ln-often"><thead><tr><th scope="col">Towards</th><th scope="col">First</th><th scope="col">Last</th></tr></thead><tbody>${dirs.map((d) => {
        const f = S.firstLast(d);
        return `<tr><th scope="row">${esc(name(d.dest))}</th><td>${show(d, f.first)}</td><td>${show(d, f.last)}${f.through && f.through.trip !== f.last.trip ? `<span class="small">Last all the way: <span class="num">${RT.hm(f.through.t)}</span> from ${esc(name(f.through.trip.origin))}</span>` : ""}</td></tr>`;
      }).join("")}</tbody></table></div>`;
    }
  }
})();
