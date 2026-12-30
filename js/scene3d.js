/**
 * scene3d.js — Full 360° rotatable studio-lit Three.js antigravity world.
 *
 * New in v5:
 * - True 360° spherical distribution of floating glass OMR spheres, gold-foil books,
 *   graduation caps, and precision orbital rings so rotating reveals art on EVERY side.
 * - Full spherical Orbit camera (drag anywhere on background, or anywhere at all in
 *   3D Explore Mode) with smooth inertia/momentum, touch support, zoom & reset.
 * - Optional gentle Auto-Orbit toggle & step-rotate buttons for mobile/keyboard users.
 * - Celebratory 3D antigravity burst on Score Reveal!
 * - Zero extra dependencies; respects phones & prefers-reduced-motion.
 */

import * as THREE from 'three';

function createStudioEnvMap(renderer) {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#102454');
  base.addColorStop(0.5, '#070e24');
  base.addColorStop(1, '#181038');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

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

function createOmrBadgeTexture(label, filled = false, accentHex = '#38bdf8') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.fillStyle = filled ? accentHex : 'rgba(8, 16, 40, 0.88)';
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

function buildGlassOmrOrb(label, filled, accentHex, glowTex) {
  const group = new THREE.Group();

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
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.62, 26, 26), glassMat);

  const ringMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: filled ? 0.78 : 0.48,
    roughness: 0.2,
    metalness: 0.85,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.024, 12, 46), ringMat);
  ring.rotation.x = Math.PI * 0.42;

  const badgeTex = createOmrBadgeTexture(label, filled, accentHex);
  const discGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.08, 28);
  discGeo.rotateX(Math.PI / 2);
  const discEdge = new THREE.MeshStandardMaterial({
    color: accentHex,
    metalness: 0.7,
    roughness: 0.22,
    emissive: accentHex,
    emissiveIntensity: 0.32,
  });
  const discFace = new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true });
  const disc = new THREE.Mesh(discGeo, [discEdge, discFace, discFace]);

  const spriteMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: accentHex,
    transparent: true,
    opacity: filled ? 0.54 : 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glow = new THREE.Sprite(spriteMat);
  glow.scale.set(2.35, 2.35, 1);

  group.add(glow, disc, shell, ring);
  group.userData.ring = ring;
  return group;
}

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

  const frontCover = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.09, 1.56), coverMat);
  frontCover.position.y = 0.16;
  const backCover = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.09, 1.56), coverMat);
  backCover.position.y = -0.16;
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 1.56, 16, 1, false, Math.PI, Math.PI), coverMat);
  spine.rotation.x = Math.PI / 2;
  spine.position.x = -0.57;

  [-0.5, 0, 0.5].forEach((zOff) => {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.065), goldMat);
    band.position.set(-0.62, 0, zOff);
    group.add(band);
  });

  const foilFrame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.018, 0.96), goldMat);
  foilFrame.position.set(0.04, 0.206, 0);
  const foilInset = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.022, 0.88), coverMat);
  foilInset.position.set(0.04, 0.207, 0);
  const foilLine1 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.026, 0.07), goldMat);
  foilLine1.position.set(0.04, 0.209, -0.14);
  const foilLine2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.026, 0.05), goldMat);
  foilLine2.position.set(0.04, 0.209, 0.06);

  const pages = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.24, 1.46), pagesMat);
  pages.position.x = 0.03;

  const ribbonPivot = new THREE.Group();
  ribbonPivot.position.set(0.16, 0.0, 0.72);
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.55), ribbonMat);
  ribbon.position.z = 0.26;
  ribbonPivot.add(ribbon);

  group.add(frontCover, backCover, spine, foilFrame, foilInset, foilLine1, foilLine2, pages, ribbonPivot);
  group.userData.ribbon = ribbonPivot;
  return group;
}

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

  const board = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.085, 1.62), fabricMat);
  board.rotation.y = Math.PI / 4;
  board.position.y = 0.29;

  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.032, 1.65), goldMat);
  trim.rotation.y = Math.PI / 4;
  trim.position.y = 0.29;

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.59, 0.46, 28), bandMat);
  cap.position.y = 0.03;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.028, 12, 36), goldMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = -0.18;

  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.07, 20), goldMat);
  btn.position.y = 0.355;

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

/**
 * Glowing 3D academic centerpiece core (visible beautifully when rotating in 3D Explore Mode!)
 */
function buildCenterEmblem(glowTex) {
  const group = new THREE.Group();

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.18,
    clearcoat: 1,
    transparent: true,
    opacity: 0.58,
  });
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 0), crystalMat);

  const wireMat = new THREE.MeshBasicMaterial({
    color: '#bae6fd',
    wireframe: true,
    transparent: true,
    opacity: 0.36,
  });
  const wire = new THREE.Mesh(new THREE.IcosahedronGeometry(1.42, 0), wireMat);

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: '#38bdf8',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  halo.scale.set(5.2, 5.2, 1);

  group.add(halo, core, wire);
  group.userData.core = core;
  group.userData.wire = wire;
  return group;
}

function sphericalToVec3(radius, theta, phi, out) {
  const sinPhi = Math.sin(phi);
  out.set(
    radius * sinPhi * Math.sin(theta),
    radius * Math.cos(phi),
    radius * sinPhi * Math.cos(theta)
  );
  return out;
}

export function initAntigravityScene(canvas) {
  const noop = {
    setPaused() {},
    pulseReveal() {},
    setAutoRotate() {},
    setExploreMode() {},
    rotateBy() {},
    zoomBy() {},
    resetView() {},
  };
  if (!canvas) return noop;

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
    return noop;
  }

  const maxDpr = isMobile ? 1.4 : 2.0;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#070d22', 0.016);
  scene.environment = createStudioEnvMap(renderer);

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 120);

  // Orbit Camera State (full 360°!)
  const defaultRadius = isMobile ? 17.2 : 14.5;
  const orbit = {
    theta: 0.0,            // horizontal angle (unbounded 360°!)
    phi: Math.PI * 0.46,   // vertical angle (clamped to avoid pole flip)
    radius: defaultRadius,
    targetTheta: 0.0,
    targetPhi: Math.PI * 0.46,
    targetRadius: defaultRadius,
    velTheta: 0,
    velPhi: 0,
    autoRotate: !prefersReduced,
    exploreMode: false,
    dragging: false,
    pointerId: null,
    lastX: 0,
    lastY: 0,
    pinchDist: 0,
  };

  function applyCamera() {
    sphericalToVec3(orbit.radius, orbit.theta, orbit.phi, camera.position);
    camera.lookAt(0, 0, 0);
  }
  applyCamera();

  // Studio Three-Point + Accent Lighting
  scene.add(new THREE.AmbientLight('#b8d4ff', 0.58));

  const keyLight = new THREE.DirectionalLight('#e0f7ff', 2.1);
  keyLight.position.set(10, 14, 14);
  scene.add(keyLight);

  const backRim = new THREE.DirectionalLight('#a78bfa', 1.9);
  backRim.position.set(-12, 4, -14);
  scene.add(backRim);

  const emeraldLight = new THREE.PointLight('#34d399', 2.4, 34);
  emeraldLight.position.set(-9, 6, 6);
  scene.add(emeraldLight);

  const amberLight = new THREE.PointLight('#fbbf24', 2.2, 34);
  amberLight.position.set(9, -5, -8);
  scene.add(amberLight);

  const cyanCoreLight = new THREE.PointLight('#38bdf8', 2.4, 28);
  cyanCoreLight.position.set(0, 0, 0);
  scene.add(cyanCoreLight);

  const world = new THREE.Group();
  scene.add(world);

  const glowTex = createGlowSpriteTexture('rgba(255,255,255,0.95)');
  const pageTex = createPageEdgeTexture();

  // 1) Centerpiece Emblem (shines prominently when user enters 3D Explore Mode)
  const centerEmblem = buildCenterEmblem(glowTex);
  world.add(centerEmblem);

  // 2) Precision 3D Orbital Gyroscope Rings (360° all around origin)
  const orbitalGroup = new THREE.Group();
  const ring1 = new THREE.Mesh(
    new THREE.TorusGeometry(isMobile ? 5.6 : 6.8, 0.032, 16, 128),
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 0.78,
      roughness: 0.15,
      metalness: 0.9,
      transparent: true,
      opacity: 0.48,
    })
  );
  ring1.rotation.set(1.15, 0.35, 0.2);

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(isMobile ? 7.2 : 8.8, 0.025, 16, 128),
    new THREE.MeshStandardMaterial({
      color: '#a78bfa',
      emissive: '#818cf8',
      emissiveIntensity: 0.68,
      roughness: 0.2,
      metalness: 0.85,
      transparent: true,
      opacity: 0.38,
    })
  );
  ring2.rotation.set(0.82, -0.55, 0.18);

  const ring3 = new THREE.Mesh(
    new THREE.TorusGeometry(isMobile ? 4.0 : 4.8, 0.022, 14, 108),
    new THREE.MeshStandardMaterial({
      color: '#34d399',
      emissive: '#10b981',
      emissiveIntensity: 0.72,
      roughness: 0.15,
      metalness: 0.9,
      transparent: true,
      opacity: 0.36,
    })
  );
  ring3.rotation.set(1.42, -0.1, -0.32);

  orbitalGroup.add(ring1, ring2, ring3);
  world.add(orbitalGroup);

  // 3) Full 360° Ring of Glass OMR Spheres, Gold-Foil Books & Graduation Caps!
  const floaters = [];

  const omrLabels = ['1', '2', '3', '4', '✓'];
  const accents = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#818cf8'];
  const orbCount = isMobile ? 10 : 16;

  for (let i = 0; i < orbCount; i++) {
    const angle = (i / orbCount) * Math.PI * 2;
    const elev = Math.sin(i * 1.9) * 3.8;
    const r = (isMobile ? 6.2 : 7.8) + (i % 3) * 1.45;
    const x = Math.sin(angle) * r;
    const z = Math.cos(angle) * r;
    const label = omrLabels[i % omrLabels.length];
    const filled = i % 2 === 0;
    const accent = accents[i % accents.length];

    const orb = buildGlassOmrOrb(label, filled, accent, glowTex);
    orb.position.set(x, elev, z);
    orb.scale.setScalar(isMobile ? 0.78 : 0.92 + (i % 2) * 0.16);
    world.add(orb);
    floaters.push({
      mesh: orb,
      baseX: x,
      baseY: elev,
      baseZ: z,
      speed: 0.52 + (i % 4) * 0.14,
      amp: 0.35 + (i % 3) * 0.12,
      phase: i * 0.75,
      rotSpeed: { x: 0.12 * (i % 2 === 0 ? 1 : -1), y: 0.36 * (i % 2 === 0 ? 1 : -1) },
      type: 'orb',
    });
  }

  const bookPalette = [
    ['#1d4ed8', '#38bdf8'],
    ['#4c1d95', '#fbbf24'],
    ['#0f766e', '#34d399'],
    ['#1e3a8a', '#38bdf8'],
    ['#6d28d9', '#c4b5fd'],
    ['#0369a1', '#6ee7b7'],
    ['#312e81', '#a78bfa'],
    ['#065f46', '#fde68a'],
  ];
  const bookCount = isMobile ? 5 : 8;
  for (let i = 0; i < bookCount; i++) {
    const angle = (i / bookCount) * Math.PI * 2 + 0.32;
    const r = isMobile ? 7.4 : 9.4;
    const x = Math.sin(angle) * r;
    const z = Math.cos(angle) * r;
    const y = Math.cos(i * 2.1) * 4.2;
    const [col, acc] = bookPalette[i % bookPalette.length];

    const book = buildPremiumBook(col, acc, pageTex);
    book.position.set(x, y, z);
    book.rotation.set(0.45 + i * 0.3, angle + 0.8, (i % 2 === 0 ? 1 : -1) * 0.25);
    book.scale.setScalar(isMobile ? 0.78 : 1.0 + (i % 2) * 0.14);
    world.add(book);
    floaters.push({
      mesh: book,
      baseX: x,
      baseY: y,
      baseZ: z,
      speed: 0.4 + (i % 3) * 0.08,
      amp: 0.44,
      phase: i * 1.15 + 0.4,
      rotSpeed: { x: 0.14, y: 0.24 * (i % 2 === 0 ? 1 : -1) },
      type: 'book',
    });
  }

  const capCount = isMobile ? 4 : 6;
  for (let i = 0; i < capCount; i++) {
    const angle = (i / capCount) * Math.PI * 2 + 0.55;
    const r = isMobile ? 6.6 : 8.5;
    const x = Math.sin(angle) * r;
    const z = Math.cos(angle) * r;
    const y = (i % 2 === 0 ? 1 : -1) * (2.6 + (i % 3) * 0.8);

    const cap = buildPremiumGraduationCap();
    cap.position.set(x, y, z);
    cap.rotation.set(0.32, angle, (i % 2 === 0 ? 1 : -1) * 0.2);
    cap.scale.setScalar(isMobile ? 0.76 : 1.02);
    world.add(cap);
    floaters.push({
      mesh: cap,
      baseX: x,
      baseY: y,
      baseZ: z,
      speed: 0.46 + i * 0.05,
      amp: 0.48,
      phase: i * 1.55,
      rotSpeed: { x: 0.07, y: 0.26 * (i % 2 === 0 ? -1 : 1) },
      type: 'cap',
    });
  }

  // 4) Full 360° Spherical Bokeh Starfield
  const starCount = isMobile ? 90 : 220;
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const colorSet = [
    new THREE.Color('#38bdf8'),
    new THREE.Color('#a78bfa'),
    new THREE.Color('#34d399'),
    new THREE.Color('#fde68a'),
  ];
  for (let i = 0; i < starCount; i++) {
    const rad = 11 + Math.random() * 20;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = rad * Math.sin(ph) * Math.sin(th);
    starPos[i * 3 + 1] = rad * Math.cos(ph);
    starPos[i * 3 + 2] = rad * Math.sin(ph) * Math.cos(th);
    const c = colorSet[i % colorSet.length];
    starColors[i * 3] = c.r;
    starColors[i * 3 + 1] = c.g;
    starColors[i * 3 + 2] = c.b;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      size: isMobile ? 0.36 : 0.42,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  world.add(stars);

  // 5) Celebratory Score Burst Particles
  const burstParticles = [];
  const burstGeo = new THREE.OctahedronGeometry(0.15, 1);

  function spawnCelebrationBurst() {
    const burstColors = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa'];
    const count = isMobile ? 18 : 34;
    for (let i = 0; i < count; i++) {
      const col = burstColors[i % burstColors.length];
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.15,
        roughness: 0.15,
        metalness: 0.85,
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(burstGeo, mat);
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const spd = 2.8 + Math.random() * 4.2;
      m.position.set(0, 0, 0);
      world.add(m);
      burstParticles.push({
        mesh: m,
        vx: spd * Math.sin(ph) * Math.sin(th),
        vy: spd * Math.cos(ph) + 0.8,
        vz: spd * Math.sin(ph) * Math.cos(th),
        life: 0,
        maxLife: 1.5 + Math.random() * 0.8,
      });
    }
  }

  // Interactive 360° Drag-to-Rotate + Zoom
  function isInteractiveTarget(el) {
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest('button, a, input, textarea, select, label, table, .glass-card, .modal-card, .site-header, .orbit-dock')
    );
  }

  function startDrag(clientX, clientY, target, pointerId = null) {
    if (paused) return;
    if (!orbit.exploreMode && isInteractiveTarget(target)) return;
    if (orbit.exploreMode && target?.closest?.('.site-header, .orbit-dock')) return;

    orbit.dragging = true;
    orbit.pointerId = pointerId;
    orbit.lastX = clientX;
    orbit.lastY = clientY;
    orbit.velTheta = 0;
    orbit.velPhi = 0;
    document.body.classList.add('orbit-dragging');
  }

  function moveDrag(clientX, clientY) {
    if (!orbit.dragging) return;
    const dx = clientX - orbit.lastX;
    const dy = clientY - orbit.lastY;
    orbit.lastX = clientX;
    orbit.lastY = clientY;

    const sens = isMobile ? 0.0095 : 0.0068;
    const dTheta = -dx * sens;
    const dPhi = -dy * sens;

    orbit.targetTheta += dTheta;
    orbit.targetPhi = Math.max(0.22, Math.min(Math.PI - 0.22, orbit.targetPhi + dPhi));
    orbit.velTheta = dTheta;
    orbit.velPhi = dPhi;
  }

  function endDrag() {
    if (!orbit.dragging) return;
    orbit.dragging = false;
    orbit.pointerId = null;
    document.body.classList.remove('orbit-dragging');
  }

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    startDrag(e.clientX, e.clientY, e.target, e.pointerId);
  });

  window.addEventListener('pointermove', (e) => {
    if (!orbit.dragging) return;
    if (orbit.pointerId != null && e.pointerId !== orbit.pointerId) return;
    moveDrag(e.clientX, e.clientY);
  }, { passive: true });

  window.addEventListener('pointerup', endDrag, { passive: true });
  window.addEventListener('pointercancel', endDrag, { passive: true });

  // Wheel zoom only when in 3D Explore Mode (never hijacks page scroll!)
  window.addEventListener(
    'wheel',
    (e) => {
      if (!orbit.exploreMode || paused) return;
      e.preventDefault();
      orbit.targetRadius = Math.max(5.8, Math.min(28, orbit.targetRadius + e.deltaY * 0.014));
    },
    { passive: false }
  );

  // Two-finger pinch zoom in 3D Explore Mode
  window.addEventListener(
    'touchstart',
    (e) => {
      if (orbit.exploreMode && e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        orbit.pinchDist = Math.hypot(dx, dy);
      }
    },
    { passive: true }
  );

  window.addEventListener(
    'touchmove',
    (e) => {
      if (orbit.exploreMode && e.touches.length === 2 && orbit.pinchDist > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const nextDist = Math.hypot(dx, dy);
        const delta = (orbit.pinchDist - nextDist) * 0.04;
        orbit.pinchDist = nextDist;
        orbit.targetRadius = Math.max(5.8, Math.min(28, orbit.targetRadius + delta));
      }
    },
    { passive: true }
  );

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.render(scene, camera);
  }, { passive: true });

  let paused = prefersReduced;
  let boost = 0;
  let rafId = null;
  let lastTime = performance.now();
  let elapsed = 0;

  // Render first frame immediately
  renderer.render(scene, camera);

  function animate(now) {
    if (paused) {
      rafId = null;
      return;
    }
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    elapsed += dt;

    if (boost > 0) boost = Math.max(0, boost - dt * 1.1);

    // Smooth auto-orbit when not dragging
    if (!orbit.dragging) {
      if (orbit.autoRotate) {
        orbit.targetTheta += dt * (orbit.exploreMode ? 0.22 : 0.11);
      }
      // Gentle momentum inertia after user throws the scene!
      orbit.targetTheta += orbit.velTheta * 0.85;
      orbit.targetPhi = Math.max(0.22, Math.min(Math.PI - 0.22, orbit.targetPhi + orbit.velPhi * 0.85));
      orbit.velTheta *= 0.9;
      orbit.velPhi *= 0.9;
    }

    // Smoothly interpolate camera spherical coordinates
    orbit.theta += (orbit.targetTheta - orbit.theta) * 0.1;
    orbit.phi += (orbit.targetPhi - orbit.phi) * 0.1;
    orbit.radius += (orbit.targetRadius - orbit.radius) * 0.1;
    applyCamera();

    // Animate centerpiece crystal
    const emblemScale = orbit.exploreMode ? 1.15 : 0.72;
    centerEmblem.scale.lerp(new THREE.Vector3(emblemScale, emblemScale, emblemScale), 0.08);
    centerEmblem.userData.core.rotation.y += dt * (0.45 + boost * 1.5);
    centerEmblem.userData.core.rotation.x += dt * 0.25;
    centerEmblem.userData.wire.rotation.y -= dt * 0.3;
    centerEmblem.userData.wire.rotation.z += dt * 0.2;

    // Spin orbital rings
    const ringSpin = 1 + boost * 3.4;
    ring1.rotation.z += dt * 0.18 * ringSpin;
    ring2.rotation.z -= dt * 0.13 * ringSpin;
    ring3.rotation.x += dt * 0.15 * ringSpin;
    ring3.rotation.z += dt * 0.22 * ringSpin;

    // Float all 360° academic objects
    for (const f of floaters) {
      const m = f.mesh;
      const wave = Math.sin(elapsed * f.speed + f.phase);
      m.position.y = f.baseY + wave * f.amp + boost * 0.35 * wave;

      m.rotation.y += f.rotSpeed.y * dt * (1 + boost * 2.0);
      m.rotation.x += f.rotSpeed.x * dt * (1 + boost * 1.4);

      if (f.type === 'orb' && m.userData.ring) {
        m.userData.ring.rotation.z += dt * 0.9 * (1 + boost * 2.0);
      } else if (f.type === 'cap' && m.userData.tassel) {
        m.userData.tassel.rotation.z = Math.sin(elapsed * 1.6 + f.phase) * 0.16;
      } else if (f.type === 'book' && m.userData.ribbon) {
        m.userData.ribbon.rotation.x = Math.sin(elapsed * 1.4 + f.phase) * 0.2;
      }
    }

    // Update celebration burst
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
      p.vy -= 1.4 * dt;
      p.mesh.rotation.x += dt * 4;
      p.mesh.rotation.y += dt * 3;
      p.mesh.scale.setScalar(0.5 + ratio * 0.95);
      p.mesh.material.opacity = ratio;
    }

    stars.rotation.y = elapsed * 0.014;
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  }

  function ensureRunning() {
    if (!paused && rafId == null) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(animate);
    } else if (paused) {
      applyCamera();
      renderer.render(scene, camera);
    }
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
      } else {
        ensureRunning();
      }
    },
    setAutoRotate(next) {
      orbit.autoRotate = Boolean(next);
      ensureRunning();
    },
    setExploreMode(next) {
      orbit.exploreMode = Boolean(next);
      if (orbit.exploreMode) {
        orbit.targetRadius = isMobile ? 14.5 : 11.8;
      } else {
        orbit.targetRadius = defaultRadius;
      }
      ensureRunning();
    },
    rotateBy(dTheta, dPhi = 0) {
      orbit.targetTheta += dTheta;
      orbit.targetPhi = Math.max(0.22, Math.min(Math.PI - 0.22, orbit.targetPhi + dPhi));
      ensureRunning();
    },
    zoomBy(deltaRadius) {
      orbit.targetRadius = Math.max(5.8, Math.min(28, orbit.targetRadius + deltaRadius));
      ensureRunning();
    },
    resetView() {
      orbit.targetTheta = 0;
      orbit.targetPhi = Math.PI * 0.46;
      orbit.targetRadius = orbit.exploreMode ? (isMobile ? 14.5 : 11.8) : defaultRadius;
      orbit.velTheta = 0;
      orbit.velPhi = 0;
      ensureRunning();
    },
    pulseReveal() {
      if (paused) return;
      boost = 1.0;
      spawnCelebrationBurst();
    },
  };
}
