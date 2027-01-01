# Trail Atlas

An installable, offline-first private trail library and connected-journey planner. The static site does not contain GPS tracks, home coordinates, or API credentials.

- On Import trails, select `Trail_Atlas_Batch_Full.zip` and tap Import full ZIP. No extraction or individual track selection needed.
- Pick a base using a saved location, public Indian town search, an interactive map pin, or phone GPS. Manual coordinates remain available under Advanced. Map/search need internet; saved bases are kept on the device.
- Use a saved base location, analyze all four round-trip patterns, and find partial or full secondary trail connections.
- Plan by distance in 10 km steps: fit full trails, checked connected routes and partial GPX loops within an absolute home-to-home km budget. A persistent exact GPS index is built once per track, and changing the budget only recalculates from it and saved directional ORS road legs; new route requests are explicitly initiated.
- Expand View route map for round trips, distance-budget results, connected routes and table results. The offline preview draws original GPS geometry; the optional online street map adds OpenStreetMap tiles. Cached road details draw the actual ORS road geometry as blue solid lines and show turn-by-turn steps. Load missing details only for a selected journey; each directional road result is cached separately in IndexedDB. Dashed links are schematic or unresolved. Download one ordered GPX after all roads are loaded. Install the compatible Worker in worker/trail-atlas-worker.js first.
- Recover missing routes using exact endpoint joins, exact recorded GPS junctions (exportable GPX), and bounded, explicitly conditional recorded-track access estimates. No fabricated road distances.
- Road-distance checks use a separately configured OpenRouteService proxy. Use HTTPS and set the proxy's allowed origin to `https://kpranaydeep.github.io`.
- Deploy the repository root from the `main` branch with GitHub Pages. See `SETUP.txt` for migration, configuration, and limitations.

Planned site: https://kpranaydeep.github.io/trail-atlas/

GPS track geometry and cached road legs are approximate planning information; verify trail access, direction restrictions, road conditions and permits before travel.


Route preview regression test (synthetic GPX and simulated road legs): `node tests/route-preview.test.cjs`.


Road details tests: `node tests/road-details.test.cjs`, `node tests/worker-details.test.mjs` (simulated upstream). See `worker/README.md` for the Cloudflare upgrade.
