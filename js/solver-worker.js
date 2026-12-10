/*!
 * solver-worker.js — Web Worker wrapper around threephase.js.
 *
 * The ~10.5 MB of solver lookup tables are stored gzipped next to the page
 * as data/threephase.data.gz + data/twophase.data.gz (produced by
 * tools/generate-solver-data.mjs). They are NOT part of the page: they are
 * downloaded on demand the first time the user clicks "Solve", decompressed
 * in JS with the browser's native DecompressionStream, with progress
 * reporting, and then cached by the browser.
 *
 * Messages (worker <- page):
 *   { cmd: 'init' }                      start download + initialization
 *   { cmd: 'solve', facelet, id }        solve a 96-char URFDLB facelet string
 * Messages (worker -> page):
 *   { type: 'progress', stage, ... }     download / init progress
 *   { type: 'ready' }                    solver initialized
 *   { type: 'solving', id }
 *   { type: 'solved', solution, id, ms }
 *   { type: 'error', message, id }
 *
 * All commands are serialized through a single task chain: the Search
 * instance is stateful, so two overlapping solves would corrupt each other.
 */
'use strict';

importScripts('threephase.js'); // same directory as this worker (js/)

const { min2phase, threephase } = self;
const DataInput = threephase.DataInput; // java.io.DataInput equivalent (big-endian)

let search = null;        // threephase.Search instance
let initPromise = null;   // in-flight initialization

function post(obj) {
  self.postMessage(obj);
}

// Fetch with progress reporting and a stall guard: if no bytes arrive for
// DOWNLOAD_STALL_MS, the transfer is aborted (a hung proxy/connection would
// otherwise leave the UI in "downloading" forever).
const DOWNLOAD_STALL_MS = 25000;

async function fetchArrayBuffer(url, onProgress) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let stallTimer = null;
  const resetStall = () => {
    if (stallTimer) clearTimeout(stallTimer);
    if (ctrl) stallTimer = setTimeout(() => ctrl.abort(new Error('Download of ' + url + ' stalled')), DOWNLOAD_STALL_MS);
  };
  resetStall();
  try {
    const res = await fetch(url, { cache: 'force-cache', signal: ctrl ? ctrl.signal : undefined });
    if (!res.ok) {
      throw new Error(`Could not download ${url} (HTTP ${res.status})`);
    }
    const total = Number(res.headers.get('Content-Length')) || 0;
    if (!res.body || !total || typeof res.body.getReader !== 'function') {
      return res.arrayBuffer(); // no streaming support: fetch as a whole
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      resetStall();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (onProgress) onProgress(received, total);
    }
    const out = new Uint8Array(received);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out.buffer;
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
  }
}

// Decompress a gzip payload in the worker using the browser's native
// DecompressionStream (Chrome 80+, Firefox 113+, Safari 16.4+).
async function gunzipArrayBuffer(buffer) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream, which is required to unpack the .data.gz solver tables.');
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function initSolver() {
  post({ type: 'progress', stage: 'download-start' });

  const [tp2Gz, tpGz] = await Promise.all([
    fetchArrayBuffer('../data/twophase.data.gz', (received, total) =>
      post({ type: 'progress', stage: 'download', file: 'twophase.data.gz', received, total })),
    fetchArrayBuffer('../data/threephase.data.gz', (received, total) =>
      post({ type: 'progress', stage: 'download', file: 'threephase.data.gz', received, total })),
  ]);

  post({ type: 'progress', stage: 'init', part: 'Unpacking solver tables' });
  const tp2Buf = await gunzipArrayBuffer(tp2Gz);
  const tpBuf = await gunzipArrayBuffer(tpGz);

  post({ type: 'progress', stage: 'init', part: 'Reading solver tables' });
  min2phase.Tools.initFrom(new DataInput(tp2Buf));

  post({ type: 'progress', stage: 'init', part: 'Building move tables (centers)' });
  await new Promise(r => setTimeout(r, 0));
  threephase.Tools.initFrom(new DataInput(tpBuf));

  post({ type: 'progress', stage: 'init', part: 'Ready' });
  search = new threephase.Search();
  post({ type: 'ready' });
}

async function ensureReady() {
  if (search) return;
  if (!initPromise) {
    initPromise = initSolver().catch(err => {
      initPromise = null; // allow a retry after a failure
      throw err;
    });
  }
  await initPromise;
}

async function handleMessage(msg) {
  if (msg.cmd === 'init') {
    await ensureReady();
    return;
  }
  if (msg.cmd === 'solve') {
    await ensureReady();
    post({ type: 'solving', id: msg.id });
    const t0 = performance.now();
    // solving runs ~0.5-2 s; let the "solving" message paint first
    await new Promise(r => setTimeout(r, 30));
    const solution = search.solution(msg.facelet);
    post({ type: 'solved', solution, id: msg.id, ms: Math.round(performance.now() - t0) });
    return;
  }
}

// Serialize every command: the shared Search instance must never serve two
// interleaved solves at once.
let taskChain = Promise.resolve();
self.onmessage = (e) => {
  const msg = e.data || {};
  taskChain = taskChain
    .then(() => handleMessage(msg))
    .catch(err => {
      post({ type: 'error', message: String(err && err.message || err), id: msg.id });
    });
};
