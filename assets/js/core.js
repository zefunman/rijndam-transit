/* Rijndam Transit: shared logic for every page. Loaded after data/network.js, data/timetable.js and data/notices.js.
 *
 * TIME. Everything runs on the computer's own clock. Times in the timetable are seconds after midnight of the
 * "service day", which runs from 04:00 to 04:00: 00:30 at night is 88200 (24:30) of the day before.
 * For testing, open a page with ?now=2027-01-05T08:15 - the clock then runs on from there, on every page, until
 * it is reset from the bar at the top (or with ?now=reset).
 *
 * DELAYS are simulated: RT.incidents(day) makes up the same few disruptions for everyone from the date, and
 * RT.delay(trip, sec) gives the delay a train has built up by that moment. It grows until the delay clears.
 * RT.pending(trip, k, sec) is true while the expected time of stop k is still unknown. Use these everywhere, so that pages agree.
 */
(function () {
  "use strict";
  const NET = window.RT_NETWORK, TT = window.RT_TIMETABLE;
  const DAY = 86400, TURN = 4 * 3600, DWELL = 20;
  const RT = (window.RT = { net: NET, lines: NET.lines, stations: NET.stations, modes: NET.modes, maps: NET.maps, info: NET.timetable });
  /** Saturday, Sunday and Canadian public holidays use the weekend timetable.
   *  The service day runs until 04:00, so the night after a holiday is still that holiday.
   *  A fixed holiday that falls on a weekend is also kept on the next weekday that is not already a holiday. */
  const holidayCache = {};
  const easterSunday = (y) => {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12);
  };
  const holidaysIn = (y) => {
    if (holidayCache[y]) return holidayCache[y];
    const days = new Set(), add = (date) => days.add(RT.dateKey(date));
    const easter = easterSunday(y), goodFriday = new Date(easter), easterMonday = new Date(easter);
    goodFriday.setDate(easter.getDate() - 2); easterMonday.setDate(easter.getDate() + 1);
    const victoria = new Date(y, 4, 24, 12); victoria.setDate(24 - ((victoria.getDay() + 6) % 7));
    const labour = new Date(y, 8, 1, 12); labour.setDate(1 + ((8 - labour.getDay()) % 7));
    const thanks = new Date(y, 9, 1, 12); thanks.setDate(1 + ((8 - thanks.getDay()) % 7) + 7);
    for (const date of [goodFriday, easterMonday, victoria, labour, thanks]) add(date);
    for (const [month, day] of [[1, 1], [7, 1], [9, 30], [11, 11], [12, 25], [12, 26]]) {
      const date = new Date(y, month - 1, day, 12);
      add(date);
      if (date.getDay() === 0 || date.getDay() === 6) {
        const observed = new Date(date);
        do { observed.setDate(observed.getDate() + 1); } while (observed.getDay() === 0 || observed.getDay() === 6 || days.has(RT.dateKey(observed)));
        add(observed);
      }
    }
    return (holidayCache[y] = days);
  };
  RT.holiday = (key) => holidaysIn(+key.slice(0, 4)).has(key);
  RT.weekendDay = (key) => { const [y, m, d] = key.split("-").map(Number); const w = new Date(y, m - 1, d, 12).getDay(); return w === 0 || w === 6 || RT.holiday(key); };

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
      if (day === "2026-12-31" && w.lines.includes("T1") && w.last) continue;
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
   *  03:00 is the time used in notices. A direction whose last train still leaves before 02:30 gets later trips when the train
   *  can be back at its overnight station by 03:30. The PDFs stay as published. */
  const NYE = "2026-12-31", NYE_TARGET = 27 * 3600, NYE_LAST = 26.5 * 3600, NYE_BACK = 27.5 * 3600;
  const NYE_FULL = { M1: ["1-MB", "1-BM"], M2: ["2-TO", "2-OT"], M3: ["3-SR", "3-RS"], M4: ["4-TA", "4-AT"], M5: ["5-TD", "5-DT"], M7: ["7-LP", "7-PL"], T1: ["TRM-YC", "TRM-CY"], T2: ["TRM-SK", "TRM-KS"], RR1: ["SPR-MV", "SPR-VM"], A: ["PM-FU", "PM-UF"] };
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
        const late = mine.filter((t) => t.route === route && t.start >= 22 * 3600).map((t) => t.start).sort((a, b) => a - b);
        if (late.length && Math.abs(late[0] - slot) > 60) slot = late[0];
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
    return padNewYearsEve(out);
  };
  /** Adds a later trip only when that keeps the train's overnight station and brings it back by 03:30. */
  const padNewYearsEve = (trips) => {
    const out = trips.slice();
    let nextId = Math.max(300000, ...out.map((t) => Number(t.id) || 0)) + 1;
    const lastTrip = (line, no) => out.filter((t) => t.line === line && t.no === no).sort((a, b) => a.end - b.end).at(-1);
    const layoverAt = (line, loc) => {
      const gaps = [], by = {};
      for (const t of out.filter((x) => x.line === line)) (by[t.no] ||= []).push(t);
      for (const seq of Object.values(by)) {
        seq.sort((a, b) => a.start - b.start);
        for (let i = 1; i < seq.length; i++) if (seq[i - 1].dest === loc && seq[i].origin === loc && seq[i].start >= seq[i - 1].end) gaps.push(seq[i].start - seq[i - 1].end);
      }
      return gaps.length ? modeOf(gaps) : TURNAROUND;
    };
    const place = (trip, no, start) => {
      const moved = shiftTrip(trip, start - trip.start, nextId++);
      moved.no = no;
      out.push(moved);
      return moved;
    };
    for (const line of Object.keys(NYE_FULL)) {
      const routes = NYE_FULL[line];
      const mine = () => out.filter((t) => t.line === line);
      const lastOf = (route) => mine().filter((t) => t.route === route).sort((a, b) => a.start - b.start).at(-1);
      if (routes.every((route) => lastOf(route).start >= NYE_LAST)) continue;
      const parking = {};
      for (const t of mine()) if (!parking[t.no] || t.end >= parking[t.no].end) parking[t.no] = t;
      for (const no of Object.keys(parking)) parking[no] = parking[no].dest;
      const step = {};
      for (const route of routes) {
        const starts = RT.publishedTrips.filter((t) => t.line === line && t.route === route && t.start >= 21 * 3600 && t.start < 23 * 3600).map((t) => t.start).sort((a, b) => a - b);
        step[route] = modeOf(starts.slice(1).map((s, i) => s - starts[i]));
      }
      for (let n = 0; n < 16; n++) {
        let added = false;
        for (const route of routes) {
          if (!step[route] || lastOf(route).start >= NYE_LAST) continue;
          const sample = lastOf(route), origin = sample.origin;
          for (let start = lastOf(route).start + step[route]; start < NYE_BACK; start += step[route]) {
            if (mine().some((t) => t.route === route && Math.abs(t.start - start) <= 60)) continue;
            const turn = layoverAt(line, origin);
            const ready = Object.keys(parking).map((no) => ({ no, last: lastTrip(line, no) })).filter((x) => x.last && x.last.end >= 21 * 3600 && x.last.dest === origin && x.last.end + turn <= start).sort((a, b) => a.last.end - b.last.end);
            const pick = ready[0];
            if (!pick) continue;
            const home = parking[pick.no], runtime = sample.end - sample.start;
            if (home === sample.dest) {
              if (start + runtime > NYE_BACK) continue;
              place(sample, pick.no, start); added = true; break;
            }
            const backSample = routes.map((r) => lastOf(r)).find((t) => t && t.origin === sample.dest && t.dest === home);
            if (!backSample) continue;
            const backStart = start + runtime + layoverAt(line, sample.dest), backEnd = backStart + (backSample.end - backSample.start);
            if (backEnd > NYE_BACK) continue;
            place(sample, pick.no, start);
            place(backSample, pick.no, backStart);
            added = true; break;
          }
          if (added) break;
        }
        if (!added) break;
      }
    }
    return out;
  };
  let made = {}, runs = {}, serviceDay = null;
  RT.applyDay = (day) => {
    serviceDay = day;
    RT.applyTimetable(RT.weekendDay(day) ? "weekend" : "weekday");
    RT.publishedTrips = RT.trips;
    if (day === NYE) {
      RT.trips = newYearsEve(RT.publishedTrips);
      byStation = indexStations(RT.trips);
      if (RT.service && RT.service.reset) RT.service.reset();
    }
    RT.liveTrips = liveFor(day, RT.trips);
    liveByStation = indexStations(RT.liveTrips);
    made = {}; runs = {};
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
      const runStop = live && !shift ? RT.run(e.trip).find((s) => s.loc === loc) : null;
      if (live && !shift && (RT.cancelled(e.trip) || (runStop && !runStop.calls))) continue;
      const stopDelay = live && !shift ? RT.stopDelay(e.trip, e.k) : 0;
      if (sched + stopDelay < sec) continue;
      const pending = live && !shift && RT.pending(e.trip, e.k, sec);
      const delay = pending ? RT.delay(e.trip, sec) : stopDelay;
      out.push({ trip: e.trip, line: e.trip.line, dest: e.trip.dest, k: e.k, track: (runStop && runStop.track) || e.stop.track, sched, expected: sched + stopDelay, delay, pending, day });
    }
    return out.sort((a, b) => a.expected - b.expected).slice(0, options.limit ?? 10);
  };

  /** Where every train is: [{trip, line, delay, a, b, frac, stopped, next, eta}]. The train is between stops a and b
   *  (location codes) at fraction frac; when stopped is true it stands at a. next is its next calling stop, eta when. */
  RT.positions = (sec = RT.clock().sec) => {
    const out = [];
    for (const t of RT.liveTrips || RT.trips) {
      if (RT.cancelled(t)) continue;
      const stops = RT.run(t), start = stops[0].dep, end = stops[stops.length - 1].arr;
      if (start > sec + 60 || end < sec - 3600) continue;
      if (sec < start - 30 || sec > end + 20) continue;
      let i = 0;
      while (i < stops.length - 1 && stops[i + 1].arr <= sec) i++;
      const s = stops[i], n = stops[i + 1];
      const stopped = !n || sec <= s.dep, k = stopped ? i : i + 1;
      const nextStop = stops.slice(k).find((q) => q.calls && (q.dep > sec || q === stops[stops.length - 1])) || stops[stops.length - 1];
      const next = t.stops.find((q) => q.loc === nextStop.loc) || t.stops[t.stops.length - 1];
      const delay = RT.delay(t, sec);
      out.push({ trip: t, line: t.line, delay, a: s.loc, b: n ? n.loc : s.loc, frac: stopped || !n ? 0 : Math.min(1, (sec - s.dep) / Math.max(1, n.arr - s.dep)), stopped, next, eta: nextStop.arr });
    }
    return out;
  };

  /* ------------------------------------------------------------------ simulated delays */
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  RT.simulatesDelays = () => { try { return localStorage.getItem("rt-delays") !== "off"; } catch { return true; } };
  RT.setSimulatesDelays = (on) => { try { localStorage.setItem("rt-delays", on ? "on" : "off"); } catch { /* private mode */ } };
  const CAUSES = {
    metro: ["signal failure", "train door fault", "points failure", "obstruction on the track", "medical emergency", "security incident", "security incident on board", "power failure", "trespasser on the track", "passenger alarm", "poor track conditions"],
    tram: ["traffic congestion", "parked car blocking the tracks", "tram fault", "collision with a car", "security incident", "security incident on board", "overhead wire fault", "trespasser on the track", "passenger alarm", "poor track conditions"],
    rail: ["signal failure", "broken-down train", "level crossing fault", "security incident", "security incident on board", "power failure", "trespasser on the track", "passenger alarm", "poor track conditions"],
    shuttle: ["signal failure", "train door fault", "points failure", "security incident", "security incident on board", "power failure", "trespasser on the track", "passenger alarm"],
  };
  const TURNAROUND = 120, SHUTTLE_TURNAROUND = 60, HEADWAY = 90;
  const TRAIN_FAULT = new Set(["train door fault", "tram fault", "broken-down train", "security incident on board", "passenger alarm"]);
  // A parked car or a collision holds the trams that pass that stop. Congestion and poor track let them through, more slowly.
  const SLOW = new Set(["traffic congestion", "poor track conditions"]);
  const SHARED = [
    { lines: ["M2", "M3", "M4"], stations: ["TRD", "RKD", "KW", "BPB", "BSM"] },
    { lines: ["M2", "M3"], stations: ["RCS", "WHP", "NOP", "GGH", "MKW", "DMP", "WSP", "BSL", "BGW", "SWP"] },
    { lines: ["T1", "T2"], stations: ["SBV", "DAW", "RDB", "BSL", "DBL"] },
    { lines: ["M2", "T2"], stations: ["KTP", "ABL"] },
  ];
  const sharedLines = (line, loc) => {
    if (loc === "NDP" && (line === "M1" || line === "M4")) return ["M1", "M4"];
    const hit = SHARED.filter((s) => s.lines.includes(line) && s.stations.includes(loc));
    return hit.length ? [...new Set(hit.flatMap((s) => s.lines))] : [line];
  };
  const fleet = () => RT.liveTrips || RT.trips;
  /** Congestion and poor track last for hours, from 2 hours up to 5. */
  const slowMinutes = (rnd) => 120 + Math.floor(rnd() * 181);
  /** How long a disruption lasts. Security incidents and trespassers take more than half an hour to clear. */
  const causeMinutes = (cause, rnd) => {
    const span = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
    if (SLOW.has(cause)) return slowMinutes(rnd);
    if (cause === "security incident") return span(35, 75);
    if (cause === "security incident on board") return span(32, 60);
    if (cause === "trespasser on the track") return span(32, 70);
    if (cause === "medical emergency") return span(18, 42);
    if (cause === "passenger alarm") return span(12, 24);
    if (cause === "power failure") return span(28, 65);
    if (cause === "points failure") return span(22, 50);
    if (cause === "signal failure") return span(18, 45);
    if (cause === "obstruction on the track") return span(20, 48);
    if (cause === "broken-down train") return span(22, 55);
    if (cause === "level crossing fault") return span(18, 42);
    if (cause === "overhead wire fault") return span(22, 55);
    if (cause === "collision with a car") return span(22, 48);
    if (cause === "parked car blocking the tracks") return span(16, 36);
    if (cause === "train door fault" || cause === "tram fault") return span(12, 26);
    return span(15, 35);
  };
  /** Where a train is on the published times: at a station, or between two stations. */
  const placeAt = (trip, sec) => {
    if (sec < trip.start - 20 || sec > trip.end + 20) return null;
    for (let i = 0; i < trip.stops.length; i++) {
      const s = trip.stops[i], n = trip.stops[i + 1];
      if (sec >= s.arr && sec <= s.dep) return { loc: s.loc, at: true };
      if (n && sec > s.dep && sec < n.arr) return { loc: s.loc, next: n.loc, at: false };
    }
    return { loc: trip.dest, at: true };
  };
  const waitingAt = (trip, sec, trips) => {
    if (sec < trip.end || sec > trip.end + 20 * 60) return null;
    const next = trips.find((t) => t.no === trip.no && t.line === trip.line && t.start >= trip.end - 30 && t.id !== trip.id);
    if (next && sec >= next.start) return null;
    return trip.dest;
  };
  /** All simulated incidents of a service day, also those still to come: only show those from RT.alerts(). */
  RT.incidents = (day) => {
    if (made[day]) return made[day];
    const rnd = random(hash("rijndam" + day)), pick = (a) => a[Math.floor(rnd() * a.length)], list = [], codes = Object.keys(RT.lines), trips = fleet();
    const stands = [];
    for (const t of trips) for (const s of t.stops) if (s.calls) stands.push({ trip: t, loc: s.loc, sec: s.arr });
    for (let i = 0, n = 5 + Math.floor(rnd() * 3); i < n; i++) {
      const line = pick(codes), l = RT.lines[line], cause = pick(CAUSES[l.mode]), slow = SLOW.has(cause), minutes = causeMinutes(cause, rnd), trainFault = TRAIN_FAULT.has(cause), skip = cause === "security incident";
      let from, loc, trip = null;
      if (trainFault) {
        const here = stands.filter((s) => s.trip.line === line && s.sec >= 6.5 * 3600 && s.sec <= 23 * 3600);
        if (!here.length) continue;
        const hit = pick(here); from = hit.sec; loc = hit.loc; trip = hit.trip;
      } else {
        from = Math.round((6.5 + rnd() * 16.5) * 60) * 60;
        loc = pick(l.stations.filter((s) => !(l.weekendOnly || []).includes(s)));
        if (!trips.some((t) => t.line === line && t.start <= from && t.end >= from)) continue;
      }
      const lines = trainFault ? [line] : skip ? [...new Set(trips.filter((t) => t.stops.some((s) => s.calls && s.loc === loc)).map((t) => t.line))] : sharedLines(line, loc);
      const ends = from + minutes * 60;
      if (list.some((x) => x.lines.some((c) => lines.includes(c)) && (Math.abs(x.from - from) < 5400 || (from < x.to && ends > x.from)))) continue;
      const tram = lines.some((c) => RT.lines[c].mode === "tram"), train = lines.some((c) => RT.lines[c].mode !== "tram");
      const vehicle = tram && train ? "Trains and trams" : tram ? "Trams" : "Trains";
      const names = lines.map(RT.lineName).join(", ");
      list.push({ id: `sim-${day}-${i}`, simulated: true, type: "delay", severity: skip || minutes >= 10 ? "major" : "minor", lines, stations: [loc], from, to: from + minutes * 60, minutes, trip: trip ? trip.id : null, train: trip ? trip.no : null, hold: !trainFault && !skip && !slow, skip, slow,
        title: skip ? "Station skipped" : "Delays", cause: cause[0].toUpperCase() + cause.slice(1),
        summary: skip ? `Security incident at ${RT.stations[loc].name}. ${vehicle} skip ${RT.stations[loc].name}.` : slow ? `${cause[0].toUpperCase() + cause.slice(1)} near ${RT.stations[loc].name}. ${vehicle} on ${names} run slower.` : `${cause[0].toUpperCase() + cause.slice(1)} near ${RT.stations[loc].name}. ${vehicle} on ${names} are delayed.` });
    }
    return (made[day] = list.sort((a, b) => a.from - b.from));
  };
  const shiftStops = (stops, from, delta) => { if (!delta) return; for (let i = from; i < stops.length; i++) { stops[i].arr += delta; stops[i].dep += delta; } };
  const buildRuns = (day) => {
    const trips = fleet(), incidents = RT.simulatesDelays() ? RT.incidents(day) : [];
    const state = trips.map((trip) => ({ trip, cancelled: false, stops: trip.stops.map((s) => ({ ...s })) }));
    const byTrip = new Map(state.map((s) => [s.trip.id, s]));
    const trains = {};
    for (const s of state) (trains[`${s.trip.line} ${s.trip.no}`] ||= []).push(s);
    let baseline = null;
    const applyTurns = () => {
      // Shuttle trips are rebuilt from the times after the incidents, so a late start does not keep a hold that is no longer needed.
      const held = new Map(state.map((s) => [s.trip.id, s.stops[s.stops.length - 1].arr]));
      if (baseline) for (const s of state) if (s.trip.line === "A") { s.cancelled = false; s.stops = baseline.get(s.trip.id).map((q) => ({ ...q })); }
      for (const seq of Object.values(trains)) {
        if (seq[0].trip.line !== "A") continue;
        seq.sort((a, b) => a.trip.start - b.trip.start);
        for (let i = 1; i < seq.length; i++) {
          if (seq[i].cancelled) continue;
          let prev = i - 1; while (prev >= 0 && seq[prev].cancelled) prev--;
          if (prev < 0) continue;
          const arrived = Math.max(held.get(seq[prev].trip.id), seq[prev].stops[seq[prev].stops.length - 1].arr), sched = seq[i].trip.start;
          if (arrived <= seq[prev].trip.end) continue;
          const ready = arrived + SHUTTLE_TURNAROUND, later = seq[i + 1];
          if (later && ready > later.trip.start) { seq[i].cancelled = true; continue; }
          if (later && ready - sched > 8 * 60 && ready <= later.trip.start) { seq[i].cancelled = true; continue; }
          const dep = Math.max(sched, ready), delta = dep - seq[i].stops[0].dep;
          if (delta > 0) shiftStops(seq[i].stops, 0, delta);
        }
      }
      // Other lines keep the scheduled connection when that train is no more than 10 minutes late.
      // A later train is used only when the scheduled train is further behind, and a departure more than 10 minutes behind is dropped so the train can take a later one.
      if (!baseline) return;
      const place = (s, startDelay) => {
        const base = baseline.get(s.trip.id);
        s.cancelled = false;
        s.stops = s.trip.stops.map((stop, k) => {
          const src = base[k], incidentDelay = Math.max(0, src.arr - stop.arr, src.dep - stop.dep);
          const extra = Math.max(0, startDelay - incidentDelay);
          return { ...src, arr: src.arr + extra, dep: src.dep + extra };
        });
      };
      for (const line of new Set(state.map((s) => s.trip.line))) {
        if (line === "A") continue;
        const lineState = state.filter((s) => s.trip.line === line).sort((a, b) => a.trip.start - b.trip.start || a.trip.id - b.trip.id);
        const introduced = new Set(), pool = [], previous = new Map();
        for (const s of lineState) {
          const before = lineState.filter((q) => q.trip.no === s.trip.no && q.trip.end <= s.trip.start && q.trip.dest === s.trip.origin).sort((a, b) => b.trip.end - a.trip.end)[0];
          if (before) previous.set(s.trip.id, before.trip.id);
        }
        for (const s of lineState) {
          if (!introduced.has(s.trip.no)) {
            introduced.add(s.trip.no);
          } else {
            const here = pool.filter((t) => t.loc === s.trip.origin).sort((a, b) => a.ready - b.ready || a.id - b.id);
            const scheduled = here.find((t) => t.id === previous.get(s.trip.id));
            const reserved = here.filter((t) => lineState.some((q) => q.trip.start > s.trip.start && previous.get(q.trip.id) === t.id));
            let train = scheduled && scheduled.ready - s.trip.start <= 10 * 60 ? scheduled : here.find((t) => !reserved.includes(t));
            if (!train) {
              const prev = lineState.find((q) => q.trip.id === previous.get(s.trip.id));
              // The inbound trip ran, but that train already left on another departure. Keep this published run and leave the waiting trains for their own departures.
              if (prev && !prev.cancelled) { place(s, 0); pool.push({ id: s.trip.id, loc: s.trip.dest, ready: s.stops[s.stops.length - 1].arr + TURNAROUND }); continue; }
              s.cancelled = true; continue;
            }
            // A departure more than 10 minutes behind is dropped so this train can take a later one on time. The later departure still runs.
            if (train.ready - s.trip.start > 10 * 60 && lineState.some((q) => q.trip.origin === s.trip.origin && q.trip.start > s.trip.start)) { s.cancelled = true; continue; }
            pool.splice(pool.indexOf(train), 1);
            place(s, Math.max(0, train.ready - s.trip.start));
          }
          pool.push({ id: s.trip.id, loc: s.trip.dest, ready: s.stops[s.stops.length - 1].arr + TURNAROUND });
        }
      }
    };
    const applyIncidents = () => {
      for (const inc of incidents) {
        const clear = inc.to;
        if (inc.slow) {
          // Trains still pass the station, but the run through it takes longer. The extra time wanders slowly, so neighbouring trains lose a similar amount.
          const passages = [];
          for (const s of state) {
            if (!inc.lines.includes(s.trip.line) || s.cancelled) continue;
            const k = s.stops.findIndex((q) => q.loc === inc.stations[0]);
            if (k < 0) continue;
            const pass = k < s.trip.stops.length - 1 ? s.trip.stops[k].dep : s.trip.stops[k].arr;
            if (pass < inc.from || pass > inc.to) continue;
            passages.push({ s, k, pass });
          }
          passages.sort((a, b) => a.pass - b.pass || a.s.trip.id - b.s.trip.id);
          const rnd = random(hash(inc.id + "-slow"));
          // Each train loses 2 to 8 minutes. The amount moves by at most a minute from one train to the next.
          let extra = (2 + Math.floor(rnd() * 7)) * 60;
          for (const p of passages) {
            // The whole loss is on the run into the station, so the stop itself stays a normal dwell and the train leaves that many minutes late.
            if (p.k > 0) {
              p.s.stops[p.k].arr += extra;
              p.s.stops[p.k].dep += extra;
              if (p.k < p.s.stops.length - 1) shiftStops(p.s.stops, p.k + 1, extra);
            } else {
              p.s.stops[0].arr += extra;
              p.s.stops[0].dep += extra;
              if (p.s.stops.length > 1) shiftStops(p.s.stops, 1, extra);
            }
            extra = Math.max(120, Math.min(480, extra + (Math.floor(rnd() * 3) - 1) * 60));
          }
          continue;
        }
        if (inc.skip) {
          for (const s of state) {
            if (!inc.lines.includes(s.trip.line) || s.cancelled) continue;
            const k = s.stops.findIndex((q) => q.loc === inc.stations[0]);
            if (k < 0 || !s.stops[k].calls || s.stops[k].arr < inc.from || s.stops[k].arr > clear) continue;
            const dwell = s.stops[k].dep - s.stops[k].arr;
            s.stops[k].calls = false; s.stops[k].dep = s.stops[k].arr;
            if (dwell) shiftStops(s.stops, k + 1, -dwell);
          }
          continue;
        }
        if (!inc.hold) {
          const s = byTrip.get(inc.trip); if (!s || s.cancelled) continue;
          const k = s.stops.findIndex((q) => q.loc === inc.stations[0]); if (k < 0) continue;
          const leave = Math.max(s.stops[k].dep, Math.max(s.stops[k].arr, inc.from) + inc.minutes * 60);
          const extra = leave - s.stops[k].dep;
          if (extra > 0) {
            s.stops[k].dep = leave;
            if (k === s.stops.length - 1) s.stops[k].arr = Math.max(s.stops[k].arr, leave);
            else shiftStops(s.stops, k + 1, extra);
          }
          continue;
        }
        for (const s of state) {
          if (!inc.lines.includes(s.trip.line) || s.cancelled) continue;
          const k = s.stops.findIndex((q) => q.loc === inc.stations[0]); if (k < 0) continue;
          if (s.stops[k].dep <= inc.from || s.stops[k].arr >= clear) continue;
          if (s.stops[k].arr <= inc.from) {
            const wait = clear - s.stops[k].dep;
            if (wait > 0) { s.stops[k].dep = clear; shiftStops(s.stops, k + 1, wait); }
          } else if (k > 0 && s.stops[k - 1].dep <= inc.from) {
            // Already on the way: arrive on the normal run, then wait at this station until the line clears.
            if (s.stops[k].arr < clear) {
              const leave = Math.max(s.stops[k].dep, clear), extra = leave - s.stops[k].dep;
              if (extra > 0) {
                s.stops[k].dep = leave;
                if (k === s.stops.length - 1) s.stops[k].arr = Math.max(s.stops[k].arr, leave);
                else shiftStops(s.stops, k + 1, extra);
              }
            }
          } else if (k > 0) {
            const hold = clear - s.stops[k - 1].dep;
            if (hold > 0) { s.stops[k - 1].dep += hold; shiftStops(s.stops, k, hold); }
          }
        }
      }
    };
    const applyHeadway = (only) => {
      const groups = {};
      for (const s of state) {
        if (s.cancelled || (only && s.trip.line !== only)) continue;
        const order = RT.lines[s.trip.line].stations, dir = Math.sign(order.indexOf(s.trip.dest) - order.indexOf(s.trip.origin)) || 1;
        (groups[`${s.trip.line} ${dir}`] ||= []).push(s);
      }
      for (const seq of Object.values(groups)) {
        const stations = [...new Set(seq.flatMap((s) => s.stops.map((q) => q.loc)))];
        for (const loc of stations) {
          if (loc === "NDP" && (seq[0].trip.line === "M1" || seq[0].trip.line === "M4")) continue;
          const passing = seq.map((s) => ({ s, k: s.stops.findIndex((q) => q.loc === loc) })).filter((x) => x.k >= 0);
          const nexts = [...new Set(passing.map((x) => x.s.stops[x.k + 1] ? x.s.stops[x.k + 1].loc : ""))];
          for (const next of nexts) {
            const lane = passing.filter((x) => (x.s.stops[x.k + 1] ? x.s.stops[x.k + 1].loc : "") === next).sort((a, b) => a.s.trip.stops[a.k].dep - b.s.trip.stops[b.k].dep || a.s.trip.id - b.s.trip.id);
            for (let i = 1; i < lane.length; i++) {
              const lead = lane[i - 1], follow = lane[i];
              const ahead = lead.s.stops[lead.k], stop = follow.s.stops[follow.k];
              if (ahead.dep <= lead.s.trip.stops[lead.k].dep && stop.dep <= follow.s.trip.stops[follow.k].dep) continue;
              const gap = Math.min(HEADWAY, Math.max(0, follow.s.trip.stops[follow.k].dep - lead.s.trip.stops[lead.k].dep));
              holdStop(follow.s, follow.k, ahead.dep + gap);
            }
          }
        }
      }
    };
    const holdStop = (s, k, ready) => {
      const stop = s.stops[k];
      if (stop.dep >= ready) return;
      const wait = ready - stop.dep;
      stop.dep = ready;
      if (k === s.stops.length - 1) stop.arr = Math.max(stop.arr, ready);
      else shiftStops(s.stops, k + 1, wait);
    };
    const applySharedHeadway = () => {
      const corridors = [
        { toward: ["SWP", "BGW", "BSL", "WSP", "DMP", "MKW", "GGH", "NOP", "WHP", "RCS", "BSM", "BPB", "KW", "RKD", "TRD"], linesAt: (loc) => (["TRD", "RKD", "KW", "BPB", "BSM"].includes(loc) ? ["M2", "M3", "M4"] : ["M2", "M3"]) },
        { toward: ["SBV", "DAW", "RDB", "BSL", "DBL"], linesAt: () => ["T1", "T2"] },
      ];
      for (const corridor of corridors) {
        for (const stations of [corridor.toward, [...corridor.toward].reverse()]) {
          for (const loc of stations) {
            const lines = corridor.linesAt(loc);
            const passing = state.filter((s) => !s.cancelled && lines.includes(s.trip.line)).map((s) => ({ s, k: s.stops.findIndex((q) => q.loc === loc) })).filter((x) => x.k >= 0 && x.s.stops[x.k + 1] && stations.indexOf(x.s.stops[x.k + 1].loc) === stations.indexOf(loc) + 1);
            passing.sort((a, b) => a.s.trip.stops[a.k].dep - b.s.trip.stops[b.k].dep || a.s.trip.id - b.s.trip.id);
            for (let i = 1; i < passing.length; i++) {
              const lead = passing[i - 1], follow = passing[i];
              const ahead = lead.s.stops[lead.k], stop = follow.s.stops[follow.k];
              if (ahead.dep <= lead.s.trip.stops[lead.k].dep && stop.dep <= follow.s.trip.stops[follow.k].dep) continue;
              const gap = Math.min(HEADWAY, Math.max(0, follow.s.trip.stops[follow.k].dep - lead.s.trip.stops[lead.k].dep));
              holdStop(follow.s, follow.k, ahead.dep + gap);
            }
          }
        }
      }
    };
    const applyNoorderpoort = () => {
      const calls = [];
      for (const s of state) {
        if (s.cancelled || (s.trip.line !== "M1" && s.trip.line !== "M4")) continue;
        const k = s.stops.findIndex((q) => q.loc === "NDP");
        if (k < 0) continue;
        const next = s.stops[k + 1] && s.stops[k + 1].loc, prev = s.stops[k - 1] && s.stops[k - 1].loc;
        const west = next === "MKW" || next === "GGH" || (!next && prev === "NBP");
        const east = next === "NBP" || next === "GVD" || (!next && (prev === "MKW" || prev === "GGH"));
        if (west || east) calls.push({ s, k, west, turnback: s.trip.line === "M1" && !next && prev === "NBP" });
      }
      const occupy = (west) => {
        const seq = calls.filter((c) => c.west === west).sort((a, b) => a.s.stops[a.k].arr - b.s.stops[b.k].arr || a.s.trip.stops[a.k].arr - b.s.trip.stops[b.k].arr || a.s.trip.id - b.s.trip.id);
        let plat1 = null, plat2 = null, plat3 = null;
        for (const c of seq) {
          const stop = c.s.stops[c.k], planned = c.s.trip.stops[c.k];
          let holder = null, platform = west ? "1" : "3";
          if (!west) holder = plat3;
          else if (c.turnback) { holder = plat2; platform = "2"; }
          else if (c.s.trip.line === "M1") holder = plat1;
          else {
            const free1 = plat1 ? plat1.s.stops[plat1.k].dep : -Infinity, free2 = plat2 ? plat2.s.stops[plat2.k].dep : -Infinity;
            if (stop.arr < free1 && free2 < free1) { holder = plat2; platform = "2"; }
            else holder = plat1;
          }
          if (holder) {
            const ahead = holder.s.stops[holder.k], aheadPlan = holder.s.trip.stops[holder.k];
            if (!(ahead.dep <= aheadPlan.dep && stop.dep <= planned.dep)) holdStop(c.s, c.k, ahead.dep);
          }
          if (west && c.s.trip.line === "M4") c.s.stops[c.k].track = platform;
          if (!west) plat3 = c;
          else if (platform === "2") plat2 = c;
          else plat1 = c;
        }
      };
      occupy(true); occupy(false);
    };
    // Single track: one train in the section. A late train keeps the section blocked until it reaches the far passing point.
    // Trains behind and trains coming the other way wait at the entry passing point, then go one by one.
    // M1 north of Noordvliet passes at Rijnwoude Dorp. M5 passes at Westwoud. On the shuttle, Businesspark to P40 is double track:
    // the published times already have trains passing there. The single sections are P10 to Businesspark, P40 to Airport Control, and Airport Control to Terminal 4.
    const SINGLE = [
      { line: "M1", ends: ["NVT", "RWD"] },
      { line: "M1", ends: ["RWD", "PNB"] },
      { line: "M5", ends: ["TRD", "WW"] },
      { line: "M5", ends: ["WW", "DNA"] },
      { line: "A", ends: ["P10", "BSP"] },
      { line: "A", ends: ["P40", "ACT"] },
      { line: "A", ends: ["ACT", "T4"] },
    ];
    const applySingleTrack = (only) => {
      for (const section of SINGLE) {
        if (only && section.line !== only) continue;
        const moves = [];
        for (const s of state) {
          if (s.cancelled || s.trip.line !== section.line) continue;
          const ia = s.stops.findIndex((q) => q.loc === section.ends[0]), ib = s.stops.findIndex((q) => q.loc === section.ends[1]);
          if (ia < 0 || ib < 0) continue;
          const entry = Math.min(ia, ib), exit = Math.max(ia, ib);
          moves.push({ s, entry, exit, ready: s.stops[entry].dep, planned: s.trip.stops[entry].dep });
        }
        const left = moves.slice();
        let freeAt = -Infinity;
        while (left.length) {
          left.sort((a, b) => a.s.stops[a.entry].dep - b.s.stops[b.entry].dep || a.planned - b.planned || a.s.trip.id - b.s.trip.id);
          const next = left.shift();
          const ready = next.s.stops[next.entry].dep;
          if (ready < freeAt) holdStop(next.s, next.entry, freeAt);
          freeAt = next.s.stops[next.exit].arr;
        }
      }
    };
    // Businesspark has one platform, at the end of the single track from P10. The next train waits at P10 or P40 until that platform is free.
    const applyBusinesspark = () => {
      const left = [];
      for (const s of state) {
        if (s.cancelled || s.trip.line !== "A") continue;
        const k = s.stops.findIndex((q) => q.loc === "BSP");
        if (k >= 0) left.push({ s, k, planned: s.trip.stops[k].arr });
      }
      let freeAt = -Infinity;
      while (left.length) {
        left.sort((a, b) => a.s.stops[a.k].arr - b.s.stops[b.k].arr || a.planned - b.planned || a.s.trip.id - b.s.trip.id);
        const next = left.shift();
        const stop = next.s.stops[next.k];
        if (stop.arr < freeAt) {
          const wait = freeAt - stop.arr;
          if (next.k === 0) holdStop(next.s, 0, stop.dep + wait);
          else holdStop(next.s, next.k - 1, next.s.stops[next.k - 1].dep + wait);
        }
        freeAt = next.s.stops[next.k].dep;
      }
    };
    applyIncidents();
    baseline = new Map(state.map((s) => [s.trip.id, s.stops.map((q) => ({ ...q }))]));
    for (let n = 0; n < 8; n++) { applyTurns(); applyHeadway(); applySharedHeadway(); applyNoorderpoort(); applySingleTrack(); applyBusinesspark(); }
    // A shuttle hold can move an arrival, and the next trip then needs the turn again.
    // A Businesspark hold changes when a train enters the single track, and a single-track hold changes when it reaches Businesspark.
    let shuttle = "";
    for (let n = 0; n < 120; n++) {
      applyTurns(); applyHeadway("A");
      let held = "", holdsSettled = false;
      for (let k = 0; k < 40; k++) {
        applySingleTrack("A"); applyBusinesspark();
        const nowHeld = state.filter((s) => s.trip.line === "A" && !s.cancelled).map((s) => s.stops.map((q) => q.arr + "/" + q.dep).join(",")).join("|");
        if (nowHeld === held) { holdsSettled = true; break; }
        held = nowHeld;
      }
      const next = state.filter((s) => s.trip.line === "A").map((s) => s.cancelled ? "x" : s.stops.map((q) => q.arr + "/" + q.dep).join(",")).join("|");
      if (holdsSettled && next === shuttle) break;
      shuttle = next;
    }
    return { byTrip, cancelled: new Set(state.filter((s) => s.cancelled).map((s) => s.trip.id)) };
  };
  const dayRuns = () => {
    const day = serviceDay || RT.clock().day;
    if (!runs[day]) runs[day] = buildRuns(day);
    return runs[day];
  };
  /** Delayed times of a trip: the published stops, moved by the delays of that day. */
  RT.run = (trip) => (RT.simulatesDelays() ? dayRuns().byTrip.get(trip.id)?.stops : null) || trip.stops;
  RT.cancelled = (trip) => RT.simulatesDelays() && dayRuns().cancelled.has(trip.id);
  /** Delay in seconds of a trip at one stop. */
  RT.stopDelay = (trip, k) => {
    const run = RT.run(trip), stop = trip.stops[k], late = run[k];
    if (!stop || !late) return 0;
    const planned = k === trip.stops.length - 1 ? Math.max(stop.arr, stop.dep) : stop.dep;
    const actual = k === trip.stops.length - 1 ? Math.max(late.arr, late.dep) : late.dep;
    return Math.max(0, actual - planned);
  };
  /** Delay in seconds a trip has built up by `sec`. It grows while the train is held, and stays put once that delay has cleared. */
  RT.delay = (trip, sec) => {
    if (!RT.simulatesDelays() || RT.cancelled(trip)) return 0;
    const run = RT.run(trip), plan = trip.stops;
    let i = 0;
    while (i < run.length - 1 && run[i + 1].arr <= sec) i++;
    if (i === run.length - 1) return Math.max(0, Math.round(run[i].arr - plan[i].arr));
    if (sec <= run[i].dep) {
      const plannedDwell = Math.max(0, plan[i].dep - plan[i].arr), held = run[i].dep - run[i].arr > plannedDwell + 1;
      // A normal stop after a delay that has already happened: the wait is the usual dwell, so the delay stays at the arrival delay.
      if (!held && sec >= run[i].arr) return Math.max(0, Math.round(run[i].arr - plan[i].arr));
      if (sec <= plan[i].arr) return 0;
      if (sec <= plan[i].dep) return Math.max(0, Math.round(Math.min(sec, run[i].arr) - plan[i].arr));
      return Math.max(0, Math.round(sec - plan[i].dep));
    }
    const frac = Math.min(1, (sec - run[i].dep) / Math.max(1, run[i + 1].arr - run[i].dep));
    const plannedAt = plan[i].dep + frac * (plan[i + 1].arr - plan[i].dep);
    return Math.max(0, Math.round(sec - plannedAt));
  };
  /** True when stop k is late and that delay has not finished, so the expected time is not known yet.
   *  Once the line's delay incident has cleared, the expected times are shown again, including later trains that are still late. */
  RT.pending = (trip, k, sec) => {
    if (!RT.simulatesDelays() || RT.cancelled(trip) || !trip.stops[k]) return false;
    const run = RT.run(trip), last = k === trip.stops.length - 1;
    const planned = last ? trip.stops[k].arr : trip.stops[k].dep, actual = last ? run[k].arr : run[k].dep;
    if (actual <= planned + 1 || actual <= sec) return false;
    const day = serviceDay || RT.clock().day;
    if (!RT.incidents(day).some((inc) => inc.lines.includes(trip.line) && inc.from <= sec && sec <= inc.to)) return false;
    return RT.delay(trip, sec) + 1 < actual - planned;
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
      <div><strong>${RT.esc(NET.agency)}</strong><p>A fictional transit agency, based on the Rijndam 2020 network for Metro Simulator (sim.bemined.nl). Fares are made up.</p></div>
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
