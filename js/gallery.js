/*
 * gallery.js — design gallery loaded from data/gallery.txt.
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// --- Design Gallery ---
const GITHUB_REPO_URL = "https://github.com/mohsenasm/4x4x4-Rubiks-Cube-Solvability-Checker/issues/new/choose";

function parseGallery(text) {
  const blocks = text.split(/^---\s*$/m);
  const entries = [];
  for (let raw of blocks) {
    raw = raw.trim();
    if (!raw) continue;
    const lines = raw.split(/\r?\n/);
    let name = "Untitled";
    const stateChars = [];
    for (let line of lines) {
      const trimmed = line.trim();
      const nameMatch = trimmed.match(/^(?:name|title)\s*:\s*(.+)$/i);
      if (nameMatch) { name = nameMatch[1].trim(); continue; }
      if (trimmed && /^[WRGYOB]+$/i.test(trimmed)) {
        stateChars.push(trimmed.toUpperCase());
      }
    }
    const flat = stateChars.join("");
    if (flat.length === 96) {
      entries.push({ name, state: flat.split("") });
    }
  }
  return entries;
}

function buildMiniCube(container, stateArr) {
  container.innerHTML = "";
  const pivot = document.createElement("div");
  pivot.className = "mini-pivot";
  for (let f = 0; f < 6; f++) {
    const faceEl = document.createElement("div");
    faceEl.className = `mini-face mini-face-${FACES[f]}`;
    for (let i = 0; i < 16; i++) {
      const idx = f * 16 + i;
      const st = document.createElement("div");
      st.className = "mini-sticker";
      applyColorClass(st, stateArr[idx] || "X");
      faceEl.appendChild(st);
    }
    pivot.appendChild(faceEl);
  }
  container.appendChild(pivot);
}

function loadGalleryDesign(entry) {
  state = entry.state.slice();
  commitStateChange();
  document.getElementById("sceneBox").scrollIntoView({ behavior: "smooth", block: "center" });
}

let galleryEntries = [];
let testMode = false;

function renderGallery(entries) {
  const grid = document.getElementById("galleryGrid");
  grid.innerHTML = "";
  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "No valid designs found in gallery.txt. Each design needs 6 rows of 16 stickers (W/R/G/Y/O/B) — 96 total.";
    grid.appendChild(empty);
    return;
  }
  for (const entry of entries) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "gallery-item";
    item.title = entry.name;
    const scene = document.createElement("div");
    scene.className = "mini-scene";
    buildMiniCube(scene, entry.state);
    item.appendChild(scene);
    const label = document.createElement("div");
    label.className = "gallery-name";
    label.textContent = entry.name;
    item.appendChild(label);
    // In test mode, badge every gallery item with its solvability verdict.
    if (testMode) {
      const res = is_4x4_solvable(entry.state, 96);
      item.title = res.solvable ? entry.name + " — solvable" : entry.name + " — " + res.reason;
      const badge = document.createElement("div");
      badge.className = "gallery-name";
      badge.textContent = res.solvable ? "solvable ✓" : "UNSOLVABLE ✗";
      badge.style.color = res.solvable ? "var(--ok)" : "var(--err)";
      item.appendChild(badge);
    }
    item.addEventListener("click", () => loadGalleryDesign(entry));
    grid.appendChild(item);
  }
  const ghLink = document.getElementById("galleryGithubLink");
  if (ghLink && GITHUB_REPO_URL) ghLink.href = GITHUB_REPO_URL;
}

async function initGallery() {
  let text;
  try {
    const res = await fetch("data/gallery.txt", { cache: "no-store" });
    if (!res.ok) throw new Error("gallery.txt not available");
    text = await res.text();
  } catch (e) {
    const card = document.getElementById("galleryCard");
    if (card) card.style.display = "none";
    return;
  }
  const entries = parseGallery(text);
  galleryEntries = entries;
  renderGallery(entries);
}
