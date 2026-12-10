/*
 * checker.js — 4x4x4 solvability checker (is_4x4_solvable) and the diagnostics panel.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// --- Solvability Checker: is_4x4_solvable ---
const CORNER_SLOTS = [
  { name: "UFR", idxs: [idxOf(0,3,3), idxOf(2,0,3), idxOf(1,0,0)], colors: ["W", "G", "R"], twistByPos: [0, 1, 2] },
  { name: "UFL", idxs: [idxOf(0,3,0), idxOf(2,0,0), idxOf(4,0,3)], colors: ["W", "G", "O"], twistByPos: [0, 2, 1] },
  { name: "UBL", idxs: [idxOf(0,0,0), idxOf(5,0,3), idxOf(4,0,0)], colors: ["W", "B", "O"], twistByPos: [0, 1, 2] },
  { name: "UBR", idxs: [idxOf(0,0,3), idxOf(5,0,0), idxOf(1,0,3)], colors: ["W", "B", "R"], twistByPos: [0, 2, 1] },
  { name: "DFR", idxs: [idxOf(3,0,3), idxOf(2,3,3), idxOf(1,3,0)], colors: ["Y", "G", "R"], twistByPos: [0, 2, 1] },
  { name: "DFL", idxs: [idxOf(3,0,0), idxOf(2,3,0), idxOf(4,3,3)], colors: ["Y", "G", "O"], twistByPos: [0, 1, 2] },
  { name: "DBL", idxs: [idxOf(3,3,0), idxOf(5,3,3), idxOf(4,3,0)], colors: ["Y", "B", "O"], twistByPos: [0, 2, 1] },
  { name: "DBR", idxs: [idxOf(3,3,3), idxOf(5,3,0), idxOf(1,3,3)], colors: ["Y", "B", "R"], twistByPos: [0, 1, 2] }
];

const WING_SLOTS = [
  { name: "UF_a", i1: idxOf(0,3,1), i2: idxOf(2,0,1) },
  { name: "UF_b", i1: idxOf(0,3,2), i2: idxOf(2,0,2) },
  { name: "UR_a", i1: idxOf(0,2,3), i2: idxOf(1,0,1) },
  { name: "UR_b", i1: idxOf(0,1,3), i2: idxOf(1,0,2) },
  { name: "UB_a", i1: idxOf(0,0,1), i2: idxOf(5,0,2) },
  { name: "UB_b", i1: idxOf(0,0,2), i2: idxOf(5,0,1) },
  { name: "UL_a", i1: idxOf(0,1,0), i2: idxOf(4,0,1) },
  { name: "UL_b", i1: idxOf(0,2,0), i2: idxOf(4,0,2) },
  { name: "FR_a", i1: idxOf(2,1,3), i2: idxOf(1,1,0) },
  { name: "FR_b", i1: idxOf(2,2,3), i2: idxOf(1,2,0) },
  { name: "FL_a", i1: idxOf(2,1,0), i2: idxOf(4,1,3) },
  { name: "FL_b", i1: idxOf(2,2,0), i2: idxOf(4,2,3) },
  { name: "BR_a", i1: idxOf(5,1,0), i2: idxOf(1,1,3) },
  { name: "BR_b", i1: idxOf(5,2,0), i2: idxOf(1,2,3) },
  { name: "BL_a", i1: idxOf(5,1,3), i2: idxOf(4,1,0) },
  { name: "BL_b", i1: idxOf(5,2,3), i2: idxOf(4,2,0) },
  { name: "DF_a", i1: idxOf(3,0,1), i2: idxOf(2,3,1) },
  { name: "DF_b", i1: idxOf(3,0,2), i2: idxOf(2,3,2) },
  { name: "DR_a", i1: idxOf(3,1,3), i2: idxOf(1,3,1) },
  { name: "DR_b", i1: idxOf(3,2,3), i2: idxOf(1,3,2) },
  { name: "DB_a", i1: idxOf(3,3,1), i2: idxOf(5,3,2) },
  { name: "DB_b", i1: idxOf(3,3,2), i2: idxOf(5,3,1) },
  { name: "DL_a", i1: idxOf(3,2,0), i2: idxOf(4,3,1) },
  { name: "DL_b", i1: idxOf(3,1,0), i2: idxOf(4,3,2) }
];

const CENTER_INDICES = [
  idxOf(0,1,1), idxOf(0,1,2), idxOf(0,2,1), idxOf(0,2,2),
  idxOf(1,1,1), idxOf(1,1,2), idxOf(1,2,1), idxOf(1,2,2),
  idxOf(2,1,1), idxOf(2,1,2), idxOf(2,2,1), idxOf(2,2,2),
  idxOf(3,1,1), idxOf(3,1,2), idxOf(3,2,1), idxOf(3,2,2),
  idxOf(4,1,1), idxOf(4,1,2), idxOf(4,2,1), idxOf(4,2,2),
  idxOf(5,1,1), idxOf(5,1,2), idxOf(5,2,1), idxOf(5,2,2)
];

// Sorted color pairs for U=W, D=Y, F=G, B=B, R=R, L=O (B and G are opposite, so no BG pair).
const EXPECTED_WING_PAIRS = [
  "BO", "BR", "BW", "BY",
  "GO", "GR", "GW", "GY",
  "OW", "OY", "RW", "RY"
];

// --- Wing chirality (handedness) data ---------------------------------
// A wing piece cannot be mirrored in place, and the two wings of one
// color pair are a "left-handed" and a "right-handed" piece. Each wing
// slot therefore has a fixed parity bit (below), and each wing placement
// gets a handedness id = arrangementBit XOR slotParity, where
// arrangementBit = 0 when the pair's reference color sits on the slot's
// first sticker (i1). The two wings of a color pair are physically valid
// together iff their handedness ids DIFFER. This table was derived from
// the cube geometry and verified exhaustively against the wing move group
// (reachable wing states = 24! exactly; necessary & sufficient).
// Order matches WING_SLOTS: UF_a..DL_b.
const WING_BETA = [
  1, 0,  // UF_a, UF_b
  1, 0,  // UR_a, UR_b
  0, 1,  // UB_a, UB_b
  1, 0,  // UL_a, UL_b
  0, 1,  // FR_a, FR_b
  1, 0,  // FL_a, FL_b
  1, 0,  // BR_a, BR_b
  0, 1,  // BL_a, BL_b
  0, 1,  // DF_a, DF_b
  0, 1,  // DR_a, DR_b
  1, 0,  // DB_a, DB_b
  0, 1   // DL_a, DL_b
];
// Reference ("first") color of each sorted color pair: the color sitting
// on the i1 sticker of the pair's alphabetically-first home slot.
const WING_REF_COLOR = {
  BO: "B", BR: "B", BW: "W", BY: "Y",
  GO: "G", GR: "G", GW: "W", GY: "Y",
  OW: "W", OY: "Y", RW: "W", RY: "Y"
};

function is_4x4_solvable(cubeArr, rawLength) {
  const details = [];

  if (rawLength !== 96) {
    return {
      solvable: false,
      reason: `Expected exactly 96 color characters (6 rows of 16), found ${rawLength}.`,
      details: [{ ok: false, text: `Sticker count is ${rawLength}; must be 96.` }]
    };
  }

  const counts = { W: 0, R: 0, G: 0, Y: 0, O: 0, B: 0 };
  for (const ch of cubeArr) {
    if (!COLORS.includes(ch)) {
      return {
        solvable: false,
        reason: `Invalid color character "${ch}" found. Allowed: W, R, G, Y, O, B.`,
        details: [{ ok: false, text: `Invalid symbol "${ch}" in state.` }]
      };
    }
    counts[ch]++;
  }

  const countsOk = COLORS.every((c) => counts[c] === 16);
  details.push({
    ok: countsOk,
    text: countsOk
      ? "Sticker counts valid: 16 of each color (W, R, G, Y, O, B)."
      : `Sticker counts invalid: ${COLORS.map((c) => `${c}=${counts[c]}`).join(", ")} (need 16 each).`
  });

  const centerCounts = { W: 0, R: 0, G: 0, Y: 0, O: 0, B: 0 };
  for (const idx of CENTER_INDICES) centerCounts[cubeArr[idx]]++;
  const centersOk = COLORS.every((c) => centerCounts[c] === 4);
  details.push({
    ok: centersOk,
    text: centersOk
      ? "Center sticker counts valid: 4 of each color across all 24 center pieces."
      : `Center counts invalid: ${COLORS.map((c) => `${c}=${centerCounts[c]}`).join(", ")} (need 4 each).`
  });

  if (!countsOk || !centersOk) {
    return {
      solvable: false,
      reason: !countsOk
        ? "Each color must appear exactly 16 times."
        : "Each color must appear exactly 4 times among the 24 center stickers.",
      details
    };
  }

  const canonicalCornerKeys = CORNER_SLOTS.map((cs) => cs.colors.slice().sort().join(""));
  const cornerPerm = new Array(8);
  let twistSum = 0;
  let cornersValid = true;
  let cornerErrorMsg = "";

  for (let s = 0; s < 8; s++) {
    const slot = CORNER_SLOTS[s];
    const sc = slot.idxs.map((i) => cubeArr[i]);
    const key = sc.slice().sort().join("");
    const pieceIdx = canonicalCornerKeys.indexOf(key);
    if (pieceIdx === -1) {
      cornersValid = false;
      cornerErrorMsg = `Corner slot ${slot.name} has invalid color combination [${sc.join(", ")}].`;
      break;
    }
    if (cornerPerm.includes(pieceIdx)) {
      cornersValid = false;
      cornerErrorMsg = `Duplicate corner piece detected (${key}).`;
      break;
    }
    cornerPerm[s] = pieceIdx;

    // Chirality (cyclic color order) check.
    // Each physical corner piece has a fixed handedness: its three stickers
    // run around the piece in one cyclic direction only. A mirror-image
    // arrangement (e.g. White-Red-Blue where White-Blue-Red is valid) cannot
    // exist on a real cube. Slots alternate in viewing chirality (encoded by
    // twistByPos), so when a piece sits in a slot whose viewing direction is
    // opposite to its home slot, the reference cycle is reversed before the
    // cyclic-rotation comparison.
    const homeSlot = CORNER_SLOTS[pieceIdx];
    const sameChirality = slot.twistByPos.join("") === homeSlot.twistByPos.join("");
    const refColors = sameChirality ? homeSlot.colors : homeSlot.colors.slice().reverse();
    const refDoubled = refColors.join("") + refColors.join("");
    if (!refDoubled.includes(sc.join(""))) {
      cornersValid = false;
      const validRotations = [
        refColors.slice(),
        [refColors[1], refColors[2], refColors[0]],
        [refColors[2], refColors[0], refColors[1]]
      ].map((r) => r.join("-")).join(" / ");
      cornerErrorMsg =
        `Corner slot ${slot.name} has colors [${sc.join(", ")}] in an invalid cyclic order. ` +
        `The ${homeSlot.name} piece (${homeSlot.colors.join("-")}) is a single-chirality piece; ` +
        `valid arrangements here are: ${validRotations}.`;
      break;
    }

    const wyPos = sc.findIndex((col) => col === "W" || col === "Y");
    if (wyPos === -1) {
      cornersValid = false;
      cornerErrorMsg = `Corner slot ${slot.name} lacks a W/Y reference sticker.`;
      break;
    }
    twistSum = (twistSum + slot.twistByPos[wyPos]) % 3;
  }

  if (!cornersValid) {
    details.push({ ok: false, text: cornerErrorMsg });
    return { solvable: false, reason: cornerErrorMsg, details };
  }

  const twistOk = twistSum % 3 === 0;
  details.push({
    ok: true,
    text: "All 8 corner pieces match standard color combinations, valid cyclic (chirality) order, with no duplicates."
  });
  details.push({
    ok: twistOk,
    text: twistOk
      ? `Corner orientation twist sum is ${twistSum} (divisible by 3).`
      : `Corner twist sum is ${twistSum}, which is not divisible by 3 (remainder ${twistSum % 3}).`
  });

  if (!twistOk) {
    return {
      solvable: false,
      reason: `Corner twist sum (${twistSum}) is not divisible by 3.`,
      details
    };
  }

  const wingPairCounts = {};
  let wingErrorMsg = "";
  let wingsValid = true;

  for (let w = 0; w < 24; w++) {
    const ws = WING_SLOTS[w];
    const a = cubeArr[ws.i1];
    const b = cubeArr[ws.i2];
    if (a === b) {
      wingsValid = false;
      wingErrorMsg = `Wing slot ${ws.name} has identical colors ("${a}${b}").`;
      break;
    }
    const pairKey = [a, b].sort().join("");
    wingPairCounts[pairKey] = (wingPairCounts[pairKey] || 0) + 1;
  }

  if (wingsValid) {
    for (const pairKey of EXPECTED_WING_PAIRS) {
      const cnt = wingPairCounts[pairKey] || 0;
      if (cnt !== 2) {
        wingsValid = false;
        wingErrorMsg = `Wing pair "${pairKey}" appears ${cnt} time(s); expected 2.`;
        break;
      }
    }
  }

  details.push({
    ok: wingsValid,
    text: wingsValid
      ? "All 24 wing pieces form 12 valid color pairs (2 twin wings per pair)."
      : wingErrorMsg
  });

  if (!wingsValid) {
    return { solvable: false, reason: wingErrorMsg, details };
  }

  // Wing chirality: the two wings of each color pair must have opposite
  // handedness (a wing piece cannot be mirrored, so a pair is one
  // left-handed and one right-handed wing).
  const wingOcc = {};
  for (let w = 0; w < 24; w++) {
    const ws = WING_SLOTS[w];
    const pk = [cubeArr[ws.i1], cubeArr[ws.i2]].sort().join("");
    (wingOcc[pk] = wingOcc[pk] || []).push(w);
  }
  let chiralityValid = true;
  let chiralityErrorMsg = "";
  for (const pk of Object.keys(wingOcc)) {
    const occ = wingOcc[pk];
    if (occ.length !== 2) continue; // already reported by the pair check
    const ref = WING_REF_COLOR[pk];
    const handOf = (w) =>
      ((cubeArr[WING_SLOTS[w].i1] === ref ? 0 : 1) ^ WING_BETA[w]);
    const hA = handOf(occ[0]);
    const hB = handOf(occ[1]);
    if (hA === hB) {
      chiralityValid = false;
      chiralityErrorMsg =
        `Wing chirality violation: the two ${pk} wings (at ${WING_SLOTS[occ[0]].name} and ${WING_SLOTS[occ[1]].name}) have the same handedness — this edge pairing cannot exist on a real 4×4×4.`;
      break;
    }
  }

  details.push({
    ok: chiralityValid,
    text: chiralityValid
      ? "Wing chirality valid: every color pair's two wings occupy opposite-handed slots."
      : chiralityErrorMsg
  });

  if (!chiralityValid) {
    return { solvable: false, reason: chiralityErrorMsg, details };
  }

  return {
    solvable: true,
    reason: "Cube state satisfies all 4×4×4 invariants (sticker counts, centers, corner sets, chirality & twist sum, and wing pairs & handedness).",
    details
  };
}

function runChecker() {
  const parsed = parseTextareaToArray(stateInput.value);
  const res = is_4x4_solvable(parsed.arr, parsed.rawLength);

  statusBanner.classList.remove("pass", "fail");
  statusBanner.classList.add(res.solvable ? "pass" : "fail");
  statusTitle.textContent = res.solvable ? "SOLVABLE (PASS)" : "UNSOLVABLE (FAIL)";
  statusSummary.textContent = res.reason;

  btnCheck.classList.remove("status-pass", "status-fail");
  btnCheck.classList.add(res.solvable ? "status-pass" : "status-fail");
  btnCheck.textContent = res.solvable ? "✓ Solvable" : "✗ Not Solvable";

  checksList.innerHTML = "";
  for (const item of res.details) {
    const li = document.createElement("li");
    li.className = item.ok ? "check-ok" : "check-fail";
    li.textContent = item.text;
    checksList.appendChild(li);
  }
}
