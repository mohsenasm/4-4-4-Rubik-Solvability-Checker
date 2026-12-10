/*
 * main.js — wiring and app initialization. MUST be loaded last.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// ---- wire up ----------------------------------------------------------
solverDom.btnSolve.addEventListener("click", onSolveClick);
solverDom.btnFirst.addEventListener("click", onJumpToStart);
solverDom.btnPrev.addEventListener("click", onStepBackward);
solverDom.btnPlay.addEventListener("click", onPlayPause);
solverDom.btnNext.addEventListener("click", onStepForward);

  // --- Init ---
buildBrushBar();
cube3d.init(sceneBox);
build2DNet();
stateInput.value = format6Rows(state);
syncVisuals();
runChecker();
initGallery();
