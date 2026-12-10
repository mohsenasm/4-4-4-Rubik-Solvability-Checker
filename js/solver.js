/*
 * solver.js — TPR-4x4x4-Solver integration: Solve button, Web Worker client and progress UI.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// =====================================================================
// --- TPR-4x4x4-Solver integration (Solve button + solution player) ---
// The solver itself is a 1:1 JavaScript port of cs0x7f/TPR-4x4x4-Solver
// (js/threephase.js, loaded in a Web Worker). Its ~10.5 MB of lookup
// tables are served from data/ as gzipped threephase.data.gz +
// twophase.data.gz (produced by tools/generate-solver-data.mjs) and are
// downloaded on demand on the first Solve click.
// =====================================================================
const SOLVER_FACE_LETTER = { W: "U", R: "R", G: "F", Y: "D", O: "L", B: "B" };

const solverDom = {
  btnSolve: document.getElementById("btnSolve"),
  status: document.getElementById("solveStatus"),
  progressWrap: document.getElementById("solveProgressWrap"),
  progressBar: document.getElementById("solveProgressBar"),
  progressText: document.getElementById("solveProgressText"),
  solutionPanel: document.getElementById("solutionPanel"),
  solutionMeta: document.getElementById("solutionMeta"),
  solutionText: document.getElementById("solutionText"),
  btnCopy: document.getElementById("btnCopySolution"),
  playerBar: document.getElementById("playerBar"),
  btnFirst: document.getElementById("btnPlayerFirst"),
  btnPrev: document.getElementById("btnPlayerPrev"),
  btnPlay: document.getElementById("btnPlayerPlay"),
  btnPlayIconPlay: document.getElementById("btnPlayerPlayIconPlay"),
  btnPlayIconPause: document.getElementById("btnPlayerPlayIconPause"),
  btnNext: document.getElementById("btnPlayerNext"),
  playerPos: document.getElementById("playerPos"),
  playerSpeed: document.getElementById("playerSpeed"),
  moveChips: document.getElementById("moveChips")
};

// ---- worker client --------------------------------------------------
// Hardened against the "second solve hangs forever" failure mode:
//  - if the worker crashes or is OOM-killed (onerror), it is marked dead
//    and the next solve transparently starts a fresh worker (data comes
//    from the browser cache, so the restart is fast);
//  - a watchdog kills + replaces the worker if it goes silent for too
//    long (stuck search or dead worker), retrying the solve once.
const SOLVER_WATCHDOG_MS = 40000; // real solves finish in ~1-3 s
const solverClient = {
  worker: null,
  ready: false,
  solveId: 0,
  _initPromise: null,
  _initRes: null,
  _initRej: null,
  _solveWaiter: null,
  _lastActivity: 0,
  _watchdogTimer: null,
  downloads: {},

  connect() {
    if (this.worker) return this.worker;
    const w = new Worker("js/solver-worker.js");
    w.onmessage = (e) => { this._noteActivity(); this.onMessage(e.data); };
    w.onerror = (e) => this._workerDied(new Error("Worker error: " + (e.message || "unknown")));
    w.onmessageerror = () => this._workerDied(new Error("Worker message could not be deserialized"));
    this.worker = w;
    return w;
  },

  _noteActivity() {
    this._lastActivity = Date.now();
  },

  _startWatchdog() {
    this._stopWatchdog();
    this._lastActivity = Date.now();
    this._watchdogTimer = setInterval(() => {
      if (Date.now() - this._lastActivity > SOLVER_WATCHDOG_MS) {
        const err = new Error("The solver stopped responding.");
        err.watchdog = true;
        this._workerDied(err);
      }
    }, 2500);
  },

  _stopWatchdog() {
    if (this._watchdogTimer) {
      clearInterval(this._watchdogTimer);
      this._watchdogTimer = null;
    }
  },

  // The worker crashed or was killed: tear it down so the next operation
  // transparently reconnects a fresh one.
  _workerDied(err) {
    this._stopWatchdog();
    if (this.worker) {
      try { this.worker.terminate(); } catch (_) { /* already gone */ }
    }
    this.worker = null;
    this.ready = false;
    this._initPromise = null;
    this._initRes = this._initRej = null;
    if (this._solveWaiter) {
      const r = this._solveWaiter;
      this._solveWaiter = null;
      r[1](err);
    }
    if (this._initRej) {
      const r = this._initRej;
      this._initRes = this._initRej = null;
      r(err);
    }
  },

  // The worker is alive but the current operation failed.
  _fail(err) {
    this._stopWatchdog();
    if (this._solveWaiter) { const r = this._solveWaiter; this._solveWaiter = null; r[1](err); }
    if (this._initRej) { const r = this._initRej; this._initRes = this._initRej = null; this._initPromise = null; r(err); }
  },

  onMessage(msg) {
    switch (msg.type) {
      case "progress":
        if (msg.stage === "download") {
          this.downloads[msg.file] = { received: msg.received, total: msg.total };
          onSolverDownloadProgress(this.downloads);
        } else if (msg.stage === "init") {
          onSolverInitProgress(msg.part);
        }
        break;
      case "ready":
        this.ready = true;
        this._stopWatchdog();
        if (this._initRes) { const r = this._initRes; this._initRes = this._initRej = null; r(); }
        break;
      case "solving":
        setSolveStatus("Solving…");
        setSolveBusyUI(true, "Solving…");
        startSolvingFeedback();
        break;
      case "solved":
        this._stopWatchdog();
        if (this._solveWaiter) {
          const r = this._solveWaiter;
          this._solveWaiter = null;
          r[0]({ solution: msg.solution, ms: msg.ms });
        }
        break;
      case "error":
        this._fail(new Error(msg.message));
        break;
    }
  },

  _initOnce() {
    return new Promise((resolve, reject) => {
      this._initRes = resolve;
      this._initRej = reject;
      this._startWatchdog();
      try {
        this.connect().postMessage({ cmd: "init" });
      } catch (err) {
        this._stopWatchdog();
        this._initRes = this._initRej = null;
        reject(err);
      }
    });
  },

  ensureReady() {
    if (this.ready) return Promise.resolve();
    if (!this._initPromise) {
      this._initPromise = this._initOnce().catch((err) => {
        // A watchdog kill also rejects the init; the worker is already
        // terminated, so retry once with a fresh one.
        if (err && err.watchdog) return this._initOnce();
        throw err;
      });
      this._initPromise.catch(() => { this._initPromise = null; });
    }
    return this._initPromise;
  },

  _postSolveOnce(facelet) {
    return new Promise((resolve, reject) => {
      this._solveWaiter = [resolve, reject];
      this._startWatchdog();
      try {
        this.connect().postMessage({ cmd: "solve", facelet, id: ++this.solveId });
      } catch (err) {
        this._stopWatchdog();
        this._solveWaiter = null;
        reject(err);
      }
    });
  },

  async solve(facelet) {
    await this.ensureReady();
    try {
      return await this._postSolveOnce(facelet);
    } catch (err) {
      if (err && err.watchdog) {
        // The stuck worker was terminated; reconnect (cached data) and
        // retry the same solve exactly once.
        await this.ensureReady();
        return this._postSolveOnce(facelet);
      }
      throw err;
    }
  }
};

function setSolveStatus(text, isError) {
  solverDom.status.textContent = text;
  solverDom.status.style.color = isError ? "var(--err)" : "";
}

function fmtMB(bytes) {
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function onSolverDownloadProgress(downloads) {
  let received = 0, total = 0, knownTotal = 0;
  for (const k of Object.keys(downloads)) {
    received += downloads[k].received;
    if (downloads[k].total) { total += downloads[k].total; knownTotal++; }
  }
  solverDom.progressWrap.hidden = false;
  if (knownTotal && total > 0) {
    const pct = Math.min(100, Math.round(received / total * 100));
    solverDom.progressBar.style.width = pct + "%";
    solverDom.progressText.textContent = "Downloading solver data… " + fmtMB(received) + " of " + fmtMB(total) + " (" + pct + "%)";
  } else {
    solverDom.progressText.textContent = "Downloading solver data… " + fmtMB(received);
  }
}

function onSolverInitProgress(part) {
  solverDom.progressWrap.hidden = false;
  solverDom.progressBar.style.width = "100%";
  solverDom.progressText.textContent = part === "Ready" ? "Solver ready." : part + "…";
}

// ---- Solve button ----------------------------------------------------
let solveBusy = false;
let solveTicker = null;
const btnSolveSpinner = document.getElementById("btnSolveSpinner");
const btnSolveLabel = document.getElementById("btnSolveLabel");

function setSolveBusyUI(busy, label) {
  btnSolveSpinner.hidden = !busy;
  btnSolveLabel.textContent = label;
}

function startSolvingFeedback() {
  if (solveTicker) return; // already running
  solverDom.progressWrap.hidden = false;
  solverDom.progressBar.style.width = "";
  solverDom.progressBar.classList.add("indeterminate");
  const t0 = performance.now();
  const update = () => {
    const s = Math.round((performance.now() - t0) / 1000);
    solverDom.progressText.textContent = "Solving… " + s + "s";
  };
  update();
  solveTicker = setInterval(update, 1000);
}

function stopSolvingFeedback() {
  if (solveTicker) {
    clearInterval(solveTicker);
    solveTicker = null;
  }
  solverDom.progressBar.classList.remove("indeterminate");
  solverDom.progressWrap.hidden = true;
}

async function onSolveClick() {
  if (solveBusy) return;
  const parsed = parseTextareaToArray(stateInput.value);
  const check = is_4x4_solvable(parsed.arr, parsed.rawLength);
  if (!check.solvable) {
    setSolveStatus("Cannot solve: the current cube is not solvable — " + check.reason, true);
    return;
  }
  const facelet = parsed.arr.map(ch => SOLVER_FACE_LETTER[ch]).join("");
  solveBusy = true;
  solverDom.btnSolve.disabled = true;
  setSolveBusyUI(true, "Solving…");
  stopPlayback();
  invalidatePlayer();
  try {
    if (!solverClient.ready) {
      setSolveBusyUI(true, "Preparing…");
      setSolveStatus("Preparing the solver (first use only)…");
    } else {
      setSolveStatus("Solving…");
    }
    const t0 = performance.now();
    const res = await solverClient.solve(facelet);
    const wallMs = Math.round(performance.now() - t0);
    stopSolvingFeedback();
    solverDom.progressWrap.hidden = true;
    setupSolution(res.solution, res.ms, wallMs);
  } catch (err) {
    stopSolvingFeedback();
    solverDom.progressWrap.hidden = true;
    const hint = /Failed to fetch|Could not download|NetworkError/i.test(err.message)
      ? " Solver data files not found — serve threephase.data.gz and twophase.data.gz from the data/ directory over HTTP(S)."
      : "";
    setSolveStatus("Solver error: " + err.message + hint, true);
  } finally {
    solveBusy = false;
    setSolveBusyUI(false, "Solve");
    solverDom.btnSolve.disabled = false;
  }
}
