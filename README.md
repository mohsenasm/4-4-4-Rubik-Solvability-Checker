# 4×4×4 Rubik's Cube Visualizer & Solvability Checker

A single-file, zero-dependency HTML application that implements an interactive 3D and 2D 4×4×4 Rubik's Cube visualizer alongside a solvability validator (`is_4x4_solvable`).

## Features

- **Interactive 3D Cube View**
  - Renders a 4×4×4 cube with all 96 stickers across six faces (`U`, `R`, `F`, `D`, `L`, `B`) using CSS 3D transforms (`perspective` and `transform-style: preserve-3d`).
  - Supports click-and-drag orbiting around the X and Y axes and includes a **Reset Camera** button.
  - Clicking a 3D sticker cycles its color (`W`, `R`, `G`, `Y`, `O`, `B`) and syncs changes to the 2D net and state input.
- **2D Cube Net & Color Brush**
  - Displays all six faces as 4×4 sticker grids in a cross layout using the standard Western color scheme:
    - `W` — White (`U` / Up)
    - `R` — Red (`R` / Right)
    - `G` — Green (`F` / Front)
    - `Y` — Yellow (`D` / Down)
    - `O` — Orange (`L` / Left)
    - `B` — Blue (`B` / Back)
  - Supports selecting a color by clicking a swatch button or pressing keyboard hotkeys (`W`, `R`, `G`, `Y`, `O`, `B`) to paint 2D tiles directly.
  - Press `Esc` or click **Deselect** to return to click-to-cycle mode when no color is selected.
- **6-Row State Textbox**
  - Accepts 96 stickers in `U, R, F, D, L, B` order (6 rows of 16 characters, ignoring whitespace/newlines when parsing).
  - Updates the 2D net, 3D cube, character counter, and solvability status live as you edit.
- **Solvability Checker (`is_4x4_solvable`)**
  - Verifies exact sticker counts (16 of each color) and center sticker counts (4 of each color across the 24 center stickers).
  - Checks corner piece validity, uniqueness, and corner orientation twist sum modulo 3 using `W`/`Y` reference stickers.
  - Checks all 24 wing edge pieces (accounting for twin wings per edge pair) and validates slot sticker orientation.
  - Checks permutation parity alignment (`corner_swaps % 2 === wing_swaps % 2`).
- **Helper Controls**
  - **Reset Solved:** Restores the solved 6-row cube state.
  - **Random Scramble:** Generates a scrambled state using outer and inner slice moves.
  - **Check Solvability:** Evaluates the current state and displays pass/fail status with step-by-step diagnostics.

## Getting Started

1. Save the HTML implementation as an `.html` file (for example, `index.html`).
2. Open the file in any modern web browser. No external dependencies or build tools are required.

---

This project is licensed under the MIT License, and the code is generated with the help of AI.
