/*
 * views.js — 2D net rendering and the shared visual sync. The interactive 3D
 * cube itself lives in cube3d.js (three.js), initialized from main.js.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// Build 2D Net in standard cross-like grid (4 cols x 3 rows)
function build2DNet() {
  netGrid.innerHTML = "";
  const layout = [
    [null, 0, null, null], // U = 0
    [4, 2, 1, 5],       // L = 4, F = 2, R = 1, B = 5
    [null, 3, null, null]  // D = 3
  ];
  const faceNames = ["Up (U)", "Right (R)", "Front (F)", "Down (D)", "Left (L)", "Back (B)"];

  for (let gr = 0; gr < 3; gr++) {
    for (let gc = 0; gc < 4; gc++) {
      const f = layout[gr][gc];
      if (f === null) {
        const empty = document.createElement("div");
        empty.className = "net-slot-empty";
        netGrid.appendChild(empty);
        continue;
      }
      const box = document.createElement("div");
      box.className = "face-2d-box";
      const lbl = document.createElement("div");
      lbl.className = "face-2d-label";
      lbl.innerHTML = `<span>${faceNames[f]}</span><span>${SOLVED_FACE_COLOR[FACES[f]]}</span>`;
      box.appendChild(lbl);

      const g4 = document.createElement("div");
      g4.className = "grid-4x4";
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          const idx = idxOf(f, r, c);
          const cell = document.createElement("div");
          cell.className = "sticker-2d col-W";
          cell.textContent = "W";
          cell.title = `${FACES[f]}[${r},${c}] — click to paint selected color or cycle`;
          cell.addEventListener("click", () => handleStickerClick(idx));
          g4.appendChild(cell);
          stickers2D[idx] = cell;
        }
      }
      box.appendChild(g4);
      netGrid.appendChild(box);
    }
  }
}

function applyColorClass(el, ch) {
  for (const c of COLORS) el.classList.remove("col-" + c);
  el.classList.remove("col-X");
  if (COLORS.includes(ch)) {
    el.classList.add("col-" + ch);
  } else {
    el.classList.add("col-X");
  }
}

function syncVisuals() {
  for (let i = 0; i < 96; i++) {
    const ch = state[i] || "X";
    applyColorClass(stickers2D[i], ch);
    stickers2D[i].textContent = ch;
  }
  cube3d.setStickerColors(state);
  const compactLen = stateInput.value.replace(/\s+/g, "").length;
  charCount.textContent = `${compactLen} / 96 stickers`;
}
