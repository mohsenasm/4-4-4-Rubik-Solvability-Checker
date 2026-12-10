## Summary

<!-- Briefly describe what this pull request adds or changes. -->

## Type of change

- [ ] Bug fix (non-breaking change which fixes an issue)
- [ ] New feature (non-breaking change which adds functionality)
- [ ] New gallery design (see checklist below)
- [ ] Rendering / visual change (3D view, 2D net, gallery previews)
- [ ] Refactor (no behavior change)
- [ ] Breaking change (fix or feature that would cause existing functionality to not work as expected)
- [ ] Documentation update

## Adding a new gallery design?

If this PR adds a design to `data/gallery.txt`, please confirm:

- [ ] I added a new block to `data/gallery.txt`, separated from existing blocks by a line containing only `---`.
- [ ] The block begins with `name: <Design Name>`.
- [ ] The sticker state is exactly **6 lines of 16 characters** using only `W R G Y O B`, in face order `U, R, F, D, L, B`.
- [ ] The state contains exactly **96 stickers** with **16 of each color** (`W`, `R`, `G`, `Y`, `O`, `B`).
- [ ] The design **passes the solvability check** (verify via the State Input + Solvability button as described below).
- [ ] I verified the design renders correctly in the 3D view, 2D net, and gallery preview (serve the folder with `python3 -m http.server` and open `index.html`).
- [ ] The design name is descriptive and not a duplicate of an existing entry.

Example block format:

```
name: My New Design

WWWWWWWWWWWWWWWW
RRRRRRRRRRRRRRRR
GGGGGGGGGGGGGGGG
YYYYYYYYYYYYYYYY
OOOOOOOOOOOOOOOO
BBBBBBBBBBBBBBBB
```

## How to test

**If this PR changes code (`js/`, `css/`, `index.html`):**

1. Serve the project folder locally (browsers block `fetch()` of local files, so `file://` will not load `data/gallery.txt`):

   ```bash
   python3 -m http.server 8000
   ```

2. Open <http://localhost:8000/index.html> in your browser.
3. Exercise the changed behavior, and at minimum confirm the existing features still work:
   - The 3D view (three.js) orbits correctly, and the 2D net stays in sync with the 3D cube.
   - The **Design Gallery** at the bottom renders the previews and clicking one loads it into the 3D/2D views.
   - Clicking stickers, the color brush, and the **State Input** box still update the 3D cube, 2D net, and character counter.
   - **Reset Solved**, **Random Scramble**, **Solvability**, and the move/solution player behave as expected.
4. Note anything a reviewer should try (or avoid) in your testing.

**If this PR adds a new design (`data/gallery.txt`):**

1. Copy the 6-line sticker state of your design (only the `W/R/G/Y/O/B` lines, without the `name:` line).
2. Open the [site](https://asemanmanzar.ir/4x4x4-Rubiks-Cube-Solvability-Checker/) and paste the state into the **State Input** text box.
3. Confirm the 3D cube and 2D net render your pattern correctly and the character counter shows **96 / 96 stickers**.
4. Click the **Solvability** button and read the **Solvability Diagnostics** panel — your design **must pass** the solvability check. If it reports UNSOLVABLE (FAIL), fix the state before submitting.

**If this PR touches the solver (`js/solver.js`, `js/solver-worker.js`, `js/threephase.js`, `tools/`):**

- Do **not** commit regenerated solver data (`data/*.data.gz`) unless the format itself changed; they are generated artifacts from `tools/generate-solver-data.mjs`.
- If you did regenerate them, say so in the PR description and explain why.

## Checklist

- [ ] My code follows the existing style of this project: plain classic scripts in `js/` (one shared global scope), no build step, and zero external dependencies (the one vendored library, three.js, lives in `js/vendor/`).
- [ ] I have not introduced any external dependencies (CDN scripts, package installs) or build steps.
- [ ] If I added a new `js/` file, I added its `<script>` tag to `index.html` **in the correct load order** (later scripts depend on earlier declarations; `main.js` stays last).
- [ ] I have tested the change locally with a web server (not just `file://`) so that the `data/` files are fetched correctly.
- [ ] I have updated `README.md` and/or `CONTRIBUTING.md` if my change affects usage, the file structure, or adds a new feature.

## Related issues

<!-- List any issues this PR addresses, e.g. "Closes #12". -->
