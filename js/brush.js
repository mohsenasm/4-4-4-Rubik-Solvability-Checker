/*
 * brush.js — color brush UI and sticker-editing / state-commit helpers.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

function updateBrushUI() {
  document.querySelectorAll(".brush-btn[data-color]").forEach((btn) => {
    const isActive = selectedColor === btn.dataset.color;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
  const statusHtml = selectedColor
    ? (() => {
        const meta = COLOR_META.find((m) => m.code === selectedColor);
        return `Brush: <strong>${meta.code} ${meta.name} (${meta.face})</strong> — click a sticker to paint`;
      })()
    : `Mode: <strong>Cycle on Click</strong> (no color selected)`;
  document.querySelectorAll(".brush-status").forEach((el) => {
    el.innerHTML = statusHtml;
  });
}

function selectColor(code) {
  if (selectedColor === code) {
    selectedColor = null;
  } else if (COLORS.includes(code)) {
    selectedColor = code;
  }
  updateBrushUI();
}

function clearSelectedColor() {
  selectedColor = null;
  updateBrushUI();
}

function buildBrushBar() {
  const containers = document.querySelectorAll("[data-brush-buttons]");
  containers.forEach((container) => {
    container.innerHTML = "";
    for (const m of COLOR_META) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "brush-btn";
      btn.dataset.color = m.code;
      btn.setAttribute("aria-pressed", "false");
      btn.title = `Select ${m.code} ${m.name} (${m.face}) — hotkey ${m.code}`;
      btn.innerHTML = `<span class="swatch col-${m.code}"></span><span>${m.code} ${m.name} (${m.face})</span>`;
      btn.addEventListener("click", () => selectColor(m.code));
      container.appendChild(btn);
    }
  });
  document.querySelectorAll(".brush-deselect").forEach((btn) => {
    btn.addEventListener("click", clearSelectedColor);
  });
  updateBrushUI();
}

function commitStateChange() {
  stateInput.value = format6Rows(state);
  syncVisuals();
  runChecker();
  if (typeof onCubeStateMutated === "function") onCubeStateMutated();
}

function cycleSticker(index) {
  const cur = state[index];
  const pos = COLORS.indexOf(cur);
  const next = COLORS[(pos + 1) % COLORS.length];
  state[index] = next;
  commitStateChange();
}

function handleStickerClick(index) {
  if (selectedColor) {
    state[index] = selectedColor;
    commitStateChange();
  } else {
    cycleSticker(index);
  }
}
