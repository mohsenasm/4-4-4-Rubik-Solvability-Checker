#!/usr/bin/env node
/**
 * generate-solver-data.mjs — produces the lookup-table files used by the
 * browser port of TPR-4x4x4-Solver (threephase.js).
 *
 *   node tools/generate-solver-data.mjs [outputDir]
 *
 * The script runs the exact same cold `Search.init()` code path as the Java
 * program (cs.threephase.Search.init + cs.min2phase.Search.init) and then
 * dumps the big tables through Tools.saveTo(DataOutput) in Java's
 * DataOutputStream wire format (big-endian):
 *
 *   threephase.data.gz  (~9.5 MB raw)  Center1.ctsmv + Edge3.eprun  [cs.threephase.Tools]
 *   twophase.data.gz    (~1.0 MB raw)  all move/pruning tables      [cs.min2phase.Tools]
 *
 * The tables are written gzipped (the web client downloads the .data.gz
 * files and decompresses them in JS with DecompressionStream).
 *
 * The files are byte-compatible with the Java implementation (the threephase
 * tables produced here are identical to the ones written by the original
 * Java program running the same source code).
 */
import { createRequire } from 'module';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { min2phase, threephase } = require(path.join(here, '..', 'js', 'threephase.js'));

const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, '..', 'data');
const t0 = Date.now();

threephase.setLogger((...args) => console.log('[threephase]', ...args));
min2phase.setLogger((...args) => console.log('[min2phase]', ...args));

// ---------------------------------------------------------------------------
// Cold initialization — identical call order to cs.threephase.Search.init()
// in the Java sources (Search.java), i.e. exactly what happens the first
// time the Java program runs without its data cache.
// ---------------------------------------------------------------------------
console.log('Running cold initialization (this takes ~10-60 s) ...');

min2phase.Search.init();                       // cs.min2phase.Search.init()

threephase.Center1.initSym();
threephase.Center1.raw2sym = new Int32Array(735471);
threephase.Center1.initSym2Raw();
threephase.Center1.createMoveTable();
threephase.Center1.raw2sym = null;
threephase.Center1.createPrun();

threephase.Center2.init();
threephase.Center3.init();

threephase.Edge3.initMvrot();
threephase.Edge3.initRaw2Sym();
threephase.Edge3.createPrun();                 // the big one (~31M entries)

// ---------------------------------------------------------------------------
// saveTo — same table order as the Java Tools.saveTo implementations.
// ---------------------------------------------------------------------------
console.log('Writing tables (gzipped) ...');
fs.mkdirSync(outDir, { recursive: true });

const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex');
const gzip = (buf) => zlib.gzipSync(buf, { level: 9 });

const tpOut = new threephase.DataOutput();
threephase.Tools.saveTo(tpOut);
const tpBuf = Buffer.from(tpOut.toBuffer());
const tpPath = path.join(outDir, 'threephase.data.gz');
const tpGz = gzip(tpBuf);
fs.writeFileSync(tpPath, tpGz);

const m2Out = new threephase.DataOutput();
min2phase.Tools.saveTo(m2Out);
const m2Buf = Buffer.from(m2Out.toBuffer());
const m2Path = path.join(outDir, 'twophase.data.gz');
const m2Gz = gzip(m2Buf);
fs.writeFileSync(m2Path, m2Gz);

console.log(`threephase.data.gz : ${tpGz.length.toLocaleString()} bytes (raw ${tpBuf.length.toLocaleString()})  md5(raw)=${md5(tpBuf)}  (${tpPath})`);
console.log(`twophase.data.gz   : ${m2Gz.length.toLocaleString()} bytes (raw ${m2Buf.length.toLocaleString()})  md5(raw)=${md5(m2Buf)}  (${m2Path})`);
console.log(`Total: ${(tpGz.length + m2Gz.length).toLocaleString()} bytes (raw ${(tpBuf.length + m2Buf.length).toLocaleString()}), done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------------------------------------------------------------------------
// Quick self-test: reload the tables from the .data.gz files (the browser's
// warm-init path, minus the browser-side DecompressionStream) and solve the
// example cube from the project README.
// ---------------------------------------------------------------------------
console.log('Self-test (warm init from the generated files + README example cube) ...');

const tpRaw = zlib.gunzipSync(fs.readFileSync(tpPath));
const m2Raw = zlib.gunzipSync(fs.readFileSync(m2Path));
const tpIn = new threephase.DataInput(tpRaw.buffer.slice(tpRaw.byteOffset, tpRaw.byteOffset + tpRaw.length));
const m2In = new threephase.DataInput(m2Raw.buffer.slice(m2Raw.byteOffset, m2Raw.byteOffset + m2Raw.length));
min2phase.Tools.initFrom(m2In);
threephase.Tools.initFrom(tpIn);

const search = new threephase.Search();
const example = 'UUURUUUFUUUFUUUFRRRBRRRBRRRBRRRBRRRDFFFDFFFDFFFDDDDBDDDBDDDBDDDLFFFFLLLLLLLLLLLLULLLUBBBUBBBUBBB';
const sol = search.solution(example);
console.log('Example solution:', sol);
console.log('OK');
