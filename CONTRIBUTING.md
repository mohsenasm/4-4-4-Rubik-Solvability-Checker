# Contributing

Thanks for your interest in contributing! The easiest way to contribute is to **add a new cube design to the gallery**.

## Quick start

1. **Fork** this repository and clone your fork.
2. Serve the project folder with any static web server (this is required because browsers block `fetch()` of local files opened via `file://`):

   ```bash
   python3 -m http.server 8000
   ```

3. Open <http://localhost:8000/index.html> in your browser.
4. Scroll to the **Design Gallery** at the bottom and verify your changes appear there.

## Adding a new design

All designs live in [`gallery.txt`](./gallery.txt) next to `index.html`. Designs are separated by a line containing only `---`. Each design is a block like this:

```
name: My Design
description: A short explanation of the pattern.

WWWWWWWWWWWWWWWW
RRRRRRRRRRRRRRRR
GGGGGGGGGGGGGGGG
YYYYYYYYYYYYYYYY
OOOOOOOOOOOOOOOO
BBBBBBBBBBBBBBBB
```

### Rules

- **`name:`** (required) — a short, descriptive, unique name.
- **`description:`** (optional) — one line explaining the pattern.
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

1. Load the updated `gallery.txt` in the visualizer (via a local server).
2. Find your design in the gallery and click it — it should load into the 3D and 2D views.
3. The **Solvability Diagnostics** panel will tell you whether the state is a physically solvable 4×4×4 cube. Designs do *not* have to be solvable (artistic patterns often aren't), but if you intend a solvable scramble, make sure the checker passes.

## Submitting your change

1. Commit your edit to `gallery.txt` (and `README.md` if relevant).
2. Open a **pull request** — the [PR template](./.github/pull_request_template.md) will guide you through the checklist.
3. Reference any related issue in the PR description.

## Code changes

This project is intentionally a **single-file, zero-dependency** HTML application. If you change `index.html`:

- Keep it self-contained — no external scripts, stylesheets, or build steps.
- Match the existing code style.
- Test with the local server, not `file://`.

## License

By contributing, you agree that your contributions are licensed under the project's [MIT License](./LICENSE).

Happy cubing!
