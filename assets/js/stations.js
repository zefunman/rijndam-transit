/* Rijndam Transit: list of stations, and a page for each station. Needs core.js and timetables.js (RT.service).
 * Saved stations are a list of codes in localStorage under "rt-favourites". */
(function () {
  "use strict";
  const RT = window.RT, S = RT.service, esc = RT.esc, name = S.name, main = document.querySelector("main"), query = new URLSearchParams(location.search);
  const asked = query.get("s"), code = asked ? asked.trim().toUpperCase() : null, loc = code && Object.hasOwn(RT.stations, code) ? code : null;

  const KEY = "rt-favourites";
  const saved = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((c) => typeof c === "string" && Object.hasOwn(RT.stations, c)) : []; } catch { return []; } };
  const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };
  const STAR = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7L10 14.8l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>';
  const badges = (lines, link) => `<span class="badges">${lines.map((l) => RT.badge(l, { link })).join("")}</span>`;

  if (loc) page(); else overview();

  /* ------------------------------------------------------------------ all stations */
  function overview() {
    const plain = (s) => s.name.replace(/^'s[\s-]+/i, ""), all = Object.values(RT.stations).sort((a, b) => plain(a).localeCompare(plain(b), "nl")), letters = {};
    for (const s of all) { const c = plain(s)[0].toUpperCase(); (letters[c] = letters[c] || []).push(s); }
    const item = (s) => `<li data-modes="${s.modes.join(" ")}"><a href="stations.html?s=${s.code}">${esc(s.name)}</a>${badges(s.lines)}</li>`;
    main.innerHTML = `
      <div class="page-head"><h1>Stations</h1>${asked ? `<p class="note">There is no station "${esc(asked)}". Search for a station or choose one from the list.</p>` : ""}
        <div class="field st-search"><label for="st-q">Find a station</label><input id="st-q" type="text" placeholder="Name of a station"></div></div>
      <section class="card" id="st-saved" hidden><h2>Saved stations</h2><ul class="st-list"></ul></section>
      <section class="card"><div class="row between st-bar"><h2>All stations</h2>
          <div class="tabs" role="group" aria-label="Network"><button type="button" data-mode="" aria-pressed="true">All</button>${S.networks().map((g) => `<button type="button" data-mode="${g.mode}" aria-pressed="false">${RT.modeIcon(g.mode, 16)}${esc(g.title)}</button>`).join("")}</div></div>
        <p class="small muted" role="status" id="st-count"></p>
        <div class="st-az">${Object.keys(letters).map((c) => `<section><h3>${esc(c)}</h3><ul class="st-list">${letters[c].map(item).join("")}</ul></section>`).join("")}</div></section>`;
    RT.stationPicker(main.querySelector("#st-q"), (s) => { if (s) location.href = `stations.html?s=${s.code}`; });

    const box = main.querySelector("#st-saved"), tabs = [...main.querySelectorAll("[data-mode]")];
    const favourites = () => {
      const list = saved(); box.hidden = !list.length;
      box.querySelector("ul").replaceChildren(...list.map((c) => {
        const li = RT.el("li", { html: `<a href="stations.html?s=${c}">${esc(name(c))}</a>${badges(RT.stations[c].lines)}` });
        li.append(RT.el("button.st-remove", { type: "button", "aria-label": `Remove ${name(c)} from saved stations`, onclick: () => { save(saved().filter((x) => x !== c)); favourites(); (box.querySelector("button") || tabs[0]).focus(); } }, "Remove"));
        return li;
      }));
    };
    const filter = (mode) => {
      let n = 0;
      for (const sec of main.querySelectorAll(".st-az section")) {
        let some = false;
        for (const li of sec.querySelectorAll("li")) { li.hidden = !!mode && !li.dataset.modes.split(" ").includes(mode); if (!li.hidden) { some = true; n++; } }
        sec.hidden = !some;
      }
      tabs.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
      main.querySelector("#st-count").textContent = mode ? `${n} of ${all.length} stations` : `${n} stations`;
    };
    tabs.forEach((b) => b.addEventListener("click", () => filter(b.dataset.mode)));
    favourites(); filter("");
    addEventListener("storage", (e) => { if (e.key === KEY) favourites(); });
  }

  /* ------------------------------------------------------------------ one station */
  function page() {
    const st = RT.stations[loc], networks = S.networks().map((g) => ({ ...g, lines: g.lines.filter((l) => st.lines.includes(l)) })).filter((g) => g.lines.length);
    const closed = (l) => RT.lines[l].weekendOnly.includes(loc); // no trains here in this timetable
    const wanted = S.lineParam().line, start = wanted && st.lines.includes(wanted) ? wanted : null;
    // every line and direction with departures here
    const ways = st.lines.flatMap((l) => S.directions(l).map((dir) => ({ l, dir, list: S.from(dir, loc) }))).filter((w) => w.list.length);
    const stepFree = (window.RT_ACCESS.stepFree || []).includes(loc);
    const park = (window.RT_ACCESS.parkAndRide || {})[loc], euro = (n) => `€${n.toFixed(2)}`;
    const chair = stepFree ? `<span class="st-chair" title="Step-free access"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="4" r="2"/><path d="M19 13v-2c-1.54.02-3.09-.75-4.07-1.83l-1.29-1.43c-.17-.19-.38-.34-.61-.45H13c-.35-.2-.75-.3-1.19-.26C10.76 7.11 10 8.04 10 9.09V15c0 1.1.9 2 2 2h5v5h2v-5.5c0-1.1-.9-2-2-2h-3v-3.45c1.29 1.07 3.25 1.94 5 1.95zm-6.17 5c-.41 1.16-1.52 2-2.83 2-1.66 0-3-1.34-3-3 0-1.31.84-2.41 2-2.83V12.1c-2.28.46-4 2.48-4 4.9 0 2.76 2.24 5 5 5 2.42 0 4.44-1.72 4.9-4h-2.07z"/></svg><span class="sr-only">Step-free access</span></span>` : "";
    document.title = `${st.name} - ${RT.net.agency}`;
    main.innerHTML = `
      <nav class="st-crumb" aria-label="Breadcrumb"><a href="stations.html">&lt; All stations</a></nav>
      <div class="st-head"><div><h1>${esc(st.name)}${chair}</h1>${st.railName && st.railName !== st.name ? `<p class="muted st-rail">${esc(st.railName)} on ${esc(RT.modes.rail)}</p>` : ""}
          <p class="st-nets">${networks.map((g) => `<span>${RT.modeIcon(g.mode, 20)}<span>${esc(g.title)}</span>${badges(g.lines, true)}</span>`).join("")}</p>
          ${stepFree ? `<p class="st-access">Step-free access to the platforms.</p>` : ""}</div>
        <div class="row"><a class="btn primary" href="plan.html?from=${loc}">Plan from here</a><a class="btn" href="plan.html?to=${loc}">Plan to here</a><button class="btn st-star" type="button" aria-pressed="false">${STAR}<span></span></button></div></div>
      <div class="st-grid">
        <section class="card st-board"><div class="row between st-bar"><h2>Departures</h2>${st.lines.length > 1 ? `<div class="tabs" role="group" aria-label="Line"><button type="button" data-line="">All</button>${st.lines.map((l) => `<button type="button" data-line="${l}" aria-label="${esc(RT.lines[l].title)}">${RT.badge(l)}</button>`).join("")}</div>` : ""}</div>
          <div id="st-groups"></div><button class="btn small" type="button" id="st-more">Show more departures</button></section>
        <div class="st-side">
          <section class="st-notices" aria-label="Notices and works" id="st-notices"></section>
          <section class="card"><h2>Next stations</h2>${nearby()}</section>
        </div>
        <section class="card st-ends"><h2>First and last departures</h2>${firstLast()}</section>
        ${loc === "NVT" ? museum() : ""}
        ${park ? `<section class="card st-park"><h2>Park and Ride</h2><ul class="st-park-list"><li>${park.spots.toLocaleString("en-GB")} spots</li><li>Fee schedule<ul><li>Weekdays, 05:00 to 15:00: ${euro(park.peak)}</li><li>Weekdays, 15:00 to 05:00: ${euro(park.offPeak)}</li><li>Weekends and holidays: free</li></ul></li></ul></section>` : ""}
      </div>
      ${ways.length ? `<section class="card st-day"><div class="row between st-bar"><h2>All departures</h2><div class="st-pick"><label for="st-way">Line and direction</label><select id="st-way">${ways.map((w, i) => `<option value="${i}">${esc(RT.lineLabel(w.l))} towards ${esc(name(w.dir.dest))}</option>`).join("")}</select></div></div><div id="st-hours"></div></section>` : ""}`;

    /* saved */
    const star = main.querySelector(".st-star"), showStar = () => { const on = saved().includes(loc); star.setAttribute("aria-pressed", String(on)); star.lastElementChild.textContent = on ? "Saved" : "Save station"; };
    star.addEventListener("click", () => { const list = saved(); save(list.includes(loc) ? list.filter((c) => c !== loc) : [...list, loc]); showStar(); });
    addEventListener("storage", (e) => { if (e.key === KEY) showStar(); });
    showStar();

    /* departure board */
    const STEP = 8, box = main.querySelector("#st-groups"), more = main.querySelector("#st-more"), tabs = [...main.querySelectorAll("[data-line]")];
    let line = start || (st.lines.length === 1 ? st.lines[0] : ""), limit = STEP, groups = [];
    const inDays = (sec) => (sec < 60 ? "Now" : RT.duration(Math.floor(sec / 60) * 60));
    function shells() {
      groups = line ? ways.filter((w) => w.l === line).map((w) => ({ title: `Towards ${name(w.dir.dest)}`, icon: "", words: S.words(line), get: (o) => RT.departures(loc, { ...o, line, limit: 200, live: true }).filter((d) => w.dir.trips.includes(d.trip)).slice(0, o.limit) }))
        : networks.filter((g) => ways.some((w) => g.lines.includes(w.l))).map((g) => ({ title: g.title, icon: RT.modeIcon(g.mode, 18), words: S.words(g.lines[0]), get: (o) => RT.departures(loc, { ...o, mode: g.mode, live: true }) }));
      box.innerHTML = groups.map((g, i) => `<h3 id="st-g${i}">${g.icon} ${esc(g.title)}</h3>
          <table class="st-table" aria-labelledby="st-g${i}"><thead><tr><th scope="col">Time</th><th scope="col">Line</th><th scope="col">Destination</th><th scope="col">Platform</th><th scope="col">${esc(g.words[0][0].toUpperCase() + g.words[0].slice(1))}</th><th scope="col">Status</th><th scope="col">Leaves in</th></tr></thead><tbody></tbody></table>
          <p class="muted st-none" hidden></p>`).join("") || `<p class="muted">${esc(closed(line || st.lines[0]) ? `${line || st.lines[0]} calls here on weekends and holidays only.` : "There are no departures from here.")}</p>`;
      tabs.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.line === line)));
      more.hidden = !groups.length;
    }
    function board() {
      const sec = RT.clock().sec; let full = false;
      groups.forEach((g, i) => {
        const list = g.get({ sec, limit }), body = box.querySelectorAll("tbody")[i], none = box.querySelectorAll(".st-none")[i];
        if (list.length >= limit) full = true;
        body.parentElement.hidden = !list.length; none.hidden = !!list.length;
        if (!list.length) { S.put(none, "No trains running."); return; }
        S.put(body, list.map((d) => {
          const late = !d.pending && d.delay >= 60;
          const time = d.pending ? `<span class="struck"><span class="sr-only">Planned </span>${RT.hm(d.sched)}</span> <strong><span class="sr-only">expected </span>-</strong>` : late ? `<span class="struck"><span class="sr-only">Planned </span>${RT.hm(d.sched)}</span> <strong><span class="sr-only">expected </span>${RT.hm(d.expected)}</strong>` : `<strong>${RT.hm(d.sched)}</strong>`;
          const status = d.pending ? (d.delay >= 60 ? RT.delayText(d.delay) : "Delayed") : RT.delayText(d.delay);
          return `<tr><td class="st-time num">${time}</td>
            <td class="st-line">${RT.badge(d.line)}</td><td class="st-dest">${esc(name(d.dest))}</td><td class="st-track">${d.track ? `<span class="st-word">Platform </span>${esc(d.track)}` : `<span class="st-dash" aria-hidden="true">–</span><span class="sr-only">not announced</span>`}</td>
            <td class="st-train muted"><span class="st-word">${esc(g.words[0])} </span>${esc(d.trip.no)}</td><td class="st-status"><span class="${late || d.pending ? "late" : "ontime"}">${status}</span></td><td class="st-in num">${d.pending ? "-" : inDays(d.expected - sec)}</td></tr>`;
        }).join(""));
      });
      more.hidden = !full || limit >= 40;
    }
    tabs.forEach((b) => b.addEventListener("click", () => { line = b.dataset.line; limit = STEP; shells(); board(); }));
    more.addEventListener("click", () => { limit += 16; board(); });
    shells();
    RT.every(5000, board);
    RT.every(15000, () => S.put(main.querySelector("#st-notices"), S.notices(st.lines, loc)));

    /* stations next to this one */
    function nearby() {
      return `<ul class="st-near">${st.lines.map((l) => {
        const next = S.directions(l).map((dir) => {
          const seen = {};
          for (const t of dir.trips) { const c = S.calls(t), i = c.findIndex((s) => s.loc === loc), n = c[i + 1]; if (i >= 0 && n) (seen[n.loc] = seen[n.loc] || []).push(n.dep - c[i].dep); }
          return Object.entries(seen).map(([to, secs]) => ({ to, min: Math.max(1, Math.round(secs.sort((a, b) => a - b)[secs.length >> 1] / 60)), dest: dir.dest }));
        }).flat();
        const have = new Set(next.map((n) => n.to));
        const weekend = Object.values(RT.maps).flatMap((m) => m.segments).filter((g) => g.line === l && g.style === "weekend" && (g.a === loc || g.b === loc)).map((g) => (g.a === loc ? g.b : g.a)).filter((w) => !have.has(w));
        return `<li>${RT.badge(l, { link: true })}<ul>${next.map((n) => `<li>${RT.stationLink(n.to)} <span class="muted small">${n.min} min${n.to === n.dest ? "" : `, towards ${esc(name(n.dest))}`}</span></li>`).join("")}${[...new Set(weekend)].map((w) => `<li>${RT.stationLink(w)} <span class="muted small">weekends and holidays only</span></li>`).join("")}</ul></li>`;
      }).join("")}</ul>`;
    }

    function museum() {
      const weekend = RT.timetableKind === "weekend";
      return `<section class="card st-museum"><h2>Transportmuseum shuttle</h2>
        <p>A historic metro train runs between Noordvliet and the Transportmuseum on the Wagenmakerstraat. The ride takes 3 minutes. At Noordvliet it leaves from platform 3.</p>
        ${weekend ? `<p>There is no shuttle on weekends and holidays.</p>` : ""}
        <ul class="st-park-list"><li>Weekdays, every 20 minutes<ul><li>From Noordvliet: 09:10 to 18:10</li><li>From the Transportmuseum: 09:05 to 18:05</li></ul></li><li>Weekends and holidays: no service</li></ul></section>`;
    }

    function firstLast() {
      const rows = ways.map((w) => {
        const f = S.firstLast(w.dir, loc), to = (x) => (x.trip.dest === w.dir.dest ? "" : `<span class="small muted">to ${esc(name(x.trip.dest))}</span>`), through = f.through && f.through.trip !== f.last.trip ? `<span class="small">all the way <span class="num">${RT.hm(f.through.t)}</span></span>` : "";
        return `<tr><td>${RT.badge(w.l)}</td><th scope="row">${esc(name(w.dir.dest))}</th><td><strong class="num">${RT.hm(f.first.t)}</strong>${to(f.first)}</td><td><strong class="num">${RT.hm(f.last.t)}</strong>${to(f.last)}${through}</td></tr>`;
      });
      const none = st.lines.filter(closed).map((l) => `<p class="small muted">${esc(l)} calls here on weekends and holidays only.</p>`).join("");
      return `<table class="st-fl"><thead><tr><th scope="col">Line</th><th scope="col">Towards</th><th scope="col">First</th><th scope="col">Last</th></tr></thead><tbody>${rows.join("")}</tbody></table>${none}`;
    }

    /* all departures of the day, by hour */
    const way = main.querySelector("#st-way"), hours = main.querySelector("#st-hours");
    if (!way) return;
    if (start) way.value = String(Math.max(0, ways.findIndex((w) => w.l === start)));
    function day() {
      const w = ways[+way.value], by = new Map(), short = [...new Set(w.list.map((x) => x.trip.dest))].filter((d) => d !== w.dir.dest).sort((a, b) => w.dir.rows.indexOf(a) - w.dir.rows.indexOf(b)), mark = (d) => "abcdefgh"[short.indexOf(d)] || "";
      const h0 = Math.floor(w.list[0].t / 3600), h1 = Math.floor(w.list[w.list.length - 1].t / 3600);
      for (let h = h0; h <= h1; h++) by.set(h, []);
      for (const x of w.list) by.get(Math.floor(x.t / 3600)).push(x);
      hours.innerHTML = `<table class="st-hours"><caption class="sr-only">${esc(RT.lines[w.l].title)} towards ${esc(name(w.dir.dest))}, all departures from ${esc(st.name)}</caption><thead class="sr-only"><tr><th scope="col">Hour</th><th scope="col">Minutes</th></tr></thead>
        <tbody>${[...by].map(([h, xs]) => `<tr><th scope="row">${String(h % 24).padStart(2, "0")}</th><td>${xs.length ? xs.map((x) => `<span data-t="${x.t}">${RT.hm(x.t).slice(3)}${mark(x.trip.dest) ? `<sup>${mark(x.trip.dest)}</sup>` : ""}</span>`).join(" ") : `<span class="sr-only">No departures</span>`}</td></tr>`).join("")}</tbody></table>
        <p class="small muted st-key">${esc(RT.info.days)}. ${esc(RT.info.effective)}. Planned times; the next departure is outlined.${short.map((d) => ` <span><b>${mark(d)}</b> to ${esc(name(d))}.</span>`).join("")} <a href="timetables.html?line=${w.l}&amp;dir=${w.dir.n}">Full timetable</a></p>`;
      next();
    }
    function next() {
      const sec = RT.clock().sec, all = [...hours.querySelectorAll("[data-t]")], hit = all.find((e) => +e.dataset.t >= sec);
      for (const e of all) { e.classList.toggle("is-next", e === hit); e === hit ? e.setAttribute("aria-current", "time") : e.removeAttribute("aria-current"); }
    }
    way.addEventListener("change", day);
    day();
    RT.every(15000, next);
  }
})();
