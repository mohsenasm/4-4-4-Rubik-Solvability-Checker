# 4×4×4 Rubik's Cube Visualizer & Solvability Checker

A HTML application that implements an interactive 3D and 2D 4×4×4 Rubik's Cube visualizer alongside a solvability validator, and a built-in solver.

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
- **Solvability Checker**
  - Verifies exact sticker counts (16 of each color) and center sticker counts (4 of each color across the 24 center stickers).
  - Checks corner piece validity, uniqueness, and corner orientation twist sum modulo 3 using `W`/`Y` reference stickers.
  - Checks corner piece chirality (cyclic color order): each corner's three colors must run in the physically valid cyclic direction around the piece, rejecting mirror-image arrangements (e.g. a `W-B-R` corner cannot appear as `W-R-B`).
  - Checks all 24 wing edge pieces (accounting for twin wings per edge pair) and validates slot sticker orientation.
  - Checks permutation parity alignment (`corner_swaps % 2 === wing_swaps % 2`).
- **Solver (Solution Player)**
  - Finds a solution for the current cube state with the **TPR-4x4x4-Solver** (three-phase reduction) and **min2phase** (3×3×3 two-phase) engines, both running entirely in the browser inside a Web Worker.
  - On first use, the solver downloads its ~10.5 MB of lookup tables once, caches them, and then solves instantly; the solution is displayed as standard move notation and can be played back on the 3D cube step by step (play, step forward / backward, jump to any move, adjustable speed).

- **Helper Controls**
  - **Reset Solved:** Restores the solved 6-row cube state.
  - **Random Scramble:** Generates a scrambled state using outer and inner slice moves.
- **Design Gallery**
  - Loads premade cube designs from [`gallery.txt`](./gallery.txt) and renders each as a live static 3D preview.
  - Clicking a gallery item loads that design into the 3D view, 2D net, and state input.

## License

This project is licensed under the MIT License, and the code is generated with the help of AI.

### Solver

The solver used by the **Solve** feature is a port of the following open-source projects by [Shuang Chen (cs0x7f / Chen Shuang)](https://github.com/cs0x7f):

- [TPR-4x4x4-Solver](https://github.com/cs0x7f/TPR-4x4x4-Solver) — the 4×4×4 three-phase reduction solver, which merges Tsai's steps 3 and 4 into a single phase and delegates the final 3×3×3 stage to min2phase.
- [min2phase](https://github.com/cs0x7f/min2phase) — the optimized two-phase 3×3×3 solver used as the final stage.

Both projects are **dual-licensed under the [GPLv3](https://www.gnu.org/licenses/gpl-3.0.html) and the [MIT License](https://opensource.org/licenses/MIT)**, and this project uses them under the terms of the **MIT License**.

MIT License notice for the solver, as required by the license:

> Copyright (c) Shuang Chen
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
