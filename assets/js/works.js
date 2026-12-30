/* Planned works: what is on now, what comes next, what is finished, and a month calendar. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), esc = RT.esc, codes = Object.keys(RT.lines);
  const MODES = ["metro", "tram", "rail", "shuttle"];
  const query = new URLSearchParams(location.search), asked = (query.get("line") || "").trim().toUpperCase();
  const filter = { mode: "all", line: RT.lines[asked] ? asked : null };
  let message = asked && !filter.line ? `There is no line called ${asked}. All lines are shown.` : "";
  let month = RT.clock().day.slice(0, 7), drawnDay = null;

  /* ---------------------------------------------------------------- dates and words */
  const parts = (key) => key.split("-").map(Number), day = (key) => { const [y, m, d] = parts(key); return new Date(y, m - 1, d); };
  const show = (key, o) => day(key).toLocaleDateString("en-GB", o);
  const between = (a, b) => Math.round((day(b) - day(a)) / 864e5);
  const thisYear = () => RT.clock().day.slice(0, 4);
  function range(w) {
    const y = w.to.slice(0, 4) !== thisYear() ? { year: "numeric" } : {}, end = show(w.to, { day: "numeric", month: "short", ...y });
    if (w.from === w.to) return end;
    if (w.from.slice(0, 7) === w.to.slice(0, 7)) return `${parts(w.from)[2]} &ndash; ${end}`;
    return `${show(w.from, { day: "numeric", month: "short", ...(between(w.from, w.to) > 300 ? { year: "numeric" } : {}) })} &ndash; ${end}`;
  }
  const weekdays = (w) => (w.from === w.to ? show(w.from, { weekday: "long" }) : between(w.from, w.to) < 7 ? `${show(w.from, { weekday: "short" })} to ${show(w.to, { weekday: "short" })}` : "");
  function distance(n) {
    if (n === 1) return "Starts tomorrow";
    if (n < 14) return `Starts in ${n} days`;
    return n < 61 ? `Starts in ${Math.round(n / 7)} weeks` : `Starts in ${Math.round(n / 30.4)} months`;
  }
  function left(n) {
    if (n === 0) return "Last day today";
    if (n < 7) return n === 1 ? "Until tomorrow" : `${n} more days`;
    const weeks = Math.round(n / 7); return weeks === 1 ? "1 more week" : `${weeks} more weeks`;
  }
  /** The title without the line in front, for places that show the badge. */
  const title = (w) => { const s = w.title.replace(/^[MTR]+\d( and [MTR]+\d)*: /, ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  const vehicles = (w) => { const m = new Set(w.lines.map((l) => RT.lines[l].mode)); return m.size === 1 && m.has("tram") ? "trams" : "trains"; };
  const kind = (w) => ({ closure: `No ${vehicles(w)} on a section`, reduced: `Fewer ${vehicles(w)}`, station: "Station works", night: w.last ? `Last ${vehicles(w)} at ${w.last}` : `Night work, all ${vehicles(w)} run` })[w.type] || "Works";
  const short = (w) => ({ closure: `No ${vehicles(w)}`, reduced: `Fewer ${vehicles(w)}`, station: "Station", night: "Night" })[w.type] || "Works";
  const badges = (lines, link) => `<span class="badges">${lines.map((l) => RT.badge(l, { link })).join("")}</span>`;
  const fits = (w) => w.lines.some((l) => (filter.line ? l === filter.line : filter.mode === "all" || RT.lines[l].mode === filter.mode));
  const scope = () => (filter.line ? ` on ${RT.lineName(filter.line)}` : filter.mode === "all" ? "" : ` on the ${filter.mode === "rail" ? "regional rail" : filter.mode} network`);

  /* ---------------------------------------------------------------- filter */
  function drawFilter() {
    $("modes").replaceChildren(...["all", ...MODES].map((m) => RT.el("button", { type: "button", "aria-pressed": String(!filter.line && filter.mode === m), onclick: () => choose({ mode: m, line: null }), html: m === "all" ? "All" : `${RT.modeIcon(m, 16)}${esc({ rail: "Rail", shuttle: "Airport" }[m] || RT.modes[m])}` })));
    $("lines").replaceChildren(...codes.map((l) => RT.el("button", { type: "button", "aria-pressed": String(filter.line === l), "aria-label": RT.lines[l].title, onclick: () => choose({ mode: "all", line: filter.line === l ? null : l }), html: RT.badge(l) })));
  }
  function choose(next) {
    const f = document.activeElement, box = f && f.closest(".tabs, .line-filter"), index = box ? [...box.children].indexOf(f) : -1;
    Object.assign(filter, next); message = "";
    const u = new URL(location.href); filter.line ? u.searchParams.set("line", filter.line) : u.searchParams.delete("line"); u.hash = "";
    try { history.replaceState(null, "", u.href.replace(/#$/, "")); } catch { /* not allowed from disk in some browsers */ }
    drawFilter(); if (index >= 0) box.children[index].focus({ preventScroll: true });
    draw();
  }

  /* ---------------------------------------------------------------- list */
  function item(w, when, today) {
    const note = when === "current" ? left(between(today, w.to)) : when === "upcoming" ? distance(between(today, w.from)) : "";
    const facts = [["Dates", `${RT.longDate(w.from)}${w.from === w.to ? "" : ` to ${RT.longDate(w.to)}`}`], ["Times", esc(w.times)], ["Section", esc(w.affected)], ["Replacement bus", w.replacement ? "Yes" : ""],
      ["Lines", badges(w.lines, true)], ["Stations", w.stations.map(RT.stationLink).join(", ")]].filter((f) => f[1]);
    return `<article class="item ${esc(w.type)}" id="${esc(w.id)}" tabindex="-1">
      <div class="when"><strong>${range(w)}</strong>${weekdays(w) ? `<span>${weekdays(w)}</span>` : ""}${w.times && when !== "past" ? `<span>${esc(w.times)}</span>` : ""}${note ? `<span>${note}</span>` : ""}</div>
      <div><div class="top">${badges(w.lines, true)}<span class="kind">${when === "past" ? "Finished" : kind(w)}</span></div>
        <h3>${esc(title(w))}</h3><p>${esc(w.summary)}</p>
        ${when === "past" ? "" : `<p class="do"><strong>What to do:</strong> ${esc(w.alternative)}</p>
        <details><summary>Details<span class="sr-only"> of ${esc(w.title)}</span></summary><p>${esc(w.body)}</p>
          <dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></details>`}
      </div></article>`;
  }
  function list(box, works, when, today, empty) {
    const open = new Set([...box.querySelectorAll("details[open]")].map((d) => d.closest(".item").id));
    box.innerHTML = works.length ? works.map((w) => item(w, when, today)).join("") : `<p class="quiet">${empty}</p>`;
    open.forEach((id) => { const d = box.querySelector(`#${CSS.escape(id)} details`); if (d) d.open = true; });
  }

  /* ---------------------------------------------------------------- calendar */
  const monthName = (key, o) => show(`${key}-01`, o || { month: "long", year: "numeric" });
  const shift = (key, n) => { const [y, m] = parts(key), t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
  function monthsWith(works) {
    const out = new Set();
    for (const w of works) for (let m = w.from.slice(0, 7); m <= w.to.slice(0, 7); m = shift(m, 1)) out.add(m);
    return [...out].sort();
  }
  function drawCalendar() {
    const today = RT.clock().day, W = RT.works(), works = [...W.past, ...W.current, ...W.upcoming].filter(fits), now = today.slice(0, 7);
    const months = monthsWith(works), all = [...months, now].sort(), first = all[0], last = all[all.length - 1];
    if (month < first) month = first; if (month > last) month = last;
    $("month").textContent = monthName(month);
    $("previous").disabled = month <= first; $("next").disabled = month >= last;
    const start = `${month}-01`, lead = (day(start).getDay() + 6) % 7, weeks = [];
    for (let monday = RT.addDays(start, -lead); monday.slice(0, 7) <= month; monday = RT.addDays(monday, 7)) {
      const sunday = RT.addDays(monday, 6), rows = [];
      const bars = works.filter((w) => w.from <= sunday && w.to >= monday).map((w) => {
        const a = Math.max(0, between(monday, w.from)), b = Math.min(6, between(monday, w.to));
        let r = rows.findIndex((end) => end < a); if (r < 0) r = rows.length; rows[r] = b;
        return `<a class="bar-item ${esc(w.type)}${w.from < monday ? " from-before" : ""}" href="#${esc(w.id)}" style="grid-column:${a + 1} / ${b + 2};grid-row:${r + 2}" title="${esc(w.title)}" aria-label="${esc(`${w.title}, ${show(w.from, { day: "numeric", month: "long" })} to ${show(w.to, { day: "numeric", month: "long" })}`)}">${badges(w.lines)}<span class="label">${esc(short(w))}</span></a>`;
      });
      const days = Array.from({ length: 7 }, (_, i) => { const k = RT.addDays(monday, i), c = k === today ? " today" : k.slice(0, 7) !== month ? " other" : ""; return `<span class="day${c}" style="grid-column:${i + 1}"${k === today ? ' aria-label="Today"' : ""}><span>${parts(k)[2]}</span></span>`; });
      weeks.push(`<div class="week" role="group" aria-label="Week of ${show(monday, { day: "numeric", month: "long" })}">${days.join("")}${bars.join("")}</div>`);
    }
    $("weeks").innerHTML = `<div class="names" aria-hidden="true">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<span>${d}</span>`).join("")}</div>${weeks.join("")}`;
    const focus = $("months").contains(document.activeElement) ? document.activeElement.dataset.month : null;
    $("months").replaceChildren(...months.map((m) => RT.el("button", { type: "button", "data-month": m, "aria-pressed": String(m === month), "aria-label": monthName(m), onclick: () => { month = m; drawCalendar(); } }, monthName(m, { month: "short", ...(m.slice(0, 4) !== now.slice(0, 4) ? { year: "numeric" } : {}) }))));
    const again = focus && $("months").querySelector(`[data-month="${focus}"]`); if (again) again.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------- draw */
  function draw() {
    const today = (drawnDay = RT.clock().day), W = RT.works(), current = W.current.filter(fits), upcoming = W.upcoming.filter(fits), past = W.past.filter(fits).reverse(), s = scope();
    const changes = (w) => w.type === "closure" || w.type === "reduced" || !!w.last, next = upcoming.find(changes), cuts = current.filter(changes);
    $("overview").textContent = (cuts.length ? `Today: ${cuts.map((w) => w.summary).join(" ")}` : `No works change the service${s} today.`) + (next ? ` Next, ${range(next).replace("&ndash;", "to")}: ${next.summary}` : "");
    list($("current"), current, "current", today, `No works${s} today.`);
    list($("upcoming"), upcoming, "upcoming", today, `No works are planned${s}. New works are listed here when the dates are known.`);
    list($("past"), past, "past", today, "");
    $("past-section").hidden = !past.length;
    $("message").hidden = !message; $("message").textContent = message;
    drawCalendar();
  }

  function view(v) { $("layout").dataset.view = v; for (const b of $("view").children) b.setAttribute("aria-pressed", String(b.dataset.view === v)); }
  function goTo() {
    let id; try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    if (!id || id === "main") return;
    let e = $(id);
    if (!e && (filter.line || filter.mode !== "all")) { Object.assign(filter, { mode: "all", line: null }); drawFilter(); draw(); e = $(id); }
    if (!e) { message = "These works are not listed any more. Here is what is planned now."; $("message").hidden = false; $("message").textContent = message; return; }
    if (!e.classList.contains("item")) return;
    view("list");
    const w = window.RT_NOTICES.works.find((x) => x.id === id), d = e.querySelector("details");
    if (d) d.open = true;
    if (w && !(w.from.slice(0, 7) <= month && w.to.slice(0, 7) >= month)) { month = w.from.slice(0, 7); drawCalendar(); }
    e.scrollIntoView({ block: "start" }); e.focus({ preventScroll: true });
  }

  $("previous").addEventListener("click", () => { month = shift(month, -1); drawCalendar(); });
  $("next").addEventListener("click", () => { month = shift(month, 1); drawCalendar(); });
  for (const b of $("view").children) b.addEventListener("click", () => view(b.dataset.view));
  /* a second click on the same bar has no hashchange */
  $("weeks").addEventListener("click", (e) => { const a = e.target.closest("a"); if (a && a.hash === location.hash) { e.preventDefault(); goTo(); } });
  drawFilter(); draw();
  RT.every(30000, () => { if (RT.clock().day !== drawnDay) draw(); });
  addEventListener("hashchange", goTo);
  addEventListener("load", goTo);
})();
