# 4×4×4 Rubik's Cube Visualizer & Solvability Checker

A single-file, zero-dependency web application (`index.html`) that provides an interactive 3D and 2D 4×4×4 Rubik's Cube visualizer alongside a rule-based solvability checker (`is_4x4_solvable`).

## Features

* **Interactive 3D Cube View:**
* Built with CSS 3D transforms (`perspective` and `transform-style: preserve-3d`) across all six faces (`U`, `R`, `F`, `D`, `L`, `B`), each containing a 4×4 sticker grid.
* Smooth pointer drag orbiting around the X and Y axes, plus a **Reset Camera** button.
* Clicking any sticker cycles its color (`W`, `R`, `G`, `Y`, `O`, `B`) and keeps the 2D net and state textbox synchronized.


* **2D Cube Net & Color Brush:**
* Displays all six faces in a cross-shaped 2D layout using the standard Western color scheme:
* `W` — White (`U` / Up)
* `R` — Red (`R` / Right)
* `G` — Green (`F` / Front)
* `Y` — Yellow (`D` / Down)
* `O` — Orange (`L` / Left)
* `B` — Blue (`B` / Back)


* Select a color brush by clicking a color button or pressing `W`, `R`, `G`, `Y`, `O`, or `B` to paint 2D tiles directly; press `Esc` or click **Deselect** to return to click-to-cycle mode.


* **6-Row State Textbox:**
* Edits 96 stickers in `U, R, F, D, L, B` order (6 rows of 16 characters, ignoring whitespace/newlines when parsing).
* Updates the 2D net, 3D cube, sticker counter, and solvability diagnostics live as you type.


* **Solvability Checker (`is_4x4_solvable`):**
* Validates exact sticker counts (16 per color) and center sticker counts (4 per color across the 24 inner centers).
* Checks corner piece validity, uniqueness, and corner twist sum modulo 3 using `W`/`Y` reference stickers.
* Validates all 24 wing edge pieces (accounting for twin wings per edge pair) and checks slot sticker orientation.
* Verifies permutation parity alignment (`corner_swaps % 2 === wing_swaps % 2`).


* **Helper Controls:**
* **Reset Solved:** Restores the solved 96-sticker state.
* **Random Scramble:** Applies outer and inner slice turns (`U`, `R`, `F`, `D`, `L`, `B` and lowercase inner slices) from a solved state.
* **Check Solvability:** Re-runs validation and displays pass/fail status with detailed checks.



## Usage

1. Save the HTML code as an `.html` file (for example, `cube-4x4.html`).
2. Open the file directly in any modern web browser—no build step or external server required.

---

This project is licensed under the MIT License, and the code was generated with Gemeni.
