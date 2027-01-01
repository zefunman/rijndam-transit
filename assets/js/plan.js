/* Rijndam Transit: the trip planner page. The search itself is in planner.js.
 *
 * Address: plan.html?from=RCS&to=RDA&day=2027-01-05&time=08:15&by=depart (or by=arrive). day is a calendar date;
 * without day and time the trip leaves now, and the list keeps up with the clock.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), el = RT.el, esc = RT.esc, DAY = 86400, LATE = 60;
  const name = (loc) => RT.stations[loc].name, two = (n) => String(n).padStart(2, "0");
  const from = RT.stationPicker($("from")), to = RT.stationPicker($("to")), dayInput = $("day"), timeInput = $("time"), result = $("result");
  let by = "now", asked = null, earlier = 0, later = 0, shown = "", first = true;
  const open = new Set(), shut = new Set();

  /* ------------------------------------------------------------------ form */
  const keyDate = (key, time = "00:00") => { const [y, m, d] = key.split("-").map(Number), [h, i] = time.split(":").map(Number); return new Date(y, m - 1, d, h, i); };
  function setBy(k) {
    by = k;
    for (const b of $("when").children) b.setAttribute("aria-pressed", String(b.dataset.by === k));
    $("when-fields").hidden = k === "now";
    if (k !== "now" && (!dayInput.value || !timeInput.value)) {
      const d = RT.now(); d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5 + (k === "arrive" ? 60 : 0), 0, 0);
      dayInput.value = RT.dateKey(d); timeInput.value = `${two(d.getHours())}:${two(d.getMinutes())}`;
    }
  }
  function complain(text, input) {
    for (const i of [$("from"), $("to"), dayInput, timeInput]) i.removeAttribute("aria-invalid");
    $("plan-error").textContent = text;
    if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
  }
  $("when").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setBy(b.dataset.by); });
  $("swap").addEventListener("click", () => { const a = from.value, b = to.value; from.set(b, true); to.set(a, true); if (asked && a && b) submit(); });
  $("planner").addEventListener("submit", (e) => { e.preventDefault(); submit(); });
  function submit() {
    if (!asked && (!from.value || !to.value)) result.innerHTML = '<p class="card empty-state">Enter two stations to see the best trips, with times, platforms and changes.</p>';
    if (!from.value) return complain($("from").value.trim() ? "Choose a station from the list to travel from." : "Enter where you travel from.", $("from"));
    if (!to.value) return complain($("to").value.trim() ? "Choose a station from the list to travel to." : "Enter where you travel to.", $("to"));
    if (from.value === to.value) return complain("Choose two different stations.", $("to"));
    if (by !== "now" && !dayInput.value) return complain("Choose a date.", dayInput);
    if (by !== "now" && !timeInput.value) return complain("Choose a time.", timeInput);
    complain("");
    const q = new URLSearchParams({ from: from.value, to: to.value });
    try { history.pushState(null, "", `?${q}${by === "now" ? "" : `&day=${dayInput.value}&time=${timeInput.value}&by=${by}`}`); } catch { /* not allowed from disk in some browsers */ }
    search();
    if (innerWidth <= 900) result.scrollIntoView({ block: "start" });
  }

  /** Fills in the form from the address, and searches when it is complete. */
  function readAddress() {
    const q = new URLSearchParams(location.search), a = q.get("from"), b = q.get("to"), day = q.get("day") || "", time = q.get("time") || "";
    const known = (c) => !!c && Object.prototype.hasOwnProperty.call(RT.stations, c), wrong = [a, b].filter((c) => c && !known(c));
    const fine = /^\d{4}-\d\d-\d\d$/.test(day) && !isNaN(keyDate(day)) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
    from.set(known(a) ? a : null, true); to.set(known(b) ? b : null, true);
    dayInput.value = fine ? day : ""; timeInput.value = fine ? time : "";
    setBy(fine ? (q.get("by") === "arrive" ? "arrive" : "depart") : "now");
    asked = null;
    complain(wrong.length ? "A station in this link does not exist. Choose it from the list." : from.value && from.value === to.value ? "Choose two different stations." : "");
    if (from.value && to.value && from.value !== to.value) search(); else draw();
  }

  /* ------------------------------------------------------------------ search */
  function search() {
    asked = { from: from.value, to: to.value, by, date: dayInput.value, time: timeInput.value };
    earlier = later = 0; open.clear(); shut.clear(); shown = ""; first = true;
    draw(true);
  }

  /** The delay of a leg, known only for trains of today that leave within three hours. Null while that delay has not cleared. */
  function delayOf(leg, live, now, end) {
    if (!live || leg.dep - now >= 3 * 3600) return 0;
    const k = end ? leg.b : leg.a;
    return RT.pending(leg.trip, k, now) ? null : RT.stopDelay(leg.trip, k);
  }
  /** Adds what is known now: expected times, and changes that will not work out. */
  function withDelays(o, today, now) {
    const live = o.day === today && o.shift === 0, late = o.legs.map((l) => delayOf(l, live, now, false)), arrive = o.legs.map((l) => delayOf(l, live, now, true));
    const tight = o.transfers.map((t, i) => {
      if (late[i + 1] == null || arrive[i] == null) return { left: t.wait, missed: false, risky: false, pending: true };
      const left = t.wait + late[i + 1] - arrive[i];
      return { left, missed: left < 30, risky: left < t.need };
    });
    const depLate = late[0] == null ? RT.stopDelay(o.legs[0].trip, o.legs[0].a) : late[0];
    const arrLate = arrive[arrive.length - 1] == null ? RT.stopDelay(o.legs[o.legs.length - 1].trip, o.legs[o.legs.length - 1].b) : arrive[arrive.length - 1];
    return { ...o, live, late, arrive, tight, expDep: o.dep + depLate, expArr: o.arr + arrLate };
  }

  function find() {
    const c = RT.clock(), now = asked.by === "now", at = now ? c : RT.at(keyDate(asked.date, asked.time));
    const today = c.day, still = (o) => withDelays(o, today, c.sec).expDep >= c.sec;
    RT.applyDay(at.day);
    const r = RT.plan(asked.from, asked.to, { day: at.day, sec: at.sec, by: now ? "depart" : asked.by, earlier, later, ...(at.day === today && now ? { still } : {}) });
    const options = r.options.map((o) => withDelays(o, today, c.sec));
    RT.applyDay(today);
    return { ...r, now: c.sec, today, options };
  }

  /* ------------------------------------------------------------------ results */
  const clockTime = (planned, late) => (late == null ? `<span class="sr-only">Planned </span><s>${RT.hm(planned)}</s> <span class="sr-only">expected </span><b>-</b>` : late >= LATE ? `<span class="sr-only">Planned </span><s>${RT.hm(planned)}</s> <span class="sr-only">expected </span><b class="late">${RT.hm(planned + late)}</b>` : `<b>${RT.hm(planned)}</b>`);
  const track = (t) => (t ? `Platform ${esc(t)}` : "");
  /** The calendar date a time falls on, when it is not the date asked for. */
  function dateMark(r, sec) {
    const key = RT.addDays(r.day, Math.floor(sec / DAY)), base = asked.by === "now" ? RT.dateKey(RT.now()) : asked.date;
    return key === base ? "" : key === RT.addDays(base, 1) ? "next day" : key === RT.addDays(base, -1) ? "day before" : RT.longDate(key);
  }

  function pill(o) {
    if (!o.live) return "";
    if (o.tight.some((t) => t.missed)) return '<span class="pill major">Change missed</span>';
    if (o.tight.some((t) => t.risky)) return '<span class="pill minor">Tight change</span>';
    if (o.late.some((n) => n == null) || o.arrive.some((n) => n == null)) return '<span class="pill minor">Delayed</span>';
    const worst = Math.max(...o.late);
    return worst >= LATE ? `<span class="pill minor">${RT.delayText(worst)}</span>` : '<span class="pill good">On time</span>';
  }

  function legHtml(l, late, arrive = late) {
    const between = l.trip.stops.slice(l.a + 1, l.b).filter((s) => s.calls), n = between.length;
    const ride = `${RT.duration(l.arr - l.dep)}${n ? `, ${n} stop${n === 1 ? "" : "s"}` : ", non-stop"}`;
    return `<li class="leg" style="--line:${RT.lines[l.line].color}">
      <div class="leg-end"><span class="t num">${clockTime(l.dep, late)}</span><span class="stop">${RT.stationLink(l.from)}</span><span class="track">${track(l.track)}</span></div>
      <div class="leg-ride">${RT.badge(l.line, { link: true })} <strong>towards ${esc(name(l.dest))}</strong>
        ${n ? `<details data-leg="${l.trip.id}"><summary>${ride}</summary><ul>${between.map((s) => `<li><span class="num">${late == null ? "-" : RT.hm(s.dep + (l.dep - l.trip.stops[l.a].dep) + (late >= LATE ? late : 0))}</span> ${esc(name(s.loc))}</li>`).join("")}</ul></details>` : `<p class="muted">${ride}</p>`}</div>
      <div class="leg-end"><span class="t num">${clockTime(l.arr, arrive)}</span><span class="stop">${RT.stationLink(l.to)}</span><span class="track">${track(l.arrTrack)}</span></div></li>`;
  }
  const STOPWATCH = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="11.5" r="6.6"/><path d="M8 1.8h4M10 1.8v3M10 11.5V8M15.2 5.4l1.2 1.2"/></g></svg>';
  function changeHtml(t, tight) {
    const text = tight.pending ? "Change time not known yet." : tight.missed ? "Change will probably be missed. Take a later option." : `${tight.left < 60 ? "&lt; 1" : Math.floor(tight.left / 60)} min<span class="sr-only"> to change</span>${tight.risky ? `<span class="tight">Tight, allow about ${Math.ceil(t.need / 60)} min</span>` : ""}`;
    return `<li class="change${tight.missed ? " is-missed" : tight.risky ? " is-risky" : ""}">${STOPWATCH}<span>${text}</span></li>`;
  }

  function optionNode(o, r) {
    const isOpen = open.has(o.id), leaves = o.expDep - r.now, mark = dateMark(r, o.dep), end = o.late.length - 1;
    const soon = o.live && o.late[0] == null ? "Departure time not known yet" : o.live && leaves < 3600 ? (leaves < 45 ? "Leaves now" : `Leaves in ${RT.duration(leaves)}`) : "";
    const chain = o.legs.map((l) => RT.badge(l.line)).join('<svg class="then" viewBox="0 0 8 12" width="6" height="9" aria-hidden="true"><path d="m2 2 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>');
    const node = el("li.card.option", { "data-id": o.id });
    node.innerHTML = `<button class="option-head" type="button" aria-expanded="${isOpen}" aria-controls="o-${o.id}">
        <span class="times num">${clockTime(o.dep, o.late[0])} <span aria-hidden="true">–</span><span class="sr-only">to</span> ${clockTime(o.arr, o.arrive[end])}${mark ? ` <span class="date-mark">${esc(mark)}</span>` : ""}</span>
        <span class="facts">${RT.duration(o.expArr - o.expDep)}, ${o.changes ? `${o.changes} change${o.changes === 1 ? "" : "s"}` : "direct"}</span>
        <span class="chain">${chain}</span>
        <span class="state">${soon ? `<span class="small">${soon}</span>` : ""}${pill(o)}</span>
        <svg class="arrow" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="m5 7.5 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <div class="option-body" id="o-${o.id}"${isOpen ? "" : " hidden"}>
        <ol class="legs">${o.legs.map((l, i) => (i ? changeHtml(o.transfers[i - 1], o.tight[i - 1]) : "") + legHtml(l, o.late[i], o.arrive[i])).join("")}</ol>
        <div class="row option-foot"><button class="btn small print" type="button">Print this trip</button></div></div>`;
    node.querySelector(".option-head").onclick = (e) => {
      const on = !open.has(o.id);
      on ? open.add(o.id) : open.delete(o.id);
      e.currentTarget.setAttribute("aria-expanded", String(on)); node.querySelector(".option-body").hidden = !on;
      notes(r);
    };
    node.querySelector(".print").onclick = () => { node.classList.add("to-print"); document.body.classList.add("print-one"); print(); };
    return node;
  }
  addEventListener("afterprint", () => { document.body.classList.remove("print-one"); document.querySelectorAll(".to-print").forEach((n) => n.classList.remove("to-print")); });

  const usedLines = (r) => { const list = r.options.filter((o) => open.has(o.id)); return [...new Set([...list, ...r.options].flatMap((o) => o.legs.map((l) => l.line)))]; };
  /** Disruptions and works on the lines of these options, on the day of travel. */
  function notes(r) {
    const lines = usedLines(r), box = $("plan-notes"); if (!box) return;
    const works = RT.works(), on = (n) => (n.lines || []).some((l) => lines.includes(l));
    const list = [...(r.day === r.today ? RT.alerts().filter((a) => a.severity === "major" || a.severity === "minor") : []), ...[...works.current, ...works.upcoming].filter((w) => (!w.from || w.from <= r.day) && (!w.to || w.to >= r.day))].filter(on).slice(0, 4);
    box.innerHTML = list.map((a) => `<li class="alert ${a.severity === "major" || a.severity === "minor" ? a.severity : ""}"><div class="badges">${a.lines.map((l) => RT.badge(l)).join("")}</div><h3>${esc(a.title.replace(/^\w+: /, "").replace(/^./, (c) => c.toUpperCase()))}</h3><p>${esc(a.summary)}</p></li>`).join("");
    box.hidden = !list.length;
    drawPdfs(lines);
  }
  function drawPdfs(used = []) {
    const order = [...used, ...Object.keys(RT.lines).filter((l) => !used.includes(l))];
    const html = order.map((l) => { const x = RT.lines[l], file = `Rijndam Transit ${l === "A" ? "Airport Shuttle" : l}.pdf`; return `<li${used.includes(l) ? ' class="is-used"' : ""}>${RT.badge(l)}<span>${esc(x.termini.map(name).join(" – "))}</span><a href="${esc(x.pdf)}" download="${esc(file)}" aria-label="Download the timetable of ${esc(x.title)} as a PDF">Download PDF</a></li>`; }).join("");
    if ($("pdfs")._html !== html) { $("pdfs")._html = html; $("pdfs").innerHTML = html; }
  }

  function draw(fresh) {
    if (!asked) {
      shown = ""; document.title = `Plan a trip - ${RT.net.agency}`;
      result.replaceChildren(); drawPdfs();
      return;
    }
    const r = find();
    document.title = `${name(asked.from)} to ${name(asked.to)} - ${RT.net.agency}`;
    if (!r.options.length) {
      result.innerHTML = `<div class="card empty-state"><h2>No trip found</h2><p>There is no trip from ${esc(name(asked.from))} to ${esc(name(asked.to))} in this timetable.</p></div>`; drawPdfs();
      return;
    }
    // The first option that can still be taken starts open
    const good = r.options.find((o) => !o.tight.some((t) => t.missed)) || r.options[0], lead = asked.by === "arrive" ? r.options[r.options.length - 1] : good;
    if (first) { open.add(lead.id); first = false; }
    const print = JSON.stringify([r.options.map((o) => [o.id, o.late.map((l) => (l >= LATE ? Math.floor(l / 60) : 0)), o.tight.map((t) => [Math.floor(t.left / 60), t.missed, t.risky]), o.live ? Math.round((o.expDep - r.now) / 60) : 0]), r.hasEarlier, r.hasLater]);
    if (print === shown) return notes(r);
    shown = print;

    const active = document.activeElement, card = active && active.closest && active.closest(".option"), focus = card && result.contains(card) ? [card.dataset.id, active.className.split(" ")[0]] : active && active.id && result.contains(active) ? [active.id] : null;
    const unfolded = new Set([...result.querySelectorAll("details[open]")].map((d) => `${d.closest(".option").dataset.id} ${d.dataset.leg}`));
    const when = asked.by === "now" ? "Leaving now" : `${asked.by === "arrive" ? "Arriving by" : "Leaving at"} ${asked.time}, ${RT.longDate(asked.date)}`;
    const list = el("ol.plain.options", {}, r.options.map((o) => optionNode(o, r)));
    const more = (id, text, n, has) => el("button.btn.small", { type: "button", id, disabled: !has, onclick: () => { n(); draw(); $("say").textContent = `${RT.plan ? result.querySelectorAll(".option").length : 0} options`; } }, text);
    result.replaceChildren(
      el("div.result-head", {}, el("h2", {}, `${name(asked.from)} to ${name(asked.to)}`), el("p.muted", {}, when)),
      el("ul.plain.plan-notes", { id: "plan-notes", hidden: true }),
      more("earlier", "Earlier", () => (earlier += 3), r.hasEarlier), list, more("later", "Later", () => (later += 3), r.hasLater));
    for (const d of result.querySelectorAll("details")) if (unfolded.has(`${d.closest(".option").dataset.id} ${d.dataset.leg}`)) d.open = true;
    if (focus) { const c = focus[1] ? result.querySelector(`.option[data-id="${focus[0]}"]`) : $(focus[0]), n = focus[1] && c ? c.querySelector(`.${focus[1]}`) || c.querySelector(".option-head") : c; if (n) n.focus({ preventScroll: true }); }
    notes(r);
    if (fresh) $("say").textContent = `${r.options.length} options from ${name(asked.from)} to ${name(asked.to)}. ${r.options[0].late[0] == null ? "The first departure time is not known yet." : `The first leaves at ${RT.hm(r.options[0].expDep)}.`}`;
  }

  addEventListener("popstate", readAddress);
  readAddress();
  setInterval(() => { if (!document.hidden && asked && !document.body.classList.contains("print-one")) draw(); }, 10000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && asked) draw(); });
})();
