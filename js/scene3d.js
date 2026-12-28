/**
 * scene3d.js — Three.js antigravity background scene for NET ScoreCheck.
 *
 * Floating academic objects:
 * - OMR answer bubbles (translucent glass spheres + crisp ringed A/B/C/D / 1/2/3/4 discs)
 * - Hardcover books (cover, spine ridge, ivory page block)
 * - Graduation caps (mortarboard diamond, skullcap, gold button, swaying tassel)
 * - Ambient cosmic dust motes
 *
 * Optimizations:
 * - Gently reacts to mouse & touch movement with smooth damping.
 * - Automatically reduces object count & DPR on phones/small screens.
 * - Respects prefers-reduced-motion and manual pause toggle.
 * - Graceful no-op fallback if WebGL is unavailable.
 */

import * as THREE from 'three';

function createBubbleTexture(label, filled = false, accentHex = '#38bdf8') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, size, size);

  // Subtle dark frosted base
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fillStyle = filled ? accentHex : 'rgba(15, 25, 58, 0.72)';
  ctx.fill();

  // Outer crisp ring
  ctx.lineWidth = 6;
  ctx.strokeStyle = filled ? '#ecfeff' : accentHex;
  ctx.stroke();

  if (filled) {
    // Inner filled sheen
    const grad = ctx.createRadialGradient(48, 42, 6, 64, 64, 52);
    grad.addColorStop(0, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.arc(64, 64, 50, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
  }

  ctx.fillStyle = filled ? '#061224' : '#e0f2fe';
  ctx.font = '700 46px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildBook(colorHex) {
  const group = new THREE.Group();

  const coverMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.42,
    metalness: 0.12,
  });
  const pagesMat = new THREE.MeshStandardMaterial({
    color: '#e6ecf8',
    roughness: 0.75,
    metalness: 0.0,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    roughness: 0.35,
    metalness: 0.65,
  });

  // Back & front covers
  const frontCover = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 1.42), coverMat);
  frontCover.position.y = 0.14;
  const backCover = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 1.42), coverMat);
  backCover.position.y = -0.14;

  // Spine
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.36, 1.42), coverMat);
  spine.position.x = -0.5;

  // Gold spine ridges
  const band1 = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.37, 0.07), bandMat);
  band1.position.set(-0.5, 0, 0.42);
  const band2 = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.37, 0.07), bandMat);
  band2.position.set(-0.5, 0, -0.42);

  // Page block
  const pages = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 1.32), pagesMat);
  pages.position.x = 0.02;

  group.add(frontCover, backCover, spine, band1, band2, pages);
  return group;
}

function buildGraduationCap() {
  const group = new THREE.Group();

  const fabricMat = new THREE.MeshStandardMaterial({
    color: '#1e2b58',
    roughness: 0.55,
    metalness: 0.2,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#314485',
    roughness: 0.4,
    metalness: 0.3,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    roughness: 0.28,
    metalness: 0.78,
  });

  // Mortarboard top (diamond square)
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 1.5), fabricMat);
  board.rotation.y = Math.PI / 4;
  board.position.y = 0.26;

  // Skull cap underneath
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.42, 20), rimMat);
  cap.position.y = 0.02;

  // Center button
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 16), goldMat);
  btn.position.y = 0.32;

  // Tassel cord & drop
  const tasselGroup = new THREE.Group();
  tasselGroup.position.set(0, 0.31, 0);
  const cord = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.035, 0.035), goldMat);
  cord.position.set(0.42, 0, 0);
  const hang = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.44, 8), goldMat);
  hang.position.set(0.83, -0.22, 0);
  const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 12), goldMat);
  tuft.position.set(0.83, -0.49, 0);
  tasselGroup.add(cord, hang, tuft);
  tasselGroup.rotation.y = -0.35;

  group.add(board, cap, btn, tasselGroup);
  group.userData.tassel = tasselGroup;
  return group;
}

export function initAntigravityScene(canvas) {
  if (!canvas) return { setPaused() {}, pulseReveal() {} };

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = window.innerWidth < 768 || navigator.maxTouchPoints > 1;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isMobile,
      alpha: true,
      powerPreference: isMobile ? 'low-power' : 'default',
    });
  } catch {
    return { setPaused() {}, pulseReveal() {} };
  }

  const maxDpr = isMobile ? 1.25 : 1.75;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#070c1e', 0.032);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 80);
  camera.position.set(0, 0.2, isMobile ? 17 : 15);

  // Lighting
  const ambient = new THREE.AmbientLight('#b8ccff', 0.72);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight('#7dd3fc', 1.45);
  keyLight.position.set(8, 10, 12);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#a78bfa', 1.15);
  rimLight.position.set(-10, -4, -6);
  scene.add(rimLight);

  const warmPoint = new THREE.PointLight('#fbbf24', 0.9, 26);
  warmPoint.position.set(0, -5, 6);
  scene.add(warmPoint);

  // World group responds subtly to mouse/touch parallax
  const world = new THREE.Group();
  scene.add(world);

  const floaters = [];

  // 1) Floating OMR Bubbles (keep them around periphery so center text stays crystal crisp)
  const bubbleCount = isMobile ? 10 : 18;
  const labels = ['1', '2', '3', '4'];
  const accents = ['#38bdf8', '#818cf8', '#34d399', '#a78bfa'];
  const bubbleGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.1, 24);
  bubbleGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < bubbleCount; i++) {
    const filled = i % 3 === 0;
    const label = labels[i % labels.length];
    const accent = accents[i % accents.length];
    const tex = createBubbleTexture(label, filled, accent);

    const sideMat = new THREE.MeshStandardMaterial({
      color: accent,
      roughness: 0.35,
      metalness: 0.25,
      transparent: true,
      opacity: 0.55,
    });
    const faceMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: isMobile ? 0.58 : 0.74,
    });
    const mesh = new THREE.Mesh(bubbleGeo, [sideMat, faceMat, faceMat]);

    // Position around left/right flanks and deep background
    const angle = (i / bubbleCount) * Math.PI * 2;
    const ringRadius = isMobile ? 5.2 + (i % 3) * 2.2 : 6.6 + (i % 4) * 2.1;
    const x = Math.cos(angle) * ringRadius * 1.32;
    const y = Math.sin(angle) * ringRadius * 0.72 + (Math.random() - 0.5) * 1.4;
    const z = -2.2 - Math.random() * 8.5;

    const s = 0.7 + Math.random() * 0.65;
    mesh.scale.setScalar(s);
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random() * 0.5 - 0.25, Math.random() * 0.7 - 0.35, Math.random() * 0.3 - 0.15);

    world.add(mesh);
    floaters.push({
      mesh,
      baseY: y,
      baseX: x,
      speed: 0.32 + Math.random() * 0.45,
      amp: 0.28 + Math.random() * 0.35,
      phase: Math.random() * Math.PI * 2,
      rotSpeed: { x: (Math.random() - 0.5) * 0.22, y: (Math.random() - 0.5) * 0.3 },
      type: 'bubble',
    });
  }

  // 2) Floating Hardcover Books
  const bookColors = ['#1e3a8a', '#312e81', '#0f766e', '#4c1d95', '#0369a1', '#1d4ed8'];
  const bookSpots = isMobile
    ? [
        [-5.8, 3.6, -4.5],
        [5.6, -2.8, -5.0],
        [4.8, 4.4, -7.2],
      ]
    : [
        [-9.2, 3.4, -3.5],
        [9.0, -2.5, -3.2],
        [-8.6, -3.6, -5.8],
        [8.4, 4.0, -6.2],
        [-4.5, -5.2, -7.8],
        [3.8, 5.2, -8.5],
      ];

  bookSpots.forEach(([x, y, z], idx) => {
    const book = buildBook(bookColors[idx % bookColors.length]);
    book.position.set(x, y, z);
    book.rotation.set(0.35 + idx * 0.25, 0.6 + idx * 0.4, -0.25 + (idx % 2) * 0.45);
    const sc = isMobile ? 0.85 : 1.05 + (idx % 2) * 0.16;
    book.scale.setScalar(sc);
    world.add(book);
    floaters.push({
      mesh: book,
      baseY: y,
      baseX: x,
      speed: 0.28 + idx * 0.04,
      amp: 0.36 + (idx % 2) * 0.14,
      phase: idx * 1.15,
      rotSpeed: { x: 0.09, y: 0.14 * (idx % 2 === 0 ? 1 : -1) },
      type: 'book',
    });
  });

  // 3) Floating Graduation Caps
  const capSpots = isMobile
    ? [
        [5.4, 2.2, -3.8],
        [-5.6, -3.0, -5.5],
      ]
    : [
        [8.5, 2.1, -2.8],
        [-8.8, 1.0, -4.4],
        [-3.6, 5.4, -7.0],
        [5.2, -4.8, -6.6],
      ];

  capSpots.forEach(([x, y, z], idx) => {
    const cap = buildGraduationCap();
    cap.position.set(x, y, z);
    cap.rotation.set(0.28, idx * 0.9, (idx % 2 === 0 ? 1 : -1) * 0.18);
    cap.scale.setScalar(isMobile ? 0.82 : 1.0 + (idx % 2) * 0.18);
    world.add(cap);
    floaters.push({
      mesh: cap,
      baseY: y,
      baseX: x,
      speed: 0.34 + idx * 0.05,
      amp: 0.42,
      phase: idx * 1.7 + 0.4,
      rotSpeed: { x: 0.04, y: 0.16 * (idx % 2 === 0 ? -1 : 1) },
      type: 'cap',
    });
  });

  // 4) Ambient star/dust motes
  const starCount = isMobile ? 90 : 220;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    starPositions[i * 3] = (Math.random() - 0.5) * 38;
    starPositions[i * 3 + 1] = (Math.random() - 0.5) * 24;
    starPositions[i * 3 + 2] = -2 - Math.random() * 20;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({
    color: '#bae6fd',
    size: isMobile ? 0.08 : 0.065,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  world.add(stars);

  // Pointer tracking
  const targetPointer = { x: 0, y: 0 };
  const smoothPointer = { x: 0, y: 0 };
  let boost = 0;
  let paused = prefersReduced;

  function onPointerMove(e) {
    if (paused) return;
    targetPointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    targetPointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  }

  function onTouchMove(e) {
    if (paused || !e.touches?.length) return;
    const t = e.touches[0];
    targetPointer.x = (t.clientX / window.innerWidth) * 2 - 1;
    targetPointer.y = -(t.clientY / window.innerHeight) * 2 + 1;
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.render(scene, camera);
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  // Render initial crisp static frame immediately
  renderer.render(scene, camera);

  let rafId = null;
  let lastTime = performance.now();
  let elapsed = 0;

  function animate(now) {
    if (paused) {
      rafId = null;
      return;
    }
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    elapsed += dt;

    // Smooth pointer parallax damping
    smoothPointer.x += (targetPointer.x - smoothPointer.x) * 0.05;
    smoothPointer.y += (targetPointer.y - smoothPointer.y) * 0.05;

    if (boost > 0) {
      boost = Math.max(0, boost - dt * 1.4);
    }

    const strength = isMobile ? 0.55 : 1.0;
    world.rotation.y = smoothPointer.x * 0.14 * strength;
    world.rotation.x = -smoothPointer.y * 0.09 * strength;

    camera.position.x = smoothPointer.x * 0.65 * strength;
    camera.position.y = 0.2 + smoothPointer.y * 0.45 * strength;

    for (const f of floaters) {
      const m = f.mesh;
      const sway = Math.sin(elapsed * f.speed + f.phase);
      m.position.y = f.baseY + sway * f.amp + boost * 0.35 * sway;
      m.position.x = f.baseX + Math.cos(elapsed * (f.speed * 0.65) + f.phase) * 0.18;

      m.rotation.y += f.rotSpeed.y * dt * (1 + boost * 1.8);
      m.rotation.x += f.rotSpeed.x * dt * (1 + boost * 1.2);

      if (f.type === 'cap' && m.userData.tassel) {
        m.userData.tassel.rotation.z = Math.sin(elapsed * 1.3 + f.phase) * 0.09;
      }
    }

    stars.rotation.y = elapsed * 0.012;

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  }

  if (!paused) {
    rafId = requestAnimationFrame(animate);
  }

  return {
    setPaused(nextPaused) {
      paused = Boolean(nextPaused);
      if (paused) {
        if (rafId != null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        renderer.render(scene, camera);
      } else if (rafId == null) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(animate);
      }
    },
    pulseReveal() {
      if (paused) return;
      boost = 1.0;
    },
  };
}
