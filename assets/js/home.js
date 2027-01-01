/* Front page widgets. Everything shown is worked out from RT (core.js). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), esc = RT.esc, NEXT_DAY = 28 * 3600; // 04:00 of the next service day
  const VEHICLE = { metro: ["train", "trains"], tram: ["tram", "trams"], rail: ["train", "trains"], shuttle: ["train", "trains"] };
  const remember = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  /** Replaces HTML only when it changed, so nothing flickers. None of these parts holds a link or a control. */
  const paint = (el, html) => { if (el._html !== html) { el._html = html; el.innerHTML = html; } };

  const keyDate = (key) => { const [y, m, d] = String(key).split("-").map(Number); return new Date(y, m - 1, d); };
  /** "9 January", with the year when it is not this year */
  const shortDate = (key) => { const d = keyDate(key), sameYear = d.getFullYear() === RT.now().getFullYear(); return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: sameYear ? undefined : "numeric" }); };
  const range = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? `${keyDate(a).getDate()} to ${shortDate(b)}` : `${shortDate(a)} to ${shortDate(b)}`);
  const weekday = (key) => keyDate(key).toLocaleDateString("en-GB", { weekday: "long" });
  const badges = (lines) => (lines && lines.length ? `<span class="badges">${lines.map((l) => RT.badge(l)).join("")}</span>` : "");

  /* first and last times of each line and network, from the timetable */
  const span = (trips) => trips.reduce((s, t) => ({ first: Math.min(s.first, t.start), last: Math.max(s.last, t.end) }), { first: Infinity, last: -Infinity });
  const lineSpan = {}, modeSpan = {};
  for (const l in RT.lines) lineSpan[l] = span(RT.trips.filter((t) => t.line === l));
  for (const m in RT.modes) modeSpan[m] = span(RT.trips.filter((t) => RT.lines[t.line].mode === m));
  const running = (s, sec) => sec >= s.first && sec <= s.last;

  /* ---------------------------------------------------------------- trip planner */
  const from = RT.stationPicker($("from")), to = RT.stationPicker($("to"));
  const dayInput = $("day"), hour = $("hour"), minute = $("minute"), error = $("plan-error");
  let by = "now", touched = false;
  const two = (n) => String(n).padStart(2, "0");
  for (let h = 0; h < 24; h++) hour.append(RT.el("option", { value: two(h) }, two(h)));
  for (let m = 0; m < 60; m += 5) minute.append(RT.el("option", { value: two(m) }, two(m)));

  function suggestTime() {
    const d = RT.now();
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5 + (by === "arrive" ? 60 : 0), 0, 0);
    dayInput.value = RT.dateKey(d); hour.value = two(d.getHours()); minute.value = two(d.getMinutes());
  }
  function showHint() {
    if (!dayInput.value) { $("when-hint").textContent = "Choose a date."; return; }
    const d = keyDate(dayInput.value); d.setHours(Number(hour.value), Number(minute.value));
    const serviceDay = RT.at(d).day, parts = [`${RT.longDate(dayInput.value)}, ${hour.value}:${minute.value}.`];
    if (serviceDay !== dayInput.value) parts.push(`This is in the night from ${weekday(serviceDay)} to ${weekday(dayInput.value)}.`);
    $("when-hint").textContent = parts.join(" ");
  }
  function complain(text, input) {
    for (const i of [$("from"), $("to"), dayInput]) i.removeAttribute("aria-invalid");
    error.textContent = text;
    if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
  }
  $("when").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    by = b.dataset.by;
    for (const x of $("when").children) x.setAttribute("aria-pressed", String(x === b));
    $("when-fields").hidden = by === "now";
    if (by !== "now") { if (!touched) suggestTime(); dayInput.min = RT.dateKey(RT.now()); showHint(); }
  });
  for (const i of [dayInput, hour, minute]) i.addEventListener("change", () => { touched = true; showHint(); });
  $("swap").addEventListener("click", () => { const a = from.value, b = to.value; from.set(b, true); to.set(a, true); });
  $("planner").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!from.value) return complain($("from").value.trim() ? "Choose a station from the list to travel from." : "Enter where you travel from.", $("from"));
    if (!to.value) return complain($("to").value.trim() ? "Choose a station from the list to travel to." : "Enter where you travel to.", $("to"));
    if (from.value === to.value) return complain("Choose two different stations.", $("to"));
    if (by !== "now" && !dayInput.value) return complain("Choose a date.", dayInput);
    complain("");
    const q = new URLSearchParams({ from: from.value, to: to.value });
    let url = `plan.html?${q}`;
    if (by !== "now") url += `&day=${dayInput.value}&time=${hour.value}:${minute.value}&by=${by}`;
    location.href = url;
  });

  /* ---------------------------------------------------------------- service now */
  const RANK = { major: 0, minor: 1 }, rank = (a) => RANK[a.severity] ?? (a.type === "accessibility" ? 2 : 3);
  const LEVEL = ["Major disruption", "Minor disruption"], TONE = ["major", "minor"];
  function until(a) {
    if (a.to === null || a.to === undefined || a.to === "") return "";
    if (typeof a.to === "number") return a.simulated ? "" : `Expected to last until about ${RT.hm(a.to)}.`;
    return a.to === RT.clock().day ? "Until the end of today." : `Until ${shortDate(a.to)}.`;
  }
  function alertItem(a) {
    const r = rank(a), lines = a.lines || [];
    const title = lines.length === 1 && a.title.startsWith(`${lines[0]}: `) ? cap(a.title.slice(lines[0].length + 2)) : a.title;
    return `<li class="${TONE[r]}"><div class="item-tags">${badges(lines)}<span class="pill ${TONE[r]}">${LEVEL[r]}</span></div><h3>${esc(title)}</h3><p>${esc(a.summary)}</p>${until(a) ? `<p class="until">${until(a)}</p>` : ""}</li>`;
  }
  /** Notices that do not disrupt the service: one line each. */
  const noticeItem = (a) => `<li>${esc(a.title)} ${badges(a.lines)}</li>`;
  const TICK = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#1d7a46"/><path d="m6.5 12.5 3.7 3.7 7.3-8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let known = null;
  function drawAlerts() {
    const all = RT.alerts().sort((a, b) => rank(a) - rank(b) || (b.minutes || 0) - (a.minutes || 0)), bad = all.filter((a) => rank(a) < 2);
    const sec = RT.clock().sec, allRun = Object.values(lineSpan).every((s) => running(s, sec));
    const shown = bad.slice(0, 3), notices = all.slice(bad.length, bad.length + Math.max(1, 3 - shown.length)), more = all.length - shown.length - notices.length;
    let html = "";
    if (!bad.length) html += `<div class="all-good">${TICK}<div><strong>${allRun ? "Good service on all lines" : "No disruptions"}</strong><p>${allRun ? "There are no disruptions at the moment." : "Some lines are not running at this hour. See the line status for their first trains."}</p></div></div>`;
    if (shown.length) html += `<ul class="service-list">${shown.map(alertItem).join("")}</ul>`;
    if (notices.length) html += `<h3 class="notices-head">Also good to know</h3><ul class="notice-list">${notices.map(noticeItem).join("")}</ul>`;
    paint($("alerts"), html);
    $("alerts-more").textContent = more > 0 ? `All service notices (${more} more)` : "All service notices";
    // Tell screen readers about a new disruption, not about what was there when the page opened.
    const ids = new Set(bad.map((a) => a.id)), fresh = known ? bad.filter((a) => !known.has(a.id)) : [];
    if (fresh.length) $("alerts-live").textContent = `New disruption. ${fresh.map((a) => a.title).join(". ")}`;
    known = ids;
  }

  /* ---------------------------------------------------------------- line status */
  const pills = {};
  for (const mode in RT.modes) {
    const lines = Object.values(RT.lines).filter((l) => l.mode === mode); if (!lines.length) continue;
    const list = RT.el("ul.line-list");
    for (const l of lines) {
      pills[l.code] = RT.el("span.pill");
      list.append(RT.el("li", {}, RT.el("a", { href: `lines.html?line=${l.code}` }, RT.el("span", { html: RT.badge(l.code) }), RT.el("span.ends", {}, l.termini.map((s) => RT.stations[s].name).join(" – ")), pills[l.code])));
    }
    $("lines").append(RT.el("div.line-group", {}, RT.el("h3", { html: `${RT.modeIcon(mode, 16)}<span>${esc(RT.modes[mode])}</span>` }), list));
  }
  function drawLines() {
    const sec = RT.clock().sec;
    for (const code in pills) {
      const { level, alerts } = RT.lineStatus(code), s = lineSpan[code], worst = alerts.filter((a) => a.severity === level), delay = worst.length && worst.every((a) => a.type === "delay");
      let text, tone = level;
      if (level !== "good") text = `${cap(level)} ${delay ? "delays" : "disruption"}`;
      else if (running(s, sec)) text = "Good service";
      else { text = `First ${VEHICLE[RT.lines[code].mode][0]} ${RT.hm(s.first)}`; tone = ""; }
      if (pills[code].textContent !== text) { pills[code].textContent = text; pills[code].className = `pill ${tone}`; }
    }
  }

  /* ---------------------------------------------------------------- next departures */
  const KEY = "rt-home-station";
  let station = RT.stations[remember.get(KEY)] ? remember.get(KEY) : "RCS";
  const depInput = $("dep-station");
  const depPicker = RT.stationPicker(depInput, (s) => { if (s) { station = s.code; remember.set(KEY, station); drawDepartures(); } });
  depPicker.set(station, true);
  // Left empty or without a match: go back to the station that is shown.
  depInput.addEventListener("blur", () => { if (!depPicker.value) depPicker.set(station, true); });

  function drawDepartures() {
    const { sec } = RT.clock(), name = RT.stations[station].name, list = RT.departures(station, { limit: 8, horizon: 12 * 3600, live: true });
    const note = $("dep-note"), first = list[0];
    const text = first && first.sched >= NEXT_DAY ? "The last departure of today has left. These are the first of the morning." : "";
    note.textContent = text; note.hidden = !text;
    $("dep-more").href = `stations.html?s=${station}`; $("dep-more").textContent = `All departures from ${name}`;
    if (!list.length) return paint($("departures"), `<p class="empty-state">There are no departures from ${esc(name)} in the next hours.</p>`);
    const rows = list.map((d) => {
      const wait = d.expected - sec, late = !d.pending && d.delay >= 60;
      const time = d.pending ? `<span class="sr-only">Planned </span><span class="struck">${RT.hm(d.sched)}</span> <span class="sr-only">expected </span><b>-</b>` : late ? `<span class="sr-only">Planned </span><span class="struck">${RT.hm(d.sched)}</span> <span class="sr-only">expected </span><b>${RT.hm(d.expected)}</b>` : RT.hm(d.sched);
      const state = d.pending ? (d.delay >= 60 ? RT.delayText(d.delay) : "Delayed") : RT.delayText(d.delay);
      return `<tr><td>${RT.badge(d.line)}</td><td class="dest">${esc(RT.stations[d.dest].name)}</td><td class="num">${d.track ? esc(d.track) : '<span aria-hidden="true">–</span><span class="sr-only">No platform number</span>'}</td><td class="time num">${time}${d.pending || late || wait < 3600 ? `<span class="state ${late || d.pending ? "late" : "ontime"}">${state}</span>` : ""}</td><td class="in num">${d.pending ? "-" : wait < 45 ? "Now" : RT.duration(wait)}</td></tr>`;
    });
    paint($("departures"), `<table class="dep-table"><caption class="sr-only">Next departures from ${esc(name)}</caption><thead><tr><th scope="col">Line</th><th scope="col">Destination</th><th scope="col">Platform</th><th scope="col">Time</th><th scope="col">Leaves in</th></tr></thead><tbody>${rows.join("")}</tbody></table>`);
  }

  /* ---------------------------------------------------------------- planned works */
  function drawWorks() {
    const { current, upcoming } = RT.works(), day = RT.clock().day, list = [...current, ...upcoming].filter((w) => !(day === "2026-12-31" && w.last && (w.lines || []).includes("T1"))).slice(0, 3);
    if (!list.length) return paint($("works"), '<p class="muted">No works are planned at the moment.</p>');
    paint($("works"), `<ul class="works-list">${list.map((w) => {
      const now = !w.from || w.from <= day, from = w.from ? shortDate(w.from) : "", to = w.to ? shortDate(w.to) : "";
      const dates = w.from && w.from === w.to ? from : now ? (to ? `Until ${to}` : "Until further notice") : to ? range(w.from, w.to) : `From ${from}`;
      return `<li><div class="item-tags">${badges(w.lines)}<span class="pill${now ? " info" : ""}">${now ? "Now" : "Coming up"}</span></div><h3>${esc(w.title)}</h3><p class="dates">${esc(dates)}${w.times ? `. ${esc(w.times)}` : ""}</p><p>${esc(w.summary)}</p></li>`;
    }).join("")}</ul>`);
  }

  /* ---------------------------------------------------------------- network now */
  function drawNetwork() {
    const { sec } = RT.clock(), count = {}, late = {};
    for (const p of RT.positions(sec)) { const m = RT.lines[p.line].mode; count[m] = (count[m] || 0) + 1; if (p.delay >= 60) late[m] = (late[m] || 0) + 1; }
    paint($("network-now"), Object.keys(RT.modes).map((m) => {
      const n = count[m] || 0, s = modeSpan[m];
      return `<div><dt>${RT.modeIcon(m, 18)}<span>${esc(RT.modes[m])}</span></dt><dd class="count"><b>${n}</b> ${VEHICLE[m][n === 1 ? 0 : 1]}</dd><dd>${n ? (late[m] ? `${late[m]} running late` : "All on time") : running(s, sec) ? "None on the way" : "Not running now"}</dd><dd>Runs ${RT.hm(s.first)} to ${RT.hm(s.last)}</dd></div>`;
    }).join(""));
  }

  /* ---------------------------------------------------------------- the rest */
  $("pdf-links").innerHTML = Object.values(RT.lines).map((l) => `<a href="${esc(l.pdf)}" aria-label="${esc(l.title)} timetable (PDF)">${RT.badge(l.code)}</a>`).join("");
  RT.every(10000, () => { drawDepartures(); drawNetwork(); });
  RT.every(15000, () => { drawAlerts(); drawLines(); });
  RT.every(60000, drawWorks);
})();
