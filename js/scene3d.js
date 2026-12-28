/**
 * scene3d.js — Premium studio-lit Three.js antigravity world for NET ScoreCheck.
 *
 * Visual upgrades:
 * - Procedural studio HDR-like reflection map via PMREMGenerator (zero external loads)
 *   for genuine glossy specular reflections on glass orbs, gold foil & orbital rings.
 * - Sculpted translucent physical-glass OMR spheres containing crisp 1/2/3/4 answer discs.
 * - Detailed hardcover books with metallic gold foil trim, page-edge texture & swaying ribbon.
 * - Sculpted graduation caps with gold border trim, metallic button & swaying multi-part tassel.
 * - Slow-rotating precision orbital rings framing the hero in 3D space.
 * - Soft radial bokeh particles & mouse/touch reactive camera parallax.
 * - Celebratory 3D antigravity burst of emerald/cyan glowing orbs on Score Reveal!
 * - Tuned for phones & full prefers-reduced-motion support.
 */

import * as THREE from 'three';

/**
 * Generates a rich procedural studio reflection texture for glossy metallic/glass PBR materials.
 */
function createStudioEnvMap(renderer) {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep cosmic base
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#102454');
  base.addColorStop(0.5, '#070e24');
  base.addColorStop(1, '#181038');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Softbox key light (cyan-white)
  const addSoftbox = (x, y, rx, ry, color) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  addSoftbox(64, 24, 58, 22, 'rgba(186, 238, 255, 0.95)');
  addSoftbox(200, 32, 46, 20, 'rgba(196, 181, 253, 0.9)');
  addSoftbox(130, 108, 70, 24, 'rgba(251, 191, 36, 0.72)');
  addSoftbox(26, 86, 36, 24, 'rgba(52, 211, 153, 0.65)');

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(tex);
  tex.dispose();
  pmrem.dispose();
  return envRT.texture;
}

/**
 * Soft glowing circular bokeh texture (no boxy point sprites).
 */
function createGlowSpriteTexture(innerColor, outerColor = 'rgba(0,0,0,0)') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 60);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.35, innerColor.replace(/[\d.]+\)$/, '0.45)'));
  g.addColorStop(1, outerColor);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp OMR option badge texture rendered inside each translucent glass orb.
 */
function createOmrBadgeTexture(label, filled = false, accentHex = '#38bdf8') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Outer glowing ring
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.fillStyle = filled ? accentHex : 'rgba(8, 16, 40, 0.85)';
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = filled ? '#f0fdf4' : accentHex;
  ctx.stroke();

  if (filled) {
    const sheen = ctx.createRadialGradient(92, 84, 10, 128, 128, 105);
    sheen.addColorStop(0, 'rgba(255,255,255,0.55)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.arc(128, 128, 102, 0, Math.PI * 2);
    ctx.fillStyle = sheen;
    ctx.fill();
  }

  ctx.fillStyle = filled ? '#04121f' : '#f0f9ff';
  ctx.font = '800 104px "Space Grotesk", Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Striped ivory paper-edge texture for books.
 */
function createPageEdgeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eef2fa';
  ctx.fillRect(0, 0, 64, 128);
  for (let y = 0; y < 128; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(100,116,139,0.28)' : 'rgba(148,163,184,0.16)';
    ctx.fillRect(0, y, 64, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a glossy physical glass OMR bubble sphere enclosing a glowing option disc.
 */
function buildGlassOmrOrb(label, filled, accentHex, glowTex) {
  const group = new THREE.Group();

  // Translucent physical glass shell
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: filled ? accentHex : '#c7e9ff',
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: filled ? 0.34 : 0.24,
    reflectivity: 1.0,
    depthWrite: false,
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.62, 28, 28), glassMat);

  // Subtle metallic equatorial halo ring
  const ringMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: filled ? 0.75 : 0.45,
    roughness: 0.2,
    metalness: 0.85,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.67, 0.022, 12, 48), ringMat);
  ring.rotation.x = Math.PI * 0.42;

  // Inner crisp OMR badge disc
  const badgeTex = createOmrBadgeTexture(label, filled, accentHex);
  const discGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.08, 32);
  discGeo.rotateX(Math.PI / 2);
  const discEdge = new THREE.MeshStandardMaterial({
    color: accentHex,
    metalness: 0.7,
    roughness: 0.22,
    emissive: accentHex,
    emissiveIntensity: 0.3,
  });
  const discFace = new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true });
  const disc = new THREE.Mesh(discGeo, [discEdge, discFace, discFace]);

  // Soft outer bokeh glow sprite
  const spriteMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: accentHex,
    transparent: true,
    opacity: filled ? 0.52 : 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glow = new THREE.Sprite(spriteMat);
  glow.scale.set(2.3, 2.3, 1);

  group.add(glow, disc, shell, ring);
  group.userData.ring = ring;
  return group;
}

/**
 * Builds a rich hardcover academic book with gold foil detailing & swaying bookmark ribbon.
 */
function buildPremiumBook(colorHex, accentHex, pageTex) {
  const group = new THREE.Group();

  const coverMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.32,
    metalness: 0.18,
    clearcoat: 0.45,
    clearcoatRoughness: 0.3,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#92400e',
    emissiveIntensity: 0.18,
    roughness: 0.2,
    metalness: 0.92,
  });
  const pagesMat = new THREE.MeshStandardMaterial({
    map: pageTex,
    roughness: 0.7,
    metalness: 0.0,
  });
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.3,
    roughness: 0.45,
    metalness: 0.2,
  });

  // Covers & spine
  const frontCover = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.09, 1.56), coverMat);
  frontCover.position.y = 0.16;
  const backCover = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.09, 1.56), coverMat);
  backCover.position.y = -0.16;
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 1.56, 16, 1, false, Math.PI, Math.PI), coverMat);
  spine.rotation.x = Math.PI / 2;
  spine.position.x = -0.57;

  // Gold foil spine bands
  [-0.5, 0, 0.5].forEach((zOff) => {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.065), goldMat);
    band.position.set(-0.62, 0, zOff);
    group.add(band);
  });

  // Gold foil frame emblem on front cover
  const foilFrame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.018, 0.96), goldMat);
  foilFrame.position.set(0.04, 0.206, 0);
  const foilInset = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.022, 0.88), coverMat);
  foilInset.position.set(0.04, 0.207, 0);
  const foilLine1 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.026, 0.07), goldMat);
  foilLine1.position.set(0.04, 0.209, -0.14);
  const foilLine2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.026, 0.05), goldMat);
  foilLine2.position.set(0.04, 0.209, 0.06);

  // Page block
  const pages = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.24, 1.46), pagesMat);
  pages.position.x = 0.03;

  // Swaying bookmark ribbon
  const ribbonPivot = new THREE.Group();
  ribbonPivot.position.set(0.16, 0.0, 0.72);
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.55), ribbonMat);
  ribbon.position.z = 0.26;
  ribbonPivot.add(ribbon);

  group.add(frontCover, backCover, spine, foilFrame, foilInset, foilLine1, foilLine2, pages, ribbonPivot);
  group.userData.ribbon = ribbonPivot;
  return group;
}

/**
 * Builds a premium sculpted graduation cap with gold mortarboard trim & swaying silk tassel.
 */
function buildPremiumGraduationCap() {
  const group = new THREE.Group();

  const fabricMat = new THREE.MeshPhysicalMaterial({
    color: '#1b2859',
    roughness: 0.42,
    metalness: 0.22,
    clearcoat: 0.35,
    sheen: 0.8,
    sheenColor: new THREE.Color('#60a5fa'),
  });
  const bandMat = new THREE.MeshPhysicalMaterial({
    color: '#2d3f85',
    roughness: 0.36,
    metalness: 0.28,
    clearcoat: 0.3,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#b45309',
    emissiveIntensity: 0.25,
    roughness: 0.18,
    metalness: 0.94,
  });

  // Mortarboard top
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.085, 1.62), fabricMat);
  board.rotation.y = Math.PI / 4;
  board.position.y = 0.29;

  // Crisp gold edge trim around board
  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.032, 1.65), goldMat);
  trim.rotation.y = Math.PI / 4;
  trim.position.y = 0.29;

  // Sculpted skullcap + metallic bottom band
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.59, 0.46, 28), bandMat);
  cap.position.y = 0.03;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.028, 12, 36), goldMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = -0.18;

  // Glossy gold stud button
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.07, 20), goldMat);
  btn.position.y = 0.355;

  // Swaying multi-segment silk tassel
  const tasselGroup = new THREE.Group();
  tasselGroup.position.set(0, 0.345, 0);
  const cord = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.038, 0.038), goldMat);
  cord.position.set(0.46, 0, 0);
  const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.48, 10), goldMat);
  drop.position.set(0.91, -0.24, 0);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 14), goldMat);
  knot.position.set(0.91, -0.46, 0);
  const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.135, 0.28, 16), goldMat);
  tuft.position.set(0.91, -0.62, 0);
  tasselGroup.add(cord, drop, knot, tuft);
  tasselGroup.rotation.y = -0.35;

  group.add(trim, board, cap, collar, btn, tasselGroup);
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
      antialias: true,
      alpha: true,
      powerPreference: isMobile ? 'low-power' : 'high-performance',
    });
  } catch {
    return { setPaused() {}, pulseReveal() {} };
  }

  const maxDpr = isMobile ? 1.4 : 2.0;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#070d22', 0.022);
  scene.environment = createStudioEnvMap(renderer);

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 90);
  camera.position.set(0, 0.15, isMobile ? 16.5 : 13.8);

  // Studio Three-Point + Rim Lighting
  scene.add(new THREE.AmbientLight('#b8d4ff', 0.55));

  const keyLight = new THREE.DirectionalLight('#e0f7ff', 2.0);
  keyLight.position.set(9, 12, 12);
  scene.add(keyLight);

  const violetRim = new THREE.DirectionalLight('#a78bfa', 1.8);
  violetRim.position.set(-11, -3, -6);
  scene.add(violetRim);

  const emeraldAccent = new THREE.PointLight('#34d399', 2.2, 28);
  emeraldAccent.position.set(-7, 5, 4);
  scene.add(emeraldAccent);

  const amberAccent = new THREE.PointLight('#fbbf24', 2.0, 26);
  amberAccent.position.set(7, -4, 5);
  scene.add(amberAccent);

  const cyanCenter = new THREE.PointLight('#38bdf8', 1.8, 22);
  cyanCenter.position.set(0, 4, -2);
  scene.add(cyanCenter);

  // World group responds smoothly to mouse / touch parallax
  const world = new THREE.Group();
  scene.add(world);

  const glowTex = createGlowSpriteTexture('rgba(255,255,255,0.95)');
  const pageTex = createPageEdgeTexture();

  // 1) Precision Hero Orbital Rings (subtle cosmic gyroscope depth)
  const orbitalGroup = new THREE.Group();
  orbitalGroup.position.set(0, 0.8, -6.4);
  const ring1 = new THREE.Mesh(
    new THREE.TorusGeometry(isMobile ? 5.2 : 6.4, 0.025, 16, 120),
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 0.75,
      roughness: 0.15,
      metalness: 0.9,
      transparent: true,
      opacity: 0.42,
    })
  );
  ring1.rotation.set(1.15, 0.35, 0.2);

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(isMobile ? 6.5 : 8.2, 0.02, 16, 120),
    new THREE.MeshStandardMaterial({
      color: '#a78bfa',
      emissive: '#818cf8',
      emissiveIntensity: 0.65,
      roughness: 0.2,
      metalness: 0.85,
      transparent: true,
      opacity: 0.32,
    })
  );
  ring2.rotation.set(0.85, -0.55, 0.15);

  const ring3 = new THREE.Mesh(
    new THREE.TorusGeometry(isMobile ? 3.8 : 4.6, 0.018, 12, 96),
    new THREE.MeshStandardMaterial({
      color: '#34d399',
      emissive: '#10b981',
      emissiveIntensity: 0.7,
      roughness: 0.15,
      metalness: 0.9,
      transparent: true,
      opacity: 0.3,
    })
  );
  ring3.rotation.set(1.38, -0.1, -0.3);

  orbitalGroup.add(ring1, ring2, ring3);
  world.add(orbitalGroup);

  const floaters = [];

  // 2) Translucent Physical-Glass OMR Spheres
  const omrConfigs = isMobile
    ? [
        { pos: [-4.4, 4.3, -2.2], label: '1', filled: true, accent: '#38bdf8', s: 0.86 },
        { pos: [4.6, 3.6, -2.0], label: '2', filled: false, accent: '#a78bfa', s: 0.82 },
        { pos: [-4.2, -2.2, -2.8], label: '3', filled: false, accent: '#34d399', s: 0.76 },
        { pos: [4.5, -2.8, -2.5], label: '4', filled: true, accent: '#fbbf24', s: 0.84 },
        { pos: [-2.4, 5.8, -5.0], label: '✓', filled: true, accent: '#34d399', s: 0.75 },
        { pos: [2.6, -5.2, -4.6], label: '2', filled: false, accent: '#38bdf8', s: 0.72 },
      ]
    : [
        { pos: [-6.4, 3.6, -1.2], label: '1', filled: true, accent: '#38bdf8', s: 1.05 },
        { pos: [6.8, 3.1, -1.0], label: '2', filled: false, accent: '#a78bfa', s: 1.0 },
        { pos: [-7.2, -1.2, -1.8], label: '3', filled: false, accent: '#34d399', s: 0.94 },
        { pos: [7.4, -1.8, -1.6], label: '4', filled: true, accent: '#fbbf24', s: 1.02 },
        { pos: [-5.1, -4.1, -3.4], label: '✓', filled: true, accent: '#34d399', s: 0.92 },
        { pos: [5.4, -4.4, -3.8], label: '✓', filled: true, accent: '#38bdf8', s: 0.88 },
        { pos: [-4.4, 5.1, -4.6], label: '2', filled: false, accent: '#818cf8', s: 0.82 },
        { pos: [4.8, 5.0, -4.8], label: '3', filled: false, accent: '#38bdf8', s: 0.8 },
        { pos: [-9.2, 1.4, -5.2], label: '4', filled: false, accent: '#fbbf24', s: 0.95 },
        { pos: [9.4, 1.0, -5.4], label: '1', filled: true, accent: '#a78bfa', s: 0.95 },
      ];

  omrConfigs.forEach((cfg, idx) => {
    const orb = buildGlassOmrOrb(cfg.label, cfg.filled, cfg.accent, glowTex);
    orb.position.set(...cfg.pos);
    orb.scale.setScalar(cfg.s);
    world.add(orb);
    floaters.push({
      mesh: orb,
      baseX: cfg.pos[0],
      baseY: cfg.pos[1],
      baseZ: cfg.pos[2],
      speed: 0.55 + (idx % 4) * 0.14,
      amp: 0.34 + (idx % 3) * 0.12,
      phase: idx * 0.95,
      rotSpeed: { x: 0.14 * (idx % 2 === 0 ? 1 : -1), y: 0.38 * (idx % 2 === 0 ? 1 : -1) },
      type: 'orb',
    });
  });

  // 3) Premium Hardcover Books
  const bookSpecs = isMobile
    ? [
        { pos: [-4.3, 1.5, -3.6], color: '#1d4ed8', accent: '#38bdf8', s: 0.82 },
        { pos: [4.4, 0.8, -3.8], color: '#5b21b6', accent: '#f472b6', s: 0.78 },
        { pos: [-3.4, -4.8, -4.8], color: '#0f766e', accent: '#34d399', s: 0.76 },
      ]
    : [
        { pos: [-7.6, 1.6, -2.6], color: '#1d4ed8', accent: '#38bdf8', s: 1.08 },
        { pos: [7.8, 1.1, -2.4], color: '#4c1d95', accent: '#fbbf24', s: 1.04 },
        { pos: [-6.8, -3.2, -3.8], color: '#0f766e', accent: '#34d399', s: 0.96 },
        { pos: [6.8, -3.6, -3.4], color: '#1e3a8a', accent: '#38bdf8', s: 0.98 },
        { pos: [-2.8, 5.2, -6.2], color: '#6d28d9', accent: '#c4b5fd', s: 0.82 },
        { pos: [3.2, -5.2, -6.4], color: '#0369a1', accent: '#6ee7b7', s: 0.84 },
      ];

  bookSpecs.forEach((b, idx) => {
    const book = buildPremiumBook(b.color, b.accent, pageTex);
    book.position.set(...b.pos);
    book.rotation.set(0.45 + idx * 0.2, 0.55 * (idx % 2 === 0 ? 1 : -1), -0.25 + (idx % 3) * 0.22);
    book.scale.setScalar(b.s);
    world.add(book);
    floaters.push({
      mesh: book,
      baseX: b.pos[0],
      baseY: b.pos[1],
      baseZ: b.pos[2],
      speed: 0.42 + idx * 0.06,
      amp: 0.42,
      phase: idx * 1.3 + 0.5,
      rotSpeed: { x: 0.14, y: 0.22 * (idx % 2 === 0 ? 1 : -1) },
      type: 'book',
    });
  });

  // 4) Premium Graduation Caps
  const capSpecs = isMobile
    ? [
        { pos: [3.6, 5.2, -3.2], s: 0.78 },
        { pos: [-3.9, -3.6, -3.5], s: 0.74 },
      ]
    : [
        { pos: [6.2, 4.4, -2.0], s: 1.05 },
        { pos: [-6.4, 4.3, -2.6], s: 1.0 },
        { pos: [-8.6, -2.4, -4.6], s: 0.92 },
        { pos: [8.8, -2.8, -4.8], s: 0.95 },
      ];

  capSpecs.forEach((c, idx) => {
    const cap = buildPremiumGraduationCap();
    cap.position.set(...c.pos);
    cap.rotation.set(0.32, idx * 0.85, (idx % 2 === 0 ? 1 : -1) * 0.22);
    cap.scale.setScalar(c.s);
    world.add(cap);
    floaters.push({
      mesh: cap,
      baseX: c.pos[0],
      baseY: c.pos[1],
      baseZ: c.pos[2],
      speed: 0.48 + idx * 0.07,
      amp: 0.46,
      phase: idx * 1.6 + 0.2,
      rotSpeed: { x: 0.08, y: 0.25 * (idx % 2 === 0 ? -1 : 1) },
      type: 'cap',
    });
  });

  // 5) Soft Glowing Bokeh Particles
  const starCount = isMobile ? 65 : 150;
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const palette = [
    new THREE.Color('#38bdf8'),
    new THREE.Color('#a78bfa'),
    new THREE.Color('#34d399'),
    new THREE.Color('#fde68a'),
  ];
  for (let i = 0; i < starCount; i++) {
    starPos[i * 3] = (Math.random() - 0.5) * 32;
    starPos[i * 3 + 1] = (Math.random() - 0.5) * 20;
    starPos[i * 3 + 2] = -1 - Math.random() * 16;
    const c = palette[i % palette.length];
    starColors[i * 3] = c.r;
    starColors[i * 3 + 1] = c.g;
    starColors[i * 3 + 2] = c.b;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      size: isMobile ? 0.34 : 0.38,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  world.add(stars);

  // 6) Celebratory burst particles (triggered on Score Reveal!)
  const burstParticles = [];
  const burstGeo = new THREE.OctahedronGeometry(0.14, 1);

  function spawnCelebrationBurst() {
    const burstColors = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa'];
    const count = isMobile ? 16 : 30;
    for (let i = 0; i < count; i++) {
      const col = burstColors[i % burstColors.length];
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.1,
        roughness: 0.15,
        metalness: 0.8,
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(burstGeo, mat);
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const spd = 2.6 + Math.random() * 3.8;
      m.position.set(0, -1.2, 2.5);
      world.add(m);
      burstParticles.push({
        mesh: m,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd * 0.75 + 2.2,
        vz: -0.5 - Math.random() * 3.5,
        life: 0,
        maxLife: 1.4 + Math.random() * 0.8,
      });
    }
  }

  // Smooth mouse & touch parallax tracking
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

  // Render initial lit frame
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

    smoothPointer.x += (targetPointer.x - smoothPointer.x) * 0.06;
    smoothPointer.y += (targetPointer.y - smoothPointer.y) * 0.06;

    if (boost > 0) boost = Math.max(0, boost - dt * 1.15);

    const strength = isMobile ? 0.6 : 1.0;
    world.rotation.y = smoothPointer.x * 0.22 * strength;
    world.rotation.x = -smoothPointer.y * 0.14 * strength;

    camera.position.x = smoothPointer.x * 1.15 * strength;
    camera.position.y = 0.15 + smoothPointer.y * 0.72 * strength;
    camera.lookAt(0, 0, -1.5);

    // Precision orbital rings rotate gracefully
    const ringSpin = 1 + boost * 3.5;
    ring1.rotation.z += dt * 0.18 * ringSpin;
    ring2.rotation.z -= dt * 0.13 * ringSpin;
    ring3.rotation.x += dt * 0.14 * ringSpin;
    ring3.rotation.z += dt * 0.22 * ringSpin;

    // Gentle zero-gravity drift for every object
    for (const f of floaters) {
      const m = f.mesh;
      const wave = Math.sin(elapsed * f.speed + f.phase);
      const driftX = Math.cos(elapsed * (f.speed * 0.68) + f.phase);

      m.position.y = f.baseY + wave * f.amp + boost * 0.45 * wave;
      m.position.x = f.baseX + driftX * 0.26;
      m.position.z = f.baseZ + Math.sin(elapsed * 0.4 + f.phase) * 0.25;

      m.rotation.y += f.rotSpeed.y * dt * (1 + boost * 2.2);
      m.rotation.x += f.rotSpeed.x * dt * (1 + boost * 1.5);

      if (f.type === 'orb' && m.userData.ring) {
        m.userData.ring.rotation.z += dt * 0.9 * (1 + boost * 2.0);
        m.userData.ring.rotation.x = Math.PI * 0.42 + Math.sin(elapsed + f.phase) * 0.25;
      } else if (f.type === 'cap' && m.userData.tassel) {
        m.userData.tassel.rotation.z = Math.sin(elapsed * 1.6 + f.phase) * 0.16;
      } else if (f.type === 'book' && m.userData.ribbon) {
        m.userData.ribbon.rotation.x = Math.sin(elapsed * 1.4 + f.phase) * 0.2;
      }
    }

    // Update celebration burst particles
    for (let i = burstParticles.length - 1; i >= 0; i--) {
      const p = burstParticles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        world.remove(p.mesh);
        p.mesh.material.dispose();
        burstParticles.splice(i, 1);
        continue;
      }
      const ratio = 1 - p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy -= 1.6 * dt; // very gentle low-gravity fall
      p.mesh.rotation.x += dt * 4;
      p.mesh.rotation.y += dt * 3;
      p.mesh.scale.setScalar(0.5 + ratio * 0.9);
      p.mesh.material.opacity = ratio;
    }

    stars.rotation.y = elapsed * 0.02;
    stars.rotation.x = Math.sin(elapsed * 0.1) * 0.04;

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
      spawnCelebrationBurst();
    },
  };
}
