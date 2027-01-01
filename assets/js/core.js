/* Rijndam Transit: shared logic for every page. Loaded after data/network.js, data/timetable.js and data/notices.js.
 *
 * TIME. Everything runs on the computer's own clock. Times in the timetable are seconds after midnight of the
 * "service day", which runs from 04:00 to 04:00: 00:30 at night is 88200 (24:30) of the day before.
 * For testing, open a page with ?now=2027-01-05T08:15 - the clock then runs on from there, on every page, until
 * it is reset from the bar at the top (or with ?now=reset).
 *
 * DELAYS are simulated: RT.incidents(day) makes up the same few disruptions for everyone from the date, and
 * RT.delay(trip, sec) gives the delay of a train at a moment. Use these everywhere, so that pages agree.
 */
(function () {
  "use strict";
  const NET = window.RT_NETWORK, TT = window.RT_TIMETABLE;
  const DAY = 86400, TURN = 4 * 3600, DWELL = 20;
  const RT = (window.RT = { net: NET, lines: NET.lines, stations: NET.stations, modes: NET.modes, maps: NET.maps, info: NET.timetable });
  /** Saturday and Sunday use the weekend timetable. The service day runs until 04:00, so Sunday night is still Sunday. */
  RT.weekendDay = (key) => { const [y, m, d] = key.split("-").map(Number); const w = new Date(y, m - 1, d, 12).getDay(); return w === 0 || w === 6; };

  /* ------------------------------------------------------------------ time */
  const store = { get(k) { try { return sessionStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* private mode */ } } };
  const asked = new URLSearchParams(location.search).get("now");
  if (asked === "reset") store.set("rt-offset", null);
  else if (asked && !isNaN(new Date(asked))) store.set("rt-offset", String(new Date(asked) - Date.now()));
  let offset = Number(store.get("rt-offset") || 0);
  RT.now = () => new Date(Date.now() + offset);
  RT.isTestClock = () => offset !== 0;
  RT.resetClock = () => { store.set("rt-offset", null); offset = 0; const u = new URL(location.href); u.searchParams.delete("now"); location.href = u.href; };

  const pad = (n) => String(n).padStart(2, "0");
  RT.dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  /** The moment on the service day: {day: "YYYY-MM-DD", sec, date}. */
  RT.at = (date) => {
    let sec = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000;
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    if (sec < TURN) { sec += DAY; d.setDate(d.getDate() - 1); }
    return { day: RT.dateKey(d), sec, date };
  };
  RT.clock = () => RT.at(RT.now());
  RT.addDays = (key, n) => { const [y, m, d] = key.split("-").map(Number); return RT.dateKey(new Date(y, m - 1, d + n)); };
  /** 88200 -> "00:30" */
  RT.hm = (sec) => { const s = Math.floor(((sec % DAY) + DAY) % DAY); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}`; };
  /** 4500 -> "1 h 15 min" */
  RT.duration = (sec) => { const m = Math.max(0, Math.round(sec / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
  RT.longDate = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); };
  /** A note for the day, or null. */
  /** Calls fn now and then every ms, and when the tab becomes visible again. */
  RT.every = (ms, fn) => { fn(); const id = setInterval(() => { if (!document.hidden) fn(); }, ms); document.addEventListener("visibilitychange", () => { if (!document.hidden) fn(); }); return () => clearInterval(id); };

  /* ------------------------------------------------------------------ trips */
  /** A trip: {id, no (train number), line, route, start, end, origin, dest, stops: [{loc, arr, dep, calls, track}]}.
   *  Stops with calls === false are passed without stopping. Times are scheduled seconds of the service day. */
  const readTrips = (tt) => tt.trips.map(([no, p, start], i) => {
    const pat = tt.patterns[p], last = pat.stops.length - 1;
    const stops = pat.stops.map(([loc, off, calls, track], k) => ({ loc, dep: start + off, arr: start + off - (calls && k > 0 && k < last ? DWELL : 0), calls: !!calls, track: track || null }));
    const calls = stops.filter((s) => s.calls);
    return { id: i, no, line: pat.line, route: pat.route, start, end: stops[last].arr, origin: calls[0].loc, dest: calls[calls.length - 1].loc, stops };
  });
  let byStation = {}, liveByStation = {};
  const indexStations = (trips) => {
    const out = {};
    for (const t of trips) t.stops.forEach((s, k) => { if (s.calls) (out[s.loc] = out[s.loc] || []).push({ trip: t, k, stop: s }); });
    for (const k in out) out[k].sort((a, b) => a.stop.dep - b.stop.dep);
    return out;
  };
  /** Use the weekday or the weekend timetable. Live pages follow today; the planner asks for the day of the trip. */
  RT.applyTimetable = (kind) => {
    const weekend = kind === "weekend" && window.RT_TIMETABLE_WEEKEND && window.RT_NETWORK_WEEKEND;
    const net = weekend ? window.RT_NETWORK_WEEKEND : NET, tt = weekend ? window.RT_TIMETABLE_WEEKEND : TT;
    RT.net = net; RT.lines = net.lines; RT.stations = net.stations; RT.modes = net.modes; RT.info = net.timetable;
    RT.maps = net.maps;
    if (NET.maps && NET.maps.system) {
      const system = weekend ? JSON.parse(JSON.stringify(NET.maps.system)) : NET.maps.system;
      RT.maps = { ...net.maps, system };
    }
    RT.trips = readTrips(tt);
    byStation = indexStations(RT.trips);
    RT.timetableKind = weekend ? "weekend" : "weekday";
    if (RT.service && RT.service.reset) RT.service.reset();
  };
  /** Live trains follow closures and early finishes. The published timetable, planner and PDFs do not. */
  const lastSeconds = (hm) => { const [h, m] = String(hm).split(":").map(Number); return h * 3600 + (m || 0) * 60; };
  const onDay = (w, day) => (!w.from || day >= w.from) && (!w.to || day <= w.to);
  const rebuild = (trip, stops, extra) => {
    const calls = stops.filter((s) => s.calls);
    if (calls.length < 2) return null;
    return { ...trip, ...extra, stops, start: calls[0].dep, end: calls[calls.length - 1].arr, origin: calls[0].loc, dest: calls[calls.length - 1].loc };
  };
  const between = (trip, a, b) => {
    const i = trip.stops.findIndex((s) => s.loc === a), j = trip.stops.findIndex((s) => s.loc === b);
    if (i < 0 || j < 0 || i === j) return null;
    return rebuild(trip, i < j ? trip.stops.slice(i, j + 1) : trip.stops.slice(j, i + 1));
  };
  const LAYOVER = 180, GRM_WSP = 97, WSP_GRM = 102;
  const back = (trip, id) => {
    const start = trip.end + LAYOVER, stops = [...trip.stops].reverse().map((s) => ({ ...s, dep: start + (trip.end - s.arr), arr: start + (trip.end - s.dep) }));
    return rebuild(trip, stops, { id });
  };
  const south = [["LMB", 107], ["HLP", 180], ["LSB", 270], ["RZH", 350]];
  const north = [["LSB", 80], ["HLP", 165], ["LMB", 240], ["SWP", 350]];
  const m3Instead = (trip, id) => {
    const i = trip.stops.findIndex((s) => s.loc === "SWP" && s.calls), t = trip.stops.findIndex((s) => s.loc === "TRD");
    if (i < 0 || t < 0) return null;
    if (t < i) {
      const swp = trip.stops[i], tail = south.map(([loc, off]) => ({ loc, dep: swp.dep + off, arr: swp.dep + off - (loc === "RZH" ? 0 : DWELL), calls: true, track: null }));
      return rebuild(trip, [...trip.stops.slice(0, i + 1), ...tail], { id, line: "M3", route: "3-TR" });
    }
    const swp = trip.stops[i], start = swp.dep - 350;
    const head = [["RZH", 0], ...north].map(([loc, off], k, all) => ({ loc, dep: start + off, arr: start + off - (k && k < all.length - 1 ? DWELL : 0), calls: true, track: null }));
    return rebuild(trip, [...head, ...trip.stops.slice(i + 1)], { id, line: "M3", route: "3-RT" });
  };
  const toWestpoort = (trip) => {
    const gi = trip.stops.findIndex((s) => s.loc === "GRM");
    if (gi < 0) return null;
    if (trip.stops[0].loc === "MLW") {
      const grm = trip.stops[gi];
      return rebuild(trip, [...trip.stops.slice(0, gi + 1), { loc: "WSP", dep: grm.dep + GRM_WSP, arr: grm.dep + GRM_WSP, calls: true, track: "3" }]);
    }
    return null;
  };
  const southOfNoorderpoort = (trip) => (trip.stops.some((s) => s.loc === "NDP") && trip.stops.some((s) => s.loc === "PNB") && trip.stops[0].loc === "PNB" ? between(trip, "PNB", "NDP") : null);
  const liveFor = (day, trips) => {
    const works = ((window.RT_NOTICES || { works: [] }).works || []).filter((w) => onDay(w, day));
    let live = trips.map((t) => t);
    const ids = { n: 200000 };
    for (const w of works) {
      if (w.type !== "closure") continue;
      if (w.id === "m2-suspended") {
        const made = [];
        for (const t of live) if (t.line === "M2") { const m = m3Instead(t, ids.n++); if (m) made.push(m); }
        live = live.filter((t) => t.line !== "M2" && t.line !== "M3").concat(made);
      } else if (w.id === "m3-hospital-track" || w.full && (w.closed || w.lines).includes("M3") && w.lines.length === 1) {
        live = live.filter((t) => t.line !== "M3");
      } else if (w.id === "m1-noorderpoort-track") {
        const next = [];
        for (const t of live) {
          if (t.line !== "M1") { next.push(t); continue; }
          const through = t.stops.some((s) => ["DMP", "MKW", "NDP", "PNB"].includes(s.loc)) && t.stops.some((s) => ["MLW", "GRM"].includes(s.loc));
          if (!through) { next.push(t); continue; }
          const short = t.stops[0].loc === "MLW" ? toWestpoort(t) : southOfNoorderpoort(t);
          if (short) { next.push(short); const backTrip = back(short, ids.n++); if (backTrip) next.push(backTrip); }
        }
        live = next;
      } else if (w.id === "molenwijk-points") {
        live = live.flatMap((t) => {
          if (t.line !== "M1" || !t.stops.some((s) => s.loc === "MLW")) return [t];
          const far = t.stops[0].loc === "MLW" ? t.dest : t.origin;
          return [between(t, "SVL", far)].filter(Boolean);
        });
      } else if (w.id === "t2-overhead-wire") {
        live = live.flatMap((t) => {
          if (t.line !== "T2" || !t.stops.some((s) => s.loc === "STP" || s.loc === "HDL")) return [t];
          const far = t.stops.some((s) => s.loc === "KTP") ? "KTP" : t.origin === "STP" || t.origin === "HDL" ? t.dest : t.origin;
          return [between(t, far === "MDW" ? t.dest : far, "MDW") || between(t, "MDW", far)].filter(Boolean);
        });
      } else if (w.id === "rijnkade-track") {
        live = live.flatMap((t) => {
          if ((t.line !== "M2" && t.line !== "M4") || !t.stops.some((s) => s.loc === "TRD")) return [t];
          const far = t.stops[0].loc === "TRD" ? t.dest : t.origin;
          return [between(t, "KW", far)].filter(Boolean);
        });
      }
    }
    const cuts = {};
    for (const w of works) {
      if (!w.last) continue;
      if (day === "2026-12-31" && w.id === "t1-overhead-wire") continue;
      const sec = lastSeconds(w.last);
      for (const line of w.lines) if (cuts[line] == null || sec < cuts[line]) cuts[line] = sec;
    }
    if (!Object.keys(cuts).length) return live;
    const keep = new Set(), groups = {};
    for (const t of live) {
      if (cuts[t.line] == null) { keep.add(t); continue; }
      (groups[`${t.line} ${t.origin}`] ||= []).push(t);
    }
    for (const list of Object.values(groups)) {
      list.sort((a, b) => a.start - b.start || a.id - b.id);
      const last = cuts[list[0].line];
      let extra = false;
      for (const t of list) {
        if (t.start <= last) keep.add(t);
        else if (!extra) { keep.add(t); extra = true; }
      }
    }
    return live.filter((t) => keep.has(t));
  };
  /** New Year's Eve runs the late-evening interval until about 03:00, then the same close as the published timetable.
   *  T1 keeps its published times that night. The PDFs stay as published. */
  const NYE = "2026-12-31", NYE_TARGET = 27 * 3600;
  const NYE_FULL = { M1: ["1-MB", "1-BM"], M2: ["2-TO", "2-OT"], M3: ["3-SR", "3-RS"], M4: ["4-TA", "4-AT"], M5: ["5-TD", "5-DT"], M7: ["7-LP", "7-PL"], T2: ["TRM-SK", "TRM-KS"], RR1: ["SPR-MV", "SPR-VM"], A: ["PM-FU", "PM-UF"] };
  const modeOf = (values) => { const count = {}; let best = values[0], n = 0; for (const v of values) { count[v] = (count[v] || 0) + 1; if (count[v] > n) { n = count[v]; best = v; } } return best; };
  const shiftTrip = (trip, delta, id) => ({ ...trip, id, start: trip.start + delta, end: trip.end + delta, stops: trip.stops.map((s) => ({ ...s, arr: s.arr + delta, dep: s.dep + delta })) });
  const newYearsEve = (trips) => {
    let nextId = 300000;
    const out = trips.filter((t) => !NYE_FULL[t.line]);
    for (const line of Object.keys(NYE_FULL)) {
      const full = NYE_FULL[line], mine = trips.filter((t) => t.line === line);
      const ref = mine.filter((t) => full.includes(t.route) && t.start >= 21 * 3600 && t.start < 23 * 3600);
      const step = {};
      for (const route of full) {
        const starts = ref.filter((t) => t.route === route).map((t) => t.start).sort((a, b) => a - b);
        step[route] = modeOf(starts.slice(1).map((s, i) => s - starts[i]));
      }
      const cycleStep = Math.min(...full.map((route) => step[route]));
      const window = mine.filter((t) => full.includes(t.route) && t.start >= 21 * 3600 && t.start < 23 * 3600);
      const bySlot = new Map(window.map((t) => [`${t.route} ${t.start}`, t.no]));
      let cycle = 0;
      for (let n = 1; n < 12 && !cycle; n++) {
        const c = cycleStep * n, checked = window.filter((t) => bySlot.has(`${t.route} ${t.start + c}`));
        if (checked.length && checked.every((t) => bySlot.get(`${t.route} ${t.start + c}`) === t.no)) cycle = c;
      }
      let closeStart = null, failed = null;
      for (const route of full) {
        const starts = ref.filter((t) => t.route === route).map((t) => t.start).sort((a, b) => a - b);
        let slot = starts[0];
        while (slot < 22 * 3600) slot += step[route];
        while (slot < 26 * 3600) {
          if (!mine.some((t) => t.route === route && Math.abs(t.start - slot) <= 60)) { if (closeStart == null || slot < closeStart) { closeStart = slot; failed = route; } break; }
          slot += step[route];
        }
      }
      if (closeStart == null || !cycle) { out.push(...mine); continue; }
      const lastFailed = Math.max(...mine.filter((t) => t.route === failed && t.start < closeStart).map((t) => t.start));
      const later = mine.filter((t) => t.start > lastFailed + 90 && t.start < closeStart).map((t) => t.start);
      if (later.length) closeStart = Math.min(...later);
      const kept = mine.filter((t) => t.start < closeStart), close = mine.filter((t) => t.start >= closeStart);
      const lastEnd = Math.max(...(close.length ? close : kept).map((t) => t.end));
      let best = null;
      for (let n = 1; n < 16; n++) {
        const shift = cycle * n, finish = lastEnd + shift, score = Math.abs(finish - NYE_TARGET);
        if (!best || score < best.score || (score === best.score && finish > best.finish)) best = { score, shift, finish };
      }
      if (best.finish < NYE_TARGET - 20 * 60 && best.finish + cycle <= NYE_TARGET + 31 * 60) best = { shift: best.shift + cycle, finish: best.finish + cycle };
      const template = kept.filter((t) => full.includes(t.route) && t.start >= closeStart - cycle && t.start < closeStart);
      out.push(...kept);
      for (let k = 1; k <= 40; k++) {
        let added = false;
        for (const t of template) {
          const start = t.start + cycle * k;
          if (start >= closeStart && start < closeStart + best.shift) { out.push(shiftTrip(t, cycle * k, nextId++)); added = true; }
        }
        if (!added && template.length && template[0].start + cycle * k >= closeStart + best.shift) break;
      }
      for (const t of close) out.push(shiftTrip(t, best.shift, nextId++));
    }
    return out;
  };
  RT.applyDay = (day) => {
    RT.applyTimetable(RT.weekendDay(day) ? "weekend" : "weekday");
    RT.publishedTrips = RT.trips;
    if (day === NYE) {
      RT.trips = newYearsEve(RT.publishedTrips);
      byStation = indexStations(RT.trips);
      if (RT.service && RT.service.reset) RT.service.reset();
    }
    RT.liveTrips = liveFor(day, RT.trips);
    liveByStation = indexStations(RT.liveTrips);
  };
  RT.applyDay(RT.clock().day);

  /** Departures from a station: [{trip, line, dest, k, track, sched, expected, delay, day}] in order of expected time.
   *  options: day, sec (default now), limit (default 10), line, mode, dest (loc), horizon in seconds (default 3 h), live.
   *  live: true uses the trains that actually run today, including early finishes. Timetable pages leave it off.
   *  Runs on into the first trains of the next service day. sched and expected are relative to `day`. */
  RT.departures = (loc, options = {}) => {
    const c = RT.clock(), day = options.day || c.day, sec = options.sec ?? c.sec, until = sec + (options.horizon ?? 3 * 3600), out = [];
    const live = day === c.day;
    for (const shift of [0, DAY]) for (const e of (options.live && live && !shift ? liveByStation : byStation)[loc] || []) {
      if (e.k === e.trip.stops.length - 1 || e.trip.dest === loc) continue;
      const sched = e.stop.dep + shift;
      if (sched < sec - 1800 || sched > until) continue;
      if (options.line && e.trip.line !== options.line) continue;
      if (options.mode && RT.lines[e.trip.line].mode !== options.mode) continue;
      if (options.dest && e.trip.dest !== options.dest) continue;
      const delay = live && !shift ? RT.delay(e.trip, c.sec) : 0;
      if (sched + delay < sec) continue;
      out.push({ trip: e.trip, line: e.trip.line, dest: e.trip.dest, k: e.k, track: e.stop.track, sched, expected: sched + delay, delay, day });
    }
    return out.sort((a, b) => a.expected - b.expected).slice(0, options.limit ?? 10);
  };

  /** Where every train is: [{trip, line, delay, a, b, frac, stopped, next, eta}]. The train is between stops a and b
   *  (location codes) at fraction frac; when stopped is true it stands at a. next is its next calling stop, eta when. */
  RT.positions = (sec = RT.clock().sec) => {
    const out = [];
    for (const t of RT.liveTrips || RT.trips) {
      if (t.start > sec + 60 || t.end < sec - 3600) continue;
      const delay = RT.delay(t, sec), at = sec - delay;
      if (at < t.start - 30 || at > t.end + 20) continue;
      let i = 0;
      while (i < t.stops.length - 1 && t.stops[i + 1].arr <= at) i++;
      const s = t.stops[i], n = t.stops[i + 1];
      const stopped = !n || at <= s.dep, k = stopped ? i : i + 1;
      const next = t.stops.slice(k).find((q) => q.calls && (q.dep > at || q === t.stops[t.stops.length - 1])) || t.stops[t.stops.length - 1];
      out.push({ trip: t, line: t.line, delay, a: s.loc, b: n ? n.loc : s.loc, frac: stopped || !n ? 0 : Math.min(1, (at - s.dep) / Math.max(1, n.arr - s.dep)), stopped, next, eta: next.arr + delay });
    }
    return out;
  };

  /* ------------------------------------------------------------------ simulated delays */
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  RT.simulatesDelays = () => { try { return localStorage.getItem("rt-delays") !== "off"; } catch { return true; } };
  RT.setSimulatesDelays = (on) => { try { localStorage.setItem("rt-delays", on ? "on" : "off"); } catch { /* private mode */ } };
  const CAUSES = {
    metro: ["signal failure", "train door fault", "points failure", "obstruction on the track", "medical emergency"],
    tram: ["road traffic on the tracks", "badly parked vehicle", "tram fault", "collision with a car"],
    rail: ["signal failure", "broken-down train", "level crossing fault"],
    shuttle: ["signal failure", "train door fault", "points failure"],
  };
  const made = {};
  /** All simulated incidents of a service day, also those still to come: only show those from RT.alerts(). */
  RT.incidents = (day) => {
    if (made[day]) return made[day];
    const rnd = random(hash("rijndam" + day)), pick = (a) => a[Math.floor(rnd() * a.length)], list = [], codes = Object.keys(RT.lines);
    for (let i = 0, n = 5 + Math.floor(rnd() * 3); i < n; i++) {
      const line = pick(codes), l = RT.lines[line], from = Math.round((6.5 + rnd() * 16.5) * 60) * 60, minutes = 3 + Math.floor(rnd() * 7);
      const loc = pick(l.stations.filter((s) => !(l.weekendOnly || []).includes(s))), cause = pick(CAUSES[l.mode]);
      if (list.some((x) => x.lines[0] === line && Math.abs(x.from - from) < 5400)) continue;
      if (!(byStation[loc] || []).some((e) => e.trip.line === line && e.stop.dep >= from && e.stop.dep <= from + 1200)) continue; // no trains there at that time
      list.push({ id: `sim-${day}-${i}`, simulated: true, type: "delay", severity: minutes >= 7 ? "major" : "minor", lines: [line], stations: [loc], from, to: from + (25 + Math.floor(rnd() * 45)) * 60, minutes,
        title: `${line}: delays of about ${minutes} minutes`, cause: cause[0].toUpperCase() + cause.slice(1),
        summary: `${cause[0].toUpperCase() + cause.slice(1)} near ${RT.stations[loc].name}. ${l.mode === "tram" ? "Trams" : "Trains"} on ${RT.lineName(line)} run about ${minutes} minutes late.` });
    }
    return (made[day] = list.sort((a, b) => a.from - b.from));
  };
  /** Delay in seconds of a trip at a moment of the current service day. It builds up and fades slowly, so trains never jump. */
  RT.delay = (trip, sec) => {
    if (!RT.simulatesDelays()) return 0;
    const day = RT.clock().day;
    let d = hash(day + trip.id) % 30;
    for (const i of RT.incidents(day)) {
      if (i.lines[0] !== trip.line || sec < i.from) continue;
      const most = i.minutes * 60, grown = (t) => Math.min(most, (t - i.from) * 0.5);
      d += sec <= i.to ? grown(sec) : Math.max(0, grown(i.to) - (sec - i.to) * 0.25);
    }
    return Math.round(d);
  };
  /** "On time", "3 min late" */
  RT.delayText = (delay) => (delay < 60 ? "On time" : `${Math.floor(delay / 60)} min late`);

  /* ------------------------------------------------------------------ notices */
  const NOTES = window.RT_NOTICES || { alerts: [], works: [] };
  const inDates = (n, day) => (!n.from || n.from <= day) && (!n.to || n.to >= day);
  /** What is going on at this moment: simulated incidents, then alerts from data/notices.js. */
  RT.alerts = () => {
    const c = RT.clock();
    const sim = RT.simulatesDelays() ? RT.incidents(c.day).filter((i) => i.from <= c.sec && c.sec <= i.to) : [];
    return [...sim, ...NOTES.alerts.filter((n) => inDates(n, c.day))];
  };
  /** Planned works from data/notices.js: {current: [...], upcoming: [...], past: [...]} */
  RT.works = () => {
    const day = RT.clock().day, w = [...NOTES.works].sort((a, b) => (a.from < b.from ? -1 : 1));
    return { current: w.filter((n) => inDates(n, day)), upcoming: w.filter((n) => n.from > day), past: w.filter((n) => n.to && n.to < day) };
  };
  /** "good" | "minor" | "major" for a line, now, with the alerts behind it. */
  RT.lineStatus = (line) => {
    const alerts = RT.alerts().filter((a) => a.lines.includes(line)), bad = alerts.filter((a) => a.severity === "major" || a.severity === "minor");
    return { level: bad.some((a) => a.severity === "major") ? "major" : bad.length ? "minor" : "good", alerts };
  };

  /* ------------------------------------------------------------------ page parts */
  RT.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  /** RT.el("a.btn.primary", {href: "x"}, "text", node, ...) */
  RT.el = (spec, attrs, ...kids) => {
    const [tag, ...cls] = spec.split("."), e = document.createElement(tag || "div");
    if (cls.length) e.className = cls.join(" ");
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) k.startsWith("on") ? e.addEventListener(k.slice(2), v) : k === "html" ? (e.innerHTML = v) : e.setAttribute(k, v === true ? "" : v);
    e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
    return e;
  };
  /** What a line is called in a badge or a list, and in a sentence. */
  RT.lineLabel = (line) => (line === "A" ? "Airport" : line);
  RT.lineName = (line) => (line === "A" ? "the Airport Shuttle" : line);
  /** HTML for a line badge; pass {link: true} to link to the line's page. */
  RT.badge = (line, o = {}) => {
    const l = RT.lines[line]; if (!l) return "";
    const b = `<span class="badge${o.large ? " badge-large" : ""}" style="--line:${l.color};--on-line:${l.text}" title="${RT.esc(l.title)}">${RT.lineLabel(l.code)}</span>`;
    return o.link ? `<a class="badge-link" href="lines.html?line=${l.code}">${b}</a>` : b;
  };
  /** Network logos, as on the maps in the PDFs. */
  RT.modeIcon = (mode, size = 18) => {
    const art = {
      metro: `<svg viewBox="0 0 438 322" height="${size}" aria-hidden="true"><g transform="matrix(1 0 0 -1 0 322)"><path d="M47 105H400L358 0H86zM195 319H253L220 208zM124 242 161 103H88zM314 242 351 103H277z"/><path fill="#FFCC00" d="M63 322H195L220 212 253 322H385L438 104H350L314 240 278 104H160L124 240 89 104H0z"/></g></svg>`,
      tram: `<svg viewBox="0 0 348 322" height="${size}" aria-hidden="true"><rect width="348" height="322" rx="48" fill="#D20000"/><path fill="#fff" d="M62 46H291V84H203V279H150V84H62z"/></svg>`,
      rail: `<svg viewBox="0 0 100 100" height="${size}" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#FFFF00" stroke="#1c1c1c" stroke-width="2"/><text x="50" y="64" text-anchor="middle" style="font-family:var(--font)" font-weight="700" font-size="38" fill="#1c1c1c">SPR</text></svg>`,
      shuttle: `<svg viewBox="0 0 100 100" height="${size}" aria-hidden="true"><rect width="100" height="100" rx="16" fill="#505050"/><path fill="#fff" fill-rule="evenodd" d="M34 16h32a12 12 0 0 1 12 12v34a10 10 0 0 1-10 10H32a10 10 0 0 1-10-10V28a12 12 0 0 1 12-12zm-3 12v19h38V28zM35 55a4 4 0 1 0 .01 0zM65 55a4 4 0 1 0 .01 0z"/><path stroke="#fff" stroke-width="5" stroke-linecap="round" d="M16 85h68M34 74l-7 9M66 74l7 9"/></svg>`,
    };
    return `<span class="mode-icon" title="${RT.esc(RT.modes[mode])}">${art[mode]}</span>`;
  };
  RT.stationLink = (loc) => `<a href="stations.html?s=${loc}">${RT.esc(RT.stations[loc].name)}</a>`;
  /** Stations whose name fits what was typed, best first. */
  RT.findStations = (q, limit = 8) => {
    const flat = (s) => s.normalize("NFD").replace(/[\u0300-\u036f']/g, "").toLowerCase().trim(), f = flat(q);
    if (!f) return [];
    return Object.values(RT.stations).map((s) => { const n = flat(s.name), r = s.railName ? flat(s.railName) : ""; return { s, r: n === f ? 0 : n.startsWith(f) ? 1 : n.split(/\s+/).some((w) => w.startsWith(f)) ? 2 : n.includes(f) || r.includes(f) ? 3 : 9 }; })
      .filter((x) => x.r < 9).sort((a, b) => a.r - b.r || b.s.lines.length - a.s.lines.length || a.s.name.localeCompare(b.s.name)).slice(0, limit).map((x) => x.s);
  };
  /** Turns a text input into a station search box. onpick(station or null). Returns {value, set(loc)}. */
  RT.stationPicker = (input, onpick) => {
    const id = `picker-${Math.random().toString(36).slice(2, 8)}`, list = RT.el("ul.picker-list", { id, role: "listbox", hidden: true }), box = RT.el("div.picker");
    input.replaceWith(box); box.append(input, list);
    for (const [k, v] of Object.entries({ role: "combobox", autocomplete: "off", "aria-expanded": "false", "aria-controls": id, "aria-autocomplete": "list" })) input.setAttribute(k, v);
    const api = { value: null, set(loc, quiet) { api.value = loc && RT.stations[loc] ? loc : null; input.value = api.value ? RT.stations[loc].name : ""; close(); if (!quiet && onpick) onpick(api.value ? RT.stations[loc] : null); } };
    let hits = [], active = -1;
    const close = () => { list.hidden = true; active = -1; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
    const mark = () => [...list.children].forEach((li, i) => { li.setAttribute("aria-selected", String(i === active)); if (i === active) { input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); } });
    const open = () => {
      hits = RT.findStations(input.value); active = hits.length ? 0 : -1;
      list.replaceChildren(...(hits.length ? hits.map((s, i) => RT.el("li", { id: `${id}-${i}`, role: "option", html: `<span>${RT.esc(s.name)}</span><span class="badges">${s.lines.map((l) => RT.badge(l)).join("")}</span>`, onmousedown: (e) => { e.preventDefault(); api.set(s.code); } })) : [RT.el("li.empty", {}, "No station found")]));
      list.hidden = !input.value.trim(); input.setAttribute("aria-expanded", String(!list.hidden)); mark();
    };
    input.addEventListener("input", () => { if (api.value) { api.value = null; if (onpick) onpick(null); } open(); });
    input.addEventListener("focus", () => input.select());
    input.addEventListener("blur", () => { if (!api.value && hits.length && input.value.trim() && !list.hidden) api.set(hits[0].code); else close(); });
    input.addEventListener("keydown", (e) => {
      if (list.hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % Math.max(1, hits.length); mark(); }
      else if (e.key === "Enter" && hits[active]) { e.preventDefault(); api.set(hits[active].code); }
      else if (e.key === "Escape") close();
    });
    return api;
  };

  const NAV = [["plan", "Plan a trip"], ["maps", "Maps"], ["lines", "Lines"], ["stations", "Stations"], ["timetables", "Timetables"], ["alerts", "Service status"], ["works", "Planned works"], ["info", "Travel info"]];
  function frame() {
    const page = document.body.dataset.page, main = document.querySelector("main");
    if (main && !main.id) main.id = "main";
    const nav = NAV.map(([k, name]) => `<li><a href="${k}.html"${k === page ? ' aria-current="page"' : ""}>${name}</a></li>`).join("");
    document.body.prepend(RT.el("header.site-header", { html: `
      <a class="skip" href="#main">Skip to content</a>
      <div class="test-clock" hidden>Test clock in use. <button type="button">Back to local time</button></div>
      <div class="bar wrap">
        <a class="brand" href="index.html"${page === "home" ? ' aria-current="page"' : ""}><svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><rect width="40" height="40" rx="9" fill="#FFCC00"/><path d="M8 27 15 13h5l-7 14zM18 27l7-14h7l-3.4 6.8L33 27h-5.4l-3-5.2L22 27z" fill="#10151f"/></svg><span>${RT.esc(NET.agency)}</span></a>
        <a class="header-status" href="alerts.html"></a>
        <time class="header-clock" title="Your computer's local time"></time>
        <button class="menu-button" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>
      </div>
      <nav id="site-nav" aria-label="Main"><ul class="wrap">${nav}</ul></nav>` }));
    document.body.append(RT.el("footer.site-footer", { html: `<div class="wrap">
      <div><strong>${RT.esc(NET.agency)}</strong><p>A fictional transit agency, based on the Rijndam 2020 network for Metro Simulator (sim.bemined.nl). Delays, notices and fares are made up.</p></div>
      <ul>${nav}</ul>
      <div><label class="switch"><input type="checkbox" id="rt-delays"${RT.simulatesDelays() ? " checked" : ""}> Simulate delays</label></div></div>` }));
    document.getElementById("rt-delays").addEventListener("change", (e) => { RT.setSimulatesDelays(e.target.checked); location.reload(); });
    const header = document.querySelector(".site-header"), menu = header.querySelector(".menu-button"), test = header.querySelector(".test-clock");
    menu.addEventListener("click", () => menu.setAttribute("aria-expanded", String(header.classList.toggle("open"))));
    test.hidden = !RT.isTestClock(); test.querySelector("button").addEventListener("click", RT.resetClock);
    RT.every(1000, () => { const n = RT.now(); header.querySelector(".header-clock").textContent = n.toLocaleTimeString("en-GB"); });
    RT.every(15000, () => {
      const bad = Object.keys(RT.lines).filter((l) => RT.lineStatus(l).level !== "good"), s = header.querySelector(".header-status");
      const good = RT.positions().length ? "Good service" : "No trains at this hour";
      s.className = `header-status ${bad.length ? "is-bad" : "is-good"}`;
      s.innerHTML = bad.length ? `<span class="dot"></span><span class="long">Delays on</span> ${bad.slice(0, 3).map((l) => RT.badge(l)).join(" ")}${bad.length > 3 ? ` +${bad.length - 3}` : ""}` : `<span class="dot"></span><span class="long">${good}</span>`;
      s.setAttribute("aria-label", `${bad.length ? `Delays on ${bad.map(RT.lineName).join(", ")}` : good}. See service status`);
    });
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", frame) : frame();
})();
