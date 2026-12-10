/*
 * cube-state.js — cube constants, indexing helper and 6-row state parsing.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

const FACES = ["U", "R", "F", "D", "L", "B"];
const COLORS = ["W", "R", "G", "Y", "O", "B"];
const COLOR_META = [
  { code: "W", name: "White", face: "U" },
  { code: "R", name: "Red", face: "R" },
  { code: "G", name: "Green", face: "F" },
  { code: "Y", name: "Yellow", face: "D" },
  { code: "O", name: "Orange", face: "L" },
  { code: "B", name: "Blue", face: "B" }
];
const SOLVED_FACE_COLOR = { U: "W", R: "R", F: "G", D: "Y", L: "O", B: "B" };

// Index helper: faceIndex (0..5), r (0..3), c (0..3) -> 0..95
const idxOf = (f, r, c) => f * 16 + r * 4 + c;

function getSolvedState() {
  const arr = new Array(96);
  for (let f = 0; f < 6; f++) {
    const col = SOLVED_FACE_COLOR[FACES[f]];
    for (let i = 0; i < 16; i++) arr[f * 16 + i] = col;
  }
  return arr;
}

function format6Rows(arr) {
  const rows = [];
  for (let f = 0; f < 6; f++) {
    rows.push(arr.slice(f * 16, f * 16 + 16).join(""));
  }
  return rows.join("\n");
}

function parseTextareaToArray(text) {
  const cleaned = text.replace(/\s+/g, "").toUpperCase();
  const arr = new Array(96).fill("X");
  for (let i = 0; i < Math.min(96, cleaned.length); i++) {
    const ch = cleaned[i];
    arr[i] = COLORS.includes(ch) ? ch : ch;
  }
  return { arr, rawLength: cleaned.length };
}

let state = getSolvedState();
let selectedColor = null;
