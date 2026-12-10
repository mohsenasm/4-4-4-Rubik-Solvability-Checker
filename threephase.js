/*!
 * threephase.js — a 1:1 JavaScript port of:
 *   - TPR-4x4x4-Solver  (https://github.com/cs0x7f/TPR-4x4x4-Solver)  [cs.threephase]
 *   - min2phase        (https://github.com/ChenShuang/min2phase)     [cs.min2phase]
 * both by Shuang Chen.
 *
 * The Java class / method / field names are kept wherever JavaScript allows it.
 *
 * Runs in the browser (<script src="threephase.js">), in Web Workers
 * (importScripts('threephase.js')) and in Node.js (require('./threephase.js')).
 *
 * The big lookup tables (about 10.5 MB in total: Center1.ctsmv + Edge3.eprun
 * for the 4x4x4 part, and the move/pruning tables of min2phase) are NOT built
 * in the browser.  They are produced once by `generate-solver-data.mjs`
 * (which runs the cold `Search.init()` path of this very file in Node) and
 * are then downloaded on demand by the client and loaded through
 * `Tools.initFrom(DataInput)` — exactly like the Java program reads its
 * threephase.data / twophase.data cache files.  The binary format is the
 * same as Java's DataOutputStream (big-endian), so the files are
 * interchangeable with the Java implementation.
 *
 * Original license: GPLv3 / MIT (dual licensed), (C) 2014-2023 Shuang Chen.
 * This port keeps the same license.
 */
(function (global) {
'use strict';

// ---------------------------------------------------------------------------
// java.io.DataInput / java.io.DataOutput equivalents (big-endian).
// Used by the Tools classes of both packages to read/write the cached tables.
// ---------------------------------------------------------------------------
class DataInput {
  constructor(buffer) {
    this.view = new DataView(buffer);
    this.pos = 0;
  }

  readInt() {
    const v = this.view.getInt32(this.pos);
    this.pos += 4;
    return v;
  }

  readChar() {
    const v = this.view.getUint16(this.pos);
    this.pos += 2;
    return v;
  }

  readFully(arr) {
    const n = arr.length;
    for (let i = 0; i < n; i++) {
      arr[i] = this.view.getUint8(this.pos + i);
    }
    this.pos += n;
  }
}

class DataOutput {
  constructor() {
    this._parts = [];
    this.length = 0;
  }

  _push(bytes) {
    this._parts.push(bytes);
    this.length += bytes.length;
  }

  writeInt(v) {
    const b = new Uint8Array(4);
    b[0] = (v >>> 24) & 255;
    b[1] = (v >>> 16) & 255;
    b[2] = (v >>> 8) & 255;
    b[3] = v & 255;
    this._push(b);
  }

  writeChar(v) {
    const b = new Uint8Array(2);
    b[0] = (v >>> 8) & 255;
    b[1] = v & 255;
    this._push(b);
  }

  write(bytes) {
    this._push(new Uint8Array(bytes.buffer ? bytes.buffer : bytes, bytes.byteOffset || 0, bytes.length));
  }

  toBuffer() {
    const out = new Uint8Array(this.length);
    let o = 0;
    for (const p of this._parts) {
      out.set(p, o);
      o += p.length;
    }
    this._parts = [out];
    return out.buffer;
  }
}

// ---------------------------------------------------------------------------
// java.util.Random — the exact 48-bit LCG, so randomState() matches Java.
// (All arithmetic is done exactly with Numbers, split into 24-bit halves.)
// ---------------------------------------------------------------------------
const RANDOM_M = 25214903917;      // 0x5DEECE66D
const RANDOM_M0 = RANDOM_M % 16777216;
const RANDOM_M1 = Math.floor(RANDOM_M / 16777216);
const TWO_POW_48 = 281474976710656;

function xor48(a, b) {
  const al = a % 16777216, ah = (a - al) / 16777216;
  const bl = b % 16777216, bh = (b - bl) / 16777216;
  return (ah ^ bh) * 16777216 + (al ^ bl);
}

class Random {
  constructor(seed) {
    if (typeof seed !== 'number') {
      seed = (Date.now() * 2654435761 + (Random._counter = (Random._counter || 0) + 1)) % TWO_POW_48;
    }
    this.seed = xor48(((seed % TWO_POW_48) + TWO_POW_48) % TWO_POW_48, RANDOM_M);
  }

  setSeed(seed) {
    this.seed = xor48(((seed % TWO_POW_48) + TWO_POW_48) % TWO_POW_48, RANDOM_M);
  }

  /** next(bits) — returns the top `bits` bits of the new seed. */
  next(bits) {
    const seed = this.seed;
    const s0 = seed % 16777216;
    const s1 = (seed - s0) / 16777216;
    const lowRaw = s0 * RANDOM_M0 + 11;                                  // < 2^48
    const a = (s1 * RANDOM_M0 + s0 * RANDOM_M1) % 16777216;             // 24-bit slice
    const high = a + Math.floor(lowRaw / 16777216);
    this.seed = (high % 16777216) * 16777216 + (lowRaw % 16777216);
    return Math.floor(this.seed / (TWO_POW_48 / Math.pow(2, bits)));
  }

  nextInt(bound) {
    if (bound <= 0) {
      throw new Error('bound must be positive');
    }
    let r = this.next(31);
    const m = bound - 1;
    if ((bound & m) === 0) {
      // bound * r stays exact in a double for every bound used by this code.
      r = Math.floor(bound * r / 2147483648);
    } else {
      let u = r;
      for (;;) {
        r = u % bound;
        if (u - r + m >= 0) {
          break;
        }
        u = this.next(31);
      }
    }
    return r;
  }
}

// ===========================================================================
// package cs.min2phase  (https://github.com/ChenShuang/min2phase)
// ===========================================================================
const min2phase = (function () {
  let logger = null; // set via setLogger to see the System.out prints of init

  // =========================================================================
  // class Util, class CubieCube (declarations; statics are assigned in the
  // package initialization section at the bottom, mirroring Java class-load order)
  // =========================================================================
  class Util {
  }

  class CubieCube {
    constructor(cperm, twist, eperm, flip) {
      this.ca = [0, 1, 2, 3, 4, 5, 6, 7];
      this.ea = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];
      this.temps = null;
      if (cperm !== undefined) {
        this.setCPerm(cperm);
        this.setTwist(twist);
        Util.setNPerm(this.ea, eperm, 12, true);
        this.setFlip(flip);
      }
    }

    copy(c) {
      for (let i = 0; i < 8; i++) {
        this.ca[i] = c.ca[i];
      }
      for (let i = 0; i < 12; i++) {
        this.ea[i] = c.ea[i];
      }
    }

    invCubieCube() {
      if (this.temps === null) {
        this.temps = new CubieCube();
      }
      for (let edge = 0; edge < 12; edge++) {
        this.temps.ea[this.ea[edge] >> 1] = (edge << 1) | (this.ea[edge] & 1);
      }
      for (let corn = 0; corn < 8; corn++) {
        this.temps.ca[this.ca[corn] & 0x7] = corn | (0x20 >> (this.ca[corn] >> 3) & 0x18);
      }
      this.copy(this.temps);
    }

    /** prod = a * b, Corner Only. */
    static CornMult(a, b, prod) {
      for (let corn = 0; corn < 8; corn++) {
        const oriA = a.ca[b.ca[corn] & 7] >> 3;
        const oriB = b.ca[corn] >> 3;
        prod.ca[corn] = (a.ca[b.ca[corn] & 7] & 7) | ((oriA + oriB) % 3) << 3;
      }
    }

    /** prod = a * b, Corner Only. With mirrored cases considered */
    static CornMultFull(a, b, prod) {
      for (let corn = 0; corn < 8; corn++) {
        const oriA = a.ca[b.ca[corn] & 7] >> 3;
        const oriB = b.ca[corn] >> 3;
        let ori = oriA + ((oriA < 3) ? oriB : 6 - oriB);
        ori = ori % 3 + ((oriA < 3) === (oriB < 3) ? 0 : 3);
        prod.ca[corn] = (a.ca[b.ca[corn] & 7] & 7) | ori << 3;
      }
    }

    /** prod = a * b, Edge Only. */
    static EdgeMult(a, b, prod) {
      for (let ed = 0; ed < 12; ed++) {
        prod.ea[ed] = (a.ea[b.ea[ed] >> 1] ^ (b.ea[ed] & 1));
      }
    }

    /** b = S_idx^-1 * a * S_idx, Corner Only. */
    static CornConjugate(a, idx, b) {
      const sinv = CubieCube.CubeSym[CubieCube.SymMultInv[0][idx]];
      const s = CubieCube.CubeSym[idx];
      for (let corn = 0; corn < 8; corn++) {
        const oriA = sinv.ca[a.ca[s.ca[corn] & 7] & 7] >> 3;
        const oriB = a.ca[s.ca[corn] & 7] >> 3;
        const ori = (oriA < 3) ? oriB : (3 - oriB) % 3;
        b.ca[corn] = sinv.ca[a.ca[s.ca[corn] & 7] & 7] & 7 | ori << 3;
      }
    }

    /** b = S_idx^-1 * a * S_idx, Edge Only. */
    static EdgeConjugate(a, idx, b) {
      const sinv = CubieCube.CubeSym[CubieCube.SymMultInv[0][idx]];
      const s = CubieCube.CubeSym[idx];
      for (let ed = 0; ed < 12; ed++) {
        b.ea[ed] = (sinv.ea[a.ea[s.ea[ed] >> 1] >> 1] ^ (a.ea[s.ea[ed] >> 1] & 1) ^ (s.ea[ed] & 1));
      }
    }

    static getPermSymInv(idx, sym, isCorner) {
      let idxi = CubieCube.PermInvEdgeSym[idx];
      if (isCorner) {
        idxi = CubieCube.ESym2CSym(idxi);
      }
      return (idxi & 0xfff0) | CubieCube.SymMult[idxi & 0xf][sym];
    }

    static getSkipMoves(ssym) {
      let ret = 0;
      for (let i = 1; (ssym = Math.floor(ssym / 2)) !== 0; i++) {
        if (ssym % 2 === 1) {
          ret |= CubieCube.firstMoveSym[i];
        }
      }
      return ret;
    }

    /** this = S_urf^-1 * this * S_urf. */
    URFConjugate() {
      if (this.temps === null) {
        this.temps = new CubieCube();
      }
      CubieCube.CornMult(CubieCube.urf2, this, this.temps);
      CubieCube.CornMult(this.temps, CubieCube.urf1, this);
      CubieCube.EdgeMult(CubieCube.urf2, this, this.temps);
      CubieCube.EdgeMult(this.temps, CubieCube.urf1, this);
    }

    // ***** Get and set coordinates *****
    getFlip() {
      let idx = 0;
      for (let i = 0; i < 11; i++) {
        idx = idx << 1 | this.ea[i] & 1;
      }
      return idx;
    }

    setFlip(idx) {
      let parity = 0, val;
      for (let i = 10; i >= 0; i--) {
        val = idx & 1;
        parity ^= val;
        this.ea[i] = (this.ea[i] & ~1) | val;
        idx = Math.floor(idx / 2);
      }
      this.ea[11] = (this.ea[11] & ~1) | parity;
    }

    getFlipSym() {
      return CubieCube.FlipR2S[this.getFlip()];
    }

    getTwist() {
      let idx = 0;
      for (let i = 0; i < 7; i++) {
        idx += (idx << 1) + (this.ca[i] >> 3);
      }
      return idx;
    }

    setTwist(idx) {
      let twst = 15, val;
      for (let i = 6; i >= 0; i--) {
        val = idx % 3;
        twst -= val;
        this.ca[i] = (this.ca[i] & 0x7) | val << 3;
        idx = Math.floor(idx / 3);
      }
      this.ca[7] = (this.ca[7] & 0x7) | (twst % 3) << 3;
    }

    getTwistSym() {
      return CubieCube.TwistR2S[this.getTwist()];
    }

    getUDSlice() {
      return 494 - Util.getComb(this.ea, 8, true);
    }

    setUDSlice(idx) {
      Util.setComb(this.ea, 494 - idx, 8, true);
    }

    getCPerm() {
      return Util.getNPerm(this.ca, 8, false);
    }

    setCPerm(idx) {
      Util.setNPerm(this.ca, idx, 8, false);
    }

    getCPermSym() {
      return CubieCube.ESym2CSym(CubieCube.EPermR2S[this.getCPerm()]);
    }

    getEPerm() {
      return Util.getNPerm(this.ea, 8, true);
    }

    setEPerm(idx) {
      Util.setNPerm(this.ea, idx, 8, true);
    }

    getEPermSym() {
      return CubieCube.EPermR2S[this.getEPerm()];
    }

    getMPerm() {
      return Util.getNPerm(this.ea, 12, true) % 24;
    }

    setMPerm(idx) {
      Util.setNPerm(this.ea, idx, 12, true);
    }

    getCComb() {
      return Util.getComb(this.ca, 0, false);
    }

    setCComb(idx) {
      Util.setComb(this.ca, idx, 0, false);
    }

    /**
     * Check a cubiecube for solvability. Return the error code.
     * 0: Cube is solvable; -2: missing edges; -3: flip error; -4: missing corners;
     * -5: twisted corner; -6: parity error.
     */
    verify() {
      let sum = 0;
      let edgeMask = 0;
      for (let e = 0; e < 12; e++) {
        edgeMask |= 1 << (this.ea[e] >> 1);
        sum ^= this.ea[e] & 1;
      }
      if (edgeMask !== 0xfff) {
        return -2; // missing edges
      }
      if (sum !== 0) {
        return -3;
      }
      let cornMask = 0;
      sum = 0;
      for (let c = 0; c < 8; c++) {
        cornMask |= 1 << (this.ca[c] & 7);
        sum += this.ca[c] >> 3;
      }
      if (cornMask !== 0xff) {
        return -4; // missing corners
      }
      if (sum % 3 !== 0) {
        return -5; // twisted corner
      }
      if ((Util.getNParity(Util.getNPerm(this.ea, 12, true), 12) ^ Util.getNParity(this.getCPerm(), 8)) !== 0) {
        return -6; // parity error
      }
      return 0; // cube ok
    }

    selfSymmetry() {
      const c = new CubieCube();
      c.copy(this);
      const d = new CubieCube();
      const cperm = c.getCPermSym() >> 4;
      let sym = 0;
      for (let urfInv = 0; urfInv < 6; urfInv++) {
        const cpermx = c.getCPermSym() >> 4;
        if (cperm === cpermx) {
          for (let i = 0; i < 16; i++) {
            CubieCube.CornConjugate(c, CubieCube.SymMultInv[0][i], d);
            if (arraysEqual(d.ca, this.ca)) {
              CubieCube.EdgeConjugate(c, CubieCube.SymMultInv[0][i], d);
              if (arraysEqual(d.ea, this.ea)) {
                sym |= Math.pow(2, Math.min((urfInv << 4) | i, 48));
              }
            }
          }
        }
        c.URFConjugate();
        if (urfInv % 3 === 2) {
          c.invCubieCube();
        }
      }
      return sym;
    }

    toString() {
      let sb = '';
      for (let i = 0; i < 8; i++) {
        sb += '|' + (this.ca[i] & 7) + ' ' + (this.ca[i] >> 3);
      }
      sb += '\n';
      for (let i = 0; i < 12; i++) {
        sb += '|' + (this.ea[i] >> 1) + ' ' + (this.ea[i] & 1);
      }
      return sb;
    }

    static initMove() {
      CubieCube.moveCube[0] = new CubieCube(15120, 0, 119750400, 0);
      CubieCube.moveCube[3] = new CubieCube(21021, 1494, 323403417, 0);
      CubieCube.moveCube[6] = new CubieCube(8064, 1236, 29441808, 550);
      CubieCube.moveCube[9] = new CubieCube(9, 0, 5880, 0);
      CubieCube.moveCube[12] = new CubieCube(1230, 412, 2949660, 0);
      CubieCube.moveCube[15] = new CubieCube(224, 137, 328552, 137);
      for (let a = 0; a < 18; a += 3) {
        for (let p = 0; p < 2; p++) {
          CubieCube.moveCube[a + p + 1] = new CubieCube();
          CubieCube.EdgeMult(CubieCube.moveCube[a + p], CubieCube.moveCube[a], CubieCube.moveCube[a + p + 1]);
          CubieCube.CornMult(CubieCube.moveCube[a + p], CubieCube.moveCube[a], CubieCube.moveCube[a + p + 1]);
        }
      }
    }

    static initSym() {
      let c = new CubieCube();
      let d = new CubieCube();
      let t;

      const f2 = new CubieCube(28783, 0, 259268407, 0);
      const u4 = new CubieCube(15138, 0, 119765538, 7);
      const lr2 = new CubieCube(5167, 0, 83473207, 0);
      for (let i = 0; i < 8; i++) {
        lr2.ca[i] |= 3 << 3;
      }

      for (let i = 0; i < 16; i++) {
        CubieCube.CubeSym[i] = new CubieCube();
        CubieCube.CubeSym[i].copy(c);
        CubieCube.CornMultFull(c, u4, d);
        CubieCube.EdgeMult(c, u4, d);
        t = d; d = c; c = t;
        if (i % 4 === 3) {
          CubieCube.CornMultFull(c, lr2, d);
          CubieCube.EdgeMult(c, lr2, d);
          t = d; d = c; c = t;
        }
        if (i % 8 === 7) {
          CubieCube.CornMultFull(c, f2, d);
          CubieCube.EdgeMult(c, f2, d);
          t = d; d = c; c = t;
        }
      }
      for (let i = 0; i < 16; i++) {
        for (let j = 0; j < 16; j++) {
          CubieCube.CornMultFull(CubieCube.CubeSym[i], CubieCube.CubeSym[j], c);
          for (let k = 0; k < 16; k++) {
            if (arraysEqual(CubieCube.CubeSym[k].ca, c.ca)) {
              CubieCube.SymMult[i][j] = k;
              CubieCube.SymMultInv[k][j] = i; // i * j = k => k * j^-1 = i
              break;
            }
          }
        }
      }
      for (let j = 0; j < 18; j++) {
        for (let s = 0; s < 16; s++) {
          CubieCube.CornConjugate(CubieCube.moveCube[j], CubieCube.SymMultInv[0][s], c);
          for (let m = 0; m < 18; m++) {
            if (arraysEqual(CubieCube.moveCube[m].ca, c.ca)) {
              CubieCube.SymMove[s][j] = m;
              CubieCube.SymMoveUD[s][Util.std2ud[j]] = Util.std2ud[m];
              break;
            }
          }
          if (s % 2 === 0) {
            CubieCube.Sym8Move[(j << 3) | (s >> 1)] = CubieCube.SymMove[s][j];
          }
        }
      }

      for (let i = 0; i < 18; i++) {
        CubieCube.moveCubeSym[i] = CubieCube.moveCube[i].selfSymmetry();
        let j = i;
        for (let s = 0; s < 48; s++) {
          if (CubieCube.SymMove[s % 16][j] < i) {
            CubieCube.firstMoveSym[s] |= 1 << i;
          }
          if (s % 16 === 15) {
            j = CubieCube.urfMove[2][j];
          }
        }
      }
    }

    static initSym2Raw(N_RAW, Sym2Raw, Raw2Sym, SymState, coord) {
      const c = new CubieCube();
      const d = new CubieCube();
      let count = 0, idx = 0;
      const sym_inc = coord >= 2 ? 1 : 2;
      const isEdge = coord !== 1;

      for (let i = 0; i < N_RAW; i++) {
        if (Raw2Sym[i] !== 0) {
          continue;
        }
        switch (coord) {
          case 0: c.setFlip(i); break;
          case 1: c.setTwist(i); break;
          case 2: c.setEPerm(i); break;
        }
        for (let s = 0; s < 16; s += sym_inc) {
          if (isEdge) {
            CubieCube.EdgeConjugate(c, s, d);
          } else {
            CubieCube.CornConjugate(c, s, d);
          }
          switch (coord) {
            case 0: idx = d.getFlip(); break;
            case 1: idx = d.getTwist(); break;
            case 2: idx = d.getEPerm(); break;
          }
          if (coord === 0 && Search.USE_TWIST_FLIP_PRUN) {
            CubieCube.FlipS2RF[(count << 3) | (s >> 1)] = idx;
          }
          if (idx === i) {
            SymState[count] |= 1 << Math.floor(s / sym_inc);
          }
          const symIdx = Math.floor((count << 4 | s) / sym_inc);
          Raw2Sym[idx] = symIdx;
        }
        Sym2Raw[count++] = i;
      }
      return count;
    }

    static initFlipSym2Raw() {
      CubieCube.SymStateFlip = new Uint16Array(CoordCube.N_FLIP_SYM);
      CubieCube.initSym2Raw(CoordCube.N_FLIP, CubieCube.FlipS2R, CubieCube.FlipR2S, CubieCube.SymStateFlip, 0);
    }

    static initTwistSym2Raw() {
      CubieCube.SymStateTwist = new Uint16Array(CoordCube.N_TWIST_SYM);
      CubieCube.initSym2Raw(CoordCube.N_TWIST, CubieCube.TwistS2R, CubieCube.TwistR2S, CubieCube.SymStateTwist, 1);
    }

    static initPermSym2Raw() {
      CubieCube.SymStatePerm = new Uint16Array(CoordCube.N_PERM_SYM);
      CubieCube.initSym2Raw(CoordCube.N_PERM, CubieCube.EPermS2R, CubieCube.EPermR2S, CubieCube.SymStatePerm, 2);
      const cc = new CubieCube();
      for (let i = 0; i < CoordCube.N_PERM_SYM; i++) {
        cc.setEPerm(CubieCube.EPermS2R[i]);
        CubieCube.Perm2CombP[i] = (Util.getComb(cc.ea, 0, true) + (Search.USE_COMBP_PRUN ? Util.getNParity(CubieCube.EPermS2R[i], 8) * 70 : 0));
        cc.invCubieCube();
        CubieCube.PermInvEdgeSym[i] = cc.getEPermSym();
      }
      for (let i = 0; i < CoordCube.N_MPERM; i++) {
        cc.setMPerm(i);
        cc.invCubieCube();
        CubieCube.MPermInv[i] = cc.getMPerm();
      }
    }
  }

  CubieCube.SYM_E2C_MAGIC = 0x00DDDD00;
  CubieCube.ESym2CSym = function (idx) {
    return idx ^ ((CubieCube.SYM_E2C_MAGIC >> ((idx & 0xf) << 1)) & 3);
  };

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  // =========================================================================
  // Util statics (constants and static methods of cs.min2phase.Util)
  // =========================================================================

  // Moves
  Util.Ux1 = 0; Util.Ux2 = 1; Util.Ux3 = 2;
  Util.Rx1 = 3; Util.Rx2 = 4; Util.Rx3 = 5;
  Util.Fx1 = 6; Util.Fx2 = 7; Util.Fx3 = 8;
  Util.Dx1 = 9; Util.Dx2 = 10; Util.Dx3 = 11;
  Util.Lx1 = 12; Util.Lx2 = 13; Util.Lx3 = 14;
  Util.Bx1 = 15; Util.Bx2 = 16; Util.Bx3 = 17;

  // Facelets
  Util.U1 = 0; Util.U2 = 1; Util.U3 = 2; Util.U4 = 3; Util.U5 = 4; Util.U6 = 5; Util.U7 = 6; Util.U8 = 7; Util.U9 = 8;
  Util.R1 = 9; Util.R2 = 10; Util.R3 = 11; Util.R4 = 12; Util.R5 = 13; Util.R6 = 14; Util.R7 = 15; Util.R8 = 16; Util.R9 = 17;
  Util.F1 = 18; Util.F2 = 19; Util.F3 = 20; Util.F4 = 21; Util.F5 = 22; Util.F6 = 23; Util.F7 = 24; Util.F8 = 25; Util.F9 = 26;
  Util.D1 = 27; Util.D2 = 28; Util.D3 = 29; Util.D4 = 30; Util.D5 = 31; Util.D6 = 32; Util.D7 = 33; Util.D8 = 34; Util.D9 = 35;
  Util.L1 = 36; Util.L2 = 37; Util.L3 = 38; Util.L4 = 39; Util.L5 = 40; Util.L6 = 41; Util.L7 = 42; Util.L8 = 43; Util.L9 = 44;
  Util.B1 = 45; Util.B2 = 46; Util.B3 = 47; Util.B4 = 48; Util.B5 = 49; Util.B6 = 50; Util.B7 = 51; Util.B8 = 52; Util.B9 = 53;

  // Colors
  Util.U = 0; Util.R = 1; Util.F = 2; Util.D = 3; Util.L = 4; Util.B = 5;

  Util.cornerFacelet = [
    [Util.U9, Util.R1, Util.F3], [Util.U7, Util.F1, Util.L3], [Util.U1, Util.L1, Util.B3], [Util.U3, Util.B1, Util.R3],
    [Util.D3, Util.F9, Util.R7], [Util.D1, Util.L9, Util.F7], [Util.D7, Util.B9, Util.L7], [Util.D9, Util.R9, Util.B7]
  ];
  Util.edgeFacelet = [
    [Util.U6, Util.R2], [Util.U8, Util.F2], [Util.U4, Util.L2], [Util.U2, Util.B2], [Util.D6, Util.R8], [Util.D2, Util.F8],
    [Util.D4, Util.L8], [Util.D8, Util.B8], [Util.F6, Util.R4], [Util.F4, Util.L6], [Util.B6, Util.L4], [Util.B4, Util.R6]
  ];

  Util.Cnk = (function () {
    const Cnk = [];
    for (let i = 0; i < 13; i++) {
      const row = new Array(13).fill(0);
      row[0] = 1;
      Cnk.push(row);
      Cnk[i][i] = 1;
      for (let j = 1; j < i; j++) {
        Cnk[i][j] = Cnk[i - 1][j - 1] + Cnk[i - 1][j];
      }
    }
    return Cnk;
  })();

  Util.move2str = [
    'U ', 'U2', "U'", 'R ', 'R2', "R'", 'F ', 'F2', "F'",
    'D ', 'D2', "D'", 'L ', 'L2', "L'", 'B ', 'B2', "B'"
  ];
  Util.ud2std = [Util.Ux1, Util.Ux2, Util.Ux3, Util.Rx2, Util.Fx2, Util.Dx1, Util.Dx2, Util.Dx3, Util.Lx2, Util.Bx2, Util.Rx1, Util.Rx3, Util.Fx1, Util.Fx3, Util.Lx1, Util.Lx3, Util.Bx1, Util.Bx3];
  Util.std2ud = new Array(18).fill(0);
  Util.ckmv2bit = new Array(11).fill(0);

  class Solution {
    constructor() {
      this.length = 0;
      this.depth1 = 0;
      this.verbose = 0;
      this.urfIdx = 0;
      this.moves = new Array(31).fill(0);
    }

    setArgs(verbose, urfIdx, depth1) {
      this.verbose = verbose;
      this.urfIdx = urfIdx;
      this.depth1 = depth1;
    }

    appendSolMove(curMove) {
      if (this.length === 0) {
        this.moves[this.length++] = curMove;
        return;
      }
      const axisCur = Math.floor(curMove / 3);
      const axisLast = Math.floor(this.moves[this.length - 1] / 3);
      if (axisCur === axisLast) {
        const pow = (curMove % 3 + this.moves[this.length - 1] % 3 + 1) % 4;
        if (pow === 3) {
          this.length--;
        } else {
          this.moves[this.length - 1] = axisCur * 3 + pow;
        }
        return;
      }
      if (this.length > 1
        && axisCur % 3 === axisLast % 3
        && axisCur === Math.floor(this.moves[this.length - 2] / 3)) {
        const pow = (curMove % 3 + this.moves[this.length - 2] % 3 + 1) % 4;
        if (pow === 3) {
          this.moves[this.length - 2] = this.moves[this.length - 1];
          this.length--;
        } else {
          this.moves[this.length - 2] = axisCur * 3 + pow;
        }
        return;
      }
      this.moves[this.length++] = curMove;
    }

    toString() {
      let sb = '';
      const urf = (this.verbose & Search.INVERSE_SOLUTION) !== 0 ? (this.urfIdx + 3) % 6 : this.urfIdx;
      if (urf < 3) {
        for (let s = 0; s < this.length; s++) {
          if ((this.verbose & Search.USE_SEPARATOR) !== 0 && s === this.depth1) {
            sb += '.  ';
          }
          sb += Util.move2str[CubieCube.urfMove[urf][this.moves[s]]] + ' ';
        }
      } else {
        for (let s = this.length - 1; s >= 0; s--) {
          sb += Util.move2str[CubieCube.urfMove[urf][this.moves[s]]] + ' ';
          if ((this.verbose & Search.USE_SEPARATOR) !== 0 && s === this.depth1) {
            sb += '.  ';
          }
        }
      }
      if ((this.verbose & Search.APPEND_LENGTH) !== 0) {
        sb += '(' + this.length + 'f)';
      }
      return sb;
    }
  }
  Util.Solution = Solution;

  Util.toCubieCube = function (f, ccRet) {
    let ori;
    for (let i = 0; i < 8; i++) {
      ccRet.ca[i] = 0;
    }
    for (let i = 0; i < 12; i++) {
      ccRet.ea[i] = 0;
    }
    let col1, col2;
    for (let i = 0; i < 8; i++) {
      for (ori = 0; ori < 3; ori++) {
        if (f[Util.cornerFacelet[i][ori]] === Util.U || f[Util.cornerFacelet[i][ori]] === Util.D) {
          break;
        }
      }
      col1 = f[Util.cornerFacelet[i][(ori + 1) % 3]];
      col2 = f[Util.cornerFacelet[i][(ori + 2) % 3]];
      for (let j = 0; j < 8; j++) {
        if (col1 === Math.floor(Util.cornerFacelet[j][1] / 9) && col2 === Math.floor(Util.cornerFacelet[j][2] / 9)) {
          ccRet.ca[i] = (ori % 3) << 3 | j;
          break;
        }
      }
    }
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 12; j++) {
        if (f[Util.edgeFacelet[i][0]] === Math.floor(Util.edgeFacelet[j][0] / 9)
          && f[Util.edgeFacelet[i][1]] === Math.floor(Util.edgeFacelet[j][1] / 9)) {
          ccRet.ea[i] = j << 1;
          break;
        }
        if (f[Util.edgeFacelet[i][0]] === Math.floor(Util.edgeFacelet[j][1] / 9)
          && f[Util.edgeFacelet[i][1]] === Math.floor(Util.edgeFacelet[j][0] / 9)) {
          ccRet.ea[i] = (j << 1) | 1;
          break;
        }
      }
    }
  };

  Util.toFaceCube = function (cc) {
    const f = new Array(54);
    const ts = ['U', 'R', 'F', 'D', 'L', 'B'];
    for (let i = 0; i < 54; i++) {
      f[i] = ts[Math.floor(i / 9)];
    }
    for (let c = 0; c < 8; c++) {
      const j = cc.ca[c] & 0x7;
      const ori = cc.ca[c] >> 3;
      for (let n = 0; n < 3; n++) {
        f[Util.cornerFacelet[c][(n + ori) % 3]] = ts[Math.floor(Util.cornerFacelet[j][n] / 9)];
      }
    }
    for (let e = 0; e < 12; e++) {
      const j = cc.ea[e] >> 1;
      const ori = cc.ea[e] & 1;
      for (let n = 0; n < 2; n++) {
        f[Util.edgeFacelet[e][(n + ori) % 2]] = ts[Math.floor(Util.edgeFacelet[j][n] / 9)];
      }
    }
    return f.join('');
  };

  Util.getNParity = function (idx, n) {
    let p = 0;
    for (let i = n - 2; i >= 0; i--) {
      p ^= idx % (n - i);
      idx = Math.floor(idx / (n - i));
    }
    return p & 1;
  };

  Util.setVal = function (val0, val, isEdge) {
    return isEdge ? ((val << 1) | (val0 & 1)) : (val | (val0 & ~7));
  };

  Util.getVal = function (val0, isEdge) {
    return isEdge ? val0 >> 1 : val0 & 7;
  };

  // Java packs a 12-nibble permutation into a 64-bit long (0xFEDCBA9876543210L).
  // JavaScript Numbers are exact up to 2^53, so the same Lehmer-code index is
  // computed with an explicit rank array instead of the long bit-tricks.
  Util.setNPerm = function (arr, idx, n, isEdge) {
    const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    let f = 1;
    for (let k = 2; k < n; k++) {
      f *= k; // (n-1)!
    }
    for (let i = 0; i < n - 1; i++) {
      const d = Math.floor(idx / f);
      idx -= d * f;
      f = Math.floor(f / (n - 1 - i));
      arr[i] = Util.setVal(arr[i], avail[d], isEdge);
      avail.splice(d, 1);
    }
    arr[n - 1] = Util.setVal(arr[n - 1], avail[0], isEdge);
  };

  Util.getNPerm = function (arr, n, isEdge) {
    let idx = 0;
    const rank = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (let i = 0; i < n - 1; i++) {
      const c = Util.getVal(arr[i], isEdge);
      idx = (n - i) * idx + rank[c];
      for (let j = c + 1; j < n; j++) {
        rank[j]--;
      }
    }
    return idx;
  };

  Util.getComb = function (arr, mask, isEdge) {
    const end = arr.length - 1;
    let idxC = 0, r = 4;
    for (let i = end; i >= 0; i--) {
      const perm = Util.getVal(arr[i], isEdge);
      if ((perm & 0xc) === mask) {
        idxC += Util.Cnk[i][r--];
      }
    }
    return idxC;
  };

  Util.setComb = function (arr, idxC, mask, isEdge) {
    const end = arr.length - 1;
    let r = 4, fill = end;
    for (let i = end; i >= 0; i--) {
      if (idxC >= Util.Cnk[i][r]) {
        idxC -= Util.Cnk[i][r--];
        arr[i] = Util.setVal(arr[i], r | mask, isEdge);
      } else {
        if ((fill & 0xc) === mask) {
          fill -= 4;
        }
        arr[i] = Util.setVal(arr[i], fill--, isEdge);
      }
    }
  };

  // static { ... } of Util
  for (let i = 0; i < 18; i++) {
    Util.std2ud[Util.ud2std[i]] = i;
  }
  for (let i = 0; i < 10; i++) {
    const ix = Math.floor(Util.ud2std[i] / 3);
    Util.ckmv2bit[i] = 0;
    for (let j = 0; j < 10; j++) {
      const jx = Math.floor(Util.ud2std[j] / 3);
      Util.ckmv2bit[i] |= ((ix === jx) || ((ix % 3 === jx % 3) && (ix >= jx)) ? 1 : 0) << j;
    }
  }
  Util.ckmv2bit[10] = 0;

  // =========================================================================
  // class CoordCube, class Search, class Tools (declarations)
  // =========================================================================
  class CoordCube {
    static init(fullInit) {
      if (CoordCube.initLevel === 2 || (CoordCube.initLevel === 1 && !fullInit)) {
        return;
      }
      if (CoordCube.initLevel === 0) {
        CubieCube.initPermSym2Raw();
        CoordCube.initCPermMove();
        CoordCube.initEPermMove();
        CoordCube.initMPermMoveConj();
        CoordCube.initCombPMoveConj();

        CubieCube.initFlipSym2Raw();
        CubieCube.initTwistSym2Raw();
        CoordCube.initFlipMove();
        CoordCube.initTwistMove();
        CoordCube.initUDSliceMoveConj();
      }
      CoordCube.initMCPermPrun(fullInit);
      CoordCube.initPermCombPPrun(fullInit);
      CoordCube.initSliceTwistPrun(fullInit);
      CoordCube.initSliceFlipPrun(fullInit);
      if (Search.USE_TWIST_FLIP_PRUN) {
        CoordCube.initTwistFlipPrun(fullInit);
      }
      CoordCube.initLevel = fullInit ? 2 : 1;
    }

    static setPruning(table, index, value) {
      table[index >> 3] ^= value << ((index << 2) & 31); // index << 2 <=> (index & 7) << 2
    }

    static getPruning(table, index) {
      return (table[index >> 3] >> ((index << 2) & 31)) & 0xf; // index << 2 <=> (index & 7) << 2
    }

    static initUDSliceMoveConj() {
      const c = new CubieCube();
      const d = new CubieCube();
      for (let i = 0; i < CoordCube.N_SLICE; i++) {
        c.setUDSlice(i);
        for (let j = 0; j < CoordCube.N_MOVES; j += 3) {
          CubieCube.EdgeMult(c, CubieCube.moveCube[j], d);
          CoordCube.UDSliceMove[i][j] = d.getUDSlice();
        }
        for (let j = 0; j < 16; j += 2) {
          CubieCube.EdgeConjugate(c, CubieCube.SymMultInv[0][j], d);
          CoordCube.UDSliceConj[i][j >> 1] = d.getUDSlice();
        }
      }
      for (let i = 0; i < CoordCube.N_SLICE; i++) {
        for (let j = 0; j < CoordCube.N_MOVES; j += 3) {
          let udslice = CoordCube.UDSliceMove[i][j];
          for (let k = 1; k < 3; k++) {
            udslice = CoordCube.UDSliceMove[udslice][j];
            CoordCube.UDSliceMove[i][j + k] = udslice;
          }
        }
      }
    }

    static initFlipMove() {
      const c = new CubieCube();
      const d = new CubieCube();
      for (let i = 0; i < CoordCube.N_FLIP_SYM; i++) {
        c.setFlip(CubieCube.FlipS2R[i]);
        for (let j = 0; j < CoordCube.N_MOVES; j++) {
          CubieCube.EdgeMult(c, CubieCube.moveCube[j], d);
          CoordCube.FlipMove[i][j] = d.getFlipSym();
        }
      }
    }

    static initTwistMove() {
      const c = new CubieCube();
      const d = new CubieCube();
      for (let i = 0; i < CoordCube.N_TWIST_SYM; i++) {
        c.setTwist(CubieCube.TwistS2R[i]);
        for (let j = 0; j < CoordCube.N_MOVES; j++) {
          CubieCube.CornMult(c, CubieCube.moveCube[j], d);
          CoordCube.TwistMove[i][j] = d.getTwistSym();
        }
      }
    }

    static initCPermMove() {
      const c = new CubieCube();
      const d = new CubieCube();
      for (let i = 0; i < CoordCube.N_PERM_SYM; i++) {
        c.setCPerm(CubieCube.EPermS2R[i]);
        for (let j = 0; j < CoordCube.N_MOVES2; j++) {
          CubieCube.CornMult(c, CubieCube.moveCube[Util.ud2std[j]], d);
          CoordCube.CPermMove[i][j] = d.getCPermSym();
        }
      }
    }

    static initEPermMove() {
      const c = new CubieCube();
      const d = new CubieCube();
      for (let i = 0; i < CoordCube.N_PERM_SYM; i++) {
        c.setEPerm(CubieCube.EPermS2R[i]);
        for (let j = 0; j < CoordCube.N_MOVES2; j++) {
          CubieCube.EdgeMult(c, CubieCube.moveCube[Util.ud2std[j]], d);
          CoordCube.EPermMove[i][j] = d.getEPermSym();
        }
      }
    }

    static initMPermMoveConj() {
      const c = new CubieCube();
      const d = new CubieCube();
      for (let i = 0; i < CoordCube.N_MPERM; i++) {
        c.setMPerm(i);
        for (let j = 0; j < CoordCube.N_MOVES2; j++) {
          CubieCube.EdgeMult(c, CubieCube.moveCube[Util.ud2std[j]], d);
          CoordCube.MPermMove[i][j] = d.getMPerm();
        }
        for (let j = 0; j < 16; j++) {
          CubieCube.EdgeConjugate(c, CubieCube.SymMultInv[0][j], d);
          CoordCube.MPermConj[i][j] = d.getMPerm();
        }
      }
    }

    static initCombPMoveConj() {
      const c = new CubieCube();
      const d = new CubieCube();
      CoordCube.CCombPMove = new Array(CoordCube.N_COMB);
      for (let i = 0; i < CoordCube.N_COMB; i++) {
        CoordCube.CCombPMove[i] = new Uint16Array(CoordCube.N_MOVES2);
      }
      for (let i = 0; i < CoordCube.N_COMB; i++) {
        c.setCComb(i % 70);
        for (let j = 0; j < CoordCube.N_MOVES2; j++) {
          CubieCube.CornMult(c, CubieCube.moveCube[Util.ud2std[j]], d);
          CoordCube.CCombPMove[i][j] = d.getCComb() + 70 * ((CoordCube.P2_PARITY_MOVE >> j & 1) ^ Math.floor(i / 70));
        }
        for (let j = 0; j < 16; j++) {
          CubieCube.CornConjugate(c, CubieCube.SymMultInv[0][j], d);
          CoordCube.CCombPConj[i][j] = d.getCComb() + 70 * Math.floor(i / 70);
        }
      }
    }

    static hasZero(val) {
      return ((val - 0x11111111) & ~val & 0x88888888) !== 0;
    }

    //          |   4 bits  |   4 bits  |   4 bits  |  2 bits | 1b |  1b |   4 bits  |
    //PrunFlag: | MIN_DEPTH | MAX_DEPTH | INV_DEPTH | Padding | P2 | E2C | SYM_SHIFT |
    static initRawSymPrun(PrunTable, RawMove, RawConj, SymMove, SymState, PrunFlag, fullInit) {
      const SYM_SHIFT = PrunFlag & 0xf;
      const SYM_E2C_MAGIC = ((PrunFlag >> 4) & 1) === 1 ? CubieCube.SYM_E2C_MAGIC : 0x00000000;
      const IS_PHASE2 = ((PrunFlag >> 5) & 1) === 1;
      const INV_DEPTH = (PrunFlag >> 8) & 0xf;
      const MAX_DEPTH = (PrunFlag >> 12) & 0xf;
      const MIN_DEPTH = (PrunFlag >> 16) & 0xf;
      const SEARCH_DEPTH = fullInit ? MAX_DEPTH : MIN_DEPTH;

      const SYM_MASK = (1 << SYM_SHIFT) - 1;
      const ISTFP = RawMove === null;
      const N_RAW = ISTFP ? CoordCube.N_FLIP : RawMove.length;
      const N_SIZE = N_RAW * SymMove.length;
      const N_MOVES = IS_PHASE2 ? 10 : 18;
      const NEXT_AXIS_MAGIC = N_MOVES === 10 ? 0x42 : 0x92492;

      let depth = CoordCube.getPruning(PrunTable, N_SIZE) - 1;
      let done = 0;

      if (depth === -1) {
        for (let i = 0; i < Math.floor(N_SIZE / 8) + 1; i++) {
          PrunTable[i] = 0x11111111;
        }
        CoordCube.setPruning(PrunTable, 0, 0 ^ 1);
        depth = 0;
        done = 1;
      }

      while (depth < SEARCH_DEPTH) {
        const mask = ((depth + 1) * 0x11111111 ^ 0xffffffff) | 0;
        for (let i = 0; i < PrunTable.length; i++) {
          let val = (PrunTable[i] ^ mask) | 0;
          val &= val >> 1;
          PrunTable[i] = (PrunTable[i] + (val & (val >> 2) & 0x11111111)) | 0;
        }

        const inv = depth > INV_DEPTH;
        const select = inv ? (depth + 2) : depth;
        const selArrMask = (select * 0x11111111) | 0;
        const check = inv ? depth : (depth + 2);
        depth++;
        const xorVal = depth ^ (depth + 1);
        let val = 0;
        for (let i = 0; i < N_SIZE; i++, val >>= 4) {
          if ((i & 7) === 0) {
            val = PrunTable[i >> 3];
            if (!CoordCube.hasZero((val ^ selArrMask) | 0)) {
              i += 7;
              continue;
            }
          }
          if ((val & 0xf) !== select) {
            continue;
          }
          const raw = i % N_RAW;
          const sym = Math.floor(i / N_RAW);
          let flip = 0, fsym = 0;
          if (ISTFP) {
            flip = CubieCube.FlipR2S[raw];
            fsym = flip & 7;
            flip >>= 3;
          }

          for (let m = 0; m < N_MOVES; m++) {
            let symx = SymMove[sym][m];
            let rawx;
            if (ISTFP) {
              rawx = CubieCube.FlipS2RF[
                CoordCube.FlipMove[flip][CubieCube.Sym8Move[(m << 3) | fsym]]
                ^ fsym ^ (symx & SYM_MASK)];
            } else {
              rawx = RawConj[RawMove[raw][m]][symx & SYM_MASK];
            }
            symx >>= SYM_SHIFT;
            const idx = symx * N_RAW + rawx;
            const prun = CoordCube.getPruning(PrunTable, idx);
            if (prun !== check) {
              if (prun < depth - 1) {
                m += NEXT_AXIS_MAGIC >> m & 3;
              }
              continue;
            }
            done++;
            if (inv) {
              CoordCube.setPruning(PrunTable, i, xorVal);
              break;
            }
            CoordCube.setPruning(PrunTable, idx, xorVal);
            for (let j = 1, symState = SymState[symx]; (symState >>= 1) !== 0; j++) {
              if ((symState & 1) !== 1) {
                continue;
              }
              let idxx = symx * N_RAW;
              if (ISTFP) {
                idxx += CubieCube.FlipS2RF[CubieCube.FlipR2S[rawx] ^ j];
              } else {
                idxx += RawConj[rawx][j ^ (SYM_E2C_MAGIC >> (j << 1) & 3)];
              }
              if (CoordCube.getPruning(PrunTable, idxx) === check) {
                CoordCube.setPruning(PrunTable, idxx, xorVal);
                done++;
              }
            }
          }
        }
      }
    }

    static initTwistFlipPrun(fullInit) {
      CoordCube.initRawSymPrun(
        CoordCube.TwistFlipPrun,
        null, null,
        CoordCube.TwistMove, CubieCube.SymStateTwist, 0x19603,
        fullInit
      );
    }

    static initSliceTwistPrun(fullInit) {
      CoordCube.initRawSymPrun(
        CoordCube.UDSliceTwistPrun,
        CoordCube.UDSliceMove, CoordCube.UDSliceConj,
        CoordCube.TwistMove, CubieCube.SymStateTwist, 0x69603,
        fullInit
      );
    }

    static initSliceFlipPrun(fullInit) {
      CoordCube.initRawSymPrun(
        CoordCube.UDSliceFlipPrun,
        CoordCube.UDSliceMove, CoordCube.UDSliceConj,
        CoordCube.FlipMove, CubieCube.SymStateFlip, 0x69603,
        fullInit
      );
    }

    static initMCPermPrun(fullInit) {
      CoordCube.initRawSymPrun(
        CoordCube.MCPermPrun,
        CoordCube.MPermMove, CoordCube.MPermConj,
        CoordCube.CPermMove, CubieCube.SymStatePerm, 0x8ea34,
        fullInit
      );
    }

    static initPermCombPPrun(fullInit) {
      CoordCube.initRawSymPrun(
        CoordCube.EPermCCombPPrun,
        CoordCube.CCombPMove, CoordCube.CCombPConj,
        CoordCube.EPermMove, CubieCube.SymStatePerm, 0x7d824,
        fullInit
      );
    }

    constructor() { }

    set(node) {
      this.twist = node.twist;
      this.tsym = node.tsym;
      this.flip = node.flip;
      this.fsym = node.fsym;
      this.slice = node.slice;
      this.prun = node.prun;

      if (Search.USE_CONJ_PRUN) {
        this.twistc = node.twistc;
        this.flipc = node.flipc;
      }
    }

    calcPruning(isPhase1) {
      this.prun = Math.max(
        Math.max(
          CoordCube.getPruning(CoordCube.UDSliceTwistPrun,
            this.twist * CoordCube.N_SLICE + CoordCube.UDSliceConj[this.slice][this.tsym]),
          CoordCube.getPruning(CoordCube.UDSliceFlipPrun,
            this.flip * CoordCube.N_SLICE + CoordCube.UDSliceConj[this.slice][this.fsym])),
        Math.max(
          Search.USE_CONJ_PRUN ? CoordCube.getPruning(CoordCube.TwistFlipPrun,
            (this.twistc >> 3) << 11 | CubieCube.FlipS2RF[this.flipc ^ (this.twistc & 7)]) : 0,
          Search.USE_TWIST_FLIP_PRUN ? CoordCube.getPruning(CoordCube.TwistFlipPrun,
            this.twist << 11 | CubieCube.FlipS2RF[this.flip << 3 | (this.fsym ^ this.tsym)]) : 0));
    }

    setWithPrun(cc, depth) {
      this.twist = cc.getTwistSym();
      this.flip = cc.getFlipSym();
      this.tsym = this.twist & 7;
      this.twist = this.twist >> 3;

      this.prun = Search.USE_TWIST_FLIP_PRUN ? CoordCube.getPruning(CoordCube.TwistFlipPrun,
        this.twist << 11 | CubieCube.FlipS2RF[this.flip ^ this.tsym]) : 0;
      if (this.prun > depth) {
        return false;
      }

      this.fsym = this.flip & 7;
      this.flip = this.flip >> 3;

      this.slice = cc.getUDSlice();
      this.prun = Math.max(this.prun, Math.max(
        CoordCube.getPruning(CoordCube.UDSliceTwistPrun,
          this.twist * CoordCube.N_SLICE + CoordCube.UDSliceConj[this.slice][this.tsym]),
        CoordCube.getPruning(CoordCube.UDSliceFlipPrun,
          this.flip * CoordCube.N_SLICE + CoordCube.UDSliceConj[this.slice][this.fsym])));
      if (this.prun > depth) {
        return false;
      }

      if (Search.USE_CONJ_PRUN) {
        const pc = new CubieCube();
        CubieCube.CornConjugate(cc, 1, pc);
        CubieCube.EdgeConjugate(cc, 1, pc);
        this.twistc = pc.getTwistSym();
        this.flipc = pc.getFlipSym();
        this.prun = Math.max(this.prun,
          CoordCube.getPruning(CoordCube.TwistFlipPrun,
            (this.twistc >> 3) << 11 | CubieCube.FlipS2RF[this.flipc ^ (this.twistc & 7)]));
      }

      return this.prun <= depth;
    }

    /** @return pruning value */
    doMovePrun(cc, m, isPhase1) {
      this.slice = CoordCube.UDSliceMove[cc.slice][m];

      this.flip = CoordCube.FlipMove[cc.flip][CubieCube.Sym8Move[(m << 3) | cc.fsym]];
      this.fsym = (this.flip & 7) ^ cc.fsym;
      this.flip >>= 3;

      this.twist = CoordCube.TwistMove[cc.twist][CubieCube.Sym8Move[(m << 3) | cc.tsym]];
      this.tsym = (this.twist & 7) ^ cc.tsym;
      this.twist >>= 3;

      this.prun = Math.max(
        Math.max(
          CoordCube.getPruning(CoordCube.UDSliceTwistPrun,
            this.twist * CoordCube.N_SLICE + CoordCube.UDSliceConj[this.slice][this.tsym]),
          CoordCube.getPruning(CoordCube.UDSliceFlipPrun,
            this.flip * CoordCube.N_SLICE + CoordCube.UDSliceConj[this.slice][this.fsym])),
        Search.USE_TWIST_FLIP_PRUN ? CoordCube.getPruning(CoordCube.TwistFlipPrun,
          this.twist << 11 | CubieCube.FlipS2RF[this.flip << 3 | (this.fsym ^ this.tsym)]) : 0);
      return this.prun;
    }

    doMovePrunConj(cc, m) {
      m = CubieCube.SymMove[3][m];
      this.flipc = CoordCube.FlipMove[cc.flipc >> 3][CubieCube.Sym8Move[(m << 3) | (cc.flipc & 7)]] ^ (cc.flipc & 7);
      this.twistc = CoordCube.TwistMove[cc.twistc >> 3][CubieCube.Sym8Move[(m << 3) | (cc.twistc & 7)]] ^ (cc.twistc & 7);
      return CoordCube.getPruning(CoordCube.TwistFlipPrun,
        (this.twistc >> 3) << 11 | CubieCube.FlipS2RF[this.flipc ^ (this.twistc & 7)]);
    }
  }

  // -------------------------------------------------------------------------
  class Search {
    constructor() {
      this.move = new Array(31).fill(0);

      this.nodeUD = new Array(21);
      this.nodeRL = new Array(21);
      this.nodeFB = new Array(21);
      this.phase1Cubie = new Array(21);
      for (let i = 0; i < 21; i++) {
        this.nodeUD[i] = new CoordCube();
        this.nodeRL[i] = new CoordCube();
        this.nodeFB[i] = new CoordCube();
        this.phase1Cubie[i] = new CubieCube();
      }

      this.selfSym = 0;
      this.conjMask = 0;
      this.urfIdx = 0;
      this.length1 = 0;
      this.depth1 = 0;
      this.maxDep2 = 0;
      this.solLen = 0;
      this.sol = null;
      this.probe = 0;
      this.probeMax = 0;
      this.probeMin = 0;
      this.verbose = 0;
      this.valid1 = 0;
      this.allowShorter = false;
      this.cc = new CubieCube();
      this.urfCubieCube = new Array(6);
      this.urfCoordCube = new Array(6);
      for (let i = 0; i < 6; i++) {
        this.urfCubieCube[i] = new CubieCube();
        this.urfCoordCube[i] = new CoordCube();
      }

      this.preMoveCubes = new Array(Search.MAX_PRE_MOVES + 1);
      this.preMoves = new Array(Search.MAX_PRE_MOVES).fill(0);
      for (let i = 0; i < Search.MAX_PRE_MOVES; i++) {
        this.preMoveCubes[i + 1] = new CubieCube();
      }
      this.preMoveLen = 0;
      this.maxPreMoves = 0;

      this.isRec = false;
    }

    /**
     * Computes the solver string for a given cube.
     * @param facelets 54-char cube definition string
     * @param maxDepth maximal allowed maneuver length
     * @param probeMax maximum number of the probes of phase 2
     * @param probeMin minimum number of the probes of phase 2
     * @param verbose see USE_SEPARATOR, INVERSE_SOLUTION, APPEND_LENGTH, OPTIMAL_SOLUTION
     * @return The solution string or an "Error n" code.
     */
    solution(facelets, maxDepth, probeMax, probeMin, verbose) {
      const check = this.verify(facelets);
      if (check !== 0) {
        return 'Error ' + Math.abs(check);
      }
      this.solLen = maxDepth + 1;
      this.probe = 0;
      this.probeMax = probeMax;
      this.probeMin = Math.min(probeMin, probeMax);
      this.verbose = verbose;
      this.sol = null;
      this.isRec = false;

      CoordCube.init(false);
      this.initSearch();

      return (verbose & Search.OPTIMAL_SOLUTION) === 0 ? this.search() : this.searchopt();
    }

    initSearch() {
      this.conjMask = (Search.TRY_INVERSE ? 0 : 0x38) | (Search.TRY_THREE_AXES ? 0 : 0x36);
      this.selfSym = this.cc.selfSymmetry();
      // Java long shifts: selfSym >> 16 & 0xffff, >> 32 & 0xffff, >> 48 & 0xffff
      this.conjMask |= Math.floor(this.selfSym / 65536) % 65536 !== 0 ? 0x12 : 0;
      this.conjMask |= Math.floor(this.selfSym / 4294967296) % 65536 !== 0 ? 0x24 : 0;
      this.conjMask |= Math.floor(this.selfSym / 281474976710656) % 65536 !== 0 ? 0x38 : 0;
      this.selfSym = this.selfSym % 281474976710656; // selfSym &= 0xffffffffffffL
      this.maxPreMoves = this.conjMask > 7 ? 0 : Search.MAX_PRE_MOVES;

      for (let i = 0; i < 6; i++) {
        this.urfCubieCube[i].copy(this.cc);
        this.urfCoordCube[i].setWithPrun(this.urfCubieCube[i], 20);
        this.cc.URFConjugate();
        if (i % 3 === 2) {
          this.cc.invCubieCube();
        }
      }
    }

    next(probeMax, probeMin, verbose) {
      this.probe = 0;
      this.probeMax = probeMax;
      this.probeMin = Math.min(probeMin, probeMax);
      this.sol = null;
      this.isRec = (this.verbose & Search.OPTIMAL_SOLUTION) === (verbose & Search.OPTIMAL_SOLUTION);
      this.verbose = verbose;
      return (verbose & Search.OPTIMAL_SOLUTION) === 0 ? this.search() : this.searchopt();
    }

    static isInited() {
      return Search.inited;
    }

    numberOfProbes() {
      return this.probe;
    }

    length() {
      return this.solLen;
    }

    static init() {
      CoordCube.init(true);
      Search.inited = true;
    }

    verify(facelets) {
      let count = 0x000000;
      const f = new Array(54).fill(0);
      try {
        const center = [
          facelets.charAt(Util.U5),
          facelets.charAt(Util.R5),
          facelets.charAt(Util.F5),
          facelets.charAt(Util.D5),
          facelets.charAt(Util.L5),
          facelets.charAt(Util.B5)
        ].join('');
        for (let i = 0; i < 54; i++) {
          f[i] = center.indexOf(facelets.charAt(i));
          if (f[i] === -1) {
            return -1;
          }
          count += 1 << (f[i] << 2);
        }
      } catch (e) {
        return -1;
      }
      if (count !== 0x999999) {
        return -1;
      }
      Util.toCubieCube(f, this.cc);
      return this.cc.verify();
    }

    phase1PreMoves(maxl, lm, cc, ssym) {
      this.preMoveLen = this.maxPreMoves - maxl;
      if (this.isRec ? this.depth1 === this.length1 - this.preMoveLen
        : (this.preMoveLen === 0 || (0x36FB7 >> lm & 1) === 0)) {
        this.depth1 = this.length1 - this.preMoveLen;
        this.phase1Cubie[0] = cc;
        this.allowShorter = this.depth1 === Search.MIN_P1LENGTH_PRE && this.preMoveLen !== 0;

        if (this.nodeUD[this.depth1 + 1].setWithPrun(cc, this.depth1)
          && this.phase1(this.nodeUD[this.depth1 + 1], ssym, this.depth1, -1) === 0) {
          return 0;
        }
      }

      if (maxl === 0 || this.preMoveLen + Search.MIN_P1LENGTH_PRE >= this.length1) {
        return 1;
      }

      let skipMoves = CubieCube.getSkipMoves(ssym);
      if (maxl === 1 || this.preMoveLen + 1 + Search.MIN_P1LENGTH_PRE >= this.length1) { // last pre move
        skipMoves |= 0x36FB7; // 11 0110 1111 1011 0111
      }

      lm = Math.floor(lm / 3) * 3;
      for (let m = 0; m < 18; m++) {
        if (m === lm || m === lm - 9 || m === lm + 9) {
          m += 2;
          continue;
        }
        if (this.isRec && m !== this.preMoves[this.maxPreMoves - maxl] || (skipMoves & 1 << m) !== 0) {
          continue;
        }
        CubieCube.CornMult(CubieCube.moveCube[m], cc, this.preMoveCubes[maxl]);
        CubieCube.EdgeMult(CubieCube.moveCube[m], cc, this.preMoveCubes[maxl]);
        this.preMoves[this.maxPreMoves - maxl] = m;
        const ret = this.phase1PreMoves(maxl - 1, m, this.preMoveCubes[maxl], ssym & CubieCube.moveCubeSym[m]);
        if (ret === 0) {
          return 0;
        }
      }
      return 1;
    }

    search() {
      for (this.length1 = this.isRec ? this.length1 : 0; this.length1 < this.solLen; this.length1++) {
        this.maxDep2 = Math.min(Search.MAX_DEPTH2, this.solLen - this.length1 - 1);
        for (this.urfIdx = this.isRec ? this.urfIdx : 0; this.urfIdx < 6; this.urfIdx++) {
          if ((this.conjMask & 1 << this.urfIdx) !== 0) {
            continue;
          }
          if (this.phase1PreMoves(this.maxPreMoves, -30, this.urfCubieCube[this.urfIdx], this.selfSym % 65536) === 0) {
            return this.sol === null ? 'Error 8' : this.sol.toString();
          }
        }
      }
      return this.sol === null ? 'Error 7' : this.sol.toString();
    }

    /**
     * @return 0: Found or Probe limit exceeded
     *         1: at least 1 + maxDep2 moves away, Try next power
     *         2: at least 2 + maxDep2 moves away, Try next axis
     */
    initPhase2Pre() {
      this.isRec = false;
      if (this.probe >= (this.sol === null ? this.probeMax : this.probeMin)) {
        return 0;
      }
      ++this.probe;

      for (let i = this.valid1; i < this.depth1; i++) {
        CubieCube.CornMult(this.phase1Cubie[i], CubieCube.moveCube[this.move[i]], this.phase1Cubie[i + 1]);
        CubieCube.EdgeMult(this.phase1Cubie[i], CubieCube.moveCube[this.move[i]], this.phase1Cubie[i + 1]);
      }
      this.valid1 = this.depth1;

      let p2corn = this.phase1Cubie[this.depth1].getCPermSym();
      let p2csym = p2corn & 0xf;
      p2corn >>= 4;
      let p2edge = this.phase1Cubie[this.depth1].getEPermSym();
      let p2esym = p2edge & 0xf;
      p2edge >>= 4;
      let p2mid = this.phase1Cubie[this.depth1].getMPerm();
      let edgei = CubieCube.getPermSymInv(p2edge, p2esym, false);
      let corni = CubieCube.getPermSymInv(p2corn, p2csym, true);

      const lastMove = this.depth1 === 0 ? -1 : this.move[this.depth1 - 1];
      const lastPre = this.preMoveLen === 0 ? -1 : this.preMoves[this.preMoveLen - 1];

      let ret = 0;
      const p2switchMax = (this.preMoveLen === 0 ? 1 : 2) * (this.depth1 === 0 ? 1 : 2);
      for (let p2switch = 0, p2switchMask = (1 << p2switchMax) - 1;
        p2switch < p2switchMax; p2switch++) {
        // 0 normal; 1 lastmove; 2 lastmove + premove; 3 premove
        if ((p2switchMask >> p2switch & 1) !== 0) {
          p2switchMask &= ~(1 << p2switch);
          ret = this.initPhase2(p2corn, p2csym, p2edge, p2esym, p2mid, edgei, corni);
          if (ret === 0 || ret > 2) {
            break;
          } else if (ret === 2) {
            p2switchMask &= 0x4 << p2switch; // 0->2; 1=>3; 2=>N/A
          }
        }
        if (p2switchMask === 0) {
          break;
        }
        if ((p2switch & 1) === 0 && this.depth1 > 0) {
          const m = Util.std2ud[Math.floor(lastMove / 3) * 3 + 1];
          this.move[this.depth1 - 1] = Util.ud2std[m] * 2 - this.move[this.depth1 - 1];

          p2mid = CoordCube.MPermMove[p2mid][m];
          p2corn = CoordCube.CPermMove[p2corn][CubieCube.SymMoveUD[p2csym][m]];
          p2csym = CubieCube.SymMult[p2corn & 0xf][p2csym];
          p2corn >>= 4;
          p2edge = CoordCube.EPermMove[p2edge][CubieCube.SymMoveUD[p2esym][m]];
          p2esym = CubieCube.SymMult[p2edge & 0xf][p2esym];
          p2edge >>= 4;
          corni = CubieCube.getPermSymInv(p2corn, p2csym, true);
          edgei = CubieCube.getPermSymInv(p2edge, p2esym, false);
        } else if (this.preMoveLen > 0) {
          const m = Util.std2ud[Math.floor(lastPre / 3) * 3 + 1];
          this.preMoves[this.preMoveLen - 1] = Util.ud2std[m] * 2 - this.preMoves[this.preMoveLen - 1];

          p2mid = CubieCube.MPermInv[CoordCube.MPermMove[CubieCube.MPermInv[p2mid]][m]];
          p2corn = CoordCube.CPermMove[corni >> 4][CubieCube.SymMoveUD[corni & 0xf][m]];
          corni = (p2corn & ~0xf) | CubieCube.SymMult[p2corn & 0xf][corni & 0xf];
          p2corn = CubieCube.getPermSymInv(corni >> 4, corni & 0xf, true);
          p2csym = p2corn & 0xf;
          p2corn >>= 4;
          p2edge = CoordCube.EPermMove[edgei >> 4][CubieCube.SymMoveUD[edgei & 0xf][m]];
          edgei = (p2edge & ~0xf) | CubieCube.SymMult[p2edge & 0xf][edgei & 0xf];
          p2edge = CubieCube.getPermSymInv(edgei >> 4, edgei & 0xf, false);
          p2esym = p2edge & 0xf;
          p2edge >>= 4;
        }
      }
      if (this.depth1 > 0) {
        this.move[this.depth1 - 1] = lastMove;
      }
      if (this.preMoveLen > 0) {
        this.preMoves[this.preMoveLen - 1] = lastPre;
      }
      return ret === 0 ? 0 : 2;
    }

    initPhase2(p2corn, p2csym, p2edge, p2esym, p2mid, edgei, corni) {
      const prun = Math.max(
        CoordCube.getPruning(CoordCube.EPermCCombPPrun,
          (edgei >> 4) * CoordCube.N_COMB + CoordCube.CCombPConj[CubieCube.Perm2CombP[corni >> 4] & 0xff][CubieCube.SymMultInv[edgei & 0xf][corni & 0xf]]),
        Math.max(
          CoordCube.getPruning(CoordCube.EPermCCombPPrun,
            p2edge * CoordCube.N_COMB + CoordCube.CCombPConj[CubieCube.Perm2CombP[p2corn] & 0xff][CubieCube.SymMultInv[p2esym][p2csym]]),
          CoordCube.getPruning(CoordCube.MCPermPrun,
            p2corn * CoordCube.N_MPERM + CoordCube.MPermConj[p2mid][p2csym])));

      if (prun > this.maxDep2) {
        return prun - this.maxDep2;
      }

      let depth2;
      for (depth2 = this.maxDep2; depth2 >= prun; depth2--) {
        const ret = this.phase2(p2edge, p2esym, p2corn, p2csym, p2mid, depth2, this.depth1, 10);
        if (ret < 0) {
          break;
        }
        depth2 -= ret;
        this.solLen = 0;
        this.sol = new Util.Solution();
        this.sol.setArgs(this.verbose, this.urfIdx, this.depth1);
        for (let i = 0; i < this.depth1 + depth2; i++) {
          this.sol.appendSolMove(this.move[i]);
        }
        for (let i = this.preMoveLen - 1; i >= 0; i--) {
          this.sol.appendSolMove(this.preMoves[i]);
        }
        this.solLen = this.sol.length;
      }

      if (depth2 !== this.maxDep2) { // At least one solution has been found.
        this.maxDep2 = Math.min(Search.MAX_DEPTH2, this.solLen - this.length1 - 1);
        return this.probe >= this.probeMin ? 0 : 1;
      }
      return 1;
    }

    /**
     * @return 0: Found or Probe limit exceeded
     *         1: Try Next Power
     *         2: Try Next Axis
     */
    phase1(node, ssym, maxl, lm) {
      if (node.prun === 0 && maxl < 5) {
        if (this.allowShorter || maxl === 0) {
          this.depth1 -= maxl;
          const ret = this.initPhase2Pre();
          this.depth1 += maxl;
          return ret;
        } else {
          return 1;
        }
      }

      const skipMoves = CubieCube.getSkipMoves(ssym);

      for (let axis = 0; axis < 18; axis += 3) {
        if (axis === lm || axis === lm - 9) {
          continue;
        }
        for (let power = 0; power < 3; power++) {
          const m = axis + power;

          if (this.isRec && m !== this.move[this.depth1 - maxl]
            || skipMoves !== 0 && (skipMoves & 1 << m) !== 0) {
            continue;
          }

          const prun = this.nodeUD[maxl].doMovePrun(node, m, true);
          if (prun > maxl) {
            break;
          } else if (prun === maxl) {
            continue;
          }

          if (Search.USE_CONJ_PRUN) {
            const prun2 = this.nodeUD[maxl].doMovePrunConj(node, m);
            if (prun2 > maxl) {
              break;
            } else if (prun2 === maxl) {
              continue;
            }
          }

          this.move[this.depth1 - maxl] = m;
          this.valid1 = Math.min(this.valid1, this.depth1 - maxl);
          const ret = this.phase1(this.nodeUD[maxl], ssym & CubieCube.moveCubeSym[m], maxl - 1, axis);
          if (ret === 0) {
            return 0;
          } else if (ret >= 2) {
            break;
          }
        }
      }
      return 1;
    }

    searchopt() {
      let maxprun1 = 0;
      let maxprun2 = 0;
      for (let i = 0; i < 6; i++) {
        this.urfCoordCube[i].calcPruning(false);
        if (i < 3) {
          maxprun1 = Math.max(maxprun1, this.urfCoordCube[i].prun);
        } else {
          maxprun2 = Math.max(maxprun2, this.urfCoordCube[i].prun);
        }
      }
      this.urfIdx = maxprun2 > maxprun1 ? 3 : 0;
      this.phase1Cubie[0] = this.urfCubieCube[this.urfIdx];
      for (this.length1 = this.isRec ? this.length1 : 0; this.length1 < this.solLen; this.length1++) {
        const ud = this.urfCoordCube[0 + this.urfIdx];
        const rl = this.urfCoordCube[1 + this.urfIdx];
        const fb = this.urfCoordCube[2 + this.urfIdx];

        if (ud.prun <= this.length1 && rl.prun <= this.length1 && fb.prun <= this.length1
          && this.phase1opt(ud, rl, fb, this.selfSym, this.length1, -1) === 0) {
          return this.sol === null ? 'Error 8' : this.sol.toString();
        }
      }
      return this.sol === null ? 'Error 7' : this.sol.toString();
    }

    /**
     * @return 0: Found or Probe limit exceeded
     *         1: Try Next Power
     *         2: Try Next Axis
     */
    phase1opt(ud, rl, fb, ssym, maxl, lm) {
      if (ud.prun === 0 && rl.prun === 0 && fb.prun === 0 && maxl < 5) {
        this.maxDep2 = maxl;
        this.depth1 = this.length1 - maxl;
        return this.initPhase2Pre() === 0 ? 0 : 1;
      }

      const skipMoves = CubieCube.getSkipMoves(ssym);

      for (let axis = 0; axis < 18; axis += 3) {
        if (axis === lm || axis === lm - 9) {
          continue;
        }
        for (let power = 0; power < 3; power++) {
          let m = axis + power;

          if (this.isRec && m !== this.move[this.length1 - maxl]
            || skipMoves !== 0 && (skipMoves & 1 << m) !== 0) {
            continue;
          }

          // UD Axis
          let prun_ud = Math.max(this.nodeUD[maxl].doMovePrun(ud, m, false),
            Search.USE_CONJ_PRUN ? this.nodeUD[maxl].doMovePrunConj(ud, m) : 0);
          if (prun_ud > maxl) {
            break;
          } else if (prun_ud === maxl) {
            continue;
          }

          // RL Axis
          m = CubieCube.urfMove[2][m];

          let prun_rl = Math.max(this.nodeRL[maxl].doMovePrun(rl, m, false),
            Search.USE_CONJ_PRUN ? this.nodeRL[maxl].doMovePrunConj(rl, m) : 0);
          if (prun_rl > maxl) {
            break;
          } else if (prun_rl === maxl) {
            continue;
          }

          // FB Axis
          m = CubieCube.urfMove[2][m];

          let prun_fb = Math.max(this.nodeFB[maxl].doMovePrun(fb, m, false),
            Search.USE_CONJ_PRUN ? this.nodeFB[maxl].doMovePrunConj(fb, m) : 0);
          if (prun_ud === prun_rl && prun_rl === prun_fb && prun_fb !== 0) {
            prun_fb++;
          }

          if (prun_fb > maxl) {
            break;
          } else if (prun_fb === maxl) {
            continue;
          }

          m = CubieCube.urfMove[2][m];

          this.move[this.length1 - maxl] = m;
          this.valid1 = Math.min(this.valid1, this.length1 - maxl);
          const ret = this.phase1opt(this.nodeUD[maxl], this.nodeRL[maxl], this.nodeFB[maxl],
            ssym & CubieCube.moveCubeSym[m], maxl - 1, axis);
          if (ret === 0) {
            return 0;
          }
        }
      }
      return 1;
    }

    //-1: no solution found
    // X: solution with X moves shorter than expectation. Hence, the length of the solution is  depth - X
    phase2(edge, esym, corn, csym, mid, maxl, depth, lm) {
      if (edge === 0 && corn === 0 && mid === 0) {
        return maxl;
      }
      const moveMask = Util.ckmv2bit[lm];
      for (let m = 0; m < 10; m++) {
        if ((moveMask >> m & 1) !== 0) {
          m += 0x42 >> m & 3;
          continue;
        }
        const midx = CoordCube.MPermMove[mid][m];
        let cornx = CoordCube.CPermMove[corn][CubieCube.SymMoveUD[csym][m]];
        const csymx = CubieCube.SymMult[cornx & 0xf][csym];
        cornx >>= 4;
        let edgex = CoordCube.EPermMove[edge][CubieCube.SymMoveUD[esym][m]];
        const esymx = CubieCube.SymMult[edgex & 0xf][esym];
        edgex >>= 4;
        const edgei = CubieCube.getPermSymInv(edgex, esymx, false);
        const corni = CubieCube.getPermSymInv(cornx, csymx, true);

        let prun = CoordCube.getPruning(CoordCube.EPermCCombPPrun,
          (edgei >> 4) * CoordCube.N_COMB + CoordCube.CCombPConj[CubieCube.Perm2CombP[corni >> 4] & 0xff][CubieCube.SymMultInv[edgei & 0xf][corni & 0xf]]);
        if (prun > maxl + 1) {
          return maxl - prun + 1;
        } else if (prun >= maxl) {
          m += 0x42 >> m & 3 & (maxl - prun);
          continue;
        }
        prun = Math.max(
          CoordCube.getPruning(CoordCube.MCPermPrun,
            cornx * CoordCube.N_MPERM + CoordCube.MPermConj[midx][csymx]),
          CoordCube.getPruning(CoordCube.EPermCCombPPrun,
            edgex * CoordCube.N_COMB + CoordCube.CCombPConj[CubieCube.Perm2CombP[cornx] & 0xff][CubieCube.SymMultInv[esymx][csymx]]));
        if (prun >= maxl) {
          m += 0x42 >> m & 3 & (maxl - prun);
          continue;
        }
        const ret = this.phase2(edgex, esymx, cornx, csymx, midx, maxl - 1, depth + 1, m);
        if (ret >= 0) {
          this.move[depth] = Util.ud2std[m];
          return ret;
        }
        if (ret < -2) {
          break;
        }
        if (ret < -1) {
          m += 0x42 >> m & 3;
        }
      }
      return -1;
    }
  }

  Search.USE_TWIST_FLIP_PRUN = true;

  // Options for research purpose.
  Search.MAX_PRE_MOVES = 20;
  Search.TRY_INVERSE = true;
  Search.TRY_THREE_AXES = true;

  Search.USE_COMBP_PRUN = Search.USE_TWIST_FLIP_PRUN;
  Search.USE_CONJ_PRUN = Search.USE_TWIST_FLIP_PRUN;
  Search.MIN_P1LENGTH_PRE = 7;
  Search.MAX_DEPTH2 = 12;

  Search.inited = false;

  Search.USE_SEPARATOR = 0x1;
  Search.INVERSE_SOLUTION = 0x2;
  Search.APPEND_LENGTH = 0x4;
  Search.OPTIMAL_SOLUTION = 0x8;

  // -------------------------------------------------------------------------
  class Tools {
    static setRandomSource(gen) {
      Tools.gen = gen;
    }

    static randomCube() {
      return Tools.randomState(Tools.STATE_RANDOM, Tools.STATE_RANDOM, Tools.STATE_RANDOM, Tools.STATE_RANDOM, Tools.gen);
    }

    static randomCubeSource(gen) {
      return Tools.randomState(Tools.STATE_RANDOM, Tools.STATE_RANDOM, Tools.STATE_RANDOM, Tools.STATE_RANDOM, gen);
    }

    static resolveOri(arr, base, gen) {
      let sum = 0, idx = 0, lastUnknown = -1;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] === -1) {
          arr[i] = gen.nextInt(base);
          lastUnknown = i;
        }
        sum += arr[i];
      }
      if (sum % base !== 0 && lastUnknown !== -1) {
        arr[lastUnknown] = (30 + arr[lastUnknown] - sum) % base;
      }
      for (let i = 0; i < arr.length - 1; i++) {
        idx *= base;
        idx += arr[i];
      }
      return idx;
    }

    static countUnknown(arr) {
      if (arr === Tools.STATE_SOLVED) {
        return 0;
      }
      let cnt = 0;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] === -1) {
          cnt++;
        }
      }
      return cnt;
    }

    static resolvePerm(arr, cntU, parity, gen) {
      if (arr === Tools.STATE_SOLVED) {
        return 0;
      } else if (arr === Tools.STATE_RANDOM) {
        return parity === -1 ? gen.nextInt(2) : parity;
      }
      const val = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] !== -1) {
          val[arr[i]] = -1;
        }
      }
      let idx = 0;
      for (let i = 0; i < arr.length; i++) {
        if (val[i] !== -1) {
          const j = gen.nextInt(idx + 1);
          const temp = val[i];
          val[idx++] = val[j];
          val[j] = temp;
        }
      }
      let last = -1;
      for (idx = 0; idx < arr.length && cntU > 0; idx++) {
        if (arr[idx] === -1) {
          if (cntU === 2) {
            last = idx;
          }
          arr[idx] = val[--cntU];
        }
      }
      const p = Util.getNParity(Tools.getNPerm(arr, arr.length), arr.length);
      if (p === 1 - parity && last !== -1) {
        const temp = arr[idx - 1];
        arr[idx - 1] = arr[last];
        arr[last] = temp;
      }
      return p;
    }

    static getNPerm(arr, n) {
      let idx = 0;
      for (let i = 0; i < n; i++) {
        idx *= (n - i);
        for (let j = i + 1; j < n; j++) {
          if (arr[j] < arr[i]) {
            idx++;
          }
        }
      }
      return idx;
    }

    static randomState(cp, co, ep, eo, gen) {
      let parity;
      const cntUE = ep === Tools.STATE_RANDOM ? 12 : Tools.countUnknown(ep);
      const cntUC = cp === Tools.STATE_RANDOM ? 8 : Tools.countUnknown(cp);
      let cpVal, epVal;
      if (cntUE < 2) { // ep != STATE_RANDOM
        if (ep === Tools.STATE_SOLVED) {
          epVal = parity = 0;
        } else {
          parity = Tools.resolvePerm(ep, cntUE, -1, gen);
          epVal = Tools.getNPerm(ep, 12);
        }
        if (cp === Tools.STATE_SOLVED) {
          cpVal = 0;
        } else if (cp === Tools.STATE_RANDOM) {
          do {
            cpVal = gen.nextInt(40320);
          } while (Util.getNParity(cpVal, 8) !== parity);
        } else {
          Tools.resolvePerm(cp, cntUC, parity, gen);
          cpVal = Tools.getNPerm(cp, 8);
        }
      } else { // ep != STATE_SOLVED
        if (cp === Tools.STATE_SOLVED) {
          cpVal = parity = 0;
        } else if (cp === Tools.STATE_RANDOM) {
          cpVal = gen.nextInt(40320);
          parity = Util.getNParity(cpVal, 8);
        } else {
          parity = Tools.resolvePerm(cp, cntUC, -1, gen);
          cpVal = Tools.getNPerm(cp, 8);
        }
        if (ep === Tools.STATE_RANDOM) {
          do {
            epVal = gen.nextInt(479001600);
          } while (Util.getNParity(epVal, 12) !== parity);
        } else {
          Tools.resolvePerm(ep, cntUE, parity, gen);
          epVal = Tools.getNPerm(ep, 12);
        }
      }
      return Util.toFaceCube(
        new CubieCube(
          cpVal,
          co === Tools.STATE_RANDOM ? gen.nextInt(2187) : (co === Tools.STATE_SOLVED ? 0 : Tools.resolveOri(co, 3, gen)),
          epVal,
          eo === Tools.STATE_RANDOM ? gen.nextInt(2048) : (eo === Tools.STATE_SOLVED ? 0 : Tools.resolveOri(eo, 2, gen))));
    }

    static randomLastLayer() {
      return Tools.randomState(
        [-1, -1, -1, -1, 4, 5, 6, 7],
        [-1, -1, -1, -1, 0, 0, 0, 0],
        [-1, -1, -1, -1, 4, 5, 6, 7, 8, 9, 10, 11],
        [-1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0], Tools.gen);
    }

    static randomLastSlot() {
      return Tools.randomState(
        [-1, -1, -1, -1, -1, 5, 6, 7],
        [-1, -1, -1, -1, -1, 0, 0, 0],
        [-1, -1, -1, -1, 4, 5, 6, 7, -1, 9, 10, 11],
        [-1, -1, -1, -1, 0, 0, 0, 0, -1, 0, 0, 0], Tools.gen);
    }

    static randomZBLastLayer() {
      return Tools.randomState(
        [-1, -1, -1, -1, 4, 5, 6, 7],
        [-1, -1, -1, -1, 0, 0, 0, 0],
        [-1, -1, -1, -1, 4, 5, 6, 7, 8, 9, 10, 11],
        Tools.STATE_SOLVED, Tools.gen);
    }

    static randomCornerOfLastLayer() {
      return Tools.randomState(
        [-1, -1, -1, -1, 4, 5, 6, 7],
        [-1, -1, -1, -1, 0, 0, 0, 0],
        Tools.STATE_SOLVED,
        Tools.STATE_SOLVED, Tools.gen);
    }

    static randomEdgeOfLastLayer() {
      return Tools.randomState(
        Tools.STATE_SOLVED,
        Tools.STATE_SOLVED,
        [-1, -1, -1, -1, 4, 5, 6, 7, 8, 9, 10, 11],
        [-1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0], Tools.gen);
    }

    static randomCrossSolved() {
      return Tools.randomState(
        Tools.STATE_RANDOM,
        Tools.STATE_RANDOM,
        [-1, -1, -1, -1, 4, 5, 6, 7, -1, -1, -1, -1],
        [-1, -1, -1, -1, 0, 0, 0, 0, -1, -1, -1, -1], Tools.gen);
    }

    static randomEdgeSolved() {
      return Tools.randomState(
        Tools.STATE_RANDOM,
        Tools.STATE_RANDOM,
        Tools.STATE_SOLVED,
        Tools.STATE_SOLVED, Tools.gen);
    }

    static randomCornerSolved() {
      return Tools.randomState(
        Tools.STATE_SOLVED,
        Tools.STATE_SOLVED,
        Tools.STATE_RANDOM,
        Tools.STATE_RANDOM, Tools.gen);
    }

    static superFlip() {
      return Util.toFaceCube(new CubieCube(0, 0, 0, 2047));
    }

    static fromScrambleMoves(scramble) {
      let c1 = new CubieCube();
      let c2 = new CubieCube();
      let tmp;
      for (let i = 0; i < scramble.length; i++) {
        CubieCube.CornMult(c1, CubieCube.moveCube[scramble[i]], c2);
        CubieCube.EdgeMult(c1, CubieCube.moveCube[scramble[i]], c2);
        tmp = c1; c1 = c2; c2 = tmp;
      }
      return Util.toFaceCube(c1);
    }

    /**
     * Convert a scramble string to its cube definition string.
     * Only outer moves (U, R, F, D, L, B, U2, R2, ...) are recognized.
     */
    static fromScramble(s) {
      const arr = new Array(s.length).fill(0);
      let j = 0;
      let axis = -1;
      for (let i = 0, length = s.length; i < length; i++) {
        switch (s.charAt(i)) {
          case 'U': axis = 0; break;
          case 'R': axis = 3; break;
          case 'F': axis = 6; break;
          case 'D': axis = 9; break;
          case 'L': axis = 12; break;
          case 'B': axis = 15; break;
          case ' ':
            if (axis !== -1) {
              arr[j++] = axis;
            }
            axis = -1;
            break;
          case '2': axis++; break;
          case "'": axis += 2; break;
          default: continue;
        }
      }
      if (axis !== -1) {
        arr[j++] = axis;
      }
      const ret = new Array(j).fill(0);
      while (--j >= 0) {
        ret[j] = arr[j];
      }
      return Tools.fromScrambleMoves(ret);
    }

    /**
     * Check whether the cube definition string s represents a solvable cube.
     */
    static verify(facelets) {
      return new Search().verify(facelets);
    }

    // ---- table persistence (DataInput/DataOutput over the same wire format as Java) ----

    static initFrom(inStream) {
      if (Search.inited && CoordCube.initLevel === 2) {
        return;
      }
      CubieCube.initMove();
      CubieCube.initSym();

      readCharArr(CubieCube.FlipS2R, inStream);
      readCharArr(CubieCube.TwistS2R, inStream);
      readCharArr(CubieCube.EPermS2R, inStream);
      readCharArr(CubieCube.FlipR2S, inStream);
      readCharArr(CubieCube.TwistR2S, inStream);
      readCharArr(CubieCube.EPermR2S, inStream);
      inStream.readFully(CubieCube.Perm2CombP);
      inStream.readFully(CubieCube.MPermInv);
      readCharArr(CubieCube.PermInvEdgeSym, inStream);

      readCharArr2(CoordCube.UDSliceMove, inStream);
      readCharArr2(CoordCube.TwistMove, inStream);
      readCharArr2(CoordCube.FlipMove, inStream);
      readCharArr2(CoordCube.UDSliceConj, inStream);
      readIntArr(CoordCube.UDSliceTwistPrun, inStream);
      readIntArr(CoordCube.UDSliceFlipPrun, inStream);
      readCharArr2(CoordCube.CPermMove, inStream);
      readCharArr2(CoordCube.EPermMove, inStream);
      readCharArr2(CoordCube.MPermMove, inStream);
      readCharArr2(CoordCube.MPermConj, inStream);
      readCharArr2(CoordCube.CCombPConj, inStream);
      readIntArr(CoordCube.MCPermPrun, inStream);
      readIntArr(CoordCube.EPermCCombPPrun, inStream);

      if (Search.USE_TWIST_FLIP_PRUN) {
        readCharArr(CubieCube.FlipS2RF, inStream);
        readIntArr(CoordCube.TwistFlipPrun, inStream);
      }
      Search.inited = true;
      CoordCube.initLevel = 2;
    }

    static saveTo(outStream) {
      Search.init();
      while (CoordCube.initLevel !== 2) {
        CoordCube.init(true);
      }
      writeCharArr(CubieCube.FlipS2R, outStream);        //       672
      writeCharArr(CubieCube.TwistS2R, outStream);       //       648
      writeCharArr(CubieCube.EPermS2R, outStream);       //     5,536
      writeCharArr(CubieCube.FlipR2S, outStream);        //     4,096
      writeCharArr(CubieCube.TwistR2S, outStream);       //     4,374
      writeCharArr(CubieCube.EPermR2S, outStream);       //    80,640
      outStream.write(CubieCube.Perm2CombP);              //     2,768
      outStream.write(CubieCube.MPermInv);
      writeCharArr(CubieCube.PermInvEdgeSym, outStream);  //     5,536

      writeCharArr2(CoordCube.UDSliceMove, outStream);    //    17,820
      writeCharArr2(CoordCube.TwistMove, outStream);      //    11,664
      writeCharArr2(CoordCube.FlipMove, outStream);       //    12,096
      writeCharArr2(CoordCube.UDSliceConj, outStream);    //     7,920
      writeIntArr(CoordCube.UDSliceTwistPrun, outStream);  //    80,192
      writeIntArr(CoordCube.UDSliceFlipPrun, outStream);  //    83,164
      writeCharArr2(CoordCube.CPermMove, outStream);      //    55,360
      writeCharArr2(CoordCube.EPermMove, outStream);      //    55,360
      writeCharArr2(CoordCube.MPermMove, outStream);      //       480
      writeCharArr2(CoordCube.MPermConj, outStream);      //       768
      writeCharArr2(CoordCube.CCombPConj, outStream);    //     4,480
      writeIntArr(CoordCube.MCPermPrun, outStream);       //    33,220
      writeIntArr(CoordCube.EPermCCombPPrun, outStream);  //   193,764

      if (Search.USE_TWIST_FLIP_PRUN) {
        writeCharArr(CubieCube.FlipS2RF, outStream);      //     5,376
        writeIntArr(CoordCube.TwistFlipPrun, outStream);  //   331,780
      }
    }
  }

  function readIntArr(arr, inStream) {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = inStream.readInt();
    }
  }

  function writeIntArr(arr, outStream) {
    for (let i = 0; i < arr.length; i++) {
      outStream.writeInt(arr[i]);
    }
  }

  function readCharArr(arr, inStream) {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = inStream.readChar();
    }
  }

  function writeCharArr(arr, outStream) {
    for (let i = 0; i < arr.length; i++) {
      outStream.writeChar(arr[i]);
    }
  }

  function readCharArr2(arr, inStream) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = 0; j < arr[i].length; j++) {
        arr[i][j] = inStream.readChar();
      }
    }
  }

  function writeCharArr2(arr, outStream) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = 0; j < arr[i].length; j++) {
        outStream.writeChar(arr[i][j]);
      }
    }
  }

  Tools.STATE_RANDOM = null;
  Tools.STATE_SOLVED = [];
  Tools.gen = new Random();

  // =========================================================================
  // Static fields of CubieCube / CoordCube (assigned here, after all classes
  // of the package are declared — mirrors Java class loading order) and the
  // `static { ... }` initializer of CubieCube.
  // =========================================================================

  // class CoordCube constants
  CoordCube.N_MOVES = 18;
  CoordCube.N_MOVES2 = 10;
  CoordCube.N_SLICE = 495;
  CoordCube.N_TWIST = 2187;
  CoordCube.N_TWIST_SYM = 324;
  CoordCube.N_FLIP = 2048;
  CoordCube.N_FLIP_SYM = 336;
  CoordCube.N_PERM = 40320;
  CoordCube.N_PERM_SYM = 2768;
  CoordCube.N_MPERM = 24;
  CoordCube.N_COMB = Search.USE_COMBP_PRUN ? 140 : 70;
  CoordCube.P2_PARITY_MOVE = Search.USE_COMBP_PRUN ? 0xA5 : 0;

  //XMove = Move Table
  //XPrun = Pruning Table
  //XConj = Conjugate Table

  // class CubieCube static fields
  CubieCube.CubeSym = new Array(16).fill(null);
  CubieCube.moveCube = new Array(18).fill(null);
  CubieCube.moveCubeSym = new Array(18).fill(0);
  CubieCube.firstMoveSym = new Array(48).fill(0);
  CubieCube.SymMult = Array.from({ length: 16 }, () => new Int32Array(16));
  CubieCube.SymMultInv = Array.from({ length: 16 }, () => new Int32Array(16));
  CubieCube.SymMove = Array.from({ length: 16 }, () => new Int32Array(18));
  CubieCube.Sym8Move = new Int32Array(8 * 18);
  CubieCube.SymMoveUD = Array.from({ length: 16 }, () => new Int32Array(18));

  // ClassIndexToRepresentantArrays
  CubieCube.FlipS2R = new Uint16Array(CoordCube.N_FLIP_SYM);
  CubieCube.TwistS2R = new Uint16Array(CoordCube.N_TWIST_SYM);
  CubieCube.EPermS2R = new Uint16Array(CoordCube.N_PERM_SYM);
  CubieCube.Perm2CombP = new Int8Array(CoordCube.N_PERM_SYM);
  CubieCube.PermInvEdgeSym = new Uint16Array(CoordCube.N_PERM_SYM);
  CubieCube.MPermInv = new Int8Array(CoordCube.N_MPERM);

  // Raw-Coordnate to Sym-Coordnate, only for speeding up initializaion.
  CubieCube.FlipR2S = new Uint16Array(CoordCube.N_FLIP);
  CubieCube.TwistR2S = new Uint16Array(CoordCube.N_TWIST);
  CubieCube.EPermR2S = new Uint16Array(CoordCube.N_PERM);
  CubieCube.FlipS2RF = new Uint16Array(CoordCube.N_FLIP_SYM * 8);

  CubieCube.SymStateTwist = null;
  CubieCube.SymStateFlip = null;
  CubieCube.SymStatePerm = null;

  CubieCube.urf1 = new CubieCube(2531, 1373, 67026819, 1367);
  CubieCube.urf2 = new CubieCube(2089, 1906, 322752913, 2040);
  CubieCube.urfMove = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    [6, 7, 8, 0, 1, 2, 3, 4, 5, 15, 16, 17, 9, 10, 11, 12, 13, 14],
    [3, 4, 5, 6, 7, 8, 0, 1, 2, 12, 13, 14, 15, 16, 17, 9, 10, 11],
    [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15],
    [8, 7, 6, 2, 1, 0, 5, 4, 3, 17, 16, 15, 11, 10, 9, 14, 13, 12],
    [5, 4, 3, 8, 7, 6, 2, 1, 0, 14, 13, 12, 17, 16, 15, 11, 10, 9]
  ];

  // class CoordCube static tables

  // phase1
  CoordCube.UDSliceMove = Array.from({ length: CoordCube.N_SLICE }, () => new Uint16Array(CoordCube.N_MOVES));
  CoordCube.TwistMove = Array.from({ length: CoordCube.N_TWIST_SYM }, () => new Uint16Array(CoordCube.N_MOVES));
  CoordCube.FlipMove = Array.from({ length: CoordCube.N_FLIP_SYM }, () => new Uint16Array(CoordCube.N_MOVES));
  CoordCube.UDSliceConj = Array.from({ length: CoordCube.N_SLICE }, () => new Uint16Array(8));
  CoordCube.UDSliceTwistPrun = new Int32Array(Math.floor(CoordCube.N_SLICE * CoordCube.N_TWIST_SYM / 8) + 1);
  CoordCube.UDSliceFlipPrun = new Int32Array(Math.floor(CoordCube.N_SLICE * CoordCube.N_FLIP_SYM / 8) + 1);
  CoordCube.TwistFlipPrun = new Int32Array(Math.floor(CoordCube.N_FLIP * CoordCube.N_TWIST_SYM / 8) + 1);

  // phase2
  CoordCube.CPermMove = Array.from({ length: CoordCube.N_PERM_SYM }, () => new Uint16Array(CoordCube.N_MOVES2));
  CoordCube.EPermMove = Array.from({ length: CoordCube.N_PERM_SYM }, () => new Uint16Array(CoordCube.N_MOVES2));
  CoordCube.MPermMove = Array.from({ length: CoordCube.N_MPERM }, () => new Uint16Array(CoordCube.N_MOVES2));
  CoordCube.MPermConj = Array.from({ length: CoordCube.N_MPERM }, () => new Uint16Array(16));
  CoordCube.CCombPMove = null;
  CoordCube.CCombPConj = Array.from({ length: CoordCube.N_COMB }, () => new Uint16Array(16));
  CoordCube.MCPermPrun = new Int32Array(Math.floor(CoordCube.N_MPERM * CoordCube.N_PERM_SYM / 8) + 1);
  CoordCube.EPermCCombPPrun = new Int32Array(Math.floor(CoordCube.N_COMB * CoordCube.N_PERM_SYM / 8) + 1);

  /**
   * 0: not initialized, 1: partially initialized, 2: finished
   */
  CoordCube.initLevel = 0;

  // static { CubieCube.initMove(); CubieCube.initSym(); }
  CubieCube.initMove();
  CubieCube.initSym();

  function setLogger(f) {
    logger = f;
  }

  function log() {
    if (logger) {
      logger.apply(null, arguments);
    }
  }

  return { Util, CubieCube, CoordCube, Search, Tools, Random, setLogger };
})();

// ===========================================================================
// package cs.threephase  (https://github.com/cs0x7f/TPR-4x4x4-Solver)
// ===========================================================================
const threephase = (function () {
  const min2 = min2phase; // the dependency `cs.min2phase` of the Java project (twophase.jar)
  let logger = null; // set via setLogger() to see the System.out prints of the init paths

  class Moves {
    toString() { return 'cs.threephase.Moves'; }
  }

  // 3x3-style facelet indices (for to333Facelet), 0..53
  Moves.U1 = 0; Moves.U2 = 1; Moves.U3 = 2; Moves.U4 = 3; Moves.U5 = 4; Moves.U6 = 5; Moves.U7 = 6; Moves.U8 = 7; Moves.U9 = 8;
  Moves.R1 = 9; Moves.R2 = 10; Moves.R3 = 11; Moves.R4 = 12; Moves.R5 = 13; Moves.R6 = 14; Moves.R7 = 15; Moves.R8 = 16; Moves.R9 = 17;
  Moves.F1 = 18; Moves.F2 = 19; Moves.F3 = 20; Moves.F4 = 21; Moves.F5 = 22; Moves.F6 = 23; Moves.F7 = 24; Moves.F8 = 25; Moves.F9 = 26;
  Moves.D1 = 27; Moves.D2 = 28; Moves.D3 = 29; Moves.D4 = 30; Moves.D5 = 31; Moves.D6 = 32; Moves.D7 = 33; Moves.D8 = 34; Moves.D9 = 35;
  Moves.L1 = 36; Moves.L2 = 37; Moves.L3 = 38; Moves.L4 = 39; Moves.L5 = 40; Moves.L6 = 41; Moves.L7 = 42; Moves.L8 = 43; Moves.L9 = 44;
  Moves.B1 = 45; Moves.B2 = 46; Moves.B3 = 47; Moves.B4 = 48; Moves.B5 = 49; Moves.B6 = 50; Moves.B7 = 51; Moves.B8 = 52; Moves.B9 = 53;

  // 4x4 facelet indices, 0x00..0x5f (u0..uf, r0..rf, f0..ff, d0..df, l0..lf, b0..bf)
  const FACELET_4X4 = (function () {
    const names = {};
    const faces = ['u', 'r', 'f', 'd', 'l', 'b'];
    const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e', 'f'];
    for (let f = 0; f < 6; f++) {
      for (let i = 0; i < 16; i++) {
        names[faces[f] + digits[i]] = f * 16 + i;
      }
    }
    return names;
  })();
  for (const k in FACELET_4X4) {
    Moves[k] = FACELET_4X4[k];
  }

  // Colors
  Moves.U = 0; Moves.R = 1; Moves.F = 2; Moves.D = 3; Moves.L = 4; Moves.B = 5;

  // Moves 0..35 (Ux1..bx3)
  Moves.Ux1 = 0; Moves.Ux2 = 1; Moves.Ux3 = 2;
  Moves.Rx1 = 3; Moves.Rx2 = 4; Moves.Rx3 = 5;
  Moves.Fx1 = 6; Moves.Fx2 = 7; Moves.Fx3 = 8;
  Moves.Dx1 = 9; Moves.Dx2 = 10; Moves.Dx3 = 11;
  Moves.Lx1 = 12; Moves.Lx2 = 13; Moves.Lx3 = 14;
  Moves.Bx1 = 15; Moves.Bx2 = 16; Moves.Bx3 = 17;
  Moves.ux1 = 18; Moves.ux2 = 19; Moves.ux3 = 20;
  Moves.rx1 = 21; Moves.rx2 = 22; Moves.rx3 = 23;
  Moves.fx1 = 24; Moves.fx2 = 25; Moves.fx3 = 26;
  Moves.dx1 = 27; Moves.dx2 = 28; Moves.dx3 = 29;
  Moves.lx1 = 30; Moves.lx2 = 31; Moves.lx3 = 32;
  Moves.bx1 = 33; Moves.bx2 = 34; Moves.bx3 = 35;
  Moves.eom = 36; // End Of Moves

  Moves.move2str = ['U  ', 'U2 ', "U' ", 'R  ', 'R2 ', "R' ", 'F  ', 'F2 ', "F' ",
    'D  ', 'D2 ', "D' ", 'L  ', 'L2 ', "L' ", 'B  ', 'B2 ', "B' ",
    'Uw ', 'Uw2', "Uw'", 'Rw ', 'Rw2', "Rw'", 'Fw ', 'Fw2', "Fw'",
    'Dw ', 'Dw2', "Dw'", 'Lw ', 'Lw2', "Lw'", 'Bw ', 'Bw2', "Bw'"];

  Moves.moveIstr = ["U' ", 'U2 ', 'U  ', "R' ", 'R2 ', 'R  ', "F' ", 'F2 ', 'F  ',
    "D' ", 'D2 ', 'D  ', "L' ", 'L2 ', 'L  ', "B' ", 'B2 ', 'B  ',
    "Uw'", 'Uw2', 'Uw ', "Rw'", 'Rw2', 'Rw ', "Fw'", 'Fw2', 'Fw ',
    "Dw'", 'Dw2', 'Dw ', "Lw'", 'Lw2', 'Lw ', "Bw'", 'Bw2', 'Bw '];

  Moves.move2std = [Moves.Ux1, Moves.Ux2, Moves.Ux3, Moves.Rx1, Moves.Rx2, Moves.Rx3, Moves.Fx1, Moves.Fx2, Moves.Fx3,
    Moves.Dx1, Moves.Dx2, Moves.Dx3, Moves.Lx1, Moves.Lx2, Moves.Lx3, Moves.Bx1, Moves.Bx2, Moves.Bx3,
    Moves.ux2, Moves.rx1, Moves.rx2, Moves.rx3, Moves.fx2, Moves.dx2, Moves.lx1, Moves.lx2, Moves.lx3, Moves.bx2, Moves.eom];

  Moves.move3std = [Moves.Ux1, Moves.Ux2, Moves.Ux3, Moves.Rx2, Moves.Fx1, Moves.Fx2, Moves.Fx3, Moves.Dx1, Moves.Dx2, Moves.Dx3, Moves.Lx2, Moves.Bx1, Moves.Bx2, Moves.Bx3,
    Moves.ux2, Moves.rx2, Moves.fx2, Moves.dx2, Moves.lx2, Moves.bx2, Moves.eom];

  Moves.std2move = new Array(37).fill(0);
  Moves.std3move = new Array(37).fill(0);

  Moves.ckmv = Array.from({ length: 37 }, () => new Array(36).fill(false));
  Moves.ckmv2 = Array.from({ length: 29 }, () => new Array(28).fill(false));
  Moves.ckmv3 = Array.from({ length: 21 }, () => new Array(20).fill(false));

  Moves.skipAxis = new Array(36).fill(0);
  Moves.skipAxis2 = new Array(28).fill(0);
  Moves.skipAxis3 = new Array(20).fill(0);

  // static { ... } of Moves
  for (let i = 0; i < 29; i++) {
    Moves.std2move[Moves.move2std[i]] = i;
  }
  for (let i = 0; i < 21; i++) {
    Moves.std3move[Moves.move3std[i]] = i;
  }
  for (let i = 0; i < 36; i++) {
    for (let j = 0; j < 36; j++) {
      Moves.ckmv[i][j] = (Math.floor(i / 3) === Math.floor(j / 3)) || ((Math.floor(i / 3) % 3 === Math.floor(j / 3) % 3) && (i > j));
    }
    Moves.ckmv[36][i] = false;
  }
  for (let i = 0; i < 29; i++) {
    for (let j = 0; j < 28; j++) {
      Moves.ckmv2[i][j] = Moves.ckmv[Moves.move2std[i]][Moves.move2std[j]];
    }
  }
  for (let i = 0; i < 21; i++) {
    for (let j = 0; j < 20; j++) {
      Moves.ckmv3[i][j] = Moves.ckmv[Moves.move3std[i]][Moves.move3std[j]];
    }
  }
  for (let i = 0; i < 36; i++) {
    Moves.skipAxis[i] = 36;
    for (let j = i; j < 36; j++) {
      if (!Moves.ckmv[i][j]) {
        Moves.skipAxis[i] = j - 1;
        break;
      }
    }
  }
  for (let i = 0; i < 28; i++) {
    Moves.skipAxis2[i] = 28;
    for (let j = i; j < 28; j++) {
      if (!Moves.ckmv2[i][j]) {
        Moves.skipAxis2[i] = j - 1;
        break;
      }
    }
  }
  for (let i = 0; i < 20; i++) {
    Moves.skipAxis3[i] = 20;
    for (let j = i; j < 20; j++) {
      if (!Moves.ckmv3[i][j]) {
        Moves.skipAxis3[i] = j - 1;
        break;
      }
    }
  }

  // =========================================================================
  class Util {
  }

  Util.Cnk = (function () {
    const Cnk = [];
    for (let i = 0; i < 25; i++) {
      const row = new Array(25).fill(0);
      row[i] = 1;
      row[0] = 1;
      Cnk.push(row);
    }
    for (let i = 1; i < 25; i++) {
      for (let j = 1; j <= i; j++) {
        Cnk[i][j] = Cnk[i - 1][j] + Cnk[i - 1][j - 1];
      }
    }
    return Cnk;
  })();

  Util.fact = (function () {
    const fact = new Array(13).fill(1);
    for (let i = 0; i < 12; i++) {
      fact[i + 1] = fact[i] * (i + 1);
    }
    return fact;
  })();

  Util.tomove = function (s) {
    const arr = new Array(s.length).fill(0);
    let j = 0;
    let axis = -1;
    for (let i = 0, length = s.length; i < length; i++) {
      switch (s.charAt(i)) {
        case 'U': axis = 0; break;
        case 'R': axis = 3; break;
        case 'F': axis = 6; break;
        case 'D': axis = 9; break;
        case 'L': axis = 12; break;
        case 'B': axis = 15; break;
        case 'u': axis = 18; break;
        case 'r': axis = 21; break;
        case 'f': axis = 24; break;
        case 'd': axis = 27; break;
        case 'l': axis = 30; break;
        case 'b': axis = 33; break;
        case ' ':
          if (axis !== -1) {
            arr[j++] = axis;
          }
          axis = -1;
          break;
        case '2': axis++; break;
        case "'": axis += 2; break;
        case 'w': axis += 18; break;
        default: continue;
      }
    }
    if (axis !== -1) {
      arr[j++] = axis;
    }
    const ret = new Array(j).fill(0);
    while (--j >= 0) {
      ret[j] = arr[j];
    }
    return ret;
  };

  Util.tostr = function (moves) {
    let s = '';
    for (const m of moves) {
      s += Moves.move2str[m] + ' ';
    }
    return s;
  };

  Util.swap = function (arr, a, b, c, d, key) {
    let temp;
    switch (key) {
      case 0:
        temp = arr[d];
        arr[d] = arr[c];
        arr[c] = arr[b];
        arr[b] = arr[a];
        arr[a] = temp;
        return;
      case 1:
        temp = arr[a];
        arr[a] = arr[c];
        arr[c] = temp;
        temp = arr[b];
        arr[b] = arr[d];
        arr[d] = temp;
        return;
      case 2:
        temp = arr[a];
        arr[a] = arr[b];
        arr[b] = arr[c];
        arr[c] = arr[d];
        arr[d] = temp;
        return;
    }
  };

  Util.set8Perm = function (arr, idx) {
    let val = 0x76543210 | 0;
    for (let i = 0; i < 7; i++) {
      const p = Util.fact[7 - i];
      let v = Math.floor(idx / p);
      idx -= v * p;
      v <<= 2;
      arr[i] = (val >>> v) & 0xf;
      const m = ((1 << v) - 1) | 0;
      val = ((val & m) + ((val >>> 4) & ~m)) | 0;
    }
    arr[7] = val;
  };

  Util.parity = function (arr) {
    let parity = 0;
    for (let i = 0, len = arr.length; i < len; i++) {
      for (let j = i; j < len; j++) {
        if (arr[i] > arr[j]) {
          parity ^= 1;
        }
      }
    }
    return parity;
  };

  // =========================================================================
  class CenterCube {
    constructor(c) {
      this.ct = new Array(24).fill(0);
      for (let i = 0; i < 24; i++) {
        this.ct[i] = Math.floor(FullCube.centerFacelet[i] / 16);
      }
      if (c === undefined) {
        // default: solved centers
      } else if (c instanceof CenterCube) {
        this.copy(c);
      } else if (c && typeof c.nextInt === 'function') { // java.util.Random
        const r = c;
        for (let i = 0; i < 23; i++) {
          const t = i + r.nextInt(24 - i);
          if (this.ct[t] !== this.ct[i]) {
            const m = this.ct[i];
            this.ct[i] = this.ct[t];
            this.ct[t] = m;
          }
        }
      } else if (Array.isArray(c)) { // int[] moveseq
        for (let m = 0; m < c.length; m++) {
          this.move(c[m]);
        }
      }
    }

    copy(c) {
      for (let i = 0; i < 24; i++) {
        this.ct[i] = c.ct[i];
      }
    }

    fill333Facelet(facelet) {
      const firstIdx = 4, inc = 9;
      for (let i = 0; i < 6; i++) {
        const idx = CenterCube.center333Map[i] << 2;
        if (this.ct[idx] !== this.ct[idx + 1] || this.ct[idx + 1] !== this.ct[idx + 2] || this.ct[idx + 2] !== this.ct[idx + 3]) {
          throw new Error('Unsolved Center');
        }
        facelet[firstIdx + i * inc] = 'URFDLB'.charAt(this.ct[idx]);
      }
    }

    move(m) {
      const key = m % 3;
      m = Math.floor(m / 3);
      switch (m) {
        case 0: //U
          Util.swap(this.ct, 0, 1, 2, 3, key);
          break;
        case 1: //R
          Util.swap(this.ct, 16, 17, 18, 19, key);
          break;
        case 2: //F
          Util.swap(this.ct, 8, 9, 10, 11, key);
          break;
        case 3: //D
          Util.swap(this.ct, 4, 5, 6, 7, key);
          break;
        case 4: //L
          Util.swap(this.ct, 20, 21, 22, 23, key);
          break;
        case 5: //B
          Util.swap(this.ct, 12, 13, 14, 15, key);
          break;
        case 6: //u
          Util.swap(this.ct, 0, 1, 2, 3, key);
          Util.swap(this.ct, 8, 20, 12, 16, key);
          Util.swap(this.ct, 9, 21, 13, 17, key);
          break;
        case 7: //r
          Util.swap(this.ct, 16, 17, 18, 19, key);
          Util.swap(this.ct, 1, 15, 5, 9, key);
          Util.swap(this.ct, 2, 12, 6, 10, key);
          break;
        case 8: //f
          Util.swap(this.ct, 8, 9, 10, 11, key);
          Util.swap(this.ct, 2, 19, 4, 21, key);
          Util.swap(this.ct, 3, 16, 5, 22, key);
          break;
        case 9: //d
          Util.swap(this.ct, 4, 5, 6, 7, key);
          Util.swap(this.ct, 10, 18, 14, 22, key);
          Util.swap(this.ct, 11, 19, 15, 23, key);
          break;
        case 10: //l
          Util.swap(this.ct, 20, 21, 22, 23, key);
          Util.swap(this.ct, 0, 8, 4, 14, key);
          Util.swap(this.ct, 3, 11, 7, 13, key);
          break;
        case 11: //b
          Util.swap(this.ct, 12, 13, 14, 15, key);
          Util.swap(this.ct, 1, 20, 7, 18, key);
          Util.swap(this.ct, 0, 23, 6, 17, key);
          break;
      }
    }
  }

  CenterCube.center333Map = [0, 4, 2, 1, 5, 3];

  // =========================================================================
  class CornerCube {
    constructor(cperm, twist) {
      this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
      this.co = [0, 0, 0, 0, 0, 0, 0, 0];
      this.temps = null;
      if (typeof cperm === 'number') {
        this.setCPerm(cperm);
        this.setTwist(twist);
      } else if (cperm instanceof CornerCube) {
        this.copy(cperm);
      } else if (cperm && typeof cperm.nextInt === 'function') {
        const r = cperm;
        this.setCPerm(r.nextInt(40320));
        this.setTwist(r.nextInt(2187));
      }
    }

    copy(c) {
      for (let i = 0; i < 8; i++) {
        this.cp[i] = c.cp[i];
        this.co[i] = c.co[i];
      }
    }

    getParity() {
      return Util.parity(this.cp);
    }

    fill333Facelet(facelet) {
      for (let corn = 0; corn < 8; corn++) {
        const j = this.cp[corn];
        const ori = this.co[corn];
        for (let n = 0; n < 3; n++) {
          facelet[CornerCube.cornerFacelet[corn][(n + ori) % 3]] = 'URFDLB'.charAt(Math.floor(CornerCube.cornerFacelet[j][n] / 9));
        }
      }
    }

    /** prod = a * b, Corner Only. */
    static CornMult(a, b, prod) {
      for (let corn = 0; corn < 8; corn++) {
        prod.cp[corn] = a.cp[b.cp[corn]];
        const oriA = a.co[b.cp[corn]];
        const oriB = b.co[corn];
        let ori = oriA;
        ori += (oriA < 3) ? oriB : 6 - oriB;
        ori %= 3;
        if ((oriA >= 3) !== (oriB >= 3)) {
          ori += 3;
        }
        prod.co[corn] = ori;
      }
    }

    setTwist(idx) {
      let twst = 0;
      for (let i = 6; i >= 0; i--) {
        const v = idx % 3;
        this.co[i] = v;
        twst += v;
        idx = Math.floor(idx / 3);
      }
      this.co[7] = ((15 - twst) % 3);
    }

    setCPerm(idx) {
      Util.set8Perm(this.cp, idx);
    }

    move(idx) {
      if (this.temps === null) {
        this.temps = new CornerCube();
      }
      CornerCube.CornMult(this, CornerCube.moveCube[idx], this.temps);
      this.copy(this.temps);
    }

    static initMove() {
      CornerCube.moveCube[0] = new CornerCube(15120, 0);
      CornerCube.moveCube[3] = new CornerCube(21021, 1494);
      CornerCube.moveCube[6] = new CornerCube(8064, 1236);
      CornerCube.moveCube[9] = new CornerCube(9, 0);
      CornerCube.moveCube[12] = new CornerCube(1230, 412);
      CornerCube.moveCube[15] = new CornerCube(224, 137);
      for (let a = 0; a < 18; a += 3) {
        for (let p = 0; p < 2; p++) {
          CornerCube.moveCube[a + p + 1] = new CornerCube();
          CornerCube.CornMult(CornerCube.moveCube[a + p], CornerCube.moveCube[a], CornerCube.moveCube[a + p + 1]);
        }
      }
    }
  }

  CornerCube.moveCube = new Array(18).fill(null);
  CornerCube.cpmv = [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1,
    1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1];
  CornerCube.cornerFacelet = [
    [Moves.U9, Moves.R1, Moves.F3], [Moves.U7, Moves.F1, Moves.L3], [Moves.U1, Moves.L1, Moves.B3], [Moves.U3, Moves.B1, Moves.R3],
    [Moves.D3, Moves.F9, Moves.R7], [Moves.D1, Moves.L9, Moves.F7], [Moves.D7, Moves.B9, Moves.L7], [Moves.D9, Moves.R9, Moves.B7]
  ];
  // static { initMove(); }
  CornerCube.initMove();

  // =========================================================================
  class EdgeCube {
    constructor(c) {
      this.ep = new Array(24).fill(0);
      if (c === undefined) {
        for (let i = 0; i < 24; i++) {
          this.ep[i] = i;
        }
      } else if (c instanceof EdgeCube) {
        this.copy(c);
      } else if (c && typeof c.nextInt === 'function') {
        const r = c;
        for (let i = 0; i < 24; i++) {
          this.ep[i] = i;
        }
        for (let i = 0; i < 23; i++) {
          const t = i + r.nextInt(24 - i);
          if (t !== i) {
            const m = this.ep[i];
            this.ep[i] = this.ep[t];
            this.ep[t] = m;
          }
        }
      } else if (Array.isArray(c)) { // int[] moveseq
        for (let i = 0; i < 24; i++) {
          this.ep[i] = i;
        }
        for (let m = 0; m < c.length; m++) {
          this.move(c[m]);
        }
      }
    }

    getParity() {
      return Util.parity(this.ep);
    }

    copy(c) {
      for (let i = 0; i < 24; i++) {
        this.ep[i] = c.ep[i];
      }
    }

    fill333Facelet(facelet) {
      for (let i = 0; i < 24; i++) {
        facelet[EdgeCube.EdgeMap[i]] = 'URFDLB'.charAt(EdgeCube.EdgeColor[this.ep[i] % 12][Math.floor(this.ep[i] / 12)]);
      }
    }

    checkEdge() {
      let ck = 0;
      let parity = false;
      for (let i = 0; i < 12; i++) {
        ck |= 1 << this.ep[i];
        parity = parity !== this.ep[i] >= 12;
      }
      ck &= ck >> 12;
      return ck === 0 && !parity;
    }

    move(m) {
      const key = m % 3;
      m = Math.floor(m / 3);
      switch (m) {
        case 0: //U
          Util.swap(this.ep, 0, 1, 2, 3, key);
          Util.swap(this.ep, 12, 13, 14, 15, key);
          break;
        case 1: //R
          Util.swap(this.ep, 11, 15, 10, 19, key);
          Util.swap(this.ep, 23, 3, 22, 7, key);
          break;
        case 2: //F
          Util.swap(this.ep, 0, 11, 6, 8, key);
          Util.swap(this.ep, 12, 23, 18, 20, key);
          break;
        case 3: //D
          Util.swap(this.ep, 4, 5, 6, 7, key);
          Util.swap(this.ep, 16, 17, 18, 19, key);
          break;
        case 4: //L
          Util.swap(this.ep, 1, 20, 5, 21, key);
          Util.swap(this.ep, 13, 8, 17, 9, key);
          break;
        case 5: //B
          Util.swap(this.ep, 2, 9, 4, 10, key);
          Util.swap(this.ep, 14, 21, 16, 22, key);
          break;
        case 6: //u
          Util.swap(this.ep, 0, 1, 2, 3, key);
          Util.swap(this.ep, 12, 13, 14, 15, key);
          Util.swap(this.ep, 9, 22, 11, 20, key);
          break;
        case 7: //r
          Util.swap(this.ep, 11, 15, 10, 19, key);
          Util.swap(this.ep, 23, 3, 22, 7, key);
          Util.swap(this.ep, 2, 16, 6, 12, key);
          break;
        case 8: //f
          Util.swap(this.ep, 0, 11, 6, 8, key);
          Util.swap(this.ep, 12, 23, 18, 20, key);
          Util.swap(this.ep, 3, 19, 5, 13, key);
          break;
        case 9: //d
          Util.swap(this.ep, 4, 5, 6, 7, key);
          Util.swap(this.ep, 16, 17, 18, 19, key);
          Util.swap(this.ep, 8, 23, 10, 21, key);
          break;
        case 10: //l
          Util.swap(this.ep, 1, 20, 5, 21, key);
          Util.swap(this.ep, 13, 8, 17, 9, key);
          Util.swap(this.ep, 14, 0, 18, 4, key);
          break;
        case 11: //b
          Util.swap(this.ep, 2, 9, 4, 10, key);
          Util.swap(this.ep, 14, 21, 16, 22, key);
          Util.swap(this.ep, 7, 15, 1, 17, key);
          break;
      }
    }
  }

  EdgeCube.epmv = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1];

  EdgeCube.EdgeColor = [[Moves.F, Moves.U], [Moves.L, Moves.U], [Moves.B, Moves.U], [Moves.R, Moves.U], [Moves.B, Moves.D], [Moves.L, Moves.D], [Moves.F, Moves.D], [Moves.R, Moves.D], [Moves.F, Moves.L], [Moves.B, Moves.L], [Moves.B, Moves.R], [Moves.F, Moves.R]];

  EdgeCube.EdgeMap = [Moves.F2, Moves.L2, Moves.B2, Moves.R2, Moves.B8, Moves.L8, Moves.F8, Moves.R8, Moves.F4, Moves.B6, Moves.B4, Moves.F6, Moves.U8, Moves.U4, Moves.U2, Moves.U6, Moves.D8, Moves.D4, Moves.D2, Moves.D6, Moves.L6, Moves.L4, Moves.R6, Moves.R4];

  // =========================================================================
  class Center1 {
    static initSym2Raw() {
      const c = new Center1();
      const occ = new Int32Array(Math.floor(735471 / 32) + 1);
      let count = 0;
      for (let i = 0; i < 735471; i++) {
        if ((occ[i >>> 5] & (1 << (i & 0x1f))) === 0) {
          c.set(i);
          for (let j = 0; j < 48; j++) {
            const idx = c.get();
            occ[idx >>> 5] |= (1 << (idx & 0x1f));
            if (Center1.raw2sym !== null) {
              Center1.raw2sym[idx] = (count << 6) | Center1.syminv[j];
            }
            c.rot(0);
            if (j % 2 === 1) c.rot(1);
            if (j % 8 === 7) c.rot(2);
            if (j % 16 === 15) c.rot(3);
          }
          Center1.sym2raw[count++] = i;
        }
      }
      if (count !== 15582) {
        throw new Error('Center1.initSym2Raw: count=' + count);
      }
    }

    static createPrun() {
      Center1.csprun.fill(-1);
      Center1.csprun[0] = 0;
      let depth = 0;
      let done = 1;

      while (done !== 15582) {
        const inv = depth > 4;
        const select = inv ? -1 : depth;
        const check = inv ? depth : -1;
        depth++;
        for (let i = 0; i < 15582; i++) {
          if (Center1.csprun[i] !== select) {
            continue;
          }
          for (let m = 0; m < 27; m++) {
            const idx = Center1.ctsmv[i][m] >>> 6;
            if (Center1.csprun[idx] !== check) {
              continue;
            }
            ++done;
            if (inv) {
              Center1.csprun[i] = depth;
              break;
            } else {
              Center1.csprun[idx] = depth;
            }
          }
        }
      }
    }

    static createMoveTable() {
      const c = new Center1();
      const d = new Center1();
      for (let i = 0; i < 15582; i++) {
        d.set(Center1.sym2raw[i]);
        for (let m = 0; m < 36; m++) {
          c.set(d);
          c.move(m);
          Center1.ctsmv[i][m] = c.getsym();
        }
      }
    }

    constructor(ct, urf) {
      this.ct = new Array(24).fill(0);
      if (ct === undefined) {
        for (let i = 0; i < 8; i++) {
          this.ct[i] = 1;
        }
        for (let i = 8; i < 24; i++) {
          this.ct[i] = 0;
        }
      } else if (ct instanceof CenterCube) {
        // Java: Center1(CenterCube c, int urf)
        for (let i = 0; i < 24; i++) {
          this.ct[i] = (ct.ct[i] % 3 === urf) ? 1 : 0;
        }
      } else if (ct instanceof Center1) {
        this.set(ct);
      } else if (Array.isArray(ct)) {
        for (let i = 0; i < 24; i++) {
          this.ct[i] = ct[i];
        }
      }
    }

    move(m) {
      const key = m % 3;
      m = Math.floor(m / 3);
      const ct = this.ct;
      switch (m) {
        case 0: //U
          Util.swap(ct, 0, 1, 2, 3, key);
          break;
        case 1: //R
          Util.swap(ct, 16, 17, 18, 19, key);
          break;
        case 2: //F
          Util.swap(ct, 8, 9, 10, 11, key);
          break;
        case 3: //D
          Util.swap(ct, 4, 5, 6, 7, key);
          break;
        case 4: //L
          Util.swap(ct, 20, 21, 22, 23, key);
          break;
        case 5: //B
          Util.swap(ct, 12, 13, 14, 15, key);
          break;
        case 6: //u
          Util.swap(ct, 0, 1, 2, 3, key);
          Util.swap(ct, 8, 20, 12, 16, key);
          Util.swap(ct, 9, 21, 13, 17, key);
          break;
        case 7: //r
          Util.swap(ct, 16, 17, 18, 19, key);
          Util.swap(ct, 1, 15, 5, 9, key);
          Util.swap(ct, 2, 12, 6, 10, key);
          break;
        case 8: //f
          Util.swap(ct, 8, 9, 10, 11, key);
          Util.swap(ct, 2, 19, 4, 21, key);
          Util.swap(ct, 3, 16, 5, 22, key);
          break;
        case 9: //d
          Util.swap(ct, 4, 5, 6, 7, key);
          Util.swap(ct, 10, 18, 14, 22, key);
          Util.swap(ct, 11, 19, 15, 23, key);
          break;
        case 10: //l
          Util.swap(ct, 20, 21, 22, 23, key);
          Util.swap(ct, 0, 8, 4, 14, key);
          Util.swap(ct, 3, 11, 7, 13, key);
          break;
        case 11: //b
          Util.swap(ct, 12, 13, 14, 15, key);
          Util.swap(ct, 1, 20, 7, 18, key);
          Util.swap(ct, 0, 23, 6, 17, key);
          break;
      }
    }

    set(idx) {
      if (idx instanceof Center1) {
        // Java: set(Center1 c)
        for (let i = 0; i < 24; i++) {
          this.ct[i] = idx.ct[i];
        }
        return;
      }
      let r = 8;
      for (let i = 23; i >= 0; i--) {
        this.ct[i] = 0;
        if (idx >= Util.Cnk[i][r]) {
          idx -= Util.Cnk[i][r--];
          this.ct[i] = 1;
        }
      }
    }

    get() {
      let idx = 0;
      let r = 8;
      for (let i = 23; i >= 0; i--) {
        if (this.ct[i] === 1) {
          idx += Util.Cnk[i][r--];
        }
      }
      return idx;
    }

    getsym() {
      if (Center1.raw2sym !== null) {
        return Center1.raw2sym[this.get()];
      }
      for (let j = 0; j < 48; j++) {
        const cord = Center1.raw2symIdx(this.get());
        if (cord !== -1) {
          return cord * 64 + j;
        }
        this.rot(0);
        if (j % 2 === 1) this.rot(1);
        if (j % 8 === 7) this.rot(2);
        if (j % 16 === 15) this.rot(3);
      }
      return -1;
    }

    /** Java name clash: static method raw2sym(int) vs static field raw2sym[] — renamed raw2symIdx. */
    static raw2symIdx(n) {
      // binary search in the sorted sym2raw table
      let lo = 0, hi = 15582 - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const v = Center1.sym2raw[mid];
        if (v === n) {
          return mid;
        } else if (v < n) {
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return -1;
    }

    rot(r) {
      switch (r) {
        case 0:
          this.move(Moves.ux2);
          this.move(Moves.dx2);
          break;
        case 1:
          this.move(Moves.rx1);
          this.move(Moves.lx3);
          break;
        case 2:
          Util.swap(this.ct, 0, 3, 1, 2, 1);
          Util.swap(this.ct, 8, 11, 9, 10, 1);
          Util.swap(this.ct, 4, 7, 5, 6, 1);
          Util.swap(this.ct, 12, 15, 13, 14, 1);
          Util.swap(this.ct, 16, 19, 21, 22, 1);
          Util.swap(this.ct, 17, 18, 20, 23, 1);
          break;
        case 3:
          this.move(Moves.ux1);
          this.move(Moves.dx3);
          this.move(Moves.fx1);
          this.move(Moves.bx3);
          break;
      }
    }

    rotate(r) {
      for (let j = 0; j < r; j++) {
        this.rot(0);
        if (j % 2 === 1) this.rot(1);
        if (j % 8 === 7) this.rot(2);
        if (j % 16 === 15) this.rot(3);
      }
    }

    static getSolvedSym(cube) {
      const c = new Center1(cube.ct);
      for (let j = 0; j < 48; j++) {
        let check = true;
        for (let i = 0; i < 24; i++) {
          if (c.ct[i] !== Math.floor(FullCube.centerFacelet[i] / 16)) {
            check = false;
            break;
          }
        }
        if (check) {
          return j;
        }
        c.rot(0);
        if (j % 2 === 1) c.rot(1);
        if (j % 8 === 7) c.rot(2);
        if (j % 16 === 15) c.rot(3);
      }
      return -1;
    }

    equals(c) {
      if (c instanceof Center1) {
        for (let i = 0; i < 24; i++) {
          if (this.ct[i] !== c.ct[i]) {
            return false;
          }
        }
        return true;
      }
      return false;
    }

    static initSym() {
      const c = new Center1();
      for (let i = 0; i < 24; i++) {
        c.ct[i] = i;
      }
      const d = new Center1(c.ct);
      const e = new Center1(c.ct);
      const f = new Center1(c.ct);

      for (let i = 0; i < 48; i++) {
        for (let j = 0; j < 48; j++) {
          for (let k = 0; k < 48; k++) {
            if (c.equals(d)) {
              Center1.symmult[i][j] = k;
              if (k === 0) {
                Center1.syminv[i] = j;
              }
            }
            d.rot(0);
            if (k % 2 === 1) d.rot(1);
            if (k % 8 === 7) d.rot(2);
            if (k % 16 === 15) d.rot(3);
          }
          c.rot(0);
          if (j % 2 === 1) c.rot(1);
          if (j % 8 === 7) c.rot(2);
          if (j % 16 === 15) c.rot(3);
        }
        c.rot(0);
        if (i % 2 === 1) c.rot(1);
        if (i % 8 === 7) c.rot(2);
        if (i % 16 === 15) c.rot(3);
      }

      for (let i = 0; i < 48; i++) {
        c.set(e);
        c.rotate(Center1.syminv[i]);
        for (let j = 0; j < 36; j++) {
          d.set(c);
          d.move(j);
          d.rotate(i);
          for (let k = 0; k < 36; k++) {
            f.set(e);
            f.move(k);
            if (f.equals(d)) {
              Center1.symmove[i][j] = k;
              break;
            }
          }
        }
      }

      c.set(0);
      for (let i = 0; i < 48; i++) {
        Center1.finish[Center1.syminv[i]] = c.get();
        c.rot(0);
        if (i % 2 === 1) c.rot(1);
        if (i % 8 === 7) c.rot(2);
        if (i % 16 === 15) c.rot(3);
      }
    }
  }

  /*
  0       I
  1       y2
  2       x
  ...
  */
  Center1.rot2str = ['', 'y2', 'x', 'x y2', 'x2', 'z2', "x'", "x' y2", '', '', '', '', '', '', '', '',
    'y z', "y' z'", 'y2 z', "z'", "y' z", "y z'", 'z', 'z y2', '', '', '', '', '', '', '', '',
    "y' x'", 'y x', "y'", 'y', "y' x", "y x'", 'y z2', "y' z2", '', '', '', '', '', '', '', ''];

  Center1.ctsmv = Array.from({ length: 15582 }, () => new Int32Array(36));
  Center1.sym2raw = new Int32Array(15582);
  Center1.csprun = new Int8Array(15582);

  Center1.symmult = Array.from({ length: 48 }, () => new Int32Array(48));
  Center1.symmove = Array.from({ length: 48 }, () => new Int32Array(36));
  Center1.syminv = new Int32Array(48);
  Center1.finish = new Int32Array(48);

  Center1.raw2sym = null; // int[735471], only used during the cold init

  // =========================================================================
  class Center2 {
    constructor() {
      this.rl = new Array(8).fill(0);
      this.ct = new Array(16).fill(0);
      this.parity = 0;
    }

    static init() {
      const c = new Center2();

      for (let i = 0; i < 35 * 2; i++) {
        for (let m = 0; m < 28; m++) {
          c.setrl(i);
          c.move(Moves.move2std[m]);
          Center2.rlmv[i][m] = c.getrl();
        }
      }

      for (let i = 0; i < 70; i++) {
        c.setrl(i);
        for (let j = 0; j < 16; j++) {
          Center2.rlrot[i][j] = c.getrl();
          c.rot(0);
          if (j % 2 === 1) c.rot(1);
          if (j % 8 === 7) c.rot(2);
        }
      }

      for (let i = 0; i < 6435; i++) {
        c.setct(i);
        for (let j = 0; j < 16; j++) {
          Center2.ctrot[i][j] = c.getct();
          c.rot(0);
          if (j % 2 === 1) c.rot(1);
          if (j % 8 === 7) c.rot(2);
        }
      }

      for (let i = 0; i < 6435; i++) {
        for (let m = 0; m < 28; m++) {
          c.setct(i);
          c.move(Moves.move2std[m]);
          Center2.ctmv[i][m] = c.getct();
        }
      }
      Center2.ctprun.fill(-1);

      Center2.ctprun[0] = Center2.ctprun[18] = Center2.ctprun[28] = Center2.ctprun[46] = Center2.ctprun[54] = Center2.ctprun[56] = 0;
      let depth = 0;
      let done = 6;
      while (done !== 6435 * 35 * 2) {
        for (let i = 0; i < 6435 * 35 * 2; i++) {
          if (Center2.ctprun[i] !== depth) {
            continue;
          }
          const ct = Math.floor(i / 70);
          const rl = i % 70;
          for (let m = 0; m < 23; m++) {
            const ctx = Center2.ctmv[ct][m];
            const rlx = Center2.rlmv[rl][m];
            const idx = ctx * 70 + rlx;
            if (Center2.ctprun[idx] === -1) {
              Center2.ctprun[idx] = depth + 1;
              done++;
            }
          }
        }
        depth++;
      }
    }

    set(c, edgeParity) {
      for (let i = 0; i < 16; i++) {
        this.ct[i] = c.ct[i] % 3;
      }
      for (let i = 0; i < 8; i++) {
        this.rl[i] = c.ct[i + 16];
      }
      this.parity = edgeParity;
    }

    getrl() {
      let idx = 0;
      let r = 4;
      for (let i = 6; i >= 0; i--) {
        if (this.rl[i] !== this.rl[7]) {
          idx += Util.Cnk[i][r--];
        }
      }
      return idx * 2 + this.parity;
    }

    setrl(idx) {
      this.parity = idx & 1;
      idx = Math.floor(idx / 2);
      let r = 4;
      this.rl[7] = 0;
      for (let i = 6; i >= 0; i--) {
        if (idx >= Util.Cnk[i][r]) {
          idx -= Util.Cnk[i][r--];
          this.rl[i] = 1;
        } else {
          this.rl[i] = 0;
        }
      }
    }

    getct() {
      let idx = 0;
      let r = 8;
      for (let i = 14; i >= 0; i--) {
        if (this.ct[i] !== this.ct[15]) {
          idx += Util.Cnk[i][r--];
        }
      }
      return idx;
    }

    setct(idx) {
      let r = 8;
      this.ct[15] = 0;
      for (let i = 14; i >= 0; i--) {
        if (idx >= Util.Cnk[i][r]) {
          idx -= Util.Cnk[i][r--];
          this.ct[i] = 1;
        } else {
          this.ct[i] = 0;
        }
      }
    }

    rot(r) {
      switch (r) {
        case 0:
          this.move(Moves.ux2);
          this.move(Moves.dx2);
          break;
        case 1:
          this.move(Moves.rx1);
          this.move(Moves.lx3);
          break;
        case 2:
          Util.swap(this.ct, 0, 3, 1, 2, 1);
          Util.swap(this.ct, 8, 11, 9, 10, 1);
          Util.swap(this.ct, 4, 7, 5, 6, 1);
          Util.swap(this.ct, 12, 15, 13, 14, 1);
          Util.swap(this.rl, 0, 3, 5, 6, 1);
          Util.swap(this.rl, 1, 2, 4, 7, 1);
          break;
      }
    }

    move(m) {
      this.parity ^= Center2.pmv[m];
      const key = m % 3;
      m = Math.floor(m / 3);
      const ct = this.ct;
      const rl = this.rl;
      switch (m) {
        case 0:         //U
          Util.swap(ct, 0, 1, 2, 3, key);
          break;
        case 1:         //R
          Util.swap(rl, 0, 1, 2, 3, key);
          break;
        case 2:         //F
          Util.swap(ct, 8, 9, 10, 11, key);
          break;
        case 3:         //D
          Util.swap(ct, 4, 5, 6, 7, key);
          break;
        case 4:         //L
          Util.swap(rl, 4, 5, 6, 7, key);
          break;
        case 5:         //B
          Util.swap(ct, 12, 13, 14, 15, key);
          break;
        case 6:         //u
          Util.swap(ct, 0, 1, 2, 3, key);
          Util.swap(rl, 0, 5, 4, 1, key);
          Util.swap(ct, 8, 9, 12, 13, key);
          break;
        case 7:         //r
          Util.swap(rl, 0, 1, 2, 3, key);
          Util.swap(ct, 1, 15, 5, 9, key);
          Util.swap(ct, 2, 12, 6, 10, key);
          break;
        case 8:         //f
          Util.swap(ct, 8, 9, 10, 11, key);
          Util.swap(rl, 0, 3, 6, 5, key);
          Util.swap(ct, 3, 2, 5, 4, key);
          break;
        case 9:         //d
          Util.swap(ct, 4, 5, 6, 7, key);
          Util.swap(rl, 3, 2, 7, 6, key);
          Util.swap(ct, 11, 10, 15, 14, key);
          break;
        case 10:        //l
          Util.swap(rl, 4, 5, 6, 7, key);
          Util.swap(ct, 0, 8, 4, 14, key);
          Util.swap(ct, 3, 11, 7, 13, key);
          break;
        case 11:        //b
          Util.swap(ct, 12, 13, 14, 15, key);
          Util.swap(rl, 1, 4, 7, 2, key);
          Util.swap(ct, 1, 0, 7, 6, key);
          break;
      }
    }
  }

  Center2.rlmv = Array.from({ length: 70 }, () => new Int32Array(28));
  Center2.ctmv = Array.from({ length: 6435 }, () => new Uint16Array(28));
  Center2.rlrot = Array.from({ length: 70 }, () => new Int32Array(16));
  Center2.ctrot = Array.from({ length: 6435 }, () => new Uint16Array(16));
  Center2.ctprun = new Int8Array(6435 * 35 * 2);

  Center2.pmv = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1,
    0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0];

  // =========================================================================
  class Center3 {
    constructor() {
      this.ud = new Array(8).fill(0);
      this.rl = new Array(8).fill(0);
      this.fb = new Array(8).fill(0);
      this.parity = 0;
    }

    static init() {
      for (let i = 0; i < 12; i++) {
        Center3.std2rl[Center3.rl2std[i]] = i;
      }

      const c = new Center3();
      for (let i = 0; i < 35 * 35 * 12 * 2; i++) {
        for (let m = 0; m < 20; m++) {
          c.setct(i);
          c.move(m);
          Center3.ctmove[i][m] = c.getct();
        }
      }

      Center3.prun.fill(-1);
      Center3.prun[0] = 0;
      let depth = 0;
      let done = 1;
      while (done !== 29400) {
        for (let i = 0; i < 29400; i++) {
          if (Center3.prun[i] !== depth) {
            continue;
          }
          for (let m = 0; m < 17; m++) {
            if (Center3.prun[Center3.ctmove[i][m]] === -1) {
              Center3.prun[Center3.ctmove[i][m]] = depth + 1;
              done++;
            }
          }
        }
        depth++;
      }
    }

    set(c, eXc_parity) {
      const parity = (c.ct[0] % 3 > c.ct[8] % 3 ? 1 : 0) ^ (c.ct[8] % 3 > c.ct[16] % 3 ? 1 : 0) ^ (c.ct[0] % 3 > c.ct[16] % 3 ? 1 : 0) ? 0 : 1;
      for (let i = 0; i < 8; i++) {
        this.ud[i] = (Math.floor(c.ct[i] / 3)) ^ 1;
        this.fb[i] = (Math.floor(c.ct[i + 8] / 3)) ^ 1;
        this.rl[i] = (Math.floor(c.ct[i + 16] / 3)) ^ 1 ^ parity;
      }
      this.parity = parity ^ eXc_parity;
    }

    getct() {
      let idx = 0;
      let r = 4;
      for (let i = 6; i >= 0; i--) {
        if (this.ud[i] !== this.ud[7]) {
          idx += Util.Cnk[i][r--];
        }
      }
      idx *= 35;
      r = 4;
      for (let i = 6; i >= 0; i--) {
        if (this.fb[i] !== this.fb[7]) {
          idx += Util.Cnk[i][r--];
        }
      }
      idx *= 12;
      const check = this.fb[7] ^ this.ud[7];
      let idxrl = 0;
      r = 4;
      for (let i = 7; i >= 0; i--) {
        if (this.rl[i] !== check) {
          idxrl += Util.Cnk[i][r--];
        }
      }
      return this.parity + 2 * (idx + Center3.std2rl[idxrl]);
    }

    setct(idx) {
      this.parity = idx & 1;
      idx = Math.floor(idx / 2);
      let idxrl = Center3.rl2std[idx % 12];
      idx = Math.floor(idx / 12);
      let r = 4;
      for (let i = 7; i >= 0; i--) {
        this.rl[i] = 0;
        if (idxrl >= Util.Cnk[i][r]) {
          idxrl -= Util.Cnk[i][r--];
          this.rl[i] = 1;
        }
      }
      let idxfb = idx % 35;
      idx = Math.floor(idx / 35);
      r = 4;
      this.fb[7] = 0;
      for (let i = 6; i >= 0; i--) {
        if (idxfb >= Util.Cnk[i][r]) {
          idxfb -= Util.Cnk[i][r--];
          this.fb[i] = 1;
        } else {
          this.fb[i] = 0;
        }
      }
      r = 4;
      this.ud[7] = 0;
      for (let i = 6; i >= 0; i--) {
        if (idx >= Util.Cnk[i][r]) {
          idx -= Util.Cnk[i][r--];
          this.ud[i] = 1;
        } else {
          this.ud[i] = 0;
        }
      }
    }

    move(i) {
      this.parity ^= Center3.pmove[i];
      const ud = this.ud, rl = this.rl, fb = this.fb;
      switch (i) {
        case 0:         //U
        case 1:         //U2
        case 2:         //U'
          Util.swap(ud, 0, 1, 2, 3, i % 3);
          break;
        case 3:         //R2
          Util.swap(rl, 0, 1, 2, 3, 1);
          break;
        case 4:         //F
        case 5:         //F2
        case 6:         //F'
          Util.swap(fb, 0, 1, 2, 3, (i - 1) % 3);
          break;
        case 7:         //D
        case 8:         //D2
        case 9:         //D'
          Util.swap(ud, 4, 5, 6, 7, (i - 1) % 3);
          break;
        case 10:        //L2
          Util.swap(rl, 4, 5, 6, 7, 1);
          break;
        case 11:        //B
        case 12:        //B2
        case 13:        //B'
          Util.swap(fb, 4, 5, 6, 7, (i + 1) % 3);
          break;
        case 14:        //u2
          Util.swap(ud, 0, 1, 2, 3, 1);
          Util.swap(rl, 0, 5, 4, 1, 1);
          Util.swap(fb, 0, 5, 4, 1, 1);
          break;
        case 15:        //r2
          Util.swap(rl, 0, 1, 2, 3, 1);
          Util.swap(fb, 1, 4, 7, 2, 1);
          Util.swap(ud, 1, 6, 5, 2, 1);
          break;
        case 16:        //f2
          Util.swap(fb, 0, 1, 2, 3, 1);
          Util.swap(ud, 3, 2, 5, 4, 1);
          Util.swap(rl, 0, 3, 6, 5, 1);
          break;
        case 17:        //d2
          Util.swap(ud, 4, 5, 6, 7, 1);
          Util.swap(rl, 3, 2, 7, 6, 1);
          Util.swap(fb, 3, 2, 7, 6, 1);
          break;
        case 18:        //l2
          Util.swap(rl, 4, 5, 6, 7, 1);
          Util.swap(fb, 0, 3, 6, 5, 1);
          Util.swap(ud, 0, 3, 4, 7, 1);
          break;
        case 19:        //b2
          Util.swap(fb, 4, 5, 6, 7, 1);
          Util.swap(ud, 0, 7, 6, 1, 1);
          Util.swap(rl, 1, 4, 7, 2, 1);
          break;
      }
    }
  }

  Center3.ctmove = Array.from({ length: 35 * 35 * 12 * 2 }, () => new Uint16Array(20));
  Center3.pmove = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1];

  Center3.prun = new Int8Array(35 * 35 * 12 * 2);

  Center3.rl2std = [0, 9, 14, 23, 27, 28, 41, 42, 46, 55, 60, 69];
  Center3.std2rl = new Int32Array(70);

  // =========================================================================
  class Edge3 {
    constructor() {
      this.edge = new Array(12).fill(0);
      this.edgeo = new Array(12).fill(0);
      this.temp = null;
      this.isStd = true;
    }

    static initMvrot() {
      const e = new Edge3();
      for (let m = 0; m < 20; m++) {
        for (let r = 0; r < 8; r++) {
          e.set(0);
          e.move(m);
          e.rotate(r);
          for (let i = 0; i < 12; i++) {
            Edge3.mvrot[(m << 3) | r][i] = e.edge[i];
          }
          e.std();
          for (let i = 0; i < 12; i++) {
            Edge3.mvroto[(m << 3) | r][i] = e.temp[i];
          }
        }
      }
    }

    static initRaw2Sym() {
      const e = new Edge3();
      const occ = new Uint8Array(Math.floor(11880 / 8));
      let count = 0;
      for (let i = 0; i < 11880; i++) {
        if ((occ[i >>> 3] & (1 << (i & 7))) === 0) {
          e.set(i * Edge3.factX[8]);
          for (let j = 0; j < 8; j++) {
            const idx = e.get(4);
            if (idx === i) {
              Edge3.symstate[count] |= 1 << j;
            }
            occ[idx >> 3] |= (1 << (idx & 7));
            Edge3.raw2sym[idx] = (count << 3) | Edge3.syminv[j];
            e.rot(0);
            if (j % 2 === 1) {
              e.rot(1);
              e.rot(2);
            }
          }
          Edge3.sym2raw[count++] = i;
        }
      }
      if (count !== 1538) {
        throw new Error('Edge3.initRaw2Sym: count=' + count);
      }
    }

    static setPruning(table, index, value) {
      table[index >> 4] ^= (0x3 ^ value) << ((index & 0xf) << 1);
    }

    static getPruning(table, index) {
      return (table[index >> 4] >> ((index & 0xf) << 1)) & 0x3;
    }

    /**
     * Java overloads: getprun(int edge) and getprun(int edge, int prun).
     * Dispatched on argument count here.
     */
    static getprun(edge, prun) {
      if (prun === undefined) {
        return Edge3.getprun1(edge);
      }
      const depm3 = Edge3.getPruning(Edge3.eprun, edge);
      if (depm3 === 0x3) {
        return Edge3.MAX_DEPTH;
      }
      return (depm3 - prun + 16) % 3 + prun - 1;
    }

    static getprun1(edge) {
      const e = new Edge3();
      let depth = 0;
      let depm3 = Edge3.getPruning(Edge3.eprun, edge);
      if (depm3 === 0x3) {
        return Edge3.MAX_DEPTH;
      }
      while (edge !== 0) {
        if (depm3 === 0) {
          depm3 = 2;
        } else {
          depm3--;
        }

        const symcord1 = Math.floor(edge / Edge3.N_RAW);
        const cord1 = Edge3.sym2raw[symcord1];
        const cord2 = edge % Edge3.N_RAW;
        e.set(cord1 * Edge3.N_RAW + cord2);

        for (let m = 0; m < 17; m++) {
          const cord1x = Edge3.getmvrot(e.edge, m << 3, 4);
          let symcord1x = Edge3.raw2sym[cord1x];
          const symx = symcord1x & 0x7;
          symcord1x >>= 3;
          const cord2x = Edge3.getmvrot(e.edge, (m << 3) | symx, 10) % Edge3.N_RAW;
          const idx = symcord1x * Edge3.N_RAW + cord2x;
          if (Edge3.getPruning(Edge3.eprun, idx) === depm3) {
            depth++;
            edge = idx;
            break;
          }
        }
      }
      return depth;
    }

    static createPrun() {
      const e = new Edge3();
      const f = new Edge3();
      const g = new Edge3();

      Edge3.eprun.fill(-1);
      let depth = 0;
      Edge3.done = 1;
      Edge3.setPruning(Edge3.eprun, 0, 0);

      while (Edge3.done !== Edge3.N_EPRUN) {
        const inv = depth > 9;
        const depm3 = depth % 3;
        const dep1m3 = (depth + 1) % 3;
        const find = inv ? 0x3 : depm3;
        const chk = inv ? depm3 : 0x3;

        if (depth >= Edge3.MAX_DEPTH - 1) {
          break;
        }

        for (let i_ = 0; i_ < Edge3.N_EPRUN; i_ += 16) {
          let val = Edge3.eprun[i_ >> 4];
          if (!inv && val === -1) {
            continue;
          }
          for (let i = i_, end = i_ + 16; i < end; i++, val >>= 2) {
            if ((val & 0x3) !== find) {
              continue;
            }
            const symcord1 = Math.floor(i / Edge3.N_RAW);
            const cord1 = Edge3.sym2raw[symcord1];
            const cord2 = i % Edge3.N_RAW;
            e.set(cord1 * Edge3.N_RAW + cord2);

            for (let m = 0; m < 17; m++) {
              const cord1x = Edge3.getmvrot(e.edge, m << 3, 4);
              let symcord1x = Edge3.raw2sym[cord1x];
              const symx = symcord1x & 0x7;
              symcord1x >>= 3;
              const cord2x = Edge3.getmvrot(e.edge, (m << 3) | symx, 10) % Edge3.N_RAW;
              const idx = symcord1x * Edge3.N_RAW + cord2x;
              if (Edge3.getPruning(Edge3.eprun, idx) !== chk) {
                continue;
              }
              Edge3.setPruning(Edge3.eprun, inv ? i : idx, dep1m3);
              Edge3.done++;
              if (inv) {
                break;
              }
              let symState = Edge3.symstate[symcord1x];
              if (symState === 1) {
                continue;
              }
              f.set(e);
              f.move(m);
              f.rotate(symx);
              for (let j = 1; (symState >>= 1) !== 0; j++) {
                if ((symState & 1) !== 1) {
                  continue;
                }
                g.set(f);
                g.rotate(j);
                const idxx = symcord1x * Edge3.N_RAW + g.get(10) % Edge3.N_RAW;
                if (Edge3.getPruning(Edge3.eprun, idxx) === chk) {
                  Edge3.setPruning(Edge3.eprun, idxx, dep1m3);
                  Edge3.done++;
                }
              }
            }
          }
        }
        depth++;
        log('Edge3 prun depth ' + depth + '\t' + Edge3.done);
      }
    }

    static initStatus() {
      return Edge3.done * 1.0 / Edge3.prunValues[Edge3.MAX_DEPTH - 1];
    }

    getsym() {
      const cord1x = this.get(4);
      let symcord1x = Edge3.raw2sym[cord1x];
      const symx = symcord1x & 0x7;
      symcord1x >>= 3;
      this.rotate(symx);
      const cord2x = this.get(10) % Edge3.N_RAW;
      return symcord1x * Edge3.N_RAW + cord2x;
    }

    /**
     * Java overloads: set(int idx), set(EdgeCube c) (returns parity) and
     * set(Edge3 e). Dispatched on the argument type here.
     */
    set(c) {
      if (typeof c === 'number') {
        const avail = Edge3._availScratch;
        for (let j = 0; j < 12; j++) {
          avail[j] = j;
        }
        let parity = 0;
        for (let i = 0; i < 11; i++) {
          const p = Edge3.factX[11 - i];
          const v = Math.floor(c / p);
          c -= v * p;
          parity ^= v;
          this.edge[i] = avail[v];
          for (let j = v; j < 11; j++) {
            avail[j] = avail[j + 1];
          }
        }
        if ((parity & 1) === 0) {
          this.edge[11] = avail[0];
        } else {
          this.edge[11] = this.edge[10];
          this.edge[10] = avail[0];
        }
        for (let i = 0; i < 12; i++) {
          this.edgeo[i] = i;
        }
        this.isStd = true;
        return;
      }
      if (c instanceof EdgeCube) {
        if (this.temp === null) {
          this.temp = new Array(12).fill(0);
        }
        for (let i = 0; i < 12; i++) {
          this.temp[i] = i;
          this.edge[i] = c.ep[Edge3.FullEdgeMap[i] + 12] % 12;
        }
        let parity = 1; // because of FullEdgeMap
        for (let i = 0; i < 12; i++) {
          while (this.edge[i] !== i) {
            const t = this.edge[i];
            this.edge[i] = this.edge[t];
            this.edge[t] = t;
            const s = this.temp[i];
            this.temp[i] = this.temp[t];
            this.temp[t] = s;
            parity ^= 1;
          }
        }
        for (let i = 0; i < 12; i++) {
          this.edge[i] = this.temp[c.ep[Edge3.FullEdgeMap[i]] % 12];
        }
        return parity;
      }
      if (c instanceof Edge3) {
        for (let i = 0; i < 12; i++) {
          this.edge[i] = c.edge[i];
          this.edgeo[i] = c.edgeo[i];
        }
        this.isStd = c.isStd;
      }
    }

    /**
     * Java packs the remaining-value ranks into a 64-bit long (0xba9876543210L)
     * and updates them with bit tricks. JavaScript Numbers are exact up to 2^53,
     * so the identical Lehmer index is computed with an explicit rank array
     * (rank[j] = j - number of already used cubies below j).
     */
    static getmvrot(ep, mrIdx, end) {
      const movo = Edge3.mvroto[mrIdx];
      const mov = Edge3.mvrot[mrIdx];
      const rank = Edge3._rankScratch;
      for (let j = 0; j < 12; j++) {
        rank[j] = j;
      }
      let idx = 0;
      for (let i = 0; i < end; i++) {
        const c = movo[ep[mov[i]]];
        idx = idx * (12 - i) + rank[c];
        for (let j = c + 1; j < 12; j++) {
          rank[j]--;
        }
      }
      return idx;
    }

    std() {
      if (this.temp === null) {
        this.temp = new Array(12).fill(0);
      }
      for (let i = 0; i < 12; i++) {
        this.temp[this.edgeo[i]] = i;
      }

      for (let i = 0; i < 12; i++) {
        this.edge[i] = this.temp[this.edge[i]];
        this.edgeo[i] = i;
      }
      this.isStd = true;
    }

    get(end) {
      if (!this.isStd) {
        this.std();
      }
      const rank = Edge3._rankScratch;
      for (let j = 0; j < 12; j++) {
        rank[j] = j;
      }
      let idx = 0;
      for (let i = 0; i < end; i++) {
        const c = this.edge[i];
        idx = idx * (12 - i) + rank[c];
        for (let j = c + 1; j < 12; j++) {
          rank[j]--;
        }
      }
      return idx;
    }

    move(i) {
      this.isStd = false;
      const edge = this.edge, edgeo = this.edgeo;
      switch (i) {
        case 0:         //U
          this.circle(edge, 0, 4, 1, 5);
          this.circle(edgeo, 0, 4, 1, 5);
          break;
        case 1:         //U2
          this.swap(edge, 0, 4, 1, 5);
          this.swap(edgeo, 0, 4, 1, 5);
          break;
        case 2:         //U'
          this.circle(edge, 0, 5, 1, 4);
          this.circle(edgeo, 0, 5, 1, 4);
          break;
        case 3:         //R2
          this.swap(edge, 5, 10, 6, 11);
          this.swap(edgeo, 5, 10, 6, 11);
          break;
        case 4:         //F
          this.circle(edge, 0, 11, 3, 8);
          this.circle(edgeo, 0, 11, 3, 8);
          break;
        case 5:         //F2
          this.swap(edge, 0, 11, 3, 8);
          this.swap(edgeo, 0, 11, 3, 8);
          break;
        case 6:         //F'
          this.circle(edge, 0, 8, 3, 11);
          this.circle(edgeo, 0, 8, 3, 11);
          break;
        case 7:         //D
          this.circle(edge, 2, 7, 3, 6);
          this.circle(edgeo, 2, 7, 3, 6);
          break;
        case 8:         //D2
          this.swap(edge, 2, 7, 3, 6);
          this.swap(edgeo, 2, 7, 3, 6);
          break;
        case 9:         //D'
          this.circle(edge, 2, 6, 3, 7);
          this.circle(edgeo, 2, 6, 3, 7);
          break;
        case 10:        //L2
          this.swap(edge, 4, 8, 7, 9);
          this.swap(edgeo, 4, 8, 7, 9);
          break;
        case 11:        //B
          this.circle(edge, 1, 9, 2, 10);
          this.circle(edgeo, 1, 9, 2, 10);
          break;
        case 12:        //B2
          this.swap(edge, 1, 9, 2, 10);
          this.swap(edgeo, 1, 9, 2, 10);
          break;
        case 13:        //B'
          this.circle(edge, 1, 10, 2, 9);
          this.circle(edgeo, 1, 10, 2, 9);
          break;
        case 14:        //u2
          this.swap(edge, 0, 4, 1, 5);
          this.swap(edgeo, 0, 4, 1, 5);
          this.swap2(edge, 9, 11);
          this.swap2(edgeo, 8, 10);
          break;
        case 15:        //r2
          this.swap(edge, 5, 10, 6, 11);
          this.swap(edgeo, 5, 10, 6, 11);
          this.swap2(edge, 1, 3);
          this.swap2(edgeo, 0, 2);
          break;
        case 16:        //f2
          this.swap(edge, 0, 11, 3, 8);
          this.swap(edgeo, 0, 11, 3, 8);
          this.swap2(edge, 5, 7);
          this.swap2(edgeo, 4, 6);
          break;
        case 17:        //d2
          this.swap(edge, 2, 7, 3, 6);
          this.swap(edgeo, 2, 7, 3, 6);
          this.swap2(edge, 8, 10);
          this.swap2(edgeo, 9, 11);
          break;
        case 18:        //l2
          this.swap(edge, 4, 8, 7, 9);
          this.swap(edgeo, 4, 8, 7, 9);
          this.swap2(edge, 0, 2);
          this.swap2(edgeo, 1, 3);
          break;
        case 19:        //b2
          this.swap(edge, 1, 9, 2, 10);
          this.swap(edgeo, 1, 9, 2, 10);
          this.swap2(edge, 4, 6);
          this.swap2(edgeo, 5, 7);
          break;
      }
    }

    rot(r) {
      this.isStd = false;
      switch (r) {
        case 0:
          this.move(14);
          this.move(17);
          break;
        case 1:
          this.circlex(11, 5, 10, 6); //r
          this.circlex(5, 10, 6, 11);
          this.circlex(1, 2, 3, 0);
          this.circlex(4, 9, 7, 8); //l'
          this.circlex(8, 4, 9, 7);
          this.circlex(0, 1, 2, 3);
          break;
        case 2:
          this.swapx(4, 5); this.swapx(5, 4);
          this.swapx(11, 8); this.swapx(8, 11);
          this.swapx(7, 6); this.swapx(6, 7);
          this.swapx(9, 10); this.swapx(10, 9);
          this.swapx(1, 1); this.swapx(0, 0);
          this.swapx(3, 3); this.swapx(2, 2);
          break;
      }
    }

    rotate(r) {
      while (r >= 2) {
        r -= 2;
        this.rot(1);
        this.rot(2);
      }
      if (r !== 0) {
        this.rot(0);
      }
    }

    circle(arr, a, b, c, d) {
      const temp = arr[d];
      arr[d] = arr[c];
      arr[c] = arr[b];
      arr[b] = arr[a];
      arr[a] = temp;
    }

    swap(arr, a, b, c, d) {
      let temp = arr[a];
      arr[a] = arr[c];
      arr[c] = temp;
      temp = arr[b];
      arr[b] = arr[d];
      arr[d] = temp;
    }

    swap2(arr, x, y) {
      const temp = arr[x];
      arr[x] = arr[y];
      arr[y] = temp;
    }

    swapx(x, y) {
      const temp = this.edge[x];
      this.edge[x] = this.edgeo[y];
      this.edgeo[y] = temp;
    }

    circlex(a, b, c, d) {
      const temp = this.edgeo[d];
      this.edgeo[d] = this.edge[c];
      this.edge[c] = this.edgeo[b];
      this.edgeo[b] = this.edge[a];
      this.edge[a] = temp;
    }
  }

  Edge3.IS_64BIT_PLATFORM = true; // (informational — the JS port uses rank arrays instead of 64-bit longs)

  Edge3.N_SYM = 1538;
  Edge3.N_RAW = 20160;
  Edge3.N_EPRUN = Edge3.N_SYM * Edge3.N_RAW;
  Edge3.MAX_DEPTH = 10;

  Edge3.prunValues = [1, 4, 16, 55, 324, 1922, 12275, 77640, 485359, 2778197, 11742425, 27492416, 31002941, 31006080];

  Edge3.eprun = new Int32Array(Math.floor(Edge3.N_EPRUN / 16));

  Edge3.sym2raw = new Int32Array(Edge3.N_SYM);
  Edge3.symstate = new Uint16Array(Edge3.N_SYM);
  Edge3.raw2sym = new Int32Array(11880);

  Edge3.syminv = [0, 1, 6, 3, 4, 5, 2, 7];

  Edge3.mvrot = Array.from({ length: 20 * 8 }, () => new Int32Array(12));
  Edge3.mvroto = Array.from({ length: 20 * 8 }, () => new Int32Array(12));

  Edge3.factX = [1, 1, 2 / 2, 6 / 2, 24 / 2, 120 / 2, 720 / 2, 5040 / 2, 40320 / 2, 362880 / 2, 3628800 / 2, 39916800 / 2, 479001600 / 2];

  Edge3.done = 0;

  Edge3.FullEdgeMap = [0, 2, 4, 6, 1, 3, 7, 5, 8, 9, 10, 11];

  // scratch buffers for the rank-array emulation (avoid allocation in hot loops)
  Edge3._rankScratch = new Int32Array(12);
  Edge3._availScratch = new Int32Array(12);

  // =========================================================================
  // java.util.PriorityQueue<FullCube> with FullCube.ValueComparator
  // (a min-heap w.r.t. the comparator; the comparator inverts the value order,
  //  so poll() removes the entry with the LARGEST value — exactly like Java).
  // =========================================================================
  class PriorityQueue {
    constructor(initialCapacity, comparator) {
      this._heap = [];
      this._cmp = comparator;
    }

    size() {
      return this._heap.length;
    }

    add(e) {
      const h = this._heap;
      h.push(e);
      let i = h.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this._cmp(h[i], h[p]) < 0) {
          const t = h[i]; h[i] = h[p]; h[p] = t;
          i = p;
        } else {
          break;
        }
      }
    }

    poll() {
      const h = this._heap;
      if (h.length === 0) {
        return null;
      }
      const top = h[0];
      const last = h.pop();
      if (h.length > 0) {
        h[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < h.length && this._cmp(h[l], h[m]) < 0) m = l;
          if (r < h.length && this._cmp(h[r], h[m]) < 0) m = r;
          if (m === i) {
            break;
          }
          const t = h[i]; h[i] = h[m]; h[m] = t;
          i = m;
        }
      }
      return top;
    }

    clear() {
      this._heap.length = 0;
    }

    toArray() {
      return this._heap.slice();
    }
  }

  function sortRange(arr, from, to, cmp) { // Arrays.sort(arr, from, to, cmp)
    const part = arr.slice(from, to);
    part.sort(cmp);
    for (let i = 0; i < part.length; i++) {
      arr[from + i] = part[i];
    }
  }

  // =========================================================================
  class FullCube {
    constructor(c) {
      this.edge = new EdgeCube();
      this.center = new CenterCube();
      this.corner = new CornerCube();

      this.value = 0;
      this.add1 = false;
      this.length1 = 0;
      this.length2 = 0;
      this.length3 = 0;

      this.moveBuffer = new Array(60).fill(0);
      this.moveLength = 0;
      this.edgeAvail = 0;
      this.centerAvail = 0;
      this.cornerAvail = 0;

      this.sym = 0;

      if (c === undefined) {
        // FullCube()
      } else if (c instanceof FullCube) {
        this.copy(c);
      } else if (c && typeof c.nextInt === 'function') { // java.util.Random
        this.edge = new EdgeCube(c);
        this.center = new CenterCube(c);
        this.corner = new CornerCube(c);
      }
    }

    /** Java: FullCube(byte[] f) — 96 facelet colors (0..5, URFDLB). */
    static fromFacelet(f) {
      const cube = new FullCube();
      for (let i = 0; i < 24; i++) {
        cube.center.ct[i] = f[FullCube.centerFacelet[i]];
      }
      for (let i = 0; i < 24; i++) {
        for (let j = 0; j < 24; j++) {
          if (f[FullCube.edgeFacelet[i][0]] === Math.floor(FullCube.edgeFacelet[j][0] / 16)
            && f[FullCube.edgeFacelet[i][1]] === Math.floor(FullCube.edgeFacelet[j][1] / 16)) {
            cube.edge.ep[i] = j;
          }
        }
      }
      let col1, col2, ori;
      for (let i = 0; i < 8; i++) {
        // get the colors of the cubie at corner i, starting with U/D
        for (ori = 0; ori < 3; ori++) {
          if (f[FullCube.cornerFacelet[i][ori]] === Math.floor(Moves.u0 / 16)
            || f[FullCube.cornerFacelet[i][ori]] === Math.floor(Moves.d0 / 16)) {
            break;
          }
        }
        col1 = f[FullCube.cornerFacelet[i][(ori + 1) % 3]];
        col2 = f[FullCube.cornerFacelet[i][(ori + 2) % 3]];

        for (let j = 0; j < 8; j++) {
          if (col1 === Math.floor(FullCube.cornerFacelet[j][1] / 16) && col2 === Math.floor(FullCube.cornerFacelet[j][2] / 16)) {
            // in cornerposition i we have cornercubie j
            cube.corner.cp[i] = j;
            cube.corner.co[i] = ori % 3;
            break;
          }
        }
      }
      return cube;
    }

    /** Java: FullCube(int[] moveseq) */
    static fromMoves(moveseq) {
      const cube = new FullCube();
      for (const m of moveseq) {
        cube.doMove(m);
      }
      return cube;
    }

    compareTo(c) {
      return this.value - c.value;
    }

    copy(c) {
      this.edge.copy(c.edge);
      this.center.copy(c.center);
      this.corner.copy(c.corner);

      this.value = c.value;
      this.add1 = c.add1;
      this.length1 = c.length1;
      this.length2 = c.length2;
      this.length3 = c.length3;

      this.sym = c.sym;

      for (let i = 0; i < 60; i++) {
        this.moveBuffer[i] = c.moveBuffer[i];
      }
      this.moveLength = c.moveLength;
      this.edgeAvail = c.edgeAvail;
      this.centerAvail = c.centerAvail;
      this.cornerAvail = c.cornerAvail;
    }

    checkEdge() {
      return this.getEdge().checkEdge();
    }

    getMoveString(inverse, rotation) {
      const fixedMoves = new Array(this.moveLength - (this.add1 ? 2 : 0)).fill(0);
      let idx = 0;
      for (let i = 0; i < this.length1; i++) {
        fixedMoves[idx++] = this.moveBuffer[i];
      }
      let sym = this.sym;
      for (let i = this.length1 + (this.add1 ? 2 : 0); i < this.moveLength; i++) {
        if (Center1.symmove[sym][this.moveBuffer[i]] >= Moves.dx1) {
          fixedMoves[idx++] = Center1.symmove[sym][this.moveBuffer[i]] - 9;
          const rot = FullCube.move2rot[Center1.symmove[sym][this.moveBuffer[i]] - Moves.dx1];
          sym = Center1.symmult[sym][rot];
        } else {
          fixedMoves[idx++] = Center1.symmove[sym][this.moveBuffer[i]];
        }
      }
      const finishSym = Center1.symmult[Center1.syminv[sym]][Center1.getSolvedSym(this.getCenter())];

      let sb = '';
      sym = finishSym;
      if (inverse) {
        for (let i = idx - 1; i >= 0; i--) {
          let move = fixedMoves[i];
          move = Math.floor(move / 3) * 3 + (2 - move % 3);
          if (Center1.symmove[sym][move] >= Moves.dx1) {
            sb += Moves.move2str[Center1.symmove[sym][move] - 9] + ' ';
            const rot = FullCube.move2rot[Center1.symmove[sym][move] - Moves.dx1];
            sym = Center1.symmult[sym][rot];
          } else {
            sb += Moves.move2str[Center1.symmove[sym][move]] + ' ';
          }
        }
        if (rotation) {
          sb += Center1.rot2str[Center1.syminv[sym]] + ' '; // cube rotation after solution. for wca scramble, it should be omitted.
        }
      } else {
        for (let i = 0; i < idx; i++) {
          sb += Moves.move2str[fixedMoves[i]] + ' ';
        }
        if (rotation) {
          sb += Center1.rot2str[finishSym]; // cube rotation after solution.
        }
      }
      return sb;
    }

    to333Facelet() {
      const ret = new Array(54).fill('');
      this.getEdge().fill333Facelet(ret);
      this.getCenter().fill333Facelet(ret);
      this.getCorner().fill333Facelet(ret);
      return ret.join('');
    }

    move(m) {
      this.moveBuffer[this.moveLength++] = m;
      return;
    }

    doMove(m) {
      this.getEdge().move(m);
      this.getCenter().move(m);
      this.getCorner().move(m % 18);
    }

    getEdge() {
      while (this.edgeAvail < this.moveLength) {
        this.edge.move(this.moveBuffer[this.edgeAvail++]);
      }
      return this.edge;
    }

    getCenter() {
      while (this.centerAvail < this.moveLength) {
        this.center.move(this.moveBuffer[this.centerAvail++]);
      }
      return this.center;
    }

    getCorner() {
      while (this.cornerAvail < this.moveLength) {
        this.corner.move(this.moveBuffer[this.cornerAvail++] % 18);
      }
      return this.corner;
    }

    toFacelet(f) {
      for (let i = 0; i < 24; i++) {
        f[FullCube.centerFacelet[i]] = this.center.ct[i];
      }
      for (let i = 0; i < 24; i++) {
        f[FullCube.edgeFacelet[i][0]] = Math.floor(FullCube.edgeFacelet[this.edge.ep[i]][0] / 16);
        f[FullCube.edgeFacelet[i][1]] = Math.floor(FullCube.edgeFacelet[this.edge.ep[i]][1] / 16);
      }
      for (let c = 0; c < 8; c++) {
        const j = this.corner.cp[c];
        const ori = this.corner.co[c];
        for (let n = 0; n < 3; n++) {
          f[FullCube.cornerFacelet[c][(n + ori) % 3]] = Math.floor(FullCube.cornerFacelet[j][n] / 16);
        }
      }
    }

    toString() {
      this.getEdge();
      this.getCenter();
      this.getCorner();

      const f = new Array(96).fill(0);
      let sb = '';
      this.toFacelet(f);
      for (let i = 0; i < 96; i++) {
        sb += 'URFDLB'.charAt(f[i]);
        if (i % 4 === 3) {
          sb += '\n';
        }
        if (i % 16 === 15) {
          sb += '\n';
        }
      }
      return sb;
    }
  }

  FullCube.centerFacelet = [Moves.u5, Moves.u6, Moves.ua, Moves.u9, Moves.d5, Moves.d6, Moves.da, Moves.d9,
    Moves.f5, Moves.f6, Moves.fa, Moves.f9, Moves.b5, Moves.b6, Moves.ba, Moves.b9,
    Moves.r5, Moves.r6, Moves.ra, Moves.r9, Moves.l5, Moves.l6, Moves.la, Moves.l9];
  FullCube.edgeFacelet = [
    [Moves.ud, Moves.f1], [Moves.u4, Moves.l1], [Moves.u2, Moves.b1], [Moves.ub, Moves.r1],
    [Moves.dd, Moves.be], [Moves.d4, Moves.le], [Moves.d2, Moves.fe], [Moves.db, Moves.re],
    [Moves.lb, Moves.f8], [Moves.l4, Moves.b7], [Moves.rb, Moves.b8], [Moves.r4, Moves.f7],
    [Moves.f2, Moves.ue], [Moves.l2, Moves.u8], [Moves.b2, Moves.u1], [Moves.r2, Moves.u7],
    [Moves.bd, Moves.de], [Moves.ld, Moves.d8], [Moves.fd, Moves.d1], [Moves.rd, Moves.d7],
    [Moves.f4, Moves.l7], [Moves.bb, Moves.l8], [Moves.b4, Moves.r7], [Moves.fb, Moves.r8]];
  FullCube.cornerFacelet = [
    [Moves.uf, Moves.r0, Moves.f3], [Moves.uc, Moves.f0, Moves.l3], [Moves.u0, Moves.l0, Moves.b3], [Moves.u3, Moves.b0, Moves.r3],
    [Moves.d3, Moves.ff, Moves.rc], [Moves.d0, Moves.lf, Moves.fc], [Moves.dc, Moves.bf, Moves.lc], [Moves.df, Moves.rf, Moves.bc]];

  FullCube.move2rot = [35, 1, 34, 2, 4, 6, 22, 5, 19];

  // =========================================================================
  class Search {
    constructor() {
      this.p1sols = new PriorityQueue(Search.PHASE2_ATTEMPTS, (c1, c2) => c2.value - c1.value); // FullCube.ValueComparator

      this.move1 = new Array(15).fill(0);
      this.move2 = new Array(20).fill(0);
      this.move3 = new Array(20).fill(0);
      this.length1 = 0;
      this.length2 = 0;
      this.maxlength2 = 0;
      this.add1 = false;
      this.c = null;
      this.c1 = new FullCube();
      this.c2 = new FullCube();
      this.ct2 = new Center2();
      this.ct3 = new Center3();
      this.e12 = new Edge3();
      this.tempte = new Array(20);
      for (let i = 0; i < 20; i++) {
        this.tempte[i] = new Edge3();
      }

      this.search333 = new min2.Search();

      this.valid1 = 0;
      this.solStr = '';

      this.p1SolsCnt = 0;
      this.arr2 = new Array(Search.PHASE2_SOLUTIONS).fill(null);
      this.arr2idx = 0;

      this.inverse_solution = false;
      this.with_rotation = true;

      this.totlen = 0;
    }

    static init() {
      if (Search.inited) {
        return;
      }
      min2.Search.init();

      log('Initialize Center1 Solver...');

      Center1.initSym();
      Center1.raw2sym = new Int32Array(735471);
      Center1.initSym2Raw();
      Center1.createMoveTable();
      Center1.raw2sym = null;
      Center1.createPrun();

      log('Initialize Center2 Solver...');

      Center2.init();

      log('Initialize Center3 Solver...');

      Center3.init();

      log('Initialize Edge3 Solver...');

      Edge3.initMvrot();
      Edge3.initRaw2Sym();
      Edge3.createPrun();

      log('OK');

      Search.inited = true;
    }

    randomMove(r) {
      const moveseq = new Array(40).fill(0);
      let lm = 36;
      for (let i = 0; i < moveseq.length;) {
        const m = r.nextInt(27);
        if (!Moves.ckmv[lm][m]) {
          moveseq[i++] = m;
          lm = m;
        }
      }
      return this.solve(moveseq);
    }

    randomState(r) {
      this.c = new FullCube(r);
      this.doSearch();
      return this.solStr;
    }

    solution(facelet) {
      const f = new Array(96).fill(0);
      for (let i = 0; i < 96; i++) {
        f[i] = 'URFDLB'.indexOf(facelet.charAt(i));
      }
      this.c = FullCube.fromFacelet(f);
      this.doSearch();
      return this.solStr;
    }

    solve(scramble) {
      if (typeof scramble === 'string') {
        return this.solve(Util.tomove(scramble));
      }
      const moveseq = scramble;
      this.c = FullCube.fromMoves(moveseq);
      this.doSearch();
      return this.solStr;
    }

    calc(s) {
      this.c = s;
      this.doSearch();
    }

    doSearch() {
      Search.init();
      this.solStr = '';
      const ud = new Center1(this.c.getCenter(), 0).getsym();
      const fb = new Center1(this.c.getCenter(), 1).getsym();
      const rl = new Center1(this.c.getCenter(), 2).getsym();
      const udprun = Center1.csprun[ud >> 6];
      const fbprun = Center1.csprun[fb >> 6];
      const rlprun = Center1.csprun[rl >> 6];

      this.p1SolsCnt = 0;
      this.arr2idx = 0;
      this.p1sols.clear();

      for (this.length1 = Math.min(Math.min(udprun, fbprun), rlprun); this.length1 < 100; this.length1++) {
        if (rlprun <= this.length1 && this.search1(Math.floor(rl / 64), rl & 0x3f, this.length1, -1, 0)
          || udprun <= this.length1 && this.search1(Math.floor(ud / 64), ud & 0x3f, this.length1, -1, 0)
          || fbprun <= this.length1 && this.search1(Math.floor(fb / 64), fb & 0x3f, this.length1, -1, 0)) {
          break;
        }
      }

      const p1SolsArr = this.p1sols.toArray();
      sortRange(p1SolsArr, 0, p1SolsArr.length, (a, b) => a.value - b.value);

      let MAX_LENGTH2 = 9;
      let length12;
      do {
        OUT:
        for (length12 = p1SolsArr[0].value; length12 < 100; length12++) {
          for (let i = 0; i < p1SolsArr.length; i++) {
            if (p1SolsArr[i].value > length12) {
              break;
            }
            if (length12 - p1SolsArr[i].length1 > MAX_LENGTH2) {
              continue;
            }
            this.c1.copy(p1SolsArr[i]);
            this.ct2.set(this.c1.getCenter(), this.c1.getEdge().getParity());
            const s2ct = this.ct2.getct();
            const s2rl = this.ct2.getrl();
            this.length1 = p1SolsArr[i].length1;
            this.length2 = length12 - p1SolsArr[i].length1;

            if (this.search2(s2ct, s2rl, this.length2, 28, 0)) {
              break OUT;
            }
          }
        }
        MAX_LENGTH2++;
      } while (length12 === 100);
      sortRange(this.arr2, 0, this.arr2idx, (a, b) => a.value - b.value);
      let length123, index = 0;

      let MAX_LENGTH3 = 13;
      do {
        OUT2:
        for (length123 = this.arr2[0].value; length123 < 100; length123++) {
          for (let i = 0; i < Math.min(this.arr2idx, Search.PHASE3_ATTEMPTS); i++) {
            if (this.arr2[i].value > length123) {
              break;
            }
            if (length123 - this.arr2[i].length1 - this.arr2[i].length2 > MAX_LENGTH3) {
              continue;
            }
            const eparity = this.e12.set(this.arr2[i].getEdge());
            this.ct3.set(this.arr2[i].getCenter(), eparity ^ this.arr2[i].getCorner().getParity());
            const ct = this.ct3.getct();
            const edge = this.e12.get(10);
            const prun = Edge3.getprun(this.e12.getsym());
            const lm = 20;

            if (prun <= length123 - this.arr2[i].length1 - this.arr2[i].length2
              && this.search3(edge, ct, prun, length123 - this.arr2[i].length1 - this.arr2[i].length2, lm, 0)) {
              index = i;
              break OUT2;
            }
          }
        }
        MAX_LENGTH3++;
      } while (length123 === 100);

      const solcube = new FullCube(this.arr2[index]);
      this.length1 = solcube.length1;
      this.length2 = solcube.length2;
      const length = length123 - this.length1 - this.length2;

      for (let i = 0; i < length; i++) {
        solcube.move(Moves.move3std[this.move3[i]]);
      }

      const facelet = solcube.to333Facelet();
      let sol;
      let len333;
      if (Search.isSuperflipFamily(facelet)) {
        // Port addition, see the note at Search.SUPERFLIP_SEQ above:
        // solve the corner-only state with min2phase (fast), then append the
        // fixed 20-move superflip to clear all 12 edge flips at once.
        const cornerFacelet = facelet.split('');
        for (let e = 0; e < 12; e++) {
          const p0 = min2.Util.edgeFacelet[e][0];
          const p1 = min2.Util.edgeFacelet[e][1];
          // un-flip: each edge gets its positional colors back
          // (p0's face center color at p0, p1's face center color at p1)
          cornerFacelet[p0] = facelet.charAt(Math.floor(p0 / 9) * 9 + 4);
          cornerFacelet[p1] = facelet.charAt(Math.floor(p1 / 9) * 9 + 4);
        }
        const solCorner = this.search333.solution(cornerFacelet.join(''), 21, 1000000, 500, 0);
        if (solCorner.indexOf('Error') === 0) {
          log(solCorner);
          log(String(solcube));
          log(facelet);
          throw new Error('min2phase error: ' + solCorner + ' (superflip family, corner part)');
        }
        sol = solCorner + ' ' + Search.SUPERFLIP_SEQ;
        len333 = this.search333.length() + 20;
      } else {
        sol = this.search333.solution(facelet, 21, 1000000, 500, 0);
        len333 = this.search333.length();
      }
      if (sol.indexOf('Error') === 0) {
        log(sol);
        log(String(solcube));
        log(facelet);
        throw new Error('min2phase error: ' + sol);
      }
      const sol333 = Util.tomove(sol);
      for (let i = 0; i < sol333.length; i++) {
        solcube.move(sol333[i]);
      }

      this.solStr = solcube.getMoveString(this.inverse_solution, this.with_rotation);

      this.totlen = this.length1 + this.length2 + length + len333;
    }

    search1(ct, sym, maxl, lm, depth) {
      if (ct === 0 && maxl < 5) {
        return maxl === 0 && this.init2(sym, lm);
      }
      for (let axis = 0; axis < 27; axis += 3) {
        if (axis === lm || axis === lm - 9 || axis === lm - 18) {
          continue;
        }
        for (let power = 0; power < 3; power++) {
          const m = axis + power;
          let ctx = Center1.ctsmv[ct][Center1.symmove[sym][m]];
          const prun = Center1.csprun[ctx >>> 6];
          if (prun >= maxl) {
            if (prun > maxl) {
              break;
            }
            continue;
          }
          const symx = Center1.symmult[sym][ctx & 0x3f];
          ctx >>>= 6;
          this.move1[depth] = m;
          if (this.search1(ctx, symx, maxl - 1, axis, depth + 1)) {
            return true;
          }
        }
      }
      return false;
    }

    init2(sym, lm) {
      this.c1.copy(this.c);
      for (let i = 0; i < this.length1; i++) {
        this.c1.move(this.move1[i]);
      }

      switch (Center1.finish[sym]) {
        case 0:
          this.c1.move(Moves.fx1);
          this.c1.move(Moves.bx3);
          this.move1[this.length1] = Moves.fx1;
          this.move1[this.length1 + 1] = Moves.bx3;
          this.add1 = true;
          sym = 19;
          break;
        case 12869:
          this.c1.move(Moves.ux1);
          this.c1.move(Moves.dx3);
          this.move1[this.length1] = Moves.ux1;
          this.move1[this.length1 + 1] = Moves.dx3;
          this.add1 = true;
          sym = 34;
          break;
        case 735470:
          this.add1 = false;
          sym = 0;
          break;
      }
      this.ct2.set(this.c1.getCenter(), this.c1.getEdge().getParity());
      const s2ct = this.ct2.getct();
      const s2rl = this.ct2.getrl();
      const ctp = Center2.ctprun[s2ct * 70 + s2rl];

      this.c1.value = ctp + this.length1;
      this.c1.length1 = this.length1;
      this.c1.add1 = this.add1;
      this.c1.sym = sym;
      this.p1SolsCnt++;

      let next;
      if (this.p1sols.size() < Search.PHASE2_ATTEMPTS) {
        next = new FullCube(this.c1);
      } else {
        next = this.p1sols.poll();
        if (next.value > this.c1.value) {
          next.copy(this.c1);
        }
      }
      this.p1sols.add(next);

      return this.p1SolsCnt === Search.PHASE1_SOLUTIONS;
    }

    search2(ct, rl, maxl, lm, depth) {
      if (ct === 0 && Center2.ctprun[rl] === 0 && maxl === 0) {
        return maxl === 0 && this.init3();
      }
      for (let m = 0; m < 23; m++) {
        if (Moves.ckmv2[lm][m]) {
          m = Moves.skipAxis2[m];
          continue;
        }
        const ctx = Center2.ctmv[ct][m];
        const rlx = Center2.rlmv[rl][m];

        const prun = Center2.ctprun[ctx * 70 + rlx];
        if (prun >= maxl) {
          if (prun > maxl) {
            m = Moves.skipAxis2[m];
          }
          continue;
        }

        this.move2[depth] = Moves.move2std[m];
        if (this.search2(ctx, rlx, maxl - 1, m, depth + 1)) {
          return true;
        }
      }
      return false;
    }

    init3() {
      this.c2.copy(this.c1);
      for (let i = 0; i < this.length2; i++) {
        this.c2.move(this.move2[i]);
      }
      if (!this.c2.checkEdge()) {
        return false;
      }
      const eparity = this.e12.set(this.c2.getEdge());
      this.ct3.set(this.c2.getCenter(), eparity ^ this.c2.getCorner().getParity());
      const ct = this.ct3.getct();
      const edge = this.e12.get(10);
      const prun = Edge3.getprun(this.e12.getsym());

      if (this.arr2[this.arr2idx] === null) {
        this.arr2[this.arr2idx] = new FullCube(this.c2);
      } else {
        this.arr2[this.arr2idx].copy(this.c2);
      }
      this.arr2[this.arr2idx].value = this.length1 + this.length2 + Math.max(prun, Center3.prun[ct]);
      this.arr2[this.arr2idx].length2 = this.length2;
      this.arr2idx++;

      return this.arr2idx === this.arr2.length;
    }

    search3(edge, ct, prun, maxl, lm, depth) {
      if (maxl === 0) {
        return edge === 0 && ct === 0;
      }
      this.tempte[depth].set(edge);
      for (let m = 0; m < 17; m++) {
        if (Moves.ckmv3[lm][m]) {
          m = Moves.skipAxis3[m];
          continue;
        }
        const ctx = Center3.ctmove[ct][m];
        const prun1 = Center3.prun[ctx];
        if (prun1 >= maxl) {
          if (prun1 > maxl && m < 14) {
            m = Moves.skipAxis3[m];
          }
          continue;
        }
        const edgex = Edge3.getmvrot(this.tempte[depth].edge, m << 3, 10);

        const cord1x = Math.floor(edgex / Edge3.N_RAW);
        let symcord1x = Edge3.raw2sym[cord1x];
        const symx = symcord1x & 0x7;
        symcord1x >>= 3;
        const cord2x = Edge3.getmvrot(this.tempte[depth].edge, (m << 3) | symx, 10) % Edge3.N_RAW;

        const prunx = Edge3.getprun(symcord1x * Edge3.N_RAW + cord2x, prun);
        if (prunx >= maxl) {
          if (prunx > maxl && m < 14) {
            m = Moves.skipAxis3[m];
          }
          continue;
        }

        if (this.search3(edgex, ctx, prunx, maxl - 1, m, depth + 1)) {
          this.move3[depth] = m;
          return true;
        }
      }
      return false;
    }
  }

  Search.PHASE1_SOLUTIONS = 10000;
  Search.PHASE2_ATTEMPTS = 500;
  Search.PHASE2_SOLUTIONS = 100;
  Search.PHASE3_ATTEMPTS = 100;

  Search.inited = false;

  Search.count = new Array(1).fill(0);

  // --- Port addition (not present in the Java original) --------------------
  // Phase 3 always leaves the 12 dedges in their home slots, so the reduced
  // 3x3 (to333Facelet) only varies in corner permutation/orientation and in
  // the 12 edge flips. When ALL 12 edges are flipped, the reduced state is a
  // member of the superflip family — the antipode of the 3x3 group, which the
  // two-phase search cannot crack within its 1,000,000-probe budget (it would
  // search for many minutes in JavaScript). Decompose instead:
  //   solution = min2phase(corner-only state) + fixed 20-move superflip
  // The corner-only state solves in milliseconds, and the appended sequence is
  // Michael Reid's classic 20-move superflip, verified against this port's
  // own move tables (it maps a solved cube to exactly the all-12-wings-swapped
  // state). Applying the corner solution first keeps every edge flipped (its
  // net edge effect on a solved cube is the identity, hence also on the
  // all-flipped state); the superflip sequence then clears all 12 flips.
  Search.SUPERFLIP_SEQ = "U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2";

  Search.isSuperflipFamily = function (f) {
    for (let e = 0; e < 12; e++) {
      const p0 = min2.Util.edgeFacelet[e][0];
      const p1 = min2.Util.edgeFacelet[e][1];
      // every dedge must sit in its home slot with its two stickers exchanged
      if (f.charAt(p0) !== f.charAt(Math.floor(p1 / 9) * 9 + 4)
        || f.charAt(p1) !== f.charAt(Math.floor(p0 / 9) * 9 + 4)) {
        return false;
      }
    }
    return true;
  };

  // =========================================================================
  class Tools {
    static randomCube() {
      return Tools.randomCubeSource(Tools.r);
    }

    static randomCubeSource(r) {
      const c = new FullCube(r);
      const f = new Array(96).fill(0);
      c.toFacelet(f);
      let sb = '';
      for (const i of f) {
        sb += 'URFDLB'.charAt(i);
      }
      return sb;
    }

    static initFrom(inStream) {
      if (Search.inited) {
        return;
      }

      log('Initialize Center1 Solver...');

      Center1.initSym();
      Center1.initSym2Raw();
      readIntArr2(Center1.ctsmv, inStream);
      Center1.createPrun();

      log('Initialize Center2 Solver...');

      Center2.init();

      log('Initialize Center3 Solver...');

      Center3.init();

      log('Initialize Edge3 Solver...');

      Edge3.initMvrot();
      Edge3.initRaw2Sym();
      readIntArr(Edge3.eprun, inStream);

      log('OK');

      Search.inited = true;
    }

    static saveTo(outStream) {
      if (!Search.inited) {
        Search.init();
      }
      writeIntArr2(Center1.ctsmv, outStream);
      writeIntArr(Edge3.eprun, outStream);
    }
  }

  Tools.r = new Random();

  function readIntArr(arr, inStream) {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = inStream.readInt();
    }
  }

  function writeIntArr(arr, outStream) {
    for (let i = 0; i < arr.length; i++) {
      outStream.writeInt(arr[i]);
    }
  }

  function readIntArr2(arr, inStream) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = 0; j < arr[i].length; j++) {
        arr[i][j] = inStream.readInt();
      }
    }
  }

  function writeIntArr2(arr, outStream) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = 0; j < arr[i].length; j++) {
        outStream.writeInt(arr[i][j]);
      }
    }
  }

  function setLogger(f) {
    logger = f;
  }

  function log() {
    if (logger) {
      logger.apply(null, arguments);
    }
  }

  return {
    Moves, Util, CenterCube, CornerCube, EdgeCube, Center1, Center2, Center3, Edge3,
    FullCube, Search, Tools, PriorityQueue, Random, setLogger
  };
})();

// ---------------------------------------------------------------------------
// Exports: browser globals + Node.js CommonJS.
// ---------------------------------------------------------------------------
global.threephase = threephase;
global.min2phase = min2phase;
global.DataInput = DataInput;
global.DataOutput = DataOutput;
threephase.min2phase = min2phase;
threephase.DataInput = DataInput;
threephase.DataOutput = DataOutput;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { min2phase, threephase, DataInput, DataOutput, Random };
}

})(typeof self !== 'undefined' ? self : this);
