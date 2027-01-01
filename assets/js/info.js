/* Travel info: everything with a time or a frequency is worked out from the timetable. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), esc = RT.esc, codes = Object.keys(RT.lines), name = (loc) => esc(RT.stations[loc].name);
  const badges = (lines) => `<span class="badges">${lines.map((l) => RT.badge(l, { link: true })).join("")}</span>`;
  const listed = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
  const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  const H = 3600, trips = RT.publishedTrips || RT.trips;

  /** Departures at `from` of trips on a line that go on to `to`, in seconds. */
  function runs(line, from, to) {
    const out = [];
    for (const t of trips) {
      if (t.line !== line) continue;
      const a = t.stops.findIndex((s) => s.calls && s.loc === from), b = t.stops.findIndex((s) => s.calls && s.loc === to);
      if (a >= 0 && b > a) out.push(t.stops[a].dep);
    }
    return out.sort((x, y) => x - y);
  }
  /** The part of a line with trains all day: without weekend-only and rush-hour stations. */
  function core(line) { const l = RT.lines[line], s = l.stations.filter((x) => !l.weekendOnly.includes(x) && !l.rushOnly.includes(x)); return [s[0], s[s.length - 1]]; }
  function every(times, from, to) {
    const w = times.filter((t) => t >= from * H && t <= to * H), m = w.length > 3 ? median(w.slice(1).map((t, i) => t - w[i])) : null;
    return m ? `every ${String(Math.round(m / 30) / 2)} min` : "";
  }
  const direct = (a, b, line) => { const out = []; for (const t of trips) { if (t.line !== line) continue; const i = t.stops.findIndex((s) => s.calls && s.loc === a), j = t.stops.findIndex((s) => s.calls && s.loc === b); if (i >= 0 && j > i) out.push(t.stops[j].arr - t.stops[i].dep); } return median(out); };
  const minutes = (s) => (s ? Math.max(1, Math.round(s / 60)) : null);

  /* ---------------------------------------------------------------- the networks */
  const USE = { metro: "The city and the airport. The fastest way across town.", tram: "Shorter trips between neighbourhoods, with stops at street level.", rail: "Longer trips between the main stations, with few stops.", shuttle: "Between Rijndam Airport station, Terminal 4 and the car parks." };
  $("networks").innerHTML = Object.keys(RT.modes).map((m) => `<tr><td>${RT.modeIcon(m, 18)}${esc(RT.modes[m])}</td><td>${badges(codes.filter((l) => RT.lines[l].mode === m))}</td><td>${USE[m]}</td></tr>`).join("");

  const allDay = (loc) => RT.stations[loc].lines.filter((l) => !RT.lines[l].rushOnly.includes(loc) && !RT.lines[l].weekendOnly.includes(loc));
  const hubs = Object.keys(RT.stations).map((s) => ({ s, lines: allDay(s), modes: new Set(allDay(s).map((l) => RT.lines[l].mode)).size }))
    .filter((h) => h.modes > 1 || h.lines.length > 2).sort((a, b) => b.lines.length - a.lines.length || b.modes - a.modes || RT.stations[a.s].name.localeCompare(RT.stations[b.s].name)).slice(0, 9);
  $("hubs").innerHTML = hubs.map((h) => `<li>${RT.stationLink(h.s)}${badges(h.lines)}</li>`).join("");

  /* ---------------------------------------------------------------- M3 */
  {
    const [west, end] = core("M3"), far = RT.lines.M3.stations[0], centre = "RCS";
    const m2 = trips.filter((t) => t.line === "M2").map((t) => { const k = t.stops.findIndex((s) => s.calls && s.loc === west), c = t.stops.findIndex((s) => s.calls && s.loc === centre); return c >= 0 && k > c ? t.stops[k].arr : null; }).filter(Boolean);
    const m3 = trips.filter((t) => t.line === "M3" && t.origin === west && t.dest === end).map((t) => t.start).sort((a, b) => a - b);
    const wait = median(m2.filter((t) => t > 10 * H && t < 15 * H).map((t) => (m3.find((d) => d >= t + 30) ?? t) - t));
    $("m3-text").innerHTML = `For most of the day, M3 runs between ${name(west)} and ${name(end)}. It is timed to meet M2: coming from the city centre, you have about ${minutes(wait)} minutes to change.`;
    /* the through trains, in blocks with less than two hours between them */
    const blocks = (times) => times.reduce((b, t) => { const last = b[b.length - 1]; last && t - last[1] < 2 * H ? (last[1] = t) : b.push([t, t]); return b; }, []);
    const text = (from, to) => { const b = blocks(runs("M3", from, to)); return b.length ? `<li>From ${name(from)}: ${listed(b.map(([x, y]) => `${RT.hm(x)} to ${RT.hm(y)}`))}</li>` : ""; };
    const through = text(west, far) + text(far, west);
    $("m3-rush").hidden = !through;
    $("m3-rush").innerHTML = `<p>In the rush hours, M3 also runs through the city centre to ${name(far)}, without a change. First and last departures of these trains:</p><ul class="plain">${through}</ul>`;
  }

  /* ---------------------------------------------------------------- airport */
  {
    const ride = minutes(direct("RCS", "RDA", "M4")), bus = minutes(direct("RDA", "T4", "A"));
    const often = (l, a, b) => { const e = every(runs(l, a, b), 10, 15); return e ? ` It runs ${e}utes in the daytime.` : ""; };
    $("airport-m4").innerHTML = `Take ${RT.badge("M4", { link: true })} to ${RT.stationLink("RDA")}.${ride ? ` From Centraal Station this takes about ${ride} minutes.` : ""}${often("M4", "RCS", "RDA")}`;
    $("airport-shuttle").innerHTML = `Change to the ${RT.badge("A", { link: true })} for ${RT.stationLink("T4")}${bus ? `, about ${bus} minute${bus === 1 ? "" : "s"}` : ""}, or in the other direction for the car parks.${often("A", "RDA", "T4")}`;
  }

  /* ---------------------------------------------------------------- first and last trains */
  $("hours-body").innerHTML = codes.map((l) => {
    const [a, b] = core(l);
    return [[a, b], [b, a]].map(([from, to], i) => {
      const t = runs(l, from, to); if (!t.length) return "";
      const day = every(t, 10, 15), night = every(t, 21, 23.5);
      return `<tr class="${i ? "second" : "first"}"><td>${i ? `<span class="sr-only">${l}</span>` : RT.badge(l, { link: true })}</td><td class="from">${name(from)}</td><td class="to">${name(to)}</td><td class="time" data-label="First">${RT.hm(t[0])}</td><td class="time last" data-label="Last">${RT.hm(t[t.length - 1])}</td><td class="often" data-label="Daytime">${day || "&ndash;"}</td><td class="often" data-label="Evening">${night || "&ndash;"}</td></tr>`;
    }).join("");
  }).join("");
  {
    const from = Math.min(...trips.map((t) => t.start)), to = Math.max(...trips.map((t) => t.end));
    const span = `The first trains leave at about ${RT.hm(from)} and the last ones arrive at about ${RT.hm(to)}.`;
    const valid = new Date(RT.info.effective.replace(/^\D*?(?=[A-Z][a-z]+ \d)/, "")), since = isNaN(valid) ? "" : ` from ${valid.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`;
    const days = RT.info.days === "Weekends and holidays" ? "weekend and holiday" : RT.info.days.toLowerCase().replace(/s$/, "");
    $("hours-text").textContent = `${span} This is the ${days} timetable${since}.`;
    $("night-text").textContent = `No. ${span}`;
  }

  /* ---------------------------------------------------------------- step-free stations */
  {
    const free = (window.RT_ACCESS && window.RT_ACCESS.stepFree) || [];
    const byName = (a, b) => RT.stations[a].name.localeCompare(RT.stations[b].name, "nl");
    const names = free.filter((c) => RT.stations[c]).sort(byName).map((c) => RT.stationLink(c));
    const other = Object.keys(RT.stations).filter((c) => !free.includes(c)).sort(byName).map((c) => RT.stationLink(c));
    $("step-free").innerHTML = `Step-free access to the platforms: ${names.join(", ")}. Not marked as step-free: ${other.join(", ")}.`;
  }

  /* ---------------------------------------------------------------- lifts and escalators now */
  function lifts() {
    const n = RT.alerts().filter((a) => a.type === "accessibility"), html = n.length ? n.map((a) => `<p class="note"><strong>${esc(a.title)}.</strong> ${esc(a.summary)} ${esc(a.body)}</p>`).join("") : `<p class="muted">No lifts are reported out of use.</p>`;
    if ($("lifts").source !== html) $("lifts").innerHTML = $("lifts").source = html;
  }
  RT.every(60000, lifts);

  /* ---------------------------------------------------------------- where you are on the page */
  const links = [...document.querySelectorAll("#contents a")], sections = links.map((a) => $(a.hash.slice(1)));
  function mark() {
    let i = sections.findIndex((s) => s.getBoundingClientRect().bottom > 180); if (i < 0) i = sections.length - 1;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) i = sections.length - 1;
    links.forEach((a, k) => (k === i ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
  }
  let waiting = false;
  addEventListener("scroll", () => { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; mark(); }); } }, { passive: true });
  addEventListener("resize", mark); addEventListener("load", mark); mark();
})();
