/*
 * events.js — global keyboard shortcuts, state input and toolbar event listeners.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// --- Event Listeners ---
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const active = document.activeElement;
  const isTyping = active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT" || active.isContentEditable);
  if (isTyping) return;

  if (e.key === "Escape") {
    if (selectedColor !== null) {
      clearSelectedColor();
    }
    return;
  }

  const upper = e.key.toUpperCase();
  if (COLORS.includes(upper)) {
    e.preventDefault();
    selectColor(upper);
  }
});

stateInput.addEventListener("input", () => {
  // Console-style shortcut: typing "test" in the state box runs the
  // unsolvable test cases, then restores a clean blank state (all X).
  // Note: the intermediate keystrokes "t", "te", "tes" corrupt `state`,
  // so we must NOT restore from `state` here — build a fresh blank array.
  if (stateInput.value.trim().toLowerCase() === "test") {
    state = new Array(96).fill("X");
    stateInput.value = format6Rows(state);
    syncVisuals();
    runChecker();
    showUnsolvableTests();
    return;
  }
  const parsed = parseTextareaToArray(stateInput.value);
  state = parsed.arr;
  syncVisuals();
  runChecker();
});

document.getElementById("btnReset").addEventListener("click", () => {
  state = getSolvedState();
  commitStateChange();
});

document.getElementById("btnScramble").addEventListener("click", () => {
  state = randomScramble(28);
  commitStateChange();
});

btnCheck.addEventListener("click", () => {
  document.getElementById("diagnosticsCard").scrollIntoView({ behavior: "smooth", block: "start" });
});
