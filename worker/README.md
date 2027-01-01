# Cloudflare Worker: road geometry + directions

The app now supports a backward-compatible optional field `details: true` in
POST `/route`. Existing `{from,to}` summary requests still receive
`distance_km` and `duration_min`. The detailed form includes those values,
`details_version: 1`, the ORS LineString coordinates in longitude/latitude
order, and structured turn-by-turn steps. Only selected missing legs are fetched.

## ORS API migration

Worker v3 uses `https://api.heigit.org/openrouteservice/v2/directions/driving-car/`.
The previous `api.openrouteservice.org` endpoint was retired on 24 November 2026
and can return HTTP 410. The existing API key still works with the new URL.
See the [official announcement](https://ask.openrouteservice.org/t/url-api-openrouteservice-org-removed/8189).

## Install

1. Open the Cloudflare dashboard, Workers & Pages, then the existing
   **trail-atlas-routing** Worker. Use Edit code.
2. Preserve the current deployed version so you can roll back. For the original
   simple proxy, replace the code with the contents of [trail-atlas-worker.js](trail-atlas-worker.js).
   If you have added other routes, authentication or rate limits, **keep those
   safeguards** and adapt the detailed request to your existing handler instead.
3. Keep your existing secret **ORS_API_KEY**. Keep **ALLOWED_ORIGIN** at the exact
   app origin: `https://kpranaydeep.github.io`. Do not put the key into this
   repository or into the browser.
4. Click Deploy, then open Trail Atlas. Expand a result, select **Load road directions**,
   and check that the road is blue and turn instructions appear.

The optional `ROUTE_RATE_LIMITER` binding (a Cloudflare rate-limiting binding)
is supported if already configured. CORS is not an authentication mechanism; a
public Worker can still be called by clients spoofing the Origin header. Keep
any existing rate limiting/authentication and protect your API quota. The
Worker only forwards validated coordinates to the fixed ORS driving-car endpoint.

A successful GET to the Worker root returns service and details version.
No ORS request is made by this health check. This source has been tested with
mocked upstream responses, not with your personal API key.

If the browser already has cached summary road legs, do not refresh or re-import
the library. Only road details for the journeys you select need a new request.
