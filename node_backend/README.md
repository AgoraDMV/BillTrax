# Node.js Bill Comparison API

Backend API that pulls bill versions from `api.congress.gov` and compares versions by section across legislative stages.

## Run

```bash
cd node_backend
npm start
```

**API key (recommended):** add `CONGRESS_API_KEY` to the **repository root** `.env.local` (same file Next.js uses; gitignored). When you run `npm start` from `node_backend/`, `server.js` loads that file automatically.

Alternatively, set the variable in your shell for this session only:

```bash
CONGRESS_API_KEY=your_key_here
```

Without `CONGRESS_API_KEY`, the service uses `DEMO_KEY` (rate-limited).

## Endpoints

`GET /health`

`GET /api/bills/:congress/:billType/:billNumber/versions`

Example:

```bash
curl "http://localhost:3000/api/bills/118/hr/4366/versions"
```

`GET /api/bills/:congress/:billType/:billNumber/compare?from=<index|type>&to=<index|type>`

Examples:

```bash
curl "http://localhost:3000/api/bills/118/hr/4366/compare?from=1&to=2"
curl "http://localhost:3000/api/bills/118/hr/4366/compare?from=reported-in-house&to=engrossed-in-house"
```

`GET /api/bills/:congress/:billType/:billNumber/compare-stages`

Example:

```bash
curl "http://localhost:3000/api/bills/118/hr/4366/compare-stages"
```

## Notes

- Bill version metadata is requested from Congress API in JSON.
- Version body download prefers `Formatted Text`, then falls back to `Formatted XML` and converts it to plain text.
- Section comparison is done with `SEC.` markers and returns counts for added, removed, modified, and unchanged sections.
