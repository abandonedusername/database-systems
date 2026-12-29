// The PGlite instance lives in here, not on the page. A runaway query blocks only
// this worker, so the tab stays responsive — and db.js can kill the query outright
// by terminating the worker (Postgres' own statement_timeout is a no-op in PGlite:
// it is accepted and reported by SHOW, but never fires in the single-threaded WASM
// build, so terminating is the *only* way to stop a query).
//
// pgengine.js decides CDN-vs-vendored and passes the answer as ?src=, so both sides
// load the same copy. See pgengine.js for the fallback logic — it used to live in
// db.js, and moved out when the Sandbox started sharing the same engine.
const PGLITE_VERSION = '0.5.4';
const base = new URLSearchParams(location.search).get('src') === 'local'
  ? './vendor/pglite/'
  : `https://cdn.jsdelivr.net/npm/@electric-sql/pglite@${PGLITE_VERSION}/dist/`;

const { PGlite } = await import(base + 'index.js');
const { worker } = await import(base + 'worker/index.js');

// ponytail: in-memory, no options — same database the page had before, just one
// thread further away.
worker({ async init() { return new PGlite(); } });
