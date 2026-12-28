/* Rijndam Transit: trip search over the timetable. Needs core.js; no page code in here.
 *
 *   const r = RT.plan("RCS", "RDA", {day: "2027-01-05", sec: 29700, by: "depart"});
 *
 * options: day      service day of `sec` (default today)
 *          sec      seconds of the service day (default now): leave at or after it, or be there at or before it
 *          by       "depart" (default) or "arrive"
 *          limit    at most this many options at first (default 6)
 *          earlier  this many more before the first one; later: this many more after the last one
 *          still    function(option) -> true for an option from before `sec` that can still be caught (a late train)
 *          exact    true: every Pareto-optimal option, also with a change that saves less than a minute
 *
 * returns: {from, to, day, sec, by, options, hasEarlier, hasLater, error}
 *   error   null, "unknown" (station), "same" (from is to) or "none" (no trip in the timetable)
 *   option  {id, day, shift, dep, arr, duration, changes, legs, transfers}, in order of departure.
 *           day is the service day it runs on: shift days after the day asked for. dep and arr count from the day asked for.
 *   leg     {trip, line, from, to, a, b, dep, arr, track, arrTrack, dest}; a and b are positions in trip.stops
 *   transfer {loc, from, to, wait, need}: seconds between arrival and departure, and seconds needed
 *
 * HOW. The timetable is the same every service day and no train runs from one into the next, so trips are searched
 * within one service day. For a pair of stations every departure of the day is tried, the last one first, with the RAPTOR
 * method: round n finds the earliest arrival everywhere with n trains. A trip counts only when it arrives before every
 * trip that leaves later with as many trains or fewer. That gives all best trips of the day at once; "depart at",
 * "arrive by", earlier and later are then just different parts of the same list.
 */
(function () {
  "use strict";
  const RT = window.RT, DAY = 86400, ROUNDS = 7;

  /** Seconds needed to change from one line to another. The M3 shuttle at Station Westplein waits for M2. */
  RT.changeTime = (a, b, loc) => {
    if (loc === "SWP" && ((a === "M2" && b === "M3") || (a === "M3" && b === "M2"))) return 60;
    return RT.lines[a].mode === RT.lines[b].mode ? 120 : 180;
  };

  /* The timetable in a shape that is quick to search: trips with the same stops and running times form a pattern. */
  let net = null;
  function prepare() {
    if (net && net.trips === RT.trips) return net;
    const lines = Object.keys(RT.lines), code = Object.keys(RT.stations), at = {}, L = lines.length, S = code.length;
    code.forEach((c, i) => (at[c] = i));
    const found = new Map(), patternOf = [];
    for (const trip of RT.trips) {
      let key = trip.line;
      for (const q of trip.stops) if (q.calls) key += `|${q.loc}${q.arr - trip.start},${q.dep - trip.start}`;
      let p = found.get(key);
      if (!p) {
        p = { line: lines.indexOf(trip.line), stops: [], pos: new Map(), trips: [] };
        trip.stops.forEach((q, k) => { if (q.calls && q.loc in at) { p.pos.set(at[q.loc], p.stops.length); p.stops.push({ s: at[q.loc], k, arr: q.arr - trip.start, dep: q.dep - trip.start }); } });
        found.set(key, p);
      }
      p.trips.push(trip);
      patternOf[trip.id] = p;
    }
    const patterns = [...found.values()], boards = Array.from({ length: S * L }, () => []), linesAt = Array.from({ length: S }, () => []);
    patterns.forEach((p, i) => {
      p.trips.sort((a, b) => a.start - b.start);
      p.starts = Float64Array.from(p.trips, (t) => t.start);
      p.stops.forEach((q, n) => {
        if (n === p.stops.length - 1) return;
        boards[q.s * L + p.line].push([i, n]);
        if (!linesAt[q.s].includes(p.line)) linesAt[q.s].push(p.line);
      });
    });
    const change = new Float64Array(S * L * L);
    for (let s = 0; s < S; s++) for (let a = 0; a < L; a++) for (let b = 0; b < L; b++) change[(s * L + a) * L + b] = RT.changeTime(lines[a], lines[b], code[s]);
    return (net = { trips: RT.trips, lines, code, at, L, S, patterns, patternOf, boards, linesAt, change });
  }

  /** All best trips between two stations on one service day: [{dep, arr, rides: [{trip, a, b}]}], a and b in pattern stops. */
  function search(from, to) {
    const { L, S, patterns, boards, linesAt, change } = prepare(), W = S * L;
    const ready = Array.from({ length: ROUNDS }, () => new Float64Array(W).fill(Infinity)); // when a line can be boarded there
    const via = Array.from({ length: ROUNDS }, () => new Array(W).fill(null)); // and how that place was reached
    const best = new Float64Array(ROUNDS).fill(Infinity), out = [];
    for (const r of ready) r.fill(-Infinity, from * L, from * L + L); // going back to the start never helps

    const starts = [];
    for (const p of patterns) { const n = p.pos.get(from); if (n !== undefined && n < p.stops.length - 1) p.trips.forEach((trip) => starts.push([trip.start + p.stops[n].dep, p, trip, n])); }
    starts.sort((x, y) => y[0] - x[0]);

    const first = new Int16Array(patterns.length).fill(-1);
    let queue = [], made = [];
    /** A train reaches a stop. False when going on with it is no use. */
    const arrive = (round, p, stop, trip, a, b, prev) => {
      const time = trip.start + stop.arr;
      if (stop.s === to) {
        if (time < best[round]) { made[round] = { trip, a, b, prev }; for (let j = round; j < ROUNDS; j++) if (time < best[j]) best[j] = time; }
        return false;
      }
      if (time >= best[Math.min(round + 1, ROUNDS - 1)]) return time < best[round]; // no use changing here, but this train may still get there
      let label = null;
      for (const line of linesAt[stop.s]) {
        const i = stop.s * L + line, t = time + change[(stop.s * L + p.line) * L + line];
        if (t >= ready[round][i]) continue;
        label = label || { trip, a, b, prev };
        for (let j = round; j < ROUNDS; j++) if (t < ready[j][i]) { ready[j][i] = t; via[j][i] = label; }
        for (const [q, n] of boards[i]) { if (first[q] < 0) queue.push(q); if (first[q] < 0 || n < first[q]) first[q] = n; }
      }
      return true;
    };

    for (let g = 0; g < starts.length;) {
      const dep = starts[g][0];
      made = [];
      for (; g < starts.length && starts[g][0] === dep; g++) {
        const [, p, trip, a] = starts[g];
        for (let b = a + 1; b < p.stops.length; b++) if (!arrive(1, p, p.stops[b], trip, a, b, null)) break;
      }
      for (let round = 2; round < ROUNDS && queue.length; round++) {
        const todo = queue.map((q) => [patterns[q], first[q]]);
        for (const q of queue) first[q] = -1;
        queue = [];
        for (const [p, n0] of todo) {
          let on = p.trips.length, a = -1, prev = null;
          for (let n = n0; n < p.stops.length; n++) {
            const stop = p.stops[n], i = stop.s * L + p.line, t = ready[round - 1][i];
            if (a >= 0 && !arrive(round, p, stop, p.trips[on], a, n, prev)) { on = p.trips.length; a = -1; } // an earlier train may still be caught further on
            if (n === p.stops.length - 1 || t === Infinity || t === -Infinity) continue;
            let lo = 0, hi = on; // the first train that leaves here at t or later, if before the one we are on
            while (lo < hi) { const mid = (lo + hi) >> 1; if (p.starts[mid] + stop.dep >= t) hi = mid; else lo = mid + 1; }
            if (lo < on) { on = lo; a = n; prev = via[round - 1][i]; }
          }
        }
      }
      for (const q of queue) first[q] = -1;
      queue = [];
      for (const last of made) if (last) {
        const rides = [];
        for (let x = last; x; x = x.prev) rides.unshift({ trip: x.trip, a: x.a, b: x.b });
        const end = net.patternOf[last.trip.id].stops[last.b];
        out.push({ dep, arr: last.trip.start + end.arr, rides, tidy: false });
      }
    }
    return out.sort((x, y) => x.dep - y.dep || x.rides.length - y.rides.length);
  }

  /** Leaves out trips that are best on paper only: an extra change that saves less than a minute, or a trip with fewer
   *  changes that takes over half an hour longer for each change it avoids. */
  function sensible(all) {
    const cost = (x, y) => (y.dep - x.dep) + (x.arr - y.arr); // seconds that x takes more than y, at both ends
    return all.filter((x, i) => {
      for (const step of [-1, 1]) for (let j = i + step; j >= 0 && j < all.length && Math.abs(all[j].dep - x.dep) < 7200; j += step) {
        const y = all[j], extra = x.rides.length - y.rides.length;
        if (extra > 0 && y.dep <= x.dep && y.arr >= x.arr && -cost(x, y) < 60 * extra) return false;
        if (extra > 0 && y.dep > x.dep && y.arr - x.arr < 60 * extra && y.arr >= x.arr) return false;
        if (extra > 0 && y.arr < x.arr && x.dep - y.dep < 60 * extra) return false;
        if (extra < 0 && y.dep >= x.dep && y.arr <= x.arr && cost(x, y) > 1800 * -extra) return false;
      }
      return true;
    });
  }

  /** The most comfortable places to change between these trains: {score, rides}, or null when they do not connect.
   *  First the tightest change counts, then all changes together, in minutes; then stations with more lines. */
  function connect(trips, from, to) {
    const { patternOf, change, L, linesAt } = net, pats = trips.map((t) => patternOf[t.id]);
    let top = null;
    const go = (i, a, rides, tight, sum, hubs, spare) => {
      const p = pats[i], t = trips[i];
      if (i === trips.length - 1) {
        const b = p.pos.get(to);
        if (b === undefined || b <= a) return;
        const score = ((tight * 1000 + sum) * 100 + hubs) * 10000 + Math.min(9999, spare);
        if (!top || score > top.score) top = { score, rides: [...rides, { trip: t, a, b }] };
        return;
      }
      const q = pats[i + 1], u = trips[i + 1];
      for (let b = a + 1; b < p.stops.length; b++) {
        const s = p.stops[b].s, n = q.pos.get(s);
        if (s === to) break;
        if (n === undefined || n === q.stops.length - 1) continue;
        const left = u.start + q.stops[n].dep - t.start - p.stops[b].arr - change[(s * L + p.line) * L + q.line];
        if (left < 0) continue;
        const m = Math.floor(left / 60);
        go(i + 1, n, [...rides, { trip: t, a, b }], Math.min(tight, m), sum + m, hubs + linesAt[s].length, spare + left);
      }
    };
    const a = pats[0].pos.get(from);
    if (a !== undefined) go(0, a, [], 999, 0, 0, 0);
    return top;
  }

  /** Picks the most comfortable trains and changes among trips with the same departure, arrival and number of changes. */
  function tidy(x, from, to) {
    if (x.tidy) return x;
    x.tidy = true;
    const n = x.rides.length;
    if (n === 1) return x;
    let top = connect(x.rides.map((r) => r.trip), from, to);
    const attempt = (trips) => { const c = connect(trips, from, to); if (c && (!top || c.score > top.score)) top = c; };
    if (n <= 3) {
      const heads = [], tails = [];
      for (const p of net.patterns) {
        const a = p.pos.get(from), b = p.pos.get(to);
        if (a !== undefined && a < p.stops.length - 1) for (const t of p.trips) if (t.start + p.stops[a].dep === x.dep) heads.push(t);
        if (b) for (const t of p.trips) if (t.start + p.stops[b].arr === x.arr) tails.push(t);
      }
      const between = n === 3 ? RT.trips.filter((t) => t.start < x.arr && t.end > x.dep) : [null];
      for (const h of heads) for (const t of tails) for (const m of between) attempt(m ? [h, m, t] : [h, t]);
    }
    if (top) x.rides = top.rides;
    return x;
  }

  const kept = new Map();
  function bestOfDay(from, to) {
    const key = `${from} ${to}`;
    let r = kept.get(key);
    if (!r) { const exact = search(net.at[from], net.at[to]); r = { exact, sensible: sensible(exact) }; }
    kept.delete(key); kept.set(key, r);
    if (kept.size > 12) kept.delete(kept.keys().next().value);
    return r;
  }

  function build(x, shift, day, from, to) {
    tidy(x, net.at[from], net.at[to]);
    const move = shift * DAY;
    const legs = x.rides.map(({ trip, a, b }) => {
      const p = net.patternOf[trip.id], ka = p.stops[a].k, kb = p.stops[b].k, u = trip.stops[ka], v = trip.stops[kb];
      return { trip, line: trip.line, from: u.loc, to: v.loc, a: ka, b: kb, dep: u.dep + move, arr: v.arr + move, track: u.track, arrTrack: v.track, dest: trip.dest };
    });
    const transfers = legs.slice(1).map((l, i) => ({ loc: l.from, from: legs[i].line, to: l.line, wait: l.dep - legs[i].arr, need: RT.changeTime(legs[i].line, l.line, l.from) }));
    const on = RT.addDays(day, shift);
    return { id: `${on}_${legs.map((l) => l.trip.id).join("-")}`, day: on, shift, dep: x.dep + move, arr: x.arr + move, duration: x.arr - x.dep, changes: legs.length - 1, legs, transfers };
  }

  RT.plan = (from, to, options = {}) => {
    const clock = RT.clock(), day = options.day || clock.day, sec = options.sec ?? clock.sec, by = options.by === "arrive" ? "arrive" : "depart";
    const result = { from, to, day, sec, by, options: [], hasEarlier: false, hasLater: false, error: null };
    const known = (c) => Object.prototype.hasOwnProperty.call(RT.stations, c);
    if (!known(from) || !known(to)) return { ...result, error: "unknown" };
    if (from === to) return { ...result, error: "same" };
    prepare();
    const list = bestOfDay(from, to)[options.exact ? "exact" : "sensible"];
    if (!list.length) return { ...result, error: "none" };

    const limit = options.limit ?? 6, few = Math.min(4, limit), HOUR = 3600, all = [];
    for (const shift of [-1, 0, 1]) for (const x of list) all.push({ x, shift, dep: x.dep + shift * DAY, arr: x.arr + shift * DAY });
    const fits = (o) => (by === "arrive" ? o.arr <= sec : o.dep >= sec), good = all.filter(fits), rest = all.filter((o) => !fits(o));
    const more = Math.max(0, options.earlier || 0), after = Math.max(0, options.later || 0);
    let show;
    if (by === "depart") {
      let n = 0, soonest = 0;
      while (n < good.length && (n < few || (n < limit && good[n].dep <= sec + HOUR))) n++;
      for (let i = 1; i < good.length && good[i].dep < good[soonest].arr; i++) if (good[i].arr < good[soonest].arr) soonest = i;
      n = Math.max(n, soonest + 1); // the first to arrive is always there
      const late = options.still ? rest.slice(-12).filter((o) => o.dep > sec - HOUR && options.still(build(o.x, o.shift, day, from, to))) : [];
      show = [...new Set([...(more ? rest.slice(-more) : []), ...late, ...good.slice(0, n + after)])];
      result.hasEarlier = more < rest.length; result.hasLater = n + after < good.length;
    } else {
      let n = 0;
      while (n < good.length && (n < few || (n < limit && good[good.length - 1 - n].arr >= sec - HOUR))) n++;
      show = [...(n + more ? good.slice(-(n + more)) : []), ...rest.slice(0, after)];
      result.hasEarlier = n + more < good.length; result.hasLater = after < rest.length;
    }
    result.options = show.map((o) => build(o.x, o.shift, day, from, to)).sort((a, b) => a.dep - b.dep || a.changes - b.changes);
    return result;
  };
})();
