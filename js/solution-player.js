/*
 * solution-player.js — solution parsing, playback controls and the move
 * geometry used by the three.js turn animations in cube3d.js.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// One clockwise quarter turn of each face, as a rotation about the cube center
// in the app's CSS scene coordinates (x right, y down, z front) — consumed by
// cube3d.js, which mirrors them into the three.js world at the boundary.
const MOVE_ROT = {
  U: { axis: [0, 1, 0], angle: -90 },
  D: { axis: [0, 1, 0], angle: 90 },
  R: { axis: [1, 0, 0], angle: 90 },
  L: { axis: [1, 0, 0], angle: -90 },
  F: { axis: [0, 0, 1], angle: 90 },
  B: { axis: [0, 0, 1], angle: -90 }
};
const ROT_TOKEN_ROT = {
  y: { axis: [0, 1, 0], angle: -90 },
  x: { axis: [1, 0, 0], angle: 90 },
  z: { axis: [0, 0, 1], angle: 90 }
};
// A whole-cube rotation equals all four layers turning in the same direction:
// y = U u d' D'   x = R r l' L'   z = F f b' B'  (in this app's move letters)
const ROT_LAYERS = { x: ["R", "r", "l", "L"], y: ["U", "u", "d", "D"], z: ["F", "f", "b", "B"] };
const ROT_LAYER_SIGN = [1, 1, -1, -1];

// ---- solution model ---------------------------------------------------
// Parses the solver output (e.g. "R Uw' F2 … y' z") into playable steps:
//  - face turns (U/R/F/D/L/B, optionally wide "Uw", with ' or 2)
//  - whole-cube rotations (x/y/z) at the end, which re-orient the solved cube
function buildSteps(solString) {
  const tokens = solString.trim().split(/\s+/).filter(Boolean);
  const steps = [];
  for (const tok of tokens) {
    let m = tok.match(/^([URFDLB])w?([2'])?$/);
    if (m) {
      const face = m[1];
      const suffix = m[2] || "";
      const turns = suffix === "2" ? 2 : suffix === "'" ? 3 : 1;
      const appTokens = [];
      if (tok.includes("w")) {
        appTokens.push(face + suffix, face.toLowerCase() + suffix);
      } else {
        appTokens.push(face + suffix);
      }
      const letters = tok.includes("w") ? [face, face.toLowerCase()] : [face];
      const movedSet = unionMoved(letters);
      steps.push({
        kind: "turn", token: tok, appTokens, turns, movedSet,
        axis: MOVE_ROT[face].axis,
        angle: MOVE_ROT[face].angle * (turns === 3 ? -1 : turns)
      });
      continue;
    }
    m = tok.match(/^([xyz])([2'])?$/);
    if (m) {
      const axis = m[1];
      const suffix = m[2] || "";
      const turns = suffix === "2" ? 2 : suffix === "'" ? 3 : 1;
      const appTokens = [];
      for (let li = 0; li < 4; li++) {
        const raw = ((ROT_LAYER_SIGN[li] * turns) % 4 + 4) % 4;
        const sfx = raw === 1 ? "" : raw === 2 ? "2" : "'";
        appTokens.push(ROT_LAYERS[axis][li] + sfx);
      }
      steps.push({
        kind: "rot", token: tok, appTokens, turns, movedSet: null, /* all 96 */
        axis: ROT_TOKEN_ROT[axis].axis,
        angle: ROT_TOKEN_ROT[axis].angle * (turns === 3 ? -1 : turns)
      });
      continue;
    }
    // unknown token — ignore defensively
  }
  return { tokens, steps };
}

function unionMoved(letters) {
  const set = new Set();
  for (const L of letters) {
    for (const i of movedStickers(L)) set.add(i);
  }
  return Array.from(set);
}

const MOVED_STICKERS_CACHE = {};
function movedStickers(letter) {
  if (MOVED_STICKERS_CACHE[letter]) return MOVED_STICKERS_CACHE[letter];
  const marker = Array.from({ length: 96 }, (_, i) => i);
  applyMoveCW(marker, letter);
  const set = [];
  for (let i = 0; i < 96; i++) {
    if (marker[i] !== i) set.push(i);
  }
  MOVED_STICKERS_CACHE[letter] = set;
  return set;
}

// ---- 3D turn animation engine ----------------------------------------
// The turn/pivot animations are rendered by cube3d.js (three.js). The
// cube3d.animateStickerTurn / animatePivotTurn promises keep the original
// contract: they resolve with a truthy handle at the final frame (transforms
// still applied), or null when superseded — the caller then skips the state
// commit and the cube snaps back cleanly.

// ---- solution player --------------------------------------------------
const player = {
  active: false,
  steps: [],
  tokens: [],
  initialState: null,
  pos: 0,
  playing: false,
  busy: false,
  lock: false // player-triggered state updates must not invalidate it
};

function playerSetStateTo(k) {
  player.lock = true;
  try {
    const s = player.initialState.slice();
    for (let i = 0; i < k; i++) {
      for (const tok of player.steps[i].appTokens) applyMove(s, tok);
    }
    state = s;
    commitStateChange();
  } finally {
    player.lock = false;
  }
}

function onCubeStateMutated() {
  if (player.lock) return;
  if (player.active) {
    stopPlayback();
    invalidatePlayer();
  }
}

function invalidatePlayer() {
  if (!player.active) return;
  player.active = false;
  player.playing = false;
  player.steps = [];
  player.tokens = [];
  player.initialState = null;
  player.pos = 0;
  solverDom.solutionPanel.hidden = true;
}

function stopPlayback() {
  player.playing = false;
  cube3d.cancelTurn(); // cancel any in-flight animation
  updatePlayerUI();
}

function setupSolution(solString, solveMs, wallMs) {
  const { tokens, steps } = buildSteps(solString);
  player.active = true;
  player.steps = steps;
  player.tokens = tokens;
  player.initialState = state.slice();
  player.pos = 0;
  player.playing = false;
  player.busy = false;
  setSolveStatus("Solved — use the player below to watch the solution (play, step forward / backward).");

  const moveCount = steps.filter(s => s.kind === "turn").length;
  const rotCount = steps.length - moveCount;
  solverDom.solutionPanel.hidden = false;
  solverDom.solutionText.textContent = solString.trim();
  solverDom.solutionMeta.textContent = moveCount === 0
    ? "This cube is already solved." + (rotCount ? " (only an orientation adjustment is needed)" : "")
    : "Solved in " + (solveMs / 1000).toFixed(2) + " s — " + moveCount + " moves"
      + (rotCount ? " + orientation" : "")
      + (wallMs > solveMs + 400 ? " (incl. " + ((wallMs - solveMs) / 1000).toFixed(1) + " s one-time setup)" : "");
  renderMoveChips();
  updatePlayerUI();
  solverDom.solutionPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderMoveChips() {
  solverDom.moveChips.innerHTML = "";
  player.steps.forEach((step, i) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "move-chip" + (step.kind === "rot" ? " rotation" : "");
    chip.textContent = step.token;
    chip.title = "Jump to position " + (i + 1) + " of " + player.steps.length;
    chip.addEventListener("click", () => onChipJump(i + 1));
    solverDom.moveChips.appendChild(chip);
  });
}

function updatePlayerUI() {
  const n = player.steps.length;
  const pos = player.pos;
  solverDom.playerPos.textContent = pos + " / " + n;
  solverDom.btnFirst.disabled = !player.active || pos === 0 || player.busy;
  solverDom.btnPrev.disabled = !player.active || pos === 0 || player.busy;
  solverDom.btnNext.disabled = !player.active || pos >= n || player.busy;
  solverDom.btnPlay.disabled = !player.active || pos >= n;
  solverDom.btnPlayIconPlay.hidden = player.playing;
  solverDom.btnPlayIconPause.hidden = !player.playing;
  const chips = solverDom.moveChips.children;
  for (let i = 0; i < chips.length; i++) {
    chips[i].classList.toggle("done", i < pos);
    chips[i].classList.toggle("current", i === pos && pos < n);
  }
}

function stepDuration(turns) {
  const base = Number(solverDom.playerSpeed.value) || 300;
  return Math.round(base * (turns === 2 ? 1.65 : 1));
}

async function stepForwardInternal() {
  const step = player.steps[player.pos];
  const isRot = step.kind === "rot";
  if (!isRot) cube3d.setTurnFacesTransparent(step.token[0], true);
  const els = isRot
    ? await cube3d.animatePivotTurn(step.axis, step.angle, stepDuration(step.turns))
    : await cube3d.animateStickerTurn(step.movedSet, step.axis, step.angle, stepDuration(step.turns));
  if (els === null) { // superseded
    if (!isRot) cube3d.setTurnFacesTransparent(step.token[0], false);
    return false;
  }
  // apply the move to the sticker state and clear the animation atomically
  player.lock = true;
  try {
    for (const tok of step.appTokens) applyMove(state, tok);
    commitStateChange();
  } finally {
    player.lock = false;
  }
  if (isRot) cube3d.finishPivotTurn();
  else {
    cube3d.clearAnimated(els);
    cube3d.setTurnFacesTransparent(step.token[0], false);
  }
  player.pos++;
  return true;
}

async function stepBackwardInternal() {
  const step = player.steps[player.pos - 1];
  const isRot = step.kind === "rot";
  if (!isRot) cube3d.setTurnFacesTransparent(step.token[0], true);
  const els = isRot
    ? await cube3d.animatePivotTurn(step.axis, -step.angle, stepDuration(step.turns))
    : await cube3d.animateStickerTurn(step.movedSet, step.axis, -step.angle, stepDuration(step.turns));
  if (els === null) {
    if (!isRot) cube3d.setTurnFacesTransparent(step.token[0], false);
    return false;
  }
  playerSetStateTo(player.pos - 1);
  if (isRot) cube3d.finishPivotTurn();
  else {
    cube3d.clearAnimated(els);
    cube3d.setTurnFacesTransparent(step.token[0], false);
  }
  player.pos--;
  return true;
}

async function onStepForward() {
  if (player.busy || !player.active || player.pos >= player.steps.length) return;
  player.busy = true;
  try {
    await stepForwardInternal();
  } finally {
    player.busy = false;
  }
  updatePlayerUI();
}

async function onStepBackward() {
  if (player.busy || !player.active || player.pos === 0) return;
  player.busy = true;
  try {
    await stepBackwardInternal();
  } finally {
    player.busy = false;
  }
  updatePlayerUI();
}

function onJumpToStart() {
  if (player.busy || !player.active) return;
  stopPlayback();
  cube3d.cancelTurn();
  playerSetStateTo(0);
  player.pos = 0;
  updatePlayerUI();
}

function onChipJump(k) {
  if (player.busy || !player.active || k === player.pos) return;
  stopPlayback();
  cube3d.cancelTurn();
  playerSetStateTo(k);
  player.pos = k;
  updatePlayerUI();
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Scroll only when the 3D scene is (mostly) out of view, so following the
// playback never makes the page jump around unnecessarily.
function ensureSceneVisible() {
  const r = sceneBox.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight;
  const visible = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
  if (visible < Math.min(r.height, vh) * 0.6) {
    sceneBox.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

async function onPlayPause() {
  if (player.playing) {
    stopPlayback();
    return;
  }
  if (!player.active || player.pos >= player.steps.length) return;
  player.playing = true;
  updatePlayerUI();
  ensureSceneVisible();
  while (player.playing && player.pos < player.steps.length) {
    player.busy = true;
    let ok;
    try {
      ok = await stepForwardInternal();
    } finally {
      player.busy = false;
    }
    if (!ok) { updatePlayerUI(); return; } // superseded: refresh, so buttons don't stay stale-disabled
    updatePlayerUI();
    if (!player.playing || player.pos >= player.steps.length) break;
    await sleep(45);
  }
  if (player.playing && player.pos >= player.steps.length) {
    player.playing = false;
  }
  updatePlayerUI();
}

// ---- copy button ------------------------------------------------------
solverDom.btnCopy.addEventListener("click", async () => {
  const text = solverDom.solutionText.textContent;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    solverDom.btnCopy.textContent = "Copied!";
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    solverDom.btnCopy.textContent = "Copied!";
  }
  setTimeout(() => { solverDom.btnCopy.textContent = "Copy"; }, 1200);
});
