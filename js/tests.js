/*
 * tests.js — unsolvable test-case runner (console-only; loads data/unsolvable_test_cases.txt).
 *
 * Part of the original single-file index.html; split out verbatim.
 */

// --- Unsolvable Test Cases (console-only, no UI button) ---
// Trigger by typing `test` (or `showUnsolvableTests()`) in the JS console,
// or by typing the word "test" into the 6-row state textbox.
let unsolvableSection = null;

async function showUnsolvableTests() {
  let text;
  try {
    const res = await fetch("data/unsolvable_test_cases.txt", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    text = await res.text();
  } catch (e) {
    console.warn(
      '[unsolvable tests] Could not load "unsolvable_test_cases.txt" (' + e.message + "). " +
      "Place the file in the data/ directory using the same format as data/gallery.txt."
    );
    return;
  }

  const entries = parseGallery(text);
  if (entries.length === 0) {
    console.warn("[unsolvable tests] No valid 96-sticker test cases found in unsolvable_test_cases.txt.");
    return;
  }

  // Build the section on first use and insert it right after the gallery card.
  if (!unsolvableSection) {
    unsolvableSection = document.createElement("section");
    unsolvableSection.id = "unsolvableCard";
    unsolvableSection.className = "card main-full";
    const header = document.createElement("div");
    header.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "Unsolvable Test Cases";
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = "Every case must be REJECTED by the checker — click any cube to load it";
    header.appendChild(title);
    header.appendChild(hint);
    const grid = document.createElement("div");
    grid.id = "unsolvableGrid";
    grid.className = "gallery-grid";
    grid.setAttribute("aria-label", "Unsolvable test cases");
    unsolvableSection.appendChild(header);
    unsolvableSection.appendChild(grid);
    const galleryCard = document.getElementById("galleryCard");
    galleryCard.parentNode.insertBefore(unsolvableSection, galleryCard.nextSibling);
  }

  // Test mode: also badge the Design Gallery items with their verdicts.
  testMode = true;
  renderGallery(galleryEntries);

  const grid = unsolvableSection.querySelector("#unsolvableGrid");
  grid.innerHTML = "";

  const results = [];
  for (const entry of entries) {
    const res = is_4x4_solvable(entry.state, 96);
    results.push({ name: entry.name, rejected: !res.solvable, reason: res.reason });

    const item = document.createElement("button");
    item.type = "button";
    item.className = "gallery-item";
    item.title = res.reason;
    const scene = document.createElement("div");
    scene.className = "mini-scene";
    buildMiniCube(scene, entry.state);
    item.appendChild(scene);
    const label = document.createElement("div");
    label.className = "gallery-name";
    label.textContent = entry.name;
    item.appendChild(label);
    const badge = document.createElement("div");
    badge.className = "gallery-name";
    badge.textContent = res.solvable ? "NOT REJECTED!" : "rejected ✓";
    badge.style.color = res.solvable ? "var(--err)" : "var(--ok)";
    item.appendChild(badge);
    item.addEventListener("click", () => loadGalleryDesign(entry));
    grid.appendChild(item);
  }

  unsolvableSection.scrollIntoView({ behavior: "smooth", block: "start" });

  // Console report
  const passed = results.filter((r) => r.rejected).length;
  console.groupCollapsed(
    `[unsolvable tests] ${passed}/${results.length} correctly rejected` +
    (passed === results.length ? " — all good ✓" : " — SEE FAILURES BELOW")
  );
  for (const r of results) {
    if (r.rejected) {
      console.log(`✓ ${r.name}: rejected (${r.reason})`);
    } else {
      console.error(`✗ ${r.name}: checker ACCEPTED this unsolvable case!`);
    }
  }
  console.groupEnd();
  if (passed === results.length) {
    console.log("[unsolvable tests] All test cases correctly rejected. Checker is working as expected.");
  }
  return results;
}
window.showUnsolvableTests = showUnsolvableTests;
window.test = showUnsolvableTests; // type `test()` in the console
