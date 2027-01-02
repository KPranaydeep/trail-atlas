# Trail Atlas

An installable, offline-first private trail library and connected-journey planner. The static site does not contain GPS tracks, home coordinates, or API credentials.

- On Import trails, select `Trail_Atlas_Batch_Full.zip` and tap Import full ZIP. No extraction or individual track selection needed.
- Pick a base using a saved location, public Indian town search, an interactive map pin, or phone GPS. Manual coordinates remain available under Advanced. Map/search need internet; saved bases are kept on the device.
- Use a saved base location, analyze all four round-trip patterns, and find partial or full secondary trail connections.
- Plan by distance in 10 km steps: fit full trails, checked connected routes and partial GPX loops within an absolute home-to-home km budget. A persistent exact GPS index is built once per track, and changing the budget only recalculates from it and saved directional ORS road legs; new route requests are explicitly initiated.
- Expand View route map for round trips, distance-budget results, connected routes and table results. The offline preview draws original GPS geometry; the optional online street map adds OpenStreetMap tiles. Cached road details draw the actual ORS road geometry as blue solid lines and show turn-by-turn steps. Analyze all trails, Analyze + connect trails and Recover missing routes also fill in directions missing from older saved distances. Pause keeps completed legs. Refresh replaces each road after a successful detailed response. A per-trip retry is available after interruptions or failures. Each directional road result is cached separately in IndexedDB. Dashed links are schematic or unresolved. Download one ordered GPX after all roads are loaded. Install the compatible Worker in worker/trail-atlas-worker.js first.
- Recover missing routes using exact endpoint joins, exact recorded GPS junctions (exportable GPX), and bounded, explicitly conditional recorded-track access estimates. No fabricated road distances.
- Road-distance checks use a separately configured OpenRouteService proxy. Use HTTPS and set the proxy's allowed origin to `https://kpranaydeep.github.io`.
- Deploy the repository root from the `main` branch with GitHub Pages. See `SETUP.txt` for migration, configuration, and limitations.

Planned site: https://kpranaydeep.github.io/trail-atlas/

GPS track geometry and cached road legs are approximate planning information; verify trail access, direction restrictions, road conditions and permits before travel.


Route preview regression test (synthetic GPX and simulated road legs): `node tests/route-preview.test.cjs`.


Road details tests: `node tests/road-details.test.cjs`, `node tests/worker-details.test.mjs` (simulated upstream). See `worker/README.md` for the Cloudflare upgrade.

## Ride & hike (v14)

Open [Hikes](https://kpranaydeep.github.io/trail-atlas/#hikes) without importing the motorcycle ZIP. Choose a base or use the public Hoodi Circle shortcut. The base is shared across planners. Set your existing HTTPS routing Worker in Round trips if needed. Check missing rides uses up to two directional requests per visible hike with a parking pin. The app reuses detailed ORS responses and displays their date. Road time uses the driving-car profile. Check two-wheeler restrictions separately.

- Total time includes both road directions, the walking allowance and adjustable breaks or transfers. Missing roads and large endpoint offsets are unverified. A listed hike never establishes that it is open. Check permits, parking and return logistics first.
- Public guides and seven Gaia GPS maps are linked from the catalogue. No third-party walking files are redistributed. Confirm any missing meeting points from a booking or local source, then save the road pin. A walk is never submitted as a motorcycle route.
- Attach a permitted GPX or add a private hike (8 MB per file). After loading the app online, offline mode supports recorded tracks, GPS position when available, and previously saved road directions. Position updates stop on leaving Hikes or closing the map. The distance to a recorded point is approximate. This is not a trail safety or turn-by-turn walking service.
- Backup includes private tracks, user pins and dated visits. Restore merges visits and preserves existing pins and tracks. As in the ride planner, full road geometry is device-local and may need reloading after moving. Public entries live in hikes-data.js. Access notes and time estimates require periodic review.

Run the mobile/offline integration checks with Python Playwright and Chromium using `python tests/hikes.py`. Set CHROMIUM to the browser executable if needed. This uses a temporary local server and simulated roads and GPS.

Run `python tests/batch-directions.py` for the round-trip, recovery, pause, refresh, connected-trip and map regression checks. It uses the same Playwright setup and simulated roads.
