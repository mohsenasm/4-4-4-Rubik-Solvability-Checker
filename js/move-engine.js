/*
 * move-engine.js — 4x4x4 move engine used for scrambling and by the solver's solution player.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// --- 4x4x4 Move Engine (for realistic scrambling) ---
function rotateFaceCW(arr, f) {
  const copy = arr.slice();
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      arr[idxOf(f, c, 3 - r)] = copy[idxOf(f, r, c)];
    }
  }
}

function applyMoveCW(arr, move) {
  const base = move[0].toUpperCase();
  const isInner = move[0] === move[0].toLowerCase();
  const copy = arr.slice();

  if (base === "R") {
    if (!isInner) rotateFaceCW(arr, 1);
    const col = isInner ? 2 : 3;
    for (let i = 0; i < 4; i++) {
      arr[idxOf(5, 3 - i, 3 - col)] = copy[idxOf(0, i, col)];
      arr[idxOf(3, 3 - i, col)] = copy[idxOf(5, i, 3 - col)];
      arr[idxOf(2, i, col)] = copy[idxOf(3, i, col)];
      arr[idxOf(0, i, col)] = copy[idxOf(2, i, col)];
    }
  } else if (base === "L") {
    if (!isInner) rotateFaceCW(arr, 4);
    const col = isInner ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      arr[idxOf(2, i, col)] = copy[idxOf(0, i, col)];
      arr[idxOf(3, i, col)] = copy[idxOf(2, i, col)];
      arr[idxOf(5, 3 - i, 3 - col)] = copy[idxOf(3, i, col)];
      arr[idxOf(0, i, col)] = copy[idxOf(5, 3 - i, 3 - col)];
    }
  } else if (base === "U") {
    if (!isInner) rotateFaceCW(arr, 0);
    const row = isInner ? 1 : 0;
    for (let c = 0; c < 4; c++) {
      arr[idxOf(4, row, c)] = copy[idxOf(2, row, c)];
      arr[idxOf(5, row, c)] = copy[idxOf(4, row, c)];
      arr[idxOf(1, row, c)] = copy[idxOf(5, row, c)];
      arr[idxOf(2, row, c)] = copy[idxOf(1, row, c)];
    }
  } else if (base === "D") {
    if (!isInner) rotateFaceCW(arr, 3);
    const row = isInner ? 2 : 3;
    for (let c = 0; c < 4; c++) {
      arr[idxOf(1, row, c)] = copy[idxOf(2, row, c)];
      arr[idxOf(5, row, c)] = copy[idxOf(1, row, c)];
      arr[idxOf(4, row, c)] = copy[idxOf(5, row, c)];
      arr[idxOf(2, row, c)] = copy[idxOf(4, row, c)];
    }
  } else if (base === "F") {
    if (!isInner) rotateFaceCW(arr, 2);
    const k = isInner ? 1 : 0;
    // Fix: F/Fw previously cycled the back-adjacent columns of R/L instead of
    // the front-adjacent ones, which made engine scrambles unsolvable.
    for (let i = 0; i < 4; i++) {
      arr[idxOf(1, i, k)] = copy[idxOf(0, 3 - k, i)];
      arr[idxOf(3, k, 3 - i)] = copy[idxOf(1, i, k)];
      arr[idxOf(4, 3 - i, 3 - k)] = copy[idxOf(3, k, 3 - i)];
      arr[idxOf(0, 3 - k, i)] = copy[idxOf(4, 3 - i, 3 - k)];
    }
  } else if (base === "B") {
    if (!isInner) rotateFaceCW(arr, 5);
    const k = isInner ? 1 : 0;
    // Fix: two of the four B transfers had reversed row order, which made
    // engine scrambles unsolvable.
    for (let i = 0; i < 4; i++) {
      arr[idxOf(4, 3 - i, k)] = copy[idxOf(0, k, i)];
      arr[idxOf(3, 3 - k, 3 - i)] = copy[idxOf(4, 3 - i, k)];
      arr[idxOf(1, i, 3 - k)] = copy[idxOf(3, 3 - k, 3 - i)];
      arr[idxOf(0, k, i)] = copy[idxOf(1, i, 3 - k)];
    }
  }
}

function applyMove(arr, moveStr) {
  const base = moveStr[0];
  const mod = moveStr.slice(1);
  const turns = mod === "2" ? 2 : mod === "'" ? 3 : 1;
  for (let t = 0; t < turns; t++) applyMoveCW(arr, base);
}

function randomScramble(turnsCount = 28) {
  const axes = ["U", "R", "F", "D", "L", "B", "u", "r", "f", "d", "l", "b"];
  const mods = ["", "'", "2"];
  const arr = getSolvedState();
  let prevAxis = "";
  for (let i = 0; i < turnsCount; i++) {
    let ax;
    do {
      ax = axes[Math.floor(Math.random() * axes.length)];
    } while (ax.toUpperCase() === prevAxis);
    prevAxis = ax.toUpperCase();
    const mod = mods[Math.floor(Math.random() * mods.length)];
    applyMove(arr, ax + mod);
  }
  return arr;
}
