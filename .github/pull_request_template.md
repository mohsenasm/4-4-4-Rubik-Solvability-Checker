## Summary

<!-- Briefly describe what this pull request adds or changes. -->

## Type of change

- [ ] Bug fix (non-breaking change which fixes an issue)
- [ ] New feature (non-breaking change which adds functionality)
- [ ] New gallery design (see checklist below)
- [ ] Breaking change (fix or feature that would cause existing functionality to not work as expected)
- [ ] Documentation update

## Adding a new gallery design?

If this PR adds a design to `gallery.txt`, please confirm:

- [ ] I added a new block to `gallery.txt`, separated from existing blocks by a line containing only `---`.
- [ ] The block begins with `name: <Design Name>` and an optional `description: <short text>` line.
- [ ] The sticker state is exactly **6 lines of 16 characters** using only `W R G Y O B`, in face order `U, R, F, D, L, B`.
- [ ] The state contains exactly **96 stickers** with **16 of each color** (`W`, `R`, `G`, `Y`, `O`, `B`).
- [ ] I verified the design renders correctly by loading `gallery.txt` in the visualizer (serve the folder with `python3 -m http.server` and open `index.html`).
- [ ] The design name is descriptive and not a duplicate of an existing entry.

Example block format:

```
name: My New Design
description: A short explanation of the pattern.

WWWWWWWWWWWWWWWW
RRRRRRRRRRRRRRRR
GGGGGGGGGGGGGGGG
YYYYYYYYYYYYYYYY
OOOOOOOOOOOOOOOO
BBBBBBBBBBBBBBBB
```

## How to test

<!-- Describe how a reviewer can verify your change. For example:
1. `python3 -m http.server` in the project folder.
2. Open http://localhost:8000/index.html
3. Scroll to the Design Gallery and click the new design.
4. Confirm it loads into the 3D/2D views and passes the solvability checker (if intended).
-->

## Checklist

- [ ] My code follows the existing style of this project (single-file, zero-dependency HTML).
- [ ] I have not introduced any external dependencies or build steps.
- [ ] I have tested the change locally with a web server (not just `file://`) so that `gallery.txt` is fetched correctly.
- [ ] I have updated `README.md` if my change affects usage or adds a new feature.

## Related issues

<!-- List any issues this PR addresses, e.g. "Closes #12". -->
