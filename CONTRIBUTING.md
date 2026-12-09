# Contributing

Thanks for your interest in contributing! The easiest way to contribute is to **add a new cube design to the gallery**.

## Adding a new design

All designs live in [`gallery.txt`](./gallery.txt) next to `index.html`. Designs are separated by a line containing only `---`. Each design is a block like this:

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

## Running the built-in test cases (`test`)

The app ships with a hidden, console-only test runner (no UI button). It loads [`unsolvable_test_cases.txt`](./unsolvable_test_cases.txt) — which uses the exact same block format as `gallery.txt` — and verifies that the checker **rejects every case**. Use it to confirm the solvability checker still works after code changes:

- **From the JS console:** type `test()` (or call `showUnsolvableTests()`).
- **From the State Input box:** type the word `test` — it runs the suite, then resets the box to a clean blank state (six rows of `X`).

What you get:

- A **"Unsolvable Test Cases"** panel rendered below the Design Gallery with a mini 3D cube per case, a green `rejected ✓` badge (or a red `NOT REJECTED!` alert if a case wrongly passes), and the failure reason on hover. Clicking a case loads it into the views.
- The **Design Gallery** items also get solvability badges (`solvable ✓` / `UNSOLVABLE ✗`) while test mode is active.
- A console report like `[unsolvable tests] 9/9 correctly rejected` listing each case's reason.

If you change the checker logic in `index.html`, run `test` afterwards and make sure **all cases are still rejected**. To add a new test case, append a block in the `gallery.txt` format to `unsolvable_test_cases.txt` — the case must be physically unsolvable (e.g. a mirrored corner piece, or two edge wings of one color pair sitting in slots with the same handedness).

## Submitting your change

1. Commit your edit to `gallery.txt` (and `README.md` if relevant).
2. Open a **pull request** — the [PR template](./.github/pull_request_template.md) will guide you through the checklist.
3. Reference any related issue in the PR description.

## Code changes

This project is intentionally a **single-file, zero-dependency** HTML application. If you change `index.html`:

- Keep it self-contained — no external scripts, stylesheets, or build steps.
- Match the existing code style.
- Test with the local server (e.g. `python3 -m http.server 8000`), not `file://`.

## License

By contributing, you agree that your contributions are licensed under the project's [MIT License](./LICENSE).

Happy cubing!
