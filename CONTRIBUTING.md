# Contributing

Thanks for your interest in contributing! The easiest way to contribute is to **add a new cube design to the gallery**.

## Adding a new design

All designs live in [`data/gallery.txt`](./data/gallery.txt). Designs are separated by a line containing only `---`. Each design is a block like this:

```
name: My Design

WWWWWWWWWWWWWWWW
RRRRRRRRRRRRRRRR
GGGGGGGGGGGGGGGG
YYYYYYYYYYYYYYYY
OOOOOOOOOOOOOOOO
BBBBBBBBBBBBBBBB
```

### Rules

- **`name:`** (required) — a short, descriptive, unique name.
- **Sticker state** — exactly **6 lines of 16 characters**, in face order **U, R, F, D, L, B** (Up, Right, Front, Down, Left, Back).
- Each face is a 4×4 grid written row by row (4 rows × 4 columns = 16 characters per face line).
- Use only the characters `W R G Y O B`:
  - `W` White, `R` Red, `G` Green, `Y` Yellow, `O` Orange, `B` Blue
- The whole state must contain **exactly 96 stickers** with **16 of each color**.
- Separate designs with a single line containing only `---`.

### Face order and orientation

The six face lines must appear in this order:

| Line | Face | Solved color |
|------|------|--------------|
| 1    | U (Up)    | W |
| 2    | R (Right) | R |
| 3    | F (Front) | G |
| 4    | D (Down)  | Y |
| 5    | L (Left)  | O |
| 6    | B (Back)  | B |

Within each face line, the 16 characters are read left-to-right, top-to-bottom (row 0, columns 0–3, then row 1, …).

### Validating your design

1. Open the [website](https://asemanmanzar.ir/4x4x4-Rubiks-Cube-Solvability-Checker/) and paste the state into the **State Input** text box.
2. The **Solvability Diagnostics** panel will tell you whether the state is a physically solvable 4×4×4 cube. **Designs must be solvable** — make sure the checker passes before submitting.

If you prefer not to open a pull request, you can also submit your design by [opening an issue](issues/new/choose) with the **"Submit a design to the gallery"** template — just fill in the name and the 6 sticker lines.

## Running the built-in test cases (`test`)

The app ships with a hidden, console-only test runner (no UI button). It loads [`data/unsolvable_test_cases.txt`](./data/unsolvable_test_cases.txt) — which uses the exact same block format as `data/gallery.txt` — and verifies that the checker **rejects every case**. Use it to confirm the solvability checker still works after code changes:

- **From the JS console:** type `test()` (or call `showUnsolvableTests()`).
- **From the State Input box:** type the word `test` — it runs the suite, then resets the box to a clean blank state (six rows of `X`).

What you get:

- A **"Unsolvable Test Cases"** panel rendered below the Design Gallery with a mini 3D cube per case, a green `rejected ✓` badge (or a red `NOT REJECTED!` alert if a case wrongly passes), and the failure reason on hover. Clicking a case loads it into the views.
- The **Design Gallery** items also get solvability badges (`solvable ✓` / `UNSOLVABLE ✗`) while test mode is active.
- A console report like `[unsolvable tests] 9/9 correctly rejected` listing each case's reason.

If you change the checker logic in [`js/checker.js`](./js/checker.js), run `test` afterwards and make sure **all cases are still rejected**. To add a new test case, append a block in the `gallery.txt` format to `data/unsolvable_test_cases.txt` — the case must be physically unsolvable (e.g. a mirrored corner piece, or two edge wings of one color pair sitting in slots with the same handedness).

## Submitting your change

1. Commit your edit to `data/gallery.txt` (and `README.md` if relevant).
2. Open a **pull request** — the [PR template](./.github/pull_request_template.md) will guide you through the checklist.
3. Reference any related issue in the PR description.

## Code changes

This project is a **zero-dependency, no-build-step** static site. There is no bundler or transpiler: `index.html` loads plain classic `<script>` files from `css/` and `js/`, and they share a single global scope. The one vendored library is three.js (`js/vendor/three.min.js`, MIT) — keep it local, do not swap it for a CDN. See the [project structure](./README.md#project-structure) in the README for what each file owns.

If you change the code:

- Keep it dependency-free — no external scripts, stylesheets, package installs, or build steps.
- Put new code in the matching `js/` module (or a new `js/` file added to the script list in `index.html`). The load order of the `<script>` tags in `index.html` is significant — classic scripts share one global scope and later scripts depend on earlier declarations — so keep it intact.
- 3D rendering is isolated in `js/cube3d.js` (three.js). If you change move geometry, note that the rest of the app uses the original CSS scene convention (x right, y down, z front) and `cube3d.js` mirrors it into three.js's y-up world at the boundary.
- `js/main.js` performs the wiring and initialization and must stay last.
- Match the existing code style.
- Test with a local server (e.g. `python3 -m http.server 8000`), not `file://` — the page `fetch()`es `data/gallery.txt` and `data/unsolvable_test_cases.txt`, and the solver worker fetches `data/*.data.gz`.
- If you touched the checker (`js/checker.js`), run the built-in `test` suite afterwards (see above).

The solver's lookup tables (`data/threephase.data.gz` and `data/twophase.data.gz`) are generated artifacts produced by [`tools/generate-solver-data.mjs`](./tools/generate-solver-data.mjs); the page downloads them on demand, decompresses them in JS with `DecompressionStream`, and does not need them at development time.

## License

By contributing, you agree that your contributions are licensed under the project's [MIT License](./LICENSE).

Happy cubing!
