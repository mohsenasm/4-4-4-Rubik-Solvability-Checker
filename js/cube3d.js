/*
 * cube3d.js — three.js renderer for the interactive 3D cube.
 *
 * Replaces the previous CSS-3D-transform implementation. Everything the rest
 * of the app needs is exposed through the `cube3d` object:
 *
 *   init(container)              build renderer/scene/stickers inside a DOM node
 *   setStickerColors(stateArr)   repaint all 96 stickers from a state array
 *   animateStickerTurn(idxs, axis, angleDeg, ms)  -> Promise<stickers|null>
 *   animatePivotTurn(axis, angleDeg, ms)          -> Promise<true|null>
 *   clearAnimated(stickers)      snap a finished/superseded sticker turn back home
 *   finishPivotTurn()            snap the cube pivot back after a "rot" step
 *
 *   During a face/wide turn, the fully-turned face's black backing plate is
 *   attached to the turn pivot, so the face background rotates together with
 *   its stickers instead of staying static.
 *   setTurnFacesTransparent(face, on)  hide the 4 side backings during a turn
 *   cancelTurn()                 supersede any in-flight animation (token bump)
 *
 * Coordinate convention: the rest of the app (FACE_AXES in solution-player.js,
 * MOVE_ROT, the camera angles) uses the original CSS scene space — x right,
 * y DOWN, z toward the viewer (left-handed). three.js is right-handed with y
 * up, so this module mirrors at the boundary: axis (x, y, z)_css maps to
 * (x, -y, z)_world and a css angle θ maps to a world angle of -θ. The move
 * constants themselves stay untouched in solution-player.js.
 */
/* global THREE, FACES, COLORS, handleStickerClick */

const cube3d = (() => {
  // ---- geometry constants (from the original CSS layout) -----------------
  const FACE_DIST = 110;        // .face-3d translateZ
  const STICKER_DIST = 110.15;  // tile plane, a hair in front of its backing
  const STICKER_SIZE = 49.5;    // grid cell 49.5px
  const STICKER_STEP = 53.5;    // cell + gap
  const STICKER_RADIUS = 4;     // sticker border-radius
  const BACKING_SPREAD = 5;     // the old 5px black box-shadow backing
  const FACE_BACKING_DIST = 109.8;
  const CAMERA_DIST = 1200;     // .scene-box perspective

  const BODY_COLOR = 0x090d16;  // face background / sticker backing
  const STICKER_COLORS = {      // from the --c-* custom properties
    W: 0xf8fafc,
    R: 0xef4444,
    G: 0x22c55e,
    Y: 0xfacc15,
    O: 0xf97316,
    B: 0x2563eb,
    X: 0x475569
  };

  // Face-local axes in the original CSS scene space (verbatim from the old
  // FACE_AXES table): x = sticker column direction, y = row direction,
  // z = outward face normal.
  const FACE_AXES_CSS = {
    U: { x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] },
    D: { x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] },
    F: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
    B: { x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] },
    R: { x: [0, 0, -1], y: [0, 1, 0], z: [1, 0, 0] },
    L: { x: [0, 0, 1], y: [0, 1, 0], z: [-1, 0, 0] }
  };

  // ---- scene objects ------------------------------------------------------
  let sceneBox = null;
  let renderer = null;
  let scene = null;
  let camera = null;
  let orbitGroup = null;
  let cubeGroup = null;
  let turnPivot = null;
  const stickerTiles = [];   // raycast targets: the colored tile meshes
  const stickerGroups = [];  // per-sticker root Object3D (one per idx)
  const faceBackings = {};   // face letter -> black backing mesh

  // ---- orbit state (same numbers as the old CSS camera) -------------------
  let rotX = -26;
  let rotY = 36;
  const DEG2RAD = Math.PI / 180;

  // ---- interaction state --------------------------------------------------
  let isDragging = false;
  let wasDragging = false;
  let lastX = 0;
  let lastY = 0;
  let startCX = 0;
  let startCY = 0;
  let downStickerIdx = null;
  const DRAG_THRESHOLD = 4;
  let hoveredIdx = null;

  // ---- animation state ----------------------------------------------------
  let turnToken = 0;

  // ---- helpers ------------------------------------------------------------
  // css scene space (x, y, z) -> three.js world space (x, -y, z)
  const toWorldVec = (v) => new THREE.Vector3(v[0], -v[1], v[2]);

  function roundedRectShape(width, height, radius) {
    const hw = width / 2;
    const hh = height / 2;
    const r = radius;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    return shape;
  }

  function roundedRectGeometry(width, height, radius) {
    return new THREE.ShapeGeometry(roundedRectShape(width, height, radius));
  }

  // White inset highlight ring (mimics the old :hover inset box-shadow).
  function hoverRingGeometry(size, radius, thickness) {
    const shape = roundedRectShape(size, size, radius);
    const hole = roundedRectShape(size - 2 * thickness, size - 2 * thickness, Math.max(1, radius - thickness));
    shape.holes.push(hole);
    return new THREE.ShapeGeometry(shape);
  }

  function faceBasisQuaternion(axis) {
    // Orientation whose local +z is the outward face normal and local +x is
    // the sticker column direction (y completed right-handed; the tile
    // geometry is symmetric in y, so its sign does not matter).
    const xw = toWorldVec(axis.x).normalize();
    const nw = toWorldVec(axis.z).normalize();
    const yw = new THREE.Vector3().crossVectors(nw, xw).normalize();
    const m = new THREE.Matrix4().makeBasis(xw, yw, nw);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }

  function stickerWorldPosition(faceIdx, r, c) {
    const axis = FACE_AXES_CSS[FACES[faceIdx]];
    const xw = toWorldVec(axis.x).normalize();
    const yw = toWorldVec(axis.y).normalize();
    const nw = toWorldVec(axis.z).normalize();
    const u = c * STICKER_STEP - 80.25; // (5px pad + 24.75px half cell) - 110
    const v = r * STICKER_STEP - 80.25;
    return new THREE.Vector3()
      .addScaledVector(nw, STICKER_DIST)
      .addScaledVector(xw, u)
      .addScaledVector(yw, v);
  }

  // ---- stickers -----------------------------------------------------------
  function buildSticker(idx, faceIdx, r, c) {
    const group = new THREE.Group();
    group.position.copy(stickerWorldPosition(faceIdx, r, c));
    group.quaternion.copy(faceBasisQuaternion(FACE_AXES_CSS[FACES[faceIdx]]));
    group.userData.idx = idx;
    group.userData.face = faceIdx;
    group.userData.homePos = group.position.clone();
    group.userData.homeQuat = group.quaternion.clone();

    const backing = new THREE.Mesh(
      roundedRectGeometry(STICKER_SIZE + 2 * BACKING_SPREAD, STICKER_SIZE + 2 * BACKING_SPREAD, STICKER_RADIUS + BACKING_SPREAD),
      new THREE.MeshBasicMaterial({ color: BODY_COLOR })
    );
    backing.position.z = -0.18;
    group.add(backing);

    const ring = new THREE.Mesh(
      hoverRingGeometry(STICKER_SIZE, STICKER_RADIUS, 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false })
    );
    ring.position.z = 0.02;
    ring.visible = false;
    group.add(ring);

    const tile = new THREE.Mesh(
      roundedRectGeometry(STICKER_SIZE, STICKER_SIZE, STICKER_RADIUS),
      new THREE.MeshBasicMaterial({ color: STICKER_COLORS.X })
    );
    tile.userData.idx = idx;
    group.add(tile);

    stickerGroups[idx] = group;
    stickerTiles[idx] = tile;
    cubeGroup.add(group);
  }

  function buildFaceBacking(faceIdx) {
    const letter = FACES[faceIdx];
    const axis = FACE_AXES_CSS[letter];
    const mesh = new THREE.Mesh(
      roundedRectGeometry(221, 221, 9),
      new THREE.MeshBasicMaterial({ color: BODY_COLOR })
    );
    mesh.position.copy(toWorldVec(axis.z).normalize().multiplyScalar(FACE_BACKING_DIST));
    mesh.quaternion.copy(faceBasisQuaternion(axis));
    mesh.userData.homePos = mesh.position.clone();
    mesh.userData.homeQuat = mesh.quaternion.clone();
    faceBackings[letter] = mesh;
    cubeGroup.add(mesh);
  }

  // Faces whose entire 16-sticker block is part of the turn — only those have
  // their black backing plate rotate with the stickers. (A face/wide turn is
  // a rotation about that face's normal, so the plate's plane is invariant;
  // attaching it to the pivot simply keeps the background moving in step
  // with the sticker pattern instead of staying static.)
  function turnedFaceBackings(stickerIdxs) {
    const moved = new Set(stickerIdxs);
    const plates = [];
    for (let f = 0; f < 6; f++) {
      let all = true;
      for (let i = f * 16; i < (f + 1) * 16; i++) {
        if (!moved.has(i)) { all = false; break; }
      }
      if (all) plates.push(faceBackings[FACES[f]]);
    }
    return plates;
  }

  function snapBackingsHome(plates) {
    for (const mesh of plates) {
      if (mesh.parent !== cubeGroup) cubeGroup.attach(mesh);
      mesh.position.copy(mesh.userData.homePos);
      mesh.quaternion.copy(mesh.userData.homeQuat);
    }
  }

  // ---- painting -----------------------------------------------------------
  let currentState = [];

  function baseColorOf(idx) {
    const ch = currentState[idx] || "X";
    return new THREE.Color(STICKER_COLORS[COLORS.includes(ch) ? ch : "X"]);
  }

  function paintTile(idx) {
    const color = baseColorOf(idx);
    if (hoveredIdx === idx) color.multiplyScalar(1.14); // old :hover brightness
    stickerTiles[idx].material.color.copy(color);
  }

  function setStickerColors(stateArr) {
    currentState = stateArr.slice();
    for (let i = 0; i < 96; i++) paintTile(i);
  }

  // ---- hover --------------------------------------------------------------
  function pointerNdc(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  function pickSticker(e) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointerNdc(e), camera);
    const hits = raycaster.intersectObjects(stickerTiles, false);
    return hits.length ? hits[0].object.userData.idx : null;
  }

  function setHovered(idx) {
    if (hoveredIdx === idx) return;
    if (hoveredIdx !== null) {
      stickerGroups[hoveredIdx].children[1].visible = false;
      paintTile(hoveredIdx);
    }
    hoveredIdx = idx;
    if (hoveredIdx !== null) {
      stickerGroups[hoveredIdx].children[1].visible = true;
      paintTile(hoveredIdx);
    }
    renderer.domElement.style.cursor = hoveredIdx !== null ? "pointer" : "";
  }

  // ---- orbit camera -------------------------------------------------------
  function applyOrbit() {
    // css rotateX(rotX) rotateY(rotY)  ==  world Rx(-rotX)·Ry(rotY)
    orbitGroup.rotation.set(-rotX * DEG2RAD, rotY * DEG2RAD, 0);
  }

  function resetCamera() {
    rotX = -26;
    rotY = 36;
    applyOrbit();
  }

  // ---- turn animations ----------------------------------------------------
  // css rotation Rot(axis, θ)  ==  world Rot(toWorldVec(axis), -θ)
  function worldTurnParams(axisCss, angleCssDeg) {
    const axis = toWorldVec(axisCss).normalize();
    return { axis, angle: -angleCssDeg * DEG2RAD };
  }

  function snapStickersHome(els) {
    for (const group of els) {
      if (group.parent !== cubeGroup) cubeGroup.attach(group);
      group.position.copy(group.userData.homePos);
      group.quaternion.copy(group.userData.homeQuat);
    }
    turnPivot.quaternion.identity();
    // Any face backing still riding the pivot (a finished or superseded
    // sticker turn) goes home with the stickers.
    snapBackingsHome(FACES.map((f) => faceBackings[f]).filter((m) => m.parent === turnPivot));
  }

  // Animates a rigid rotation of the given stickers about the cube center.
  // Resolves (with the sticker list) at the final frame, transforms still
  // applied, so the caller can commit the state and then call
  // clearAnimated() atomically — the same contract as the CSS implementation.
  function animateStickerTurn(stickerIdxs, axisGlobal, angleDeg, durationMs) {
    return new Promise((resolve) => {
      const els = stickerIdxs.map((i) => stickerGroups[i]);
      const turnedBackings = turnedFaceBackings(stickerIdxs);
      const token = ++turnToken;
      const { axis, angle } = worldTurnParams(axisGlobal, angleDeg);
      turnPivot.quaternion.identity();
      turnPivot.updateMatrixWorld(true);
      for (const group of els) turnPivot.attach(group);
      for (const mesh of turnedBackings) turnPivot.attach(mesh);
      const t0 = performance.now();
      const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      function frame(now) {
        if (token !== turnToken) { // superseded — snap clean
          snapStickersHome(els);
          resolve(null);
          return;
        }
        const t = Math.min(1, (now - t0) / durationMs);
        turnPivot.quaternion.setFromAxisAngle(axis, angle * ease(t));
        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          resolve(els);
        }
      }
      requestAnimationFrame(frame);
    });
  }

  function clearAnimated(els) {
    if (!els) return;
    snapStickersHome(els.filter((g) => g.parent === turnPivot));
  }

  // Rigid whole-cube turn for "rot" steps (x / y / z): rotates the whole
  // cube group (backings + stickers) about the cube center, exactly like the
  // old pivot animation. Resolves true at the final frame (rotation still
  // applied), or null if superseded — the caller then skips the state commit
  // and finishPivotTurn() snaps the pivot back to identity.
  function animatePivotTurn(axisGlobal, angleDeg, durationMs) {
    return new Promise((resolve) => {
      const token = ++turnToken;
      const { axis, angle } = worldTurnParams(axisGlobal, angleDeg);
      cubeGroup.quaternion.identity();
      const t0 = performance.now();
      const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      function frame(now) {
        if (token !== turnToken) { // superseded — snap clean
          cubeGroup.quaternion.identity();
          resolve(null);
          return;
        }
        const t = Math.min(1, (now - t0) / durationMs);
        cubeGroup.quaternion.setFromAxisAngle(axis, angle * ease(t));
        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          resolve(true);
        }
      }
      requestAnimationFrame(frame);
    });
  }

  function finishPivotTurn() {
    cubeGroup.quaternion.identity();
  }

  function cancelTurn() {
    turnToken++;
  }

  // While a face/wide turn animates, hide the black backings of the four
  // faces around the turning axis; the turned face's backing rides the turn
  // pivot (rotating with its stickers) and the opposite face's backing stays
  // put — both planes are invariant under the turn and act as the slab's
  // front/back surface (same rule as before).
  function setTurnFacesTransparent(turnFace, on) {
    const opp = { U: "D", D: "U", L: "R", R: "L", F: "B", B: "F" }[turnFace];
    for (const f of FACES) {
      if (f === turnFace || f === opp) continue;
      faceBackings[f].visible = !on;
    }
  }

  // ---- pointer handling (orbit + tap-to-paint) ----------------------------
  function wirePointerEvents() {
    const el = renderer.domElement;

    el.addEventListener("pointerdown", (e) => {
      isDragging = true;
      wasDragging = false;
      startCX = lastX = e.clientX;
      startCY = lastY = e.clientY;
      downStickerIdx = pickSticker(e);
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* pointer inactive */ }
    });

    el.addEventListener("pointermove", (e) => {
      if (!isDragging) {
        setHovered(pickSticker(e));
        return;
      }
      if (!wasDragging) {
        const totalDx = e.clientX - startCX;
        const totalDy = e.clientY - startCY;
        if (Math.abs(totalDx) < DRAG_THRESHOLD && Math.abs(totalDy) < DRAG_THRESHOLD) return;
        wasDragging = true;
        setHovered(null);
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      rotY += dx * 0.45;
      rotX -= dy * 0.45;
      rotX = Math.max(-89, Math.min(89, rotX));
      applyOrbit();
    });

    el.addEventListener("pointerup", () => {
      isDragging = false;
      if (!wasDragging && downStickerIdx !== null) {
        handleStickerClick(downStickerIdx);
      }
      downStickerIdx = null;
      wasDragging = false;
    });

    el.addEventListener("pointercancel", () => {
      isDragging = false;
      downStickerIdx = null;
      wasDragging = false;
    });

    el.addEventListener("lostpointercapture", () => {
      isDragging = false;
      downStickerIdx = null;
      wasDragging = false;
    });

    el.addEventListener("pointerleave", () => setHovered(null));
  }

  // ---- sizing -------------------------------------------------------------
  function updateSize() {
    const w = sceneBox.clientWidth;
    const h = sceneBox.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, true);
    camera.aspect = w / h;
    // match the old 1200px CSS perspective at the z=0 plane
    camera.fov = 2 * Math.atan(h / (2 * CAMERA_DIST)) * 180 / Math.PI;
    camera.updateProjectionMatrix();
  }

  // ---- init / render loop -------------------------------------------------
  function init(container) {
    sceneBox = container;

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.display = "block";
    sceneBox.appendChild(renderer.domElement);

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(20, 1, 5, 5000);
    camera.position.set(0, 0, CAMERA_DIST);
    camera.lookAt(0, 0, 0);

    orbitGroup = new THREE.Group();
    scene.add(orbitGroup);

    cubeGroup = new THREE.Group();
    orbitGroup.add(cubeGroup);

    turnPivot = new THREE.Group();
    cubeGroup.add(turnPivot);

    for (let f = 0; f < 6; f++) buildFaceBacking(f);
    for (let idx = 0; idx < 96; idx++) {
      buildSticker(idx, Math.floor(idx / 16), Math.floor((idx % 16) / 4), idx % 4);
    }

    applyOrbit();
    updateSize();
    wirePointerEvents();
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(updateSize).observe(sceneBox);
    } else {
      window.addEventListener("resize", updateSize);
    }

    document.getElementById("btnResetCam").addEventListener("click", resetCamera);

    const renderLoop = () => {
      requestAnimationFrame(renderLoop);
      renderer.render(scene, camera);
    };
    renderLoop();
  }

  return {
    init,
    setStickerColors,
    animateStickerTurn,
    clearAnimated,
    animatePivotTurn,
    finishPivotTurn,
    cancelTurn,
    setTurnFacesTransparent
  };
})();
