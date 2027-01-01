/* Service status: every line now, disruptions, notices and what ended earlier today. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), esc = RT.esc, codes = Object.keys(RT.lines);
  const MODES = ["metro", "tram", "rail", "shuttle"], VEHICLE = { metro: "trains", tram: "trams", rail: "trains", shuttle: "trains" };
  const query = new URLSearchParams(location.search), asked = (query.get("line") || "").trim().toUpperCase();
  const filter = { mode: "all", line: RT.lines[asked] ? asked : null };
  let message = asked && !filter.line ? `There is no line called ${asked}. All lines are shown.` : "";

  /* first and last moment that a line runs */
  const hours = {};
  for (const t of RT.trips) { const h = (hours[t.line] = hours[t.line] || { from: t.start, to: t.end }); h.from = Math.min(h.from, t.start); h.to = Math.max(h.to, t.end); }

  const shown = (line) => (filter.line ? line === filter.line : filter.mode === "all" || RT.lines[line].mode === filter.mode);
  const fits = (n) => !n.lines.length || n.lines.some(shown);
  const badges = (lines) => `<span class="badges">${lines.map((l) => RT.badge(l, { link: true })).join("")}</span>`;
  const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const date = (key, year) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}) }); };
  const listed = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
  const vehicleWord = (lines) => { const tram = lines.some((x) => RT.lines[x].mode === "tram"), train = lines.some((x) => RT.lines[x].mode !== "tram"); return tram && train ? "Trains and trams" : tram ? "Trams" : "Trains"; };
  const ends = (line) => { const l = RT.lines[line], s = l.stations.filter((x) => !l.weekendOnly.includes(x) && !l.rushOnly.includes(x)); return [s[0], s[s.length - 1]].map((x) => RT.stations[x].name); };

  /* Replaces only the items that changed, so that focus and scrolling stay where they are. */
  function sync(box, items) {
    const old = new Map([...box.children].map((e) => [e.dataset.key, e]));
    items.forEach(({ key, html }, i) => {
      let e = old.get(key);
      if (!e || e.source !== html) {
        const t = document.createElement("template"); t.innerHTML = html.trim();
        const fresh = t.content.firstElementChild; fresh.dataset.key = key; fresh.source = html;
        if (e) e.replaceWith(fresh);
        e = fresh;
      }
      old.delete(key);
      if (box.children[i] !== e) box.insertBefore(e, box.children[i] || null);
    });
    old.forEach((e) => e.remove());
  }

  /* ---------------------------------------------------------------- filter */
  function drawFilter() {
    $("modes").replaceChildren(...["all", ...MODES].map((m) => RT.el("button", { type: "button", "aria-pressed": String(!filter.line && filter.mode === m), onclick: () => choose({ mode: m, line: null }), html: m === "all" ? "All" : `${RT.modeIcon(m, 16)}${esc({ rail: "Rail", shuttle: "Airport" }[m] || RT.modes[m])}` })));
    $("lines").replaceChildren(...codes.map((l) => RT.el("button", { type: "button", "data-line": l, "aria-pressed": String(filter.line === l), "aria-label": RT.lines[l].title, onclick: () => choose({ mode: "all", line: filter.line === l ? null : l }), html: RT.badge(l) })));
  }
  function choose(next) {
    const f = document.activeElement, box = f && f.closest(".tabs, .line-filter"), index = box ? [...box.children].indexOf(f) : -1;
    Object.assign(filter, next); message = "";
    const u = new URL(location.href); filter.line ? u.searchParams.set("line", filter.line) : u.searchParams.delete("line"); u.hash = "";
    try { history.replaceState(null, "", u.href.replace(/#$/, "")); } catch { /* not allowed from disk in some browsers */ }
    drawFilter(); if (index >= 0) box.children[index].focus({ preventScroll: true });
    draw();
  }

  /* ---------------------------------------------------------------- parts */
  function boardRow(line, sec, works) {
    const s = RT.lineStatus(line), h = hours[line], bad = s.alerts.find((a) => a.severity === s.level), planned = works.find((w) => w.lines.includes(line) && (w.type === "closure" || w.type === "reduced" || w.last));
    let pill, extra = "";
    if (s.level !== "good") {
      pill = `<a class="pill ${s.level}" href="#${esc(bad.id)}">${s.level === "major" ? "Major delays" : "Minor delays"}</a>`;
      if (bad.simulated) extra = bad.skip ? `Trains skip ${esc(RT.stations[bad.stations[0]].name)}` : `Delays near ${esc(RT.stations[bad.stations[0]].name)}`;
      else if (bad.minutes) extra = `About ${bad.minutes} minutes late near ${esc(RT.stations[bad.stations[0]].name)}`;
    } else if (h && (sec < h.from || sec > h.to)) {
      pill = `<span class="pill">Not running</span>`;
      extra = sec < h.from ? `First departure at ${RT.hm(h.from)}` : `Finished for today. First departure at ${RT.hm(h.from)}`;
    } else if (planned) {
      pill = `<a class="pill info" href="#${esc(planned.id)}">Planned works</a>`;
      extra = esc(planned.type === "closure" && (!planned.closed || planned.closed.includes(line)) ? `No service ${planned.affected}` : planned.summary);
    } else pill = `<span class="pill good">Good service</span>`;
    if (planned && !pill.includes(planned.id)) extra += `${extra ? ". " : ""}<a href="#${esc(planned.id)}">Planned works today</a>`;
    return `<li><span>${RT.badge(line, { link: true })}</span><a class="route" href="lines.html?line=${line}">${ends(line).map(esc).join(" &ndash; ")}</a>${pill}${extra ? `<span class="extra">${extra}</span>` : ""}</li>`;
  }

  function incident(n) {
    const line = n.lines[0], l = RT.lines[line], loc = n.stations[0];
    const others = loc ? RT.stations[loc].lines.filter((x) => !n.lines.includes(x) && !RT.lines[x].rushOnly.includes(loc) && !RT.lines[x].weekendOnly.includes(loc)) : [];
    const facts = [
      ["Since", n.simulated ? RT.hm(n.from) : n.from ? date(n.from) : ""],
      ["Expected end", n.simulated ? "Not known yet" : n.to ? date(n.to) : "Not known yet"],
      ["Cause", esc(n.cause || "")],
      [n.simulated ? "Near" : "Stations", n.stations.map(RT.stationLink).join(", ")],
      ["Affects", n.simulated ? (n.skip ? `All trains that call at ${esc(RT.stations[loc].name)}` : n.slow ? `${vehicleWord(n.lines)} on ${n.lines.map(RT.lineName).join(", ")} run slower through ${esc(RT.stations[loc].name)}` : n.hold ? `${vehicleWord(n.lines)} on ${n.lines.map(RT.lineName).join(", ")}, in both directions` : `${RT.lines[line].mode === "tram" ? "Tram" : "Train"} ${n.train}, and ${VEHICLE[l.mode]} behind it`) : ""],
      ["Other lines", others.length ? `${badges(others)} also ${others.length === 1 ? "stops" : "stop"} at ${esc(RT.stations[loc].name)}` : ""],
    ].filter((f) => f[1]);
    return `<article class="alert item ${esc(n.severity)}" id="${esc(n.id)}" tabindex="-1">
      <div class="item-head">${badges(n.lines)}<h3>${esc(upper(n.title.replace(/^.*?: /, "")))}</h3><span class="pill ${esc(n.severity)}">${n.severity === "major" ? "Major" : "Minor"}</span></div>
      ${n.simulated ? "" : `<p>${esc(n.summary)}</p>${n.body ? `<p>${esc(n.body)}</p>` : ""}`}
      <dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <p>${n.simulated ? "Allow extra time, and check your connection if you have to change." : ""}</p>
      <div class="actions"><a class="btn small" href="maps.html?live=${line}#live">See ${RT.lineName(line)} on the live map</a><a class="btn small" href="plan.html">Plan another route</a></div>
    </article>`;
  }

  const notice = (n) => `<article class="alert item" id="${esc(n.id)}" tabindex="-1">
      <div class="item-head">${badges(n.lines)}</div><h3>${esc(n.title)}</h3>
      <p>${esc(n.summary)}</p>${n.body ? `<p>${esc(n.body)}</p>` : ""}
      ${n.stations.length && n.stations.length < 4 ? `<p class="small">Stations: ${n.stations.map(RT.stationLink).join(", ")}</p>` : ""}
    </article>`;

  const work = (w) => `<article class="alert item" id="${esc(w.id)}" tabindex="-1">
      <div class="item-head">${badges(w.lines)}<h3><a href="works.html#${esc(w.id)}">${esc(w.title)}</a></h3></div>
      <p>${esc(w.summary)}</p><p class="dates">${esc(w.times || "")}${w.to ? `, until ${date(w.to)}` : ""}</p>
    </article>`;

  function ended(n, sec) {
    return `<div class="ended item" id="${esc(n.id)}" tabindex="-1"><span class="span">${RT.hm(n.from)} &ndash; ${RT.hm(n.to)}</span><span class="badges">${n.lines.map((line) => RT.badge(line, { link: true })).join("")}</span>
      <span class="text">${n.skip ? `${vehicleWord(n.lines)} skipped ${esc(RT.stations[n.stations[0]].name)}. ` : n.slow ? `${vehicleWord(n.lines)} ran slower near ${esc(RT.stations[n.stations[0]].name)}. ` : `About ${n.minutes} minutes late near ${esc(RT.stations[n.stations[0]].name)}. `}${n.cause ? `Cause: ${esc(n.cause.toLowerCase())}.` : ""}</span></div>`;
  }

  const TICK = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1d7a46"/><path d="m6.5 12.5 3.6 3.6 7.4-8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  /* ---------------------------------------------------------------- draw */
  function draw() {
    const c = RT.clock(), all = RT.alerts(), bad = all.filter((a) => a.severity !== "info"), works = RT.works().current;
    const running = codes.filter((l) => hours[l] && c.sec >= hours[l].from && c.sec <= hours[l].to);
    $("updated").textContent = RT.now().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

    const cuts = (w) => w.type === "closure" || w.type === "reduced" || !!w.last, row = (lines) => `<span class="badges">${lines.map((l) => RT.badge(l)).join("")}</span>`;
    works.sort((a, b) => cuts(b) - cuts(a));
    const badLines = codes.filter((l) => bad.some((a) => a.lines.includes(l))), cutLines = codes.filter((l) => works.some((w) => cuts(w) && w.lines.includes(l)));
    const rest = badLines.length + cutLines.length < codes.length ? `<span class="rest">Good service on other lines</span>` : "";
    const overall = badLines.length ? `<span class="mark"></span><span>Delays on</span> ${row(badLines)}${cutLines.length ? `<span>Planned works on</span> ${row(cutLines)}` : ""}${rest}`
      : cutLines.length && running.length ? `<span class="mark"></span><span>No delays. Planned works on</span> ${row(cutLines)}${rest}`
      : running.length ? `<span class="mark"></span><span>${running.length === codes.length ? "Good service on all lines" : "Good service on all lines that are running now"}</span>`
      : `<span>No lines are running now. The first departure is at ${RT.hm(Math.min(...codes.map((l) => hours[l].from)))}.</span>`;
    if ($("overall").source !== overall) { $("overall").innerHTML = $("overall").source = overall; $("overall").className = `overall${badLines.length ? " is-bad" : ""}`; }

    sync($("board"), MODES.map((m) => [m, codes.filter((l) => RT.lines[l].mode === m && shown(l))]).filter(([, l]) => l.length)
      .map(([m, lines]) => ({ key: m, html: `<div><h3>${RT.modeIcon(m, 16)}${esc(RT.modes[m])}</h3><ul>${lines.map((l) => boardRow(l, c.sec, works)).join("")}</ul></div>` })));

    const now = bad.filter(fits).sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "major" ? -1 : 1));
    const scope = filter.line ? `on ${RT.lineName(filter.line)}` : filter.mode === "all" ? "" : `on the ${filter.mode === "rail" ? "regional rail" : filter.mode} network`;
    sync($("now"), now.length ? now.map((n) => ({ key: n.id, html: incident(n) }))
      : [{ key: "none", html: `<div class="card good-state">${TICK}<div><p><strong>No disruptions ${scope || "now"}</strong></p><p class="muted">${running.some(shown) ? (works.some((w) => fits(w) && (w.type === "closure" || w.type === "reduced" || w.last)) ? "There are planned works today: see below." : "Everything runs to the timetable.") : "There is no service at this time of night."}</p></div></div>` }]);

    const today = works.filter(fits);
    $("works-section").hidden = !today.length;
    sync($("works"), today.map((w) => ({ key: w.id, html: work(w) })));

    const info = all.filter((a) => a.severity === "info" && fits(a));
    sync($("notices"), info.length ? info.map((n) => ({ key: n.id, html: notice(n) })) : [{ key: "none", html: `<p class="quiet">No other notices ${scope || "now"}.</p>` }]);

    const past = (RT.simulatesDelays() ? RT.incidents(c.day) : []).filter((i) => i.to < c.sec && fits(i)).sort((a, b) => b.to - a.to);
    sync($("earlier"), past.length ? past.map((n) => ({ key: n.id, html: ended(n, c.sec) })) : [{ key: "none", html: `<p class="quiet">No disruptions ${scope ? `${scope} ` : ""}have ended today.</p>` }]);

    $("message").hidden = !message; if ($("message").textContent !== message) $("message").textContent = message;
  }

  /* A link to one item, such as alerts.html#new-timetable-2027 */
  function goTo() {
    let id; try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    if (!id || id === "main") return;
    let e = $(id);
    if (!e && (filter.line || filter.mode !== "all")) { Object.assign(filter, { mode: "all", line: null }); drawFilter(); draw(); e = $(id); }
    if (!e) { message = "This notice is no longer current. Here is the service now."; draw(); return; }
    if (!e.classList.contains("item")) return;
    e.scrollIntoView({ block: "start" }); e.focus({ preventScroll: true });
  }

  drawFilter();
  RT.every(15000, draw);
  addEventListener("hashchange", goTo);
  addEventListener("load", goTo);
})();
