/* Rijndam Transit: directions, frequencies, first and last trains (RT.service), and the timetables page.
 * lines.html and stations.html load this file for RT.service, before their own script. Needs core.js.
 *
 *   RT.service.directions("M3")  -> [{n: 1 or 2, line, origin, dest, rows, side, trips}], trips in the order of the PDF tables
 */
(function () {
  "use strict";
  const RT = window.RT, S = (RT.service = {}), esc = RT.esc, name = (loc) => (RT.stations[loc] ? RT.stations[loc].name : loc);
  const memo = (fn) => { const seen = {}; const f = (k) => seen[k] || (seen[k] = fn(k)); f.reset = () => { for (const k in seen) delete seen[k]; }; return f; };

  const WORDS = { metro: ["train", "trains"], tram: ["tram", "trams"], rail: ["train", "trains"], shuttle: ["train", "trains"] };
  /** ["train", "trains"], or ["tram", "trams"] */
  S.words = (line) => WORDS[RT.lines[line].mode] || WORDS.metro;
  S.calls = (trip) => trip.stops.filter((s) => s.calls);
  S.route = (line) => RT.lines[line].termini.map(name).join(" – ");
  S.reset = () => { S.directions.reset(); S.sections.reset(); };
  S.name = name;

  /* ------------------------------------------------------------------ directions */
  const CONNECT = 60; // seconds between two trains that count as a timed connection
  /** Both directions of a line, with the trips in time order at a station they share: the same as split_directions() in
   *  tools/make_pdfs.py. rows are the stations in travel order; side are the ones on a branch without trains. */
  S.directions = memo((line) => {
    const l = RT.lines[line], order = l.stations, all = RT.trips.filter((t) => t.line === line).sort((a, b) => (a.no < b.no ? -1 : a.no > b.no ? 1 : a.start - b.start));
    return [1, -1].map((sign, i) => {
      const trips = all.filter((t) => (order.indexOf(t.dest) - order.indexOf(t.origin)) * sign > 0);
      if (!trips.length) return null;
      const calls = new Map(trips.map((t) => [t, S.calls(t)]));
      const branch = l.branch || l.weekendOnly;
      const served = new Set([...trips.flatMap((t) => calls.get(t).map((s) => s.loc)), ...branch]);
      const rows = (sign > 0 ? [...order] : [...order].reverse()).filter((s) => served.has(s));
      const longest = trips.reduce((a, t) => (calls.get(t).length > calls.get(a).length ? t : a));
      const base = Object.fromEntries(calls.get(longest).map((s) => [s.loc, s.dep]));
      const place = new Map(trips.map((t) => { const c = calls.get(t), s = c.find((x) => x.loc in base); return [t, s ? s.dep - base[s.loc] : c[0].dep]; }));
      const starts = {};
      for (const t of trips) (starts[t.origin] = starts[t.origin] || []).push(t);
      for (const t of trips) { // a train that ends where another one starts at about the same time goes to the left of it
        const end = calls.get(t)[calls.get(t).length - 1].dep, onward = (starts[t.dest] || []).filter((o) => Math.abs(calls.get(o)[0].dep - end) <= CONNECT).map((o) => place.get(o));
        if (onward.length) place.set(t, Math.min(place.get(t), Math.min(...onward) - 0.5));
      }
      trips.sort((a, b) => place.get(a) - place.get(b));
      const main = rows.filter((s) => !branch.includes(s));
      return { n: i + 1, line, origin: main[0], dest: main[main.length - 1], rows, main, side: branch.filter((s) => served.has(s)), trips };
    }).filter(Boolean);
  });
  /** Departures of one direction from a station, in time order: [{t, trip}]. Trips that end there are left out. */
  S.from = (dir, loc) => {
    const out = [];
    for (const trip of dir.trips) { const s = trip.dest !== loc && trip.stops.find((x) => x.loc === loc && x.calls); if (s) out.push({ t: s.dep, trip }); }
    return out.sort((a, b) => a.t - b.t);
  };
  /** The station to look up times at: the first one on the way that (nearly) all trains leave from. */
  S.mainStation = (dir) => {
    const n = dir.main.map((s) => S.from(dir, s).length), most = Math.max(...n);
    return dir.main[n.findIndex((x) => x >= most * 0.9)];
  };
  /** First and last departure of a direction, from anywhere or from one station, and the last one that goes all the way. */
  S.firstLast = (dir, loc) => {
    const list = loc ? S.from(dir, loc) : dir.trips.map((trip) => ({ t: S.calls(trip)[0].dep, trip })).sort((a, b) => a.t - b.t);
    if (!list.length) return null;
    const through = list.filter((x) => x.trip.dest === dir.dest);
    return { first: list[0], last: list[list.length - 1], through: through[through.length - 1] || null };
  };

  /* ------------------------------------------------------------------ frequency */
  /** Parts of a line with clearly different numbers of trains: [{a, b, load}], in the order of the line. */
  S.sections = memo((line) => {
    const dir = S.directions(line)[0], rows = dir.main, load = rows.slice(1).map(() => 0);
    for (const t of dir.trips) for (let i = rows.indexOf(t.origin); i < rows.indexOf(t.dest); i++) load[i]++;
    const most = Math.max(...load), out = [];
    load.forEach((n, i) => {
      const last = out[out.length - 1];
      if (last && Math.abs(last.load - n) <= most * 0.1) { last.b = rows[i + 1]; last.load = Math.max(last.load, n); } else out.push({ a: rows[i], b: rows[i + 1], load: n });
    });
    return out;
  });
  /** Departure times of a direction at the start of a section, as seen from that direction. */
  S.sectionTimes = (dir, section) => S.from(dir, dir.main.indexOf(section.a) < dir.main.indexOf(section.b) ? section.a : section.b).map((x) => x.t);

  const H = 3600;
  const BREAK = 75 * 60; // a longer gap means the line is not running
  const down = (x) => Math.max(1, Math.floor((x + 10) / 60)), up = (x) => Math.max(1, Math.ceil((x - 10) / 60));
  /** Gaps in seconds -> {lo, hi, max} in minutes. lo and hi hold at least 75% of the gaps, max the longest one. */
  const spread = (gaps) => {
    const g = [...gaps].sort((a, b) => a - b), n = Math.max(1, Math.ceil(g.length * 0.75));
    let at = 0;
    for (let i = 0; i + n <= g.length; i++) if (g[i + n - 1] - g[i] < g[at + n - 1] - g[at] - 1) at = i;
    return { lo: down(g[at]), hi: Math.max(down(g[at]), up(g[at + n - 1])), max: up(g[g.length - 1]) };
  };
  const every = (r) => `Every ${r.lo === r.hi ? r.lo : `${r.lo}–${r.hi}`} min`;
  const inWindows = (t, windows) => windows.some(([from, to]) => t >= from && t < to);
  /** Rush hour and off-peak. Weekends and holidays have no rush-hour trains, so off-peak is the whole day. */
  S.bands = () => RT.timetableKind === "weekend"
    ? [{ title: "Rush hour", when: "No rush-hour trains", windows: [] }, { title: "Off-peak", when: "All day", windows: [[4 * H, 28 * H]] }]
    : [
      { title: "Rush hour", when: "07:00 – 09:00 and 15:00 – 19:00", windows: [[7 * H, 9 * H], [15 * H, 19 * H]] },
      { title: "Off-peak", when: "Before 07:00, 09:00 – 15:00, and from 19:00", windows: [[4 * H, 7 * H], [9 * H, 15 * H], [19 * H, 28 * H]] },
    ];
  /** Shortest and longest wait of a direction, across every station it leaves from, including branches and trains that end early. */
  S.bandFrequency = (dir, windows, words) => {
    if (!windows.length) return { text: "No rush-hour trains", note: "", none: true };
    const stations = [...new Set(dir.trips.flatMap((t) => S.calls(t).map((s) => s.loc)))];
    let best = Infinity, worst = 0, served = 0, quiet = 0, thin = 0, most = 0;
    const counts = [];
    for (const loc of stations) {
      const times = S.from(dir, loc).map((x) => x.t);
      if (!times.length) continue;
      const here = times.filter((t) => inWindows(t, windows)).length;
      counts.push(here);
      most = Math.max(most, here);
      if (!here) { quiet++; continue; }
      served++;
      const gaps = [];
      for (let i = 1; i < times.length; i++) {
        const gap = times[i] - times[i - 1], mid = (times[i] + times[i - 1]) / 2;
        if (gap < BREAK && inWindows(mid, windows)) gaps.push(gap);
      }
      if (!gaps.length) { thin++; continue; }
      best = Math.min(best, ...gaps);
      worst = Math.max(worst, ...gaps);
    }
    if (!served) return { text: `No ${words[1]}`, note: "", none: true };
    if (best === Infinity) return { text: thin && served === thin ? `One ${words[0]}` : `No ${words[1]}`, note: "", none: true };
    const lo = down(best), hi = Math.max(lo, up(worst));
    const fewer = counts.some((n) => n > 0 && n < most * 0.5);
    return { text: every({ lo, hi }), note: quiet ? "No trains at some stations" : fewer ? "Some stations have fewer trains" : "" };
  };
  /** How often trains run around this moment, over both directions of a section: {running, text}. */
  S.now = (line, section, sec) => {
    const words = S.words(line), gaps = [], next = [];
    for (const dir of S.directions(line)) {
      const times = S.sectionTimes(dir, section), i = times.findIndex((t) => t >= sec);
      if (i >= 0) next.push(times[i]);
      if (i > 0 && times[i] - times[i - 1] < BREAK) for (let k = 1; k < times.length; k++) if (times[k] > sec - 300 && times[k - 1] < sec + 1800 && times[k] - times[k - 1] < BREAK) gaps.push(times[k] - times[k - 1]);
    }
    if (gaps.length) { const r = spread(gaps); return { running: true, text: every(r) }; }
    const moving = RT.trips.some((t) => t.line === line && t.start <= sec && t.end >= sec && S.calls(t).some((s) => s.loc === section.a) && S.calls(t).some((s) => s.loc === section.b));
    if (next.length) return { running: moving, text: `Next ${words[0]} at ${RT.hm(Math.min(...next))}` };
    const first = Math.min(...S.directions(line).map((d) => S.sectionTimes(d, section)[0]).filter((t) => t !== undefined));
    return { running: moving, text: moving ? `Last ${words[1]} are running` : `No more ${words[1]}, first at ${RT.hm(first)}` };
  };

  /* ------------------------------------------------------------------ shared pieces of HTML */
  S.pill = (line, sec) => {
    const { level, alerts } = RT.lineStatus(line);
    if (level !== "good") return `<span class="pill ${level}">${level === "major" ? "Major delays" : "Minor delays"}</span>`;
    if (!S.sections(line).some((x) => S.now(line, x, sec).running)) return `<span class="pill">Not running now</span>`;
    return `<span class="pill good">Good service</span>${alerts.length ? ` <span class="pill info">Notice</span>` : ""}`;
  };
  const shortDate = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }); };
  const span = (n) => (n.simulated ? `Since ${RT.hm(n.from)}.` : n.from && n.to ? (n.from === n.to ? shortDate(n.from) : `${shortDate(n.from)} to ${shortDate(n.to)}`) : n.from ? `From ${shortDate(n.from)}` : "");
  const text = (n) => { const t = n.summary || n.text || n.body || ""; return Array.isArray(t) ? t.join(" ") : t; };
  /** For a line: everything about it. For a station: what is about that station, its whole lines, or delays on them.
   *  A closure, reduced service, or early close is shown at every station on the lines whose service changes. */
  const touches = (n, lines, loc) => {
    const named = (n.lines || []).some((l) => lines.includes(l)), at = n.stations || [];
    if (!loc) return named;
    if (at.includes(loc)) return true;
    const whole = n.type === "closure" || n.type === "reduced" || n.type === "night" || !!n.last;
    if (!whole && n.type !== "delay" && at.length) return false;
    const service = n.type === "closure" && n.closed ? n.closed : n.lines || [];
    return service.some((l) => lines.includes(l));
  };
  /** Alerts and planned works for some lines (or a station and its lines) as HTML, or "" when there are none. */
  S.notices = (lines, loc) => {
    const alerts = RT.alerts().filter((n) => touches(n, lines, loc)), works = RT.works(), day = RT.clock().day, show = (n, kind, page, tag) => {
      return `<div class="alert ${kind}"><h3><a href="${page}.html#${esc(n.id)}">${esc(n.title)}</a></h3><p>${esc(text(n))}</p><p class="small muted">${tag ? `${tag}. ` : ""}${esc(span(n))}</p></div>`;
    };
    return [
      ...alerts.map((n) => show(n, n.severity === "major" || n.severity === "minor" ? n.severity : "", "alerts")),
      ...works.current.filter((n) => touches(n, lines, loc) && !(day === "2026-12-31" && n.last && (n.lines || []).includes("T1"))).map((n) => show(n, "", "works", "Planned works")),
      ...works.upcoming.filter((n) => touches(n, lines, loc) && n.from <= RT.addDays(day, 60) && !(day === "2026-12-31" && n.last && (n.lines || []).includes("T1"))).map((n) => show(n, "", "works", "Planned works")),
    ].join("");
  };
  /** Puts HTML in an element only when it changed, so that focus and selections stay. */
  S.put = (el, html) => { if (el && el._html !== html) { el._html = html; el.innerHTML = html; } };
  /** "16", "1600", "16.00" or "16:00" -> seconds of the service day, or null */
  S.parseTime = (s) => {
    const m = /^\s*(\d{1,2})(?:[:.h]?(\d{2}))?\s*$/.exec(s || "");
    if (!m || +m[1] > 24 || +(m[2] || 0) > 59) return null;
    const sec = (+m[1] % 24) * H + +(m[2] || 0) * 60;
    return sec < 4 * H ? sec + 24 * H : sec;
  };
  S.lineParam = () => { const q = new URLSearchParams(location.search).get("line"); if (!q) return { asked: null, line: null }; const c = q.trim().toUpperCase(); return { asked: q, line: Object.hasOwn(RT.lines, c) ? c : null }; };
  S.networks = () => Object.keys(RT.modes).map((mode) => ({ mode, title: RT.modes[mode], lines: Object.keys(RT.lines).filter((l) => RT.lines[l].mode === mode) })).filter((g) => g.lines.length);

  /* ================================================================== the timetables page */
  if (document.body.dataset.page !== "timetables") return;
  const main = document.querySelector("main"), { asked, line } = S.lineParam(), info = RT.info;
  if (line) viewer(); else overview();

  function overview() {
    main.innerHTML = `
      <div class="page-head"><h1>Timetables</h1>
        ${asked ? `<p class="note">There is no line "${esc(asked)}". Choose one of the lines below.</p>` : ""}</div>
      <div class="card">${S.networks().map((g) => `
        <section class="tt-group"><h2>${RT.modeIcon(g.mode, 20)} ${esc(g.title)}</h2>
          <ul class="tt-list">${g.lines.map((l) => `
            <li><span class="tt-line">${RT.badge(l, { large: true })}</span>
              <span class="tt-route"><strong>${esc(RT.lines[l].title)}</strong><span class="muted">${esc(S.route(l))}</span></span>
              <span class="tt-links"><a class="btn small dark" href="timetables.html?line=${l}" aria-label="Timetable for ${esc(RT.lines[l].title)}">Timetable</a>
                <a class="btn small" href="${esc(RT.lines[l].pdf)}" target="_blank" rel="noopener" aria-label="View PDF for ${esc(RT.lines[l].title)}, opens in a new tab">View PDF</a>
                <a class="btn small" href="${esc(RT.lines[l].pdf)}" download="${esc(fileName(l))}" aria-label="Download PDF for ${esc(RT.lines[l].title)}">Download</a></span></li>`).join("")}</ul></section>`).join("")}
      </div>
      <p class="muted tt-foot">Each PDF has a map of the line, the weekday times, the weekend times, and the departures from every station on weekdays and at weekends. For the departures from one station, see <a href="stations.html">Stations</a>.</p>`;
  }
  function fileName(l) { return `Rijndam Transit ${l}.pdf`; }

  function viewer() {
    const l = RT.lines[line], words = S.words(line), dirs = S.directions(line), query = new URLSearchParams(location.search);
    document.title = `${l.title} timetable - ${RT.net.agency}`;
    let dir = dirs[query.get("dir") === "2" && dirs[1] ? 1 : 0], from = S.parseTime(query.get("from")), at = S.mainStation(dir), marked = -1;
    main.classList.add("wide");
    main.innerHTML = `
      <nav class="tt-lines" aria-label="Lines"><a href="timetables.html">All timetables</a>${Object.keys(RT.lines).map((c) => `<a class="badge-link" href="timetables.html?line=${c}"${c === line ? ' aria-current="page"' : ""} aria-label="${esc(RT.lines[c].title)}">${RT.badge(c)}</a>`).join("")}</nav>
      <div class="tt-head"><div class="tt-title">${RT.badge(line, { large: true })}<div><h1>${esc(l.title)}</h1><p class="muted">${esc(S.route(line))}. ${esc(info.days)}. ${esc(info.effective)}.</p></div></div>
        <div class="row"><a class="btn small" href="${esc(l.pdf)}" target="_blank" rel="noopener">View PDF</a><a class="btn small" href="${esc(l.pdf)}" download="${esc(fileName(line))}">Download PDF</a><a class="btn small" href="lines.html?line=${line}">Line ${esc(line)}</a></div></div>
      <section class="card tt-card" aria-label="Timetable">
        <div class="tt-controls">
          <div class="tabs" role="group" aria-label="Direction">${dirs.map((d, i) => `<button type="button" data-dir="${i}">Towards ${esc(name(d.dest))}</button>`).join("")}</div>
          <form class="tt-jump" novalidate>
            <label for="tt-time">Time</label><input id="tt-time" inputmode="numeric" autocomplete="off" placeholder="16:00" maxlength="5" aria-describedby="tt-status">
            <label for="tt-at">at</label><select id="tt-at"></select>
            <button class="btn primary" type="submit">Show</button><button class="btn" type="button" id="tt-now">Now</button>
          </form>
        </div>
        <p class="tt-status" id="tt-status" role="status"></p>
        <div class="tt-scroll" tabindex="0" role="region"></div>
        <ul class="tt-key small muted"><li><b>07:15</b> the ${words[0]} ends here</li><li><span aria-hidden="true">↓</span><span class="sr-only">Arrow:</span> does not stop here</li><li>Blank: not on this trip</li><li>Planned times. For delays, see <a href="maps.html?live=${line}#live">the live map</a>.</li></ul>
      </section>`;
    const scroll = main.querySelector(".tt-scroll"), status = main.querySelector(".tt-status"), time = main.querySelector("#tt-time"), select = main.querySelector("#tt-at"), tabs = [...main.querySelectorAll("[data-dir]")];

    function table() {
      const trips = dir.trips, times = trips.map((t) => new Map(S.calls(t).map((s) => [s.loc, s.dep]))), index = trips.map((t) => [dir.rows.indexOf(t.origin), dir.rows.indexOf(t.dest)]);
      const rows = dir.rows.map((loc, r) => {
        const side = dir.side.includes(loc), end = loc === dir.origin || loc === dir.dest;
        return `<tr><th scope="row"${end ? ' class="is-end"' : ""}><a href="stations.html?s=${loc}">${esc(name(loc))}</a>${side && l.weekendOnly.includes(loc) ? `<small>Weekends and holidays only</small>` : ""}</th>${trips.map((t, i) => {
          const x = times[i].get(loc);
          if (x !== undefined) return t.dest === loc ? `<td class="is-last">${RT.hm(x)}</td>` : `<td>${RT.hm(x)}</td>`;
          return r > index[i][0] && r < index[i][1] ? `<td class="is-pass"><span aria-hidden="true">↓</span><span class="sr-only">does not stop</span></td>` : "<td></td>";
        }).join("")}</tr>`;
      });
      scroll.innerHTML = `<table class="tt-table"><caption class="sr-only">${esc(l.title)} towards ${esc(name(dir.dest))}</caption><thead><tr><th scope="col">${words[0][0].toUpperCase() + words[0].slice(1)}</th>${trips.map((t) => `<th scope="col"><span class="tt-tag"></span>${esc(t.no)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
      scroll.setAttribute("aria-label", `Times towards ${name(dir.dest)}, scrolls sideways`);
      select.innerHTML = dir.main.filter((s) => S.from(dir, s).length).map((s) => `<option value="${s}">${esc(name(s))}</option>`).join("");
      if (![...select.options].some((o) => o.value === at)) at = S.mainStation(dir);
      select.value = at;
      tabs.forEach((b, i) => b.setAttribute("aria-pressed", String(dirs[i] === dir)));
      marked = -1;
    }
    /** Marks the first trip from the chosen time, or the next one from now. */
    function mark(jump) {
      const sec = from ?? RT.clock().sec, list = S.from(dir, at), hit = list.find((x) => x.t >= sec), i = hit ? dir.trips.indexOf(hit.trip) : -1;
      const t = scroll.querySelector("table");
      if (i !== marked) {
        for (const c of t.querySelectorAll(".is-mark")) { c.classList.remove("is-mark"); const tag = c.querySelector(".tt-tag"); if (tag) tag.textContent = ""; }
        if (i >= 0) for (const r of t.rows) r.cells[i + 1].classList.add("is-mark");
        marked = i;
      }
      if (i >= 0) t.rows[0].cells[i + 1].querySelector(".tt-tag").textContent = from === null ? "Next" : `${RT.hm(from)}`;
      const line1 = hit ? `${from === null ? `Next ${words[0]}` : `First ${words[0]} at or after ${RT.hm(from)}`} from ${esc(name(at))}: <strong>${RT.hm(hit.t)}</strong> to ${esc(name(hit.trip.dest))}, number ${esc(hit.trip.no)}.`
        : `No ${from === null ? "more " : ""}${words[1]} from ${esc(name(at))} ${from === null ? "for now" : `after ${RT.hm(from)}`}. The first one in the morning leaves at <strong>${RT.hm(list[0].t)}</strong>.`;
      S.put(status, line1);
      if (jump) {
        const cell = t.rows[0].cells[i >= 0 ? i + 1 : t.rows[0].cells.length - 1];
        scroll.scrollLeft = cell.offsetLeft - t.rows[0].cells[0].offsetWidth - (i > 0 ? cell.offsetWidth : 0);
      }
    }
    function address() {
      const u = new URL(location.href);
      u.searchParams.set("line", line); u.searchParams.set("dir", String(dirs.indexOf(dir) + 1));
      from === null ? u.searchParams.delete("from") : u.searchParams.set("from", RT.hm(from));
      try { history.replaceState(null, "", u); } catch { /* not allowed when opened from disk in some browsers */ }
    }
    tabs.forEach((b) => b.addEventListener("click", () => { dir = dirs[+b.dataset.dir]; at = S.mainStation(dir); table(); mark(true); address(); }));
    main.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const t = S.parseTime(time.value);
      time.setAttribute("aria-invalid", String(t === null));
      if (t === null) { S.put(status, "Enter a time such as 16:00."); time.focus(); return; }
      from = t; time.value = RT.hm(t); mark(true); address();
    });
    select.addEventListener("change", () => { at = select.value; mark(true); });
    main.querySelector("#tt-now").addEventListener("click", () => { from = null; time.value = ""; time.removeAttribute("aria-invalid"); mark(true); address(); });
    if (from !== null) time.value = RT.hm(from);
    table(); mark(true);
    RT.every(15000, () => { if (from === null && time.getAttribute("aria-invalid") !== "true") mark(false); });
  }
})();
