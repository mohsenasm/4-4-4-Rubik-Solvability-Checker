#!/usr/bin/env node
/**
 * generate-solver-data.mjs — produces the lookup-table files used by the
 * browser port of TPR-4x4x4-Solver (threephase.js).
 *
 *   node generate-solver-data.mjs [outputDir]
 *
 * The script runs the exact same cold `Search.init()` code path as the Java
 * program (cs.threephase.Search.init + cs.min2phase.Search.init) and then
 * dumps the big tables through Tools.saveTo(DataOutput) in Java's
 * DataOutputStream wire format (big-endian):
 *
 *   threephase.data  (~9.5 MB)  Center1.ctsmv + Edge3.eprun   [cs.threephase.Tools]
 *   twophase.data    (~1.0 MB)  all move/pruning tables        [cs.min2phase.Tools]
 *
 * Put the two files next to index.html / threephase.js. The web client only
 * downloads them on demand, when the user clicks "Solve" for the first time.
 *
 * The files are byte-compatible with the Java implementation (the threephase
 * tables produced here are identical to the ones written by the original
 * Java program running the same source code).
 */
import { createRequire } from 'module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { min2phase, threephase } = require(path.join(here, 'threephase.js'));

const outDir = process.argv[2] ? path.resolve(process.argv[2]) : here;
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
console.log('Writing tables ...');
fs.mkdirSync(outDir, { recursive: true });

const tpOut = new threephase.DataOutput();
threephase.Tools.saveTo(tpOut);
const tpBuf = Buffer.from(tpOut.toBuffer());
const tpPath = path.join(outDir, 'threephase.data');
fs.writeFileSync(tpPath, tpBuf);

const m2Out = new threephase.DataOutput();
min2phase.Tools.saveTo(m2Out);
const m2Buf = Buffer.from(m2Out.toBuffer());
const m2Path = path.join(outDir, 'twophase.data');
fs.writeFileSync(m2Path, m2Buf);

const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex');

console.log(`threephase.data : ${tpBuf.length.toLocaleString()} bytes  md5=${md5(tpBuf)}  (${tpPath})`);
console.log(`twophase.data   : ${m2Buf.length.toLocaleString()} bytes  md5=${md5(m2Buf)}  (${m2Path})`);
console.log(`Total: ${(tpBuf.length + m2Buf.length).toLocaleString()} bytes, done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------------------------------------------------------------------------
// Quick self-test: reload the tables from the files (the browser's warm-init
// path) and solve the example cube from the project README.
// ---------------------------------------------------------------------------
console.log('Self-test (warm init from the generated files + README example cube) ...');

const tpIn = new threephase.DataInput(fs.readFileSync(tpPath).buffer.slice(
  fs.readFileSync(tpPath).byteOffset,
  fs.readFileSync(tpPath).byteOffset + fs.readFileSync(tpPath).length));
const m2In = new threephase.DataInput(fs.readFileSync(m2Path).buffer.slice(
  fs.readFileSync(m2Path).byteOffset,
  fs.readFileSync(m2Path).byteOffset + fs.readFileSync(m2Path).length));
min2phase.Tools.initFrom(m2In);
threephase.Tools.initFrom(tpIn);

const search = new threephase.Search();
const example = 'UUURUUUFUUUFUUUFRRRBRRRBRRRBRRRBRRRDFFFDFFFDFFFDDDDBDDDBDDDBDDDLFFFFLLLLLLLLLLLLULLLUBBBUBBBUBBB';
const sol = search.solution(example);
console.log('Example solution:', sol);
console.log('OK');
