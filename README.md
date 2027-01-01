# Rijndam Transit website

Plain HTML, CSS and JavaScript: no build step, no server and no libraries. Open `index.html`.

After a weekday timetable change, run `tools\make_pdfs.py` and then `tools\export_site.py`. That replaces `data/network.js`,
`data/timetable.js` and the PDFs in `timetables/`. For the weekend timetable, run `tools\make_weekend.py`: it writes the combined PDFs, with weekday times and then weekend times, and `data/network-weekend.js` and `data/timetable-weekend.js`. It does not write an `.act` file. The current PDFs are effective 7 December 2026. The PDFs from 3 January 2027 are kept as well, and the Lines pages link to both.
On Saturdays, Sundays and Canadian public holidays the website uses the weekend timetable. Everything on the site follows from those files.
If lines, stations or track changed as well, run `tools\make_system_map.py` after the export: it redraws the system map in
`data/system-map.js`. A change of times only does not need it.

| File | What it is |
| --- | --- |
| `data/notices.js` | Service notices and planned works. Edit by hand. |
| `data/system-map.js` | Drawing of the combined system map. |
| `assets/js/core.js` | Clock, trips, departures, train positions, simulated delays, header and footer. |
| `assets/js/map.js` | Draws the maps. |
| `assets/css/theme.css` | Colours, type and controls for every page. |

To test another moment, add `?now=2027-01-05T08:15` to any page. The bar at the top goes back to local time.

## Every page

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Plan a trip - Rijndam Transit</title>
  <link rel="stylesheet" href="assets/css/theme.css">
  <link rel="stylesheet" href="assets/css/plan.css">
</head>
<body data-page="plan">
  <main>...</main>
  <script src="data/network.js"></script>
  <script src="data/timetable.js"></script>
  <script src="data/notices.js"></script>
  <script src="data/system-map.js"></script>
  <script src="assets/js/core.js"></script>
  <script src="assets/js/map.js"></script>
  <script src="assets/js/plan.js"></script>
</body>
</html>
```

`data-page` is `home`, `plan`, `live`, `maps`, `lines`, `stations`, `timetables`, `alerts`, `works` or `info`. The header and
footer are added by `core.js`. `system-map.js` and `map.js` are only needed on pages with a map.

Links between pages: `lines.html?line=M1`, `stations.html?s=RCS`, `plan.html?from=MLW&to=RDA`, `maps.html?live=M1#live` (the live map).
