# 4×4×4 Rubik's Cube Visualizer & Solvability Checker

A static HTML/JS/CSS application that implements an interactive 3D and 2D 4×4×4 Rubik's Cube visualizer alongside a solvability validator, and a built-in solver. No build step, no external dependencies — plain classic scripts served as-is.

## Features

- **Interactive 3D Cube View**
  - Renders a 4×4×4 cube with all 96 stickers across six faces (`U`, `R`, `F`, `D`, `L`, `B`), drawn with [three.js](https://threejs.org/) (vendored locally in `js/vendor/`).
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
  - On first use, the solver downloads its lookup tables once (gzipped `threephase.data.gz` + `twophase.data.gz`, ≈3.9 MB total), decompresses them in the browser with `DecompressionStream`, caches them, and then solves instantly; the solution is displayed as standard move notation and can be played back on the 3D cube step by step (play, step forward / backward, jump to any move, adjustable speed).

- **Helper Controls**
  - **Reset Solved:** Restores the solved 6-row cube state.
  - **Random Scramble:** Generates a scrambled state using outer and inner slice moves.
- **Design Gallery**
  - Loads premade cube designs from [`data/gallery.txt`](./data/gallery.txt) and renders each as a live static 3D preview.
  - Clicking a gallery item loads that design into the 3D view, 2D net, and state input.

## Project structure

```
.
├── index.html                 # Page markup; loads the scripts below in order
├── css/
│   └── style.css              # All application styles
├── js/                        # Application scripts (classic scripts, one global scope)
│   ├── cube-state.js          # Cube constants, indexing, 6-row state parsing
│   ├── dom.js                 # Shared DOM references
│   ├── brush.js               # Color brush + sticker editing / state commit
│   ├── cube3d.js              # three.js scene: 3D cube, orbit camera, turn animations
│   ├── views.js               # 2D net rendering + shared visual sync
│   ├── move-engine.js         # 4×4×4 move engine (scrambling, playback)
│   ├── checker.js             # Solvability checker + diagnostics panel
│   ├── events.js              # Keyboard shortcuts, input & toolbar listeners
│   ├── gallery.js             # Design gallery
│   ├── tests.js               # Unsolvable test-case runner (console-only)
│   ├── solver.js              # Solve button + Web Worker client
│   ├── solution-player.js     # Solution parsing, move geometry, playback
│   ├── main.js                # Wiring & initialization (must be loaded last)
│   ├── threephase.js          # TPR-4x4x4-Solver JS port (loaded inside the worker)
│   ├── solver-worker.js       # Web Worker: downloads .data.gz, gunzips, runs the solver
│   └── vendor/
│       └── three.min.js       # three.js r147 (MIT), vendored — no CDN
├── data/
│   ├── gallery.txt            # Design gallery entries
│   ├── unsolvable_test_cases.txt  # Test cases for the hidden `test` suite
│   ├── threephase.data.gz     # Solver lookup tables (~3.3 MB gz, generated)
│   └── twophase.data.gz       # Solver lookup tables (~0.6 MB gz, generated)
└── tools/
    └── generate-solver-data.mjs   # Node script that produces the .data.gz files
```

Notes:

- The scripts in `index.html` are classic (non-module) scripts that share one global scope; their load order in `index.html` is significant and must be preserved.
- three.js is vendored in `js/vendor/three.min.js` so the site stays fully self-contained (no CDN, no build step). The interactive 3D cube is rendered by `js/cube3d.js`; the small static gallery/test previews still use lightweight CSS 3D transforms.
- `threephase.data.gz` and `twophase.data.gz` are not required to build or run the page — the worker downloads them on demand on the first **Solve** click and decompresses them in JS (`DecompressionStream`). To regenerate them locally, run `node tools/generate-solver-data.mjs`.
- Serve the project over HTTP(S) (e.g. `python3 -m http.server 8000`); `file://` will not work because the page `fetch()`es `data/gallery.txt` and `data/unsolvable_test_cases.txt`.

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
