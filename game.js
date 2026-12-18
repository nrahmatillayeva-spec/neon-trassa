(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  if (typeof THREE === 'undefined') {
    $('loading-text').textContent = "Three.js yuklanmadi. Internet aloqasini tekshirib, sahifani yangilang.";
    return;
  }
  const Net = window.NeonNet;
  const GFX = window.NeonGfx;

  // =========================================================
  //  Brauzer tugmalarini bloklash (Ctrl, Alt, Shift, F-tugmalar, Tab ...)
  // =========================================================
  const PASS_KEYS = new Set(['F5', 'F11', 'F12']);
  const isField = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  const driving = () => S.mode === 'free' || S.mode === 'race';

  function guardKeys(e) {
    if (isField(e.target)) return;
    if (PASS_KEYS.has(e.code)) return;
    if (e.target && e.target.tagName === 'BUTTON' && !driving() &&
        ['Enter', 'NumpadEnter', 'Space', 'Tab'].includes(e.code)) return;
    e.preventDefault();
  }
  window.addEventListener('keydown', guardKeys, true);
  window.addEventListener('keyup', guardKeys, true);
  window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  window.addEventListener('contextmenu', (e) => { if (!isField(e.target)) e.preventDefault(); });

  // =========================================================
  //  Renderer, sahna, kamera
  // =========================================================
  const canvas = $('game');
  const makeRenderer = (aa) => new THREE.WebGLRenderer({ canvas, antialias: aa, powerPreference: 'high-performance' });
  let renderer;
  try { renderer = makeRenderer(true); } catch (e) {
    try { renderer = makeRenderer(false); } catch (e2) {
      $('loading-text').textContent = "Bu brauzerda 3D grafika (WebGL) ochilmadi. Chrome yoki Safari'ning yangi versiyasida oching.";
      return;
    }
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.86;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(GFX.FOG, 70, 560);
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2600);

  // =========================================================
  //  Yordamchilar
  // =========================================================
  const TAU = Math.PI * 2;
  const wrapA = (a) => a - TAU * Math.round(a / TAU);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const hexColor = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '#888888');
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* bo'sh */ } },
  };

  function makeCanvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  function canvasTexture(canvasEl, rx = 1, ry = 1) {
    const t = new THREE.CanvasTexture(canvasEl);
    t.encoding = THREE.sRGBEncoding;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = maxAniso;
    return t;
  }

  function seeded(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const dummy = new THREE.Object3D();
  function instanced(geo, mat, list, shadow = true) {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    mesh.count = list.length;
    list.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.ry || 0, 0);
      dummy.scale.set(p.sx || 1, p.sy || 1, p.sz || 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (p.color) mesh.setColorAt(i, p.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    return mesh;
  }

  function noise(g, W, H, n, rgb, a) {
    for (let i = 0; i < n; i++) {
      const v = (Math.random() * 45) | 0;
      g.fillStyle = `rgba(${rgb[0] + v},${rgb[1] + v},${rgb[2] + v},${a})`;
      g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
  }

  function stripGeo(n, build) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      build(i, pos, uv);
      if (i < n) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  // =========================================================
  //  Osmon, quyosh, yorug'lik
  // =========================================================
  const skyTex = canvasTexture(GFX.skyCanvas());
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1200, 48, 24),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false })
  );
  sky.renderOrder = -2;
  scene.add(sky);

  // Yorug'lik nuri (glow) teksturasi: chiroqlar, faralar uchun
  const glowTex = canvasTexture(makeCanvas(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.18)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }));
  glowTex.wrapS = glowTex.wrapT = THREE.ClampToEdgeWrapping;
  // Osmon aks ettirish xaritasi: bo'yoq, oyna va suv shundan jilo oladi
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(
    new THREE.SphereGeometry(10, 48, 24),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })
  ));
  scene.environment = pmrem.fromScene(envScene, 0).texture;

  scene.add(new THREE.HemisphereLight(0xc4dcff, 0x6f6a52, 0.28));
  const sunLight = new THREE.DirectionalLight(0xfff0d6, 2.7);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const sc = sunLight.shadow.camera;
  sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 220;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.03;
  scene.add(sunLight, sunLight.target);

  // Umumiy materiallar
  const metal = new THREE.MeshStandardMaterial({ color: 0x62666b, metalness: 0.75, roughness: 0.48 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x25282c, metalness: 0.6, roughness: 0.5 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6, emissive: 0xfff2d8, emissiveIntensity: 0.25, roughness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0c0e12, roughness: 0.5, metalness: 0.3 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x4e4c49, roughness: 0.9 });
  const grassCanvas = GFX.grassCanvas();

  const buildingMat = GFX.buildingMat();
  const facade = (rnd) => GFX.FACADES[(rnd() * GFX.FACADES.length) | 0];

  const raceTex = canvasTexture(makeCanvas(640, 384, (g, W, H) => {
    g.fillStyle = '#6f6a5c'; g.fillRect(0, 0, W, H);
    noise(g, W, H, 5000, [80, 76, 64], 0.3);
    GFX.asphalt(g, 64, 512, H);
    for (let y = 0; y < H; y += 64) {
      g.fillStyle = (y / 64) % 2 ? '#dcdad4' : '#b3322c';
      g.fillRect(25.6, y, 38.4, 64);
      g.fillRect(576, y, 38.4, 64);
    }
    g.fillStyle = 'rgba(232,229,220,0.92)';
    g.fillRect(67, 0, 5, H);
    g.fillRect(568, 0, 5, H);
    noise(g, W, H, 5000, [40, 40, 40], 0.14);
  }));
  const raceMat = new THREE.MeshStandardMaterial({ map: raceTex, roughness: 0.88 });
  const wallMat = new THREE.MeshStandardMaterial({
    roughness: 0.7, side: THREE.DoubleSide,
    map: canvasTexture(makeCanvas(128, 32, (g) => {
      g.fillStyle = '#d8d8dc'; g.fillRect(0, 0, 64, 32);
      g.fillStyle = '#c42a3a'; g.fillRect(64, 0, 64, 32);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 26, 128, 6);
    })),
  });
  const checkerMat = new THREE.MeshStandardMaterial({
    roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    map: canvasTexture(makeCanvas(320, 48, (g) => {
      for (let y = 0; y < 48; y += 10) for (let x = 0; x < 320; x += 10) {
        g.fillStyle = ((x + y) / 10) % 2 ? '#111' : '#f4f4f4';
        g.fillRect(x, y, 10, 10);
      }
    })),
  });
  const bannerTex = canvasTexture(makeCanvas(1024, 64, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#ff3d7f'); gr.addColorStop(1, '#ffb347');
    g.fillStyle = '#140f2e'; g.fillRect(0, 0, W, H);
    g.fillStyle = gr; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('START  ·  MARRA  ·  NEON TRASSA', W / 2, H / 2 + 2);
  }));
  bannerTex.wrapS = THREE.ClampToEdgeWrapping;
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex, emissive: 0xffffff, emissiveMap: bannerTex, emissiveIntensity: 0.35,
  });
  const crowdMat = new THREE.MeshStandardMaterial({
    roughness: 1,
    map: canvasTexture(makeCanvas(256, 32, (g, W, H) => {
      g.fillStyle = '#231d33'; g.fillRect(0, 0, W, H);
      const cols = ['#ff3d7f', '#ffb347', '#5ad1ff', '#f4f1ff', '#8ff0c0', '#c9a0ff'];
      for (let x = 2; x < W; x += 5) {
        g.fillStyle = cols[(Math.random() * cols.length) | 0];
        g.fillRect(x, 8 + Math.random() * 10, 3, 14);
      }
    }), 6, 1),
  });

  // Ikki xil daraxt: archa va bargli. Uzoqdan ham yengil, soya tashlaydi.
  const TREES = GFX.treeKit(maxAniso);
  function treeLists(points, pineShare = 0.4) {
    const rnd = seeded(points.length + 5);
    const pine = [], leaf = [];
    points.forEach(({ x, z, s, ry, y0 = 0 }) => {
      const v = 0.78 + rnd() * 0.4;
      const color = new THREE.Color(v * (0.94 + rnd() * 0.16), v, v * (0.86 + rnd() * 0.14));
      if (rnd() < pineShare) { const h = 8.5 * s; pine.push({ x, y: y0 - 0.1, z, sx: h * 0.62, sy: h, sz: h * 0.62, ry, color }); }
      else { const h = 6.4 * s; leaf.push({ x, y: y0 - 0.1, z, sx: h, sy: h, sz: h, ry, color }); }
    });
    return [[pine, TREES.pine], [leaf, TREES.leaf]].filter(([l]) => l.length).map(([l, k]) => {
      const m = instanced(TREES.geo, k.mat, l);
      m.customDepthMaterial = k.depth;
      m.receiveShadow = false;
      m.frustumCulled = false;
      return m;
    });
  }

  // =========================================================
  //  1-dunyo: cheksiz to'g'ri yo'l (erkin haydash)
  // =========================================================
  const hwWorld = new THREE.Group();
  scene.add(hwWorld);
  const TRACK_PERIOD = 48;
  const BARRIER_X = 9.7;
  const hwTrack = new THREE.Group();
  hwWorld.add(hwTrack);
  {
    const roadTex = canvasTexture(makeCanvas(640, 384, (g, W, H) => {
      g.fillStyle = '#6f6a5c'; g.fillRect(0, 0, W, H);
      noise(g, W, H, 5000, [80, 76, 64], 0.3);
      GFX.asphalt(g, 64, 512, H, 9);
      g.fillStyle = '#ece8dc';
      [89.6, 550.4].forEach((px) => g.fillRect(px - 3, 0, 6, H));
      [204.8, 435.2].forEach((px) => g.fillRect(px - 2.5, 96, 5, 128));
      g.fillStyle = '#e8b93a';
      g.fillRect(314, 0, 4, H); g.fillRect(322, 0, 4, H);
    }), 1, 200);
    const LEN = 2400;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(20, LEN), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.88 }));
    road.rotation.x = -Math.PI / 2;
    road.position.z = -450;
    road.receiveShadow = true;
    hwTrack.add(road);
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, LEN),
      GFX.groundMat(canvasTexture(grassCanvas, 200, 200))
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.12, -450);
    grass.receiveShadow = true;
    hwTrack.add(grass);
    [-1, 1].forEach((side) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, LEN), metal);
      rail.position.set(side * BARRIER_X, 0.62, -450);
      rail.castShadow = true;
      hwTrack.add(rail);
    });
    const posts = [];
    for (let z = 700; z >= -1600; z -= 4) posts.push({ x: -BARRIER_X - 0.05, y: 0.35, z }, { x: BARRIER_X + 0.05, y: 0.35, z });
    hwTrack.add(instanced(new THREE.BoxGeometry(0.12, 0.7, 0.12), metal, posts));
    const poles = [], arms = [], heads = [];
    for (let z = 696; z >= -1608; z -= 24) {
      [-1, 1].forEach((s) => {
        poles.push({ x: s * 10.6, y: 4, z });
        arms.push({ x: s * 9.5, y: 7.95, z });
        heads.push({ x: s * 8.4, y: 7.85, z });
      });
    }
    hwTrack.add(instanced(new THREE.CylinderGeometry(0.09, 0.13, 8, 8), poleMat, poles, false));
    hwTrack.add(instanced(new THREE.BoxGeometry(2.4, 0.08, 0.08), poleMat, arms, false));
    hwTrack.add(instanced(new THREE.BoxGeometry(0.75, 0.12, 0.32), lampMat, heads, false));
  }
  const SCENERY_PERIOD = 480;
  const hwScenery = new THREE.Group();
  hwWorld.add(hwScenery);
  {
    const rnd = seeded(7);
    const trees = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 46; i++) {
        const z0 = -rnd() * SCENERY_PERIOD;
        const x = side * (13 + Math.pow(rnd(), 1.5) * 55);
        const s = 0.8 + rnd() * 0.9;
        const ry = rnd() * 3;
        for (let k = -2; k <= 2; k++) trees.push({ x, z: z0 + k * SCENERY_PERIOD, s, ry });
      }
    }
    treeLists(trees).forEach((m) => hwScenery.add(m));
    const buildings = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 16; i++) {
        const z0 = -rnd() * SCENERY_PERIOD;
        const x = side * (85 + rnd() * 160);
        const w = 14 + rnd() * 26, d = 14 + rnd() * 26, h = 12 + Math.pow(rnd(), 2) * 70, color = facade(rnd);
        for (let k = -2; k <= 2; k++) buildings.push({ x, y: h / 2, z: z0 + k * SCENERY_PERIOD, sx: w, sy: h, sz: d, color });
      }
    }
    hwScenery.add(instanced(new THREE.BoxGeometry(1, 1, 1), buildingMat, buildings, false));
  }

  // =========================================================
  //  Poyga trassalari (umumiy "Track" tuzilmasi)
  // =========================================================

  function makeTrack(id, name, raw, half) {
    const N = raw.length;
    const xs = new Float32Array(N), zs = new Float32Array(N);
    const txs = new Float32Array(N), tzs = new Float32Array(N), curv = new Float32Array(N);
    const ys = new Float32Array(N), slope = new Float32Array(N);
    raw.forEach(([x, z, y], i) => { xs[i] = x; zs[i] = z; ys[i] = y || 0; });
    const hasY = raw.some((p) => p[2]);
    let P = 0;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      P += Math.hypot(xs[j] - xs[i], zs[j] - zs[i]);
    }
    const ds = P / N;
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      const tx = xs[b] - xs[a], tz = zs[b] - zs[a];
      const l = Math.hypot(tx, tz) || 1;
      txs[i] = tx / l; tzs[i] = tz / l;
      slope[i] = (ys[b] - ys[a]) / l;
    }
    const k0 = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 2 + N) % N, b = (i + 2) % N;
      k0[i] = Math.abs(wrapA(Math.atan2(txs[b], tzs[b]) - Math.atan2(txs[a], tzs[a]))) / (4 * ds);
    }
    for (let i = 0; i < N; i++) {
      let sum = 0;
      for (let k = -6; k <= 6; k++) sum += k0[(i + k + N) % N];
      curv[i] = sum / 13;
    }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < N; i++) {
      minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]);
      minZ = Math.min(minZ, zs[i]); maxZ = Math.max(maxZ, zs[i]);
    }
    const wrapS = (s) => ((s % P) + P) % P;
    return {
      id, name, N, P, ds, xs, zs, ys, txs, tzs, curv, slope, hasY, half, limit: half - 0.75,
      minX, maxX, minZ, maxZ, wrapS,
      center(s) {
        s = wrapS(s);
        const f = s / ds;
        const i = Math.floor(f) % N;
        const j = (i + 1) % N;
        const u = f - Math.floor(f);
        let tx = txs[i] + (txs[j] - txs[i]) * u, tz = tzs[i] + (tzs[j] - tzs[i]) * u;
        const l = Math.hypot(tx, tz) || 1;
        return {
          x: xs[i] + (xs[j] - xs[i]) * u, z: zs[i] + (zs[j] - zs[i]) * u, y: ys[i] + (ys[j] - ys[i]) * u,
          tx: tx / l, tz: tz / l, g: slope[i] + (slope[j] - slope[i]) * u,
        };
      },
      yAt(s) { return this.center(s).y; },
      heading(s) { const c = this.center(s); return Math.atan2(-c.tx, -c.tz); },
      project(x, z, hint) {
        let best = -1, bd = Infinity;
        if (hint != null && hint >= 0) {
          for (let k = -30; k <= 30; k++) {
            const i = (hint + k + N) % N;
            const dx = x - xs[i], dz = z - zs[i];
            const d = dx * dx + dz * dz;
            if (d < bd) { bd = d; best = i; }
          }
        }
        if (best < 0 || bd > 900) {
          bd = Infinity;
          for (let i = 0; i < N; i += 4) {
            const dx = x - xs[i], dz = z - zs[i];
            const d = dx * dx + dz * dz;
            if (d < bd) { bd = d; best = i; }
          }
          const c = best;
          for (let k = -4; k <= 4; k++) {
            const i = (c + k + N) % N;
            const dx = x - xs[i], dz = z - zs[i];
            const d = dx * dx + dz * dz;
            if (d < bd) { bd = d; best = i; }
          }
        }
        const i = best;
        const dx = x - xs[i], dz = z - zs[i];
        const along = dx * txs[i] + dz * tzs[i];
        const d = -dx * tzs[i] + dz * txs[i];
        return { s: wrapS(i * ds + along), d, i, dist: Math.sqrt(bd) };
      },
      maxCurv(s, len) {
        let m = 0;
        const i0 = Math.floor(wrapS(s) / ds);
        const n = Math.ceil(len / ds);
        for (let k = 0; k <= n; k += 2) m = Math.max(m, curv[(i0 + k) % N]);
        return m;
      },
      // ikkala s orasidagi farq (-P/2 .. P/2)
      diff(a, b) {
        let d = a - b;
        if (d > P / 2) d -= P;
        if (d < -P / 2) d += P;
        return d;
      },
    };
  }

  function ovalPoints() {
    const L = 320, R = 75;
    const P = 2 * L + 2 * Math.PI * R;
    const n = Math.round(P);
    const f = (s) => {
      s = ((s % P) + P) % P;
      if (s < L) return [R, L / 2 - s];
      s -= L;
      if (s < Math.PI * R) { const a = s / R; return [R * Math.cos(a), -L / 2 - R * Math.sin(a)]; }
      s -= Math.PI * R;
      if (s < L) return [-R, -L / 2 + s];
      s -= L;
      const a = s / R;
      return [-R * Math.cos(a), L / 2 + R * Math.sin(a)];
    };
    const pts = [];
    for (let i = 0; i < n; i++) pts.push(f(L / 2 + (i * P) / n));
    return pts;
  }

  function cityPoints() {
    const k = 0.8;
    const ctrl = [
      [0, 300], [250, 320], [420, 220], [450, 40], [330, -60], [380, -220], [250, -340],
      [0, -300], [-200, -360], [-400, -250], [-380, -40], [-200, 40], [-300, 200], [-150, 330],
    ];
    const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x * k, 0, z * k)), true, 'centripetal');
    const n = Math.round(curve.getLength());
    return curve.getSpacedPoints(n).slice(0, n).map((v) => [v.x, v.z]);
  }

  function mountainPoints() {
    const ctrl = [
      [0, 10, 0], [400, 15, -100], [800, 40, -50], [1100, 70, -300], [1000, 100, -650], [700, 120, -800],
      [350, 95, -700], [100, 80, -900], [-300, 60, -850], [-600, 40, -600], [-700, 30, -250], [-500, 20, 50],
      [-250, 12, 250], [0, 10, 200],
    ];
    const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal');
    const n = Math.round(curve.getLength());
    return curve.getSpacedPoints(n).slice(0, n).map((v) => [v.x, v.z, v.y]);
  }

  // Qizilqum: eng katta xarita, keng cho'l yo'li
  function desertPoints() {
    const ctrl = [
      [0, 12, 0], [600, 13, -20], [1150, 18, 80], [1550, 26, -150], [1500, 36, -600], [1100, 44, -760],
      [1000, 40, -1150], [1350, 30, -1500], [900, 24, -1800], [350, 30, -1600], [150, 42, -1200],
      [-250, 50, -1050], [-550, 42, -1400], [-1050, 30, -1500], [-1350, 24, -1050], [-1000, 30, -650],
      [-1250, 24, -200], [-950, 16, 250], [-400, 12, 200],
    ];
    const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal');
    const n = Math.round(curve.getLength());
    curve.arcLengthDivisions = 2000;
    curve.updateArcLengths();
    return curve.getSpacedPoints(n).slice(0, n).map((v) => [v.x, v.z, v.y]);
  }

  const TRACKS = {
    oval: makeTrack('oval', 'Halqa trassa', ovalPoints(), 10),
    city: makeTrack('city', 'Katta shahar', cityPoints(), 12),
  };
  const MOUNT = makeTrack('mount', "Tog' yo'li", mountainPoints(), 6.5);
  TRACKS.mount = MOUNT;
  TRACKS.desert = makeTrack('desert', 'Qizilqum', desertPoints(), 10);
  const isLand = (w) => w === 'mount' || w === 'desert'; // balandlikli ochiq dunyolar

  // ---------- Poyga sozlamalari: aylanalar, botlar, qiyinlik ----------
  const MAX_LAPS = 10, MAX_BOTS = 9;
  const defLaps = (map) => (isLand(map) ? 1 : 3); // uzun xaritalarda odatda bitta aylana
  // top/lat: to'g'ri yo'l va burilishdagi tezlik; front/back: oldinda/orqada bo'lsa tezlik ko'paytmasi; coin: mukofot
  const LEVELS = [
    { name: 'Oson', top: 0.72, topR: 0.08, lat: 14, latR: 4, front: 0.86, back: 1, item: 3, nitro: false, regen: 0, coin: 0.7 },
    { name: "O'rta", top: 0.86, topR: 0.1, lat: 22, latR: 6, front: 0.92, back: 1.07, item: 0, nitro: true, regen: 0, coin: 1 },
    { name: 'Qiyin', top: 0.97, topR: 0.05, lat: 27, latR: 5, front: 1, back: 1.1, item: 0, nitro: true, regen: 0, coin: 1.3 },
    { name: 'Juda qiyin', top: 1.14, topR: 0.06, lat: 32, latR: 5, front: 1, back: 1.15, item: 0, nitro: true, regen: 0.03, coin: 1.6 },
  ];
  const Opt = { laps: {}, bots: 5, nb: 0, lvl: 1 }; // bots: yakka poyga, nb: onlayn xona
  const okInt = (v, a, b, def) => (Number.isInteger(v) && v >= a && v <= b ? v : def);
  const lapsSel = (map) => okInt(Opt.laps[map], 1, MAX_LAPS, defLaps(map));
  let TR = null; // hozirgi trassa

  // ---------- Trassa obyektlari ----------
  const pickupGeoO = new THREE.IcosahedronGeometry(0.85, 0);
  const pickupGeoI = new THREE.OctahedronGeometry(0.42, 0);
  const pickupMatO = new THREE.MeshStandardMaterial({
    color: 0xff3d7f, emissive: 0xff3d7f, emissiveIntensity: 1.2, transparent: true, opacity: 0.75, flatShading: true,
  });
  const pickupMatI = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x5ad1ff, emissiveIntensity: 2 });

  const oilGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  const oilMat = new THREE.MeshStandardMaterial({ color: 0x060409, roughness: 0.05, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const barrelGeo = new THREE.CylinderGeometry(0.5, 0.5, 1.2, 14);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0xc4231f, roughness: 0.5, metalness: 0.3 });
  const barrelBandGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.18, 14);
  const barrelBandMat = new THREE.MeshStandardMaterial({ color: 0xffc400, emissive: 0xffa000, emissiveIntensity: 1 });
  const spikeConeGeo = new THREE.ConeGeometry(0.09, 0.32, 5);
  const spikeMat = new THREE.MeshStandardMaterial({ color: 0xcfd3da, metalness: 0.9, roughness: 0.3 });
  const spikeBaseMat = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    map: canvasTexture(makeCanvas(64, 16, (g) => {
      for (let x = 0; x < 64; x += 16) {
        g.fillStyle = '#f2c200'; g.fillRect(x, 0, 8, 16);
        g.fillStyle = '#111'; g.fillRect(x + 8, 0, 8, 16);
      }
    }), 4, 1),
  });
  const boostTex = canvasTexture(makeCanvas(128, 256, (g, W, H) => {
    g.fillStyle = 'rgba(20,40,80,0.55)'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#5ad1ff'; g.lineWidth = 14; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let y = 30; y < H; y += 80) {
      g.beginPath(); g.moveTo(20, y + 40); g.lineTo(64, y); g.lineTo(108, y + 40); g.stroke();
    }
  }), 1, 1);
  const boostMat = new THREE.MeshBasicMaterial({ map: boostTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const boostGeo = new THREE.PlaneGeometry(3.6, 6).rotateX(-Math.PI / 2);

  function buildTrackWorld(tr, seed) {
    const g = new THREE.Group();
    g.visible = false;
    scene.add(g);
    const H = tr.half;
    const n = Math.ceil(tr.P / 2);

    const road = new THREE.Mesh(stripGeo(n, (i, pos, uv) => {
      const s = (i / n) * tr.P;
      const c = tr.center(s);
      const rx = -c.tz, rz = c.tx;
      pos.push(c.x - rx * H, 0, c.z - rz * H, c.x + rx * H, 0, c.z + rz * H);
      uv.push(0, s / 12, 1, s / 12);
    }), raceMat);
    road.receiveShadow = true;
    g.add(road);

    [-(H + 0.4), H + 0.4].forEach((off) => {
      const wall = new THREE.Mesh(stripGeo(n, (i, pos, uv) => {
        const s = (i / n) * tr.P;
        const c = tr.center(s);
        const x = c.x - c.tz * off, z = c.z + c.tx * off;
        pos.push(x, 0, z, x, 1.1, z);
        uv.push(s / 4, 0, s / 4, 1);
      }), wallMat);
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);
    });

    const cx = (tr.minX + tr.maxX) / 2, cz = (tr.minZ + tr.maxZ) / 2;
    const span = Math.max(tr.maxX - tr.minX, tr.maxZ - tr.minZ) + 2400;
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(span, span),
      GFX.groundMat(canvasTexture(grassCanvas, span / 12, span / 12))
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(cx, -0.12, cz);
    grass.receiveShadow = true;
    g.add(grass);

    // Start chizig'i va darvoza
    const start = new THREE.Group();
    const c0 = tr.center(0);
    start.position.set(c0.x, 0, c0.z);
    start.rotation.y = tr.heading(0);
    const checker = new THREE.Mesh(new THREE.PlaneGeometry(2 * H - 4, 2.4).rotateX(-Math.PI / 2), checkerMat);
    checker.position.y = 0.015;
    checker.receiveShadow = true;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2 * H + 5, 1.6, 1.2), [darkMat, darkMat, darkMat, darkMat, bannerMat, bannerMat]);
    beam.position.y = 7.4;
    beam.castShadow = true;
    start.add(checker, beam);
    [-(H + 1.8), H + 1.8].forEach((dx) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 8.2, 0.7), darkMat);
      p.position.set(dx, 4.1, 0);
      p.castShadow = true;
      start.add(p);
    });
    g.add(start);

    // Tribuna (start yonida, o'ng tomonda)
    const stepGeos = [];
    for (let i = 0; i < 6; i++) stepGeos.push(new THREE.BoxGeometry(2.4, 0.9 * (i + 1), 20.4));
    const crowdGeo = new THREE.PlaneGeometry(20.4, 0.9);
    const roofGeo = new THREE.BoxGeometry(15, 0.4, 20.6);
    for (let s = -40; s <= 120; s += 20) {
      const seg = new THREE.Group();
      const c = tr.center(s);
      seg.position.set(c.x - c.tz * (H + 3), 0, c.z + c.tx * (H + 3));
      seg.rotation.y = tr.heading(s);
      for (let i = 0; i < 6; i++) {
        const h = 0.9 * (i + 1);
        const step = new THREE.Mesh(stepGeos[i], concreteMat);
        step.position.set(1.2 + i * 2.4, h / 2, 0);
        step.castShadow = true;
        step.receiveShadow = true;
        const crowd = new THREE.Mesh(crowdGeo, crowdMat);
        crowd.rotation.y = -Math.PI / 2;
        crowd.position.set(i * 2.4 - 0.01, h - 0.45, 0);
        seg.add(step, crowd);
      }
      const roof = new THREE.Mesh(roofGeo, darkMat);
      roof.position.set(8, 9.5, 0);
      roof.castShadow = true;
      seg.add(roof);
      g.add(seg);
    }

    // Chiroqlar
    const poles = [], arms = [], heads = [];
    let k = 0;
    for (let s = 20; s < tr.P - 10; s += 40, k++) {
      const c = tr.center(s);
      const sg = k % 2 ? 1 : -1;
      const ox = -c.tz * sg, oz = c.tx * sg;
      const ry = Math.atan2(-oz, ox);
      poles.push({ x: c.x + ox * (H + 2.6), y: 4, z: c.z + oz * (H + 2.6) });
      arms.push({ x: c.x + ox * (H + 1.1), y: 7.95, z: c.z + oz * (H + 1.1), ry });
      heads.push({ x: c.x + ox * (H - 0.4), y: 7.85, z: c.z + oz * (H - 0.4), ry });
    }
    g.add(instanced(new THREE.CylinderGeometry(0.09, 0.13, 8, 8), poleMat, poles, false));
    g.add(instanced(new THREE.BoxGeometry(3, 0.08, 0.08), poleMat, arms, false));
    g.add(instanced(new THREE.BoxGeometry(0.75, 0.12, 0.32), lampMat, heads, false));

    // Daraxtlar va binolar
    const rnd = seeded(seed);
    const trees = [];
    for (let tries = 0; tries < 2500 && trees.length < 360; tries++) {
      const x = tr.minX - 260 + rnd() * (tr.maxX - tr.minX + 520);
      const z = tr.minZ - 260 + rnd() * (tr.maxZ - tr.minZ + 520);
      const pj = tr.project(x, z);
      if (pj.dist < H + 14) continue;
      if (pj.d > 0 && pj.dist < H + 34 && (pj.s < 140 || pj.s > tr.P - 60)) continue;
      trees.push({ x, z, s: 0.8 + rnd(), ry: rnd() * 3 });
    }
    treeLists(trees).forEach((m) => g.add(m));
    const buildings = [];
    const rx0 = (tr.maxX - tr.minX) / 2 + 260, rz0 = (tr.maxZ - tr.minZ) / 2 + 260;
    for (let i = 0; i < 70; i++) {
      const a = rnd() * TAU;
      const m = 1 + rnd() * 0.6;
      const w = 18 + rnd() * 30, d = 18 + rnd() * 30, h = 20 + Math.pow(rnd(), 2) * 110;
      buildings.push({ x: cx + Math.cos(a) * rx0 * m, y: h / 2, z: cz + Math.sin(a) * rz0 * m, sx: w, sy: h, sz: d, ry: rnd() * 3, color: facade(rnd) });
    }
    g.add(instanced(new THREE.BoxGeometry(1, 1, 1), buildingMat, buildings, false));

    return Object.assign({ group: g }, addRaceObjects(tr, g, rnd));
  }

  // Bonus qutilari va tuzoqlar (hamma trassada bir xil qoida, balandlik ham hisobga olinadi)
  function addRaceObjects(tr, g, rnd) {
    const H = tr.half;
    const long = tr.P > 4000;
    const more = tr.P > 7000 ? 1.7 : 1; // eng katta xaritada buyumlar ham ko'proq
    const tilt = (m, s) => { m.rotation.order = 'YXZ'; m.rotation.x = Math.atan(tr.center(s).g); };

    // ----- Bonus qutilari -----
    const boxes = [];
    const rowS = more > 1 ? Array.from({ length: 16 }, (_, i) => ((i + 0.6) / 16) * tr.P) : (long ? [0.04, 0.13, 0.22, 0.31, 0.4, 0.5, 0.6, 0.7, 0.8, 0.91] : [0.16, 0.4, 0.63, 0.86]).map((f) => f * tr.P);
    const cnt = H >= 12 ? 4 : 3;
    rowS.forEach((s) => {
      for (let i = 0; i < cnt; i++) {
        const d = -(H - 4) + (i * 2 * (H - 4)) / (cnt - 1);
        const c = tr.center(s);
        const m = new THREE.Group();
        m.position.set(c.x - c.tz * d, c.y + 1.1, c.z + c.tx * d);
        m.add(new THREE.Mesh(pickupGeoO, pickupMatO), new THREE.Mesh(pickupGeoI, pickupMatI));
        g.add(m);
        boxes.push({ s, d, y: c.y, x: m.position.x, z: m.position.z, active: true, back: 0, mesh: m, phase: Math.random() * 6 });
      }
    });

    // ----- Tuzoqlar -----
    const traps = [];
    const used = rowS.slice();
    const pickS = () => {
      for (let t = 0; t < 200; t++) {
        const s = 90 + rnd() * (tr.P - 160);
        if (used.every((u) => Math.abs(tr.diff(s, u)) > 35)) { used.push(s); return s; }
      }
      return 90 + rnd() * (tr.P - 160);
    };
    const place = (s, d) => { const c = tr.center(s); return { x: c.x - c.tz * d, y: c.y + (long ? 0.04 : 0), z: c.z + c.tx * d }; };

    const nOil = long ? Math.round(9 * more) : tr.P > 1500 ? 7 : 4;
    for (let i = 0; i < nOil; i++) {
      const s = pickS(), d = (rnd() * 2 - 1) * (H - 3.5), r = 2.6 + rnd() * 1;
      const p = place(s, d);
      const m = new THREE.Mesh(oilGeo, oilMat);
      m.scale.set(r, 1, r * (0.7 + rnd() * 0.5));
      m.rotation.y = long ? tr.heading(s) : rnd() * 3;
      tilt(m, s);
      m.position.set(p.x, p.y + 0.02, p.z);
      m.receiveShadow = true;
      g.add(m);
      traps.push({ type: 'oil', s, d, r, mesh: m, active: true });
    }
    const nSpike = long ? Math.round(6 * more) : tr.P > 1500 ? 4 : 2;
    for (let i = 0; i < nSpike; i++) {
      const s = pickS();
      const left = rnd() < 0.5;
      const d0 = left ? -H + 0.6 : 0.6, d1 = left ? -0.6 : H - 0.6;
      const p = place(s, (d0 + d1) / 2);
      const grp = new THREE.Group();
      grp.position.set(p.x, p.y, p.z);
      grp.rotation.y = tr.heading(s);
      tilt(grp, s);
      const w = d1 - d0;
      const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, 0.9), spikeBaseMat);
      base.position.y = 0.04;
      grp.add(base);
      for (let x = -w / 2 + 0.3; x < w / 2; x += 0.45) {
        for (const zz of [-0.25, 0.25]) {
          const cone = new THREE.Mesh(spikeConeGeo, spikeMat);
          cone.position.set(x, 0.24, zz);
          grp.add(cone);
        }
      }
      g.add(grp);
      traps.push({ type: 'spike', s, d0, d1, mesh: grp, active: true });
    }
    const nBarrel = long ? Math.round(14 * more) : tr.P > 1500 ? 10 : 6;
    for (let i = 0; i < nBarrel; i++) {
      const s = pickS();
      const d = (rnd() < 0.5 ? -1 : 1) * (H - 1.6 - rnd() * 3);
      const p = place(s, d);
      const m = new THREE.Group();
      m.position.set(p.x, p.y + 0.6, p.z);
      const b = new THREE.Mesh(barrelGeo, barrelMat);
      b.castShadow = true;
      m.add(b, new THREE.Mesh(barrelBandGeo, barrelBandMat));
      g.add(m);
      traps.push({ type: 'barrel', s, d, mesh: m, active: true, back: 0 });
    }
    const nBoost = long ? Math.round(9 * more) : tr.P > 1500 ? 5 : 3;
    for (let i = 0; i < nBoost; i++) {
      const s = pickS();
      const d = (rnd() * 2 - 1) * (H - 4);
      const p = place(s, d);
      const m = new THREE.Mesh(boostGeo, boostMat);
      m.position.set(p.x, p.y + 0.025, p.z);
      m.rotation.y = tr.heading(s);
      tilt(m, s);
      g.add(m);
      traps.push({ type: 'boost', s, d, mesh: m, active: true });
    }

    return { boxes, traps };
  }

  // Har xarita birinchi marta ochilganda quriladi: sayt telefonda tezroq ochiladi
  const WORLDS = {};
  const WORLD_BUILD = {
    oval: () => buildTrackWorld(TRACKS.oval, 21),
    city: () => buildTrackWorld(TRACKS.city, 33),
    mount: () => buildLandWorld(MOUNT),
    desert: () => buildLandWorld(TRACKS.desert),
  };
  let WD = null; // hozirgi trassa dunyosi

  // =========================================================
  //  Ochiq dunyolar: Tog' yo'li va Qizilqum (balandlik bilan)
  // =========================================================
  function valueNoise(seed) {
    const rnd = seeded(seed);
    const val = new Float32Array(256), perm = new Uint8Array(512);
    for (let i = 0; i < 256; i++) { val[i] = rnd(); perm[i] = i; }
    for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
    const h = (x, y) => val[perm[(perm[x & 255] + (y & 255)) & 511]];
    const n2 = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      let u = x - xi, v = y - yi;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    return (x, y) => {
      let s = 0, amp = 0.5, f = 1, norm = 0;
      for (let o = 0; o < 5; o++) { s += n2(x * f + o * 17.3, y * f - o * 9.1) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
      return s / norm;
    };
  }
  const smooth01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  function buildLandWorld(tr) {
    const sandy = tr.id === 'desert';
    const g = new THREE.Group();
    g.visible = false;
    scene.add(g);
    const H = tr.half;
    const n = Math.ceil(tr.P / 2);

    // Yo'l chetidagi eng yaqin nuqtani tez topish uchun panjara
    const CELL = 40;
    const grid = new Map();
    const cellKey = (ix, iz) => (ix + 500) * 1000 + iz + 500;
    for (let s = 0; s < tr.P; s += 3) {
      const c = tr.center(s);
      const k = cellKey(Math.floor(c.x / CELL), Math.floor(c.z / CELL));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(c.x, c.z, c.y);
    }
    function nearRoad(x, z) {
      const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
      let bd = Infinity, by = 0;
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
        const arr = grid.get(cellKey(ix + a, iz + b));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i += 3) {
          const dx = arr[i] - x, dz = arr[i + 1] - z;
          const d = dx * dx + dz * dz;
          if (d < bd) { bd = d; by = arr[i + 2]; }
        }
      }
      return { d: Math.sqrt(bd), y: by };
    }

    const fbm = valueNoise(sandy ? 909 : 4242);
    const cx = (tr.minX + tr.maxX) / 2, cz = (tr.minZ + tr.maxZ) / 2;
    const SIZE = sandy ? 4600 : 3400, SEG = sandy ? 320 : 256;
    const natural = (x, z) => {
      if (sandy) {
        // Qum tepalari, past joylarda voha ko'llari, tepasi tekis qizil qoyalar
        const e = Math.max(Math.abs(x - cx), Math.abs(z - cz)) / (SIZE / 2);
        const dune = 1 - Math.abs(2 * fbm(x / 130 + 9, z / 210) - 1);
        const mesa = smooth01(0.58, 0.64, fbm(x / 330 - 7, z / 330 + 4));
        return Math.pow(fbm(x / 420 + 2.3, z / 420 + 6.1), 1.5) * 95 - 25 + dune * 9 + mesa * 62 + smooth01(0.72, 0.99, e) * 170;
      }
      let h = Math.pow(fbm(x / 560 + 3.1, z / 560 - 1.7), 1.6) * 340 - 34;
      const e = Math.max(Math.abs(x - cx), Math.abs(z - cz)) / (SIZE / 2);
      return h + smooth01(0.62, 0.98, e) * 260;
    };
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const roadT = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
      let h = natural(x, z);
      const r = nearRoad(x, z);
      if (r.d < H + 95) {
        const t = smooth01(H + 14, H + 95, r.d);
        h = (r.y - 1.0) + (h - (r.y - 1.0)) * t;
        roadT[i] = 1 - t;
      }
      pos.setXYZ(i, x, h, z);
    }
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal;
    const cols = new Float32Array(pos.count * 3);
    const cA = new THREE.Color(), cB = new THREE.Color();
    const sand = new THREE.Color(0xb5a27c), grassA = new THREE.Color(0x3f5a2b), grassB = new THREE.Color(0x5e7036);
    const rock = new THREE.Color(0x7f7a72), snow = new THREE.Color(0xf4f6fa), dirt = new THREE.Color(0x77694f);
    const duneA = new THREE.Color(0xd0ab70), duneB = new THREE.Color(0xb98a52), clay = new THREE.Color(0x9c5a36), clayB = new THREE.Color(0xc08052);
    if (sandy) dirt.set(0xa98a5c);
    [sand, grassA, grassB, rock, snow, dirt, duneA, duneB, clay, clayB].forEach((c) => c.convertSRGBToLinear());
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i), ny = nrm.getY(i);
      const x = pos.getX(i), z = pos.getZ(i);
      if (sandy) {
        cA.copy(duneA).lerp(duneB, fbm(x / 70, z / 70));
        cB.copy(clay).lerp(clayB, 0.5 + 0.5 * Math.sin(h * 0.55)); // qoyadagi qatlamlar
        cA.lerp(cB, smooth01(0.88, 0.72, ny));
        cA.lerp(grassB, smooth01(6, 2.5, h) * smooth01(-1, 1, h) * 0.85);
      } else {
        cA.copy(grassA).lerp(grassB, fbm(x / 60, z / 60));
        cA.lerp(rock, smooth01(0.88, 0.7, ny));
        cA.lerp(sand, smooth01(4, 0.5, h));
        cA.lerp(snow, smooth01(165, 215, h) * smooth01(0.55, 0.75, ny));
      }
      cB.copy(cA).lerp(dirt, roadT[i] > 0.8 ? 0.55 : 0);
      cols[i * 3] = cB.r; cols[i * 3 + 1] = cB.g; cols[i * 3 + 2] = cB.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const detail = canvasTexture(makeCanvas(256, 256, (gg, W, Hh) => {
      gg.fillStyle = '#e6e6e6'; gg.fillRect(0, 0, W, Hh);
      for (let i = 0; i < 9000; i++) {
        const v = 170 + ((Math.random() * 85) | 0);
        gg.fillStyle = `rgb(${v},${v},${v})`;
        gg.fillRect(Math.random() * W, Math.random() * Hh, 2, 2);
      }
    }), SIZE / 14, SIZE / 14);
    const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.96 }));
    terrain.receiveShadow = true;
    g.add(terrain);

    const hAt = (x, z) => {
      const step = SIZE / SEG;
      const fx = (x - cx + SIZE / 2) / step, fz = (z - cz + SIZE / 2) / step;
      const ix = clamp(Math.floor(fx), 0, SEG - 1), iz = clamp(Math.floor(fz), 0, SEG - 1);
      const u = fx - ix, v = fz - iz;
      const H0 = pos.getY(iz * (SEG + 1) + ix), H1 = pos.getY(iz * (SEG + 1) + ix + 1);
      const H2 = pos.getY((iz + 1) * (SEG + 1) + ix), H3 = pos.getY((iz + 1) * (SEG + 1) + ix + 1);
      return H0 + (H1 - H0) * u + (H2 - H0) * v + (H0 - H1 - H2 + H3) * u * v;
    };

    // Ko'llar
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: sandy ? 0x1d5a5c : 0x17343a, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.93 })
    );
    water.position.set(cx, 0.4, cz);
    g.add(water);

    // Yo'l
    const roadTex = canvasTexture(makeCanvas(256, 256, (gg, W, Hh) => {
      GFX.asphalt(gg, 0, W, Hh, 14);
      gg.fillStyle = '#ece8dc';
      gg.fillRect(12, 0, 5, Hh); gg.fillRect(W - 17, 0, 5, Hh);
      gg.fillStyle = '#e8b93a';
      if (sandy) {
        // Keng yo'l: har tomonda ikki bo'lak
        gg.fillRect(W / 2 - 4, 0, 3, Hh); gg.fillRect(W / 2 + 2, 0, 3, Hh);
        gg.fillStyle = '#ece8dc';
        gg.fillRect(W * 0.26, 0, 3, Hh * 0.45); gg.fillRect(W * 0.74 - 3, 0, 3, Hh * 0.45);
      } else gg.fillRect(W / 2 - 3, 0, 6, Hh * 0.55);
    }));
    const road = new THREE.Mesh(stripGeo(n, (i, p, uv) => {
      const s = (i / n) * tr.P;
      const c = tr.center(s);
      const rx = -c.tz, rz = c.tx;
      p.push(c.x - rx * H, c.y + 0.03, c.z - rz * H, c.x + rx * H, c.y + 0.03, c.z + rz * H);
      uv.push(0, s / 10, 1, s / 10);
    }), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.85 }));
    road.receiveShadow = true;
    g.add(road);
    const dirtMat = new THREE.MeshStandardMaterial({ color: sandy ? 0x523616 : 0x2c261c, roughness: 1, side: THREE.DoubleSide });
    [-1, 1].forEach((sg) => {
      const skirt = new THREE.Mesh(stripGeo(n, (i, p, uv) => {
        const s = (i / n) * tr.P;
        const c = tr.center(s);
        const rx = -c.tz * sg, rz = c.tx * sg;
        p.push(c.x + rx * H, c.y + 0.03, c.z + rz * H, c.x + rx * (H + 2.2), c.y - 1.6, c.z + rz * (H + 2.2));
        uv.push(0, 0, 1, 0);
      }), dirtMat);
      skirt.receiveShadow = true;
      g.add(skirt);
      const rail = new THREE.Mesh(stripGeo(n, (i, p, uv) => {
        const s = (i / n) * tr.P;
        const c = tr.center(s);
        const x = c.x - c.tz * sg * (H + 0.35), z = c.z + c.tx * sg * (H + 0.35);
        p.push(x, c.y + 0.45, z, x, c.y + 0.8, z);
        uv.push(0, 0, 0, 1);
      }), new THREE.MeshStandardMaterial({ color: 0x62666b, metalness: 0.75, roughness: 0.48, side: THREE.DoubleSide }));
      rail.castShadow = true;
      g.add(rail);
    });
    const posts = [];
    for (let s = 0; s < tr.P; s += 4) {
      const c = tr.center(s);
      [-1, 1].forEach((sg) => posts.push({ x: c.x - c.tz * sg * (H + 0.4), y: c.y + 0.4, z: c.z + c.tx * sg * (H + 0.4) }));
    }
    g.add(instanced(new THREE.BoxGeometry(0.12, 0.8, 0.12), metal, posts, false));

    // Chiroqlar
    const poles = [], arms = [], heads = [];
    let k = 0;
    for (let s = 30; s < tr.P - 10; s += 70, k++) {
      const c = tr.center(s);
      const sg = k % 2 ? 1 : -1;
      const ox = -c.tz * sg, oz = c.tx * sg;
      const ry = Math.atan2(-oz, ox);
      poles.push({ x: c.x + ox * (H + 1.6), y: c.y + 4, z: c.z + oz * (H + 1.6) });
      arms.push({ x: c.x + ox * (H + 0.1), y: c.y + 7.95, z: c.z + oz * (H + 0.1), ry });
      heads.push({ x: c.x + ox * (H - 1.4), y: c.y + 7.85, z: c.z + oz * (H - 1.4), ry });
    }
    g.add(instanced(new THREE.CylinderGeometry(0.09, 0.13, 8, 8), poleMat, poles, false));
    g.add(instanced(new THREE.BoxGeometry(3, 0.08, 0.08), poleMat, arms, false));
    g.add(instanced(new THREE.BoxGeometry(0.75, 0.12, 0.32), lampMat, heads, false));

    // Start joyi: darvoza
    const start = new THREE.Group();
    const c0 = tr.center(0);
    start.position.set(c0.x, c0.y, c0.z);
    start.rotation.y = tr.heading(0);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2 * H + 5, 1.4, 1), [darkMat, darkMat, darkMat, darkMat, bannerMat, bannerMat]);
    beam.position.y = 6.6;
    start.add(beam);
    [-(H + 1.8), H + 1.8].forEach((dx) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.4, 0.6), darkMat);
      p.position.set(dx, 3.7, 0);
      start.add(p);
    });
    g.add(start);

    // Daraxtlar va toshlar
    const rnd = seeded(77);
    const trees = [], rocks = [];
    for (let t = 0; t < (sandy ? 12000 : 9000) && trees.length < 1100; t++) {
      const x = cx + (rnd() - 0.5) * SIZE * 0.9, z = cz + (rnd() - 0.5) * SIZE * 0.9;
      const r = nearRoad(x, z);
      if (r.d < H + 9) continue;
      const h = hAt(x, z);
      if (h < 3 || h > 170) continue;
      const sl = Math.abs(hAt(x + 3, z) - h) + Math.abs(hAt(x, z + 3) - h);
      if (sl > 2.6) {
        if (rocks.length < 320 && rnd() < 0.5) {
          const s = 1 + rnd() * 3;
          rocks.push({ x, y: h + s * 0.3, z, sx: s, sy: s * 0.7, sz: s * 1.2, ry: rnd() * 3 });
        }
        continue;
      }
      if (sandy) {
        // Voha atrofida daraxtlar, ochiq qumda siyrak saksovul va toshlar
        if (h < 7) trees.push({ x, z, y0: h - 0.3, s: 0.7 + rnd() * 0.8, ry: rnd() * 3 });
        else if (rnd() < 0.22) trees.push({ x, z, y0: h - 0.2, s: 0.22 + rnd() * 0.25, ry: rnd() * 3 });
        else if (rocks.length < 500 && rnd() < 0.08) { const s = 0.6 + rnd() * 2.4; rocks.push({ x, y: h + s * 0.2, z, sx: s, sy: s * 0.7, sz: s * 1.3, ry: rnd() * 3 }); }
        continue;
      }
      const near = r.d < 260 ? 1 : 0.35;
      if (rnd() > near) continue;
      trees.push({ x, z, y0: h - 0.3, s: 0.8 + rnd() * 1.1, ry: rnd() * 3 });
    }
    if (sandy) addCastles(tr, g, nearRoad, hAt);
    treeLists(trees, sandy ? 0 : 0.75).forEach((m) => g.add(m));
    g.add(instanced(new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: sandy ? 0x42190a : 0x45423d, roughness: 0.95, flatShading: true }), rocks, false));

    // Poyga buyumlari faqat poygada ko'rinadi, erkin haydashda yo'l toza
    const raceObjs = new THREE.Group();
    g.add(raceObjs);
    const checker = new THREE.Mesh(new THREE.PlaneGeometry(2 * H - 2, 2.4).rotateX(-Math.PI / 2), checkerMat);
    checker.position.set(c0.x, c0.y + 0.07, c0.z);
    checker.rotation.order = 'YXZ';
    checker.rotation.set(Math.atan(c0.g), tr.heading(0), 0);
    raceObjs.add(checker);
    return Object.assign({ group: g, raceObjs, hAt }, addRaceObjects(tr, raceObjs, seeded(91)));
  }

  // Qizilqum: yo'l bo'yidagi qadimiy qal'alar (paxsa devor, minora, feruza gumbaz)
  function addCastles(tr, g, nearRoad, hAt) {
    const brick = new THREE.MeshStandardMaterial({ color: 0x7d4f27, roughness: 0.95 });
    const tile = new THREE.MeshStandardMaterial({ color: 0x05474f, roughness: 0.35, metalness: 0.1 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b0705, roughness: 1 });
    const W = 46;
    [0.03, 0.21, 0.37, 0.55, 0.72, 0.88].forEach((f, idx) => {
      const c = tr.center(f * tr.P);
      for (const sg of idx % 2 ? [1, -1] : [-1, 1]) {
        const off = tr.half + 50;
        const x = c.x - c.tz * sg * off, z = c.z + c.tx * sg * off;
        if (nearRoad(x, z).d < off - 8) continue; // yo'lning boshqa qismi juda yaqin
        const hs = [[0, 0], [-23, -23], [23, -23], [-23, 23], [23, 23]].map(([a, b]) => hAt(x + a, z + b));
        const top = Math.max(hs[0], hs.reduce((a, b) => a + b, 0) / 5) + 1.5;
        const q = new THREE.Group();
        q.position.set(x, top, z);
        q.rotation.y = Math.atan2(c.tz * sg, -c.tx * sg); // darvoza yo'lga qaraydi
        const put = (geo, mat, px, py, pz) => {
          const m = new THREE.Mesh(geo, mat);
          m.position.set(px, py, pz);
          m.castShadow = m.receiveShadow = true;
          q.add(m);
          return m;
        };
        put(new THREE.BoxGeometry(W + 4, 24, W + 4), brick, 0, -12, 0);
        const R = W / 2;
        put(new THREE.BoxGeometry(W, 8, 2), brick, 0, 4, R);
        put(new THREE.BoxGeometry(W, 8, 2), brick, 0, 4, -R);
        put(new THREE.BoxGeometry(2, 8, W), brick, R, 4, 0);
        put(new THREE.BoxGeometry(2, 8, W), brick, -R, 4, 0);
        const tower = new THREE.CylinderGeometry(2.6, 3.6, 11, 14);
        [[R, R], [R, -R], [-R, R], [-R, -R]].forEach(([a, b]) => put(tower, brick, a, 5.5, b));
        // Peshtoq (darvoza)
        [-1, 1].forEach((s) => {
          put(new THREE.BoxGeometry(12, 15, 4), brick, 0, 7.5, s * R);
          put(new THREE.BoxGeometry(12.2, 1.6, 4.2), tile, 0, 13.4, s * R);
          put(new THREE.BoxGeometry(5, 8.5, 4.4), dark, 0, 4.2, s * R);
        });
        // Minora
        const mh = 30 + (idx % 3) * 7;
        put(new THREE.CylinderGeometry(2.1, 3.6, mh, 18), brick, -12, mh / 2, 8);
        [0.3, 0.55, 0.8].forEach((k) => { const r = 3.6 - 1.5 * k + 0.12; put(new THREE.CylinderGeometry(r - 0.1, r, 1.8, 18), tile, -12, mh * k, 8); });
        put(new THREE.CylinderGeometry(3, 2.2, 2.4, 18), brick, -12, mh + 1, 8);
        put(new THREE.SphereGeometry(2.2, 16, 8, 0, TAU, 0, Math.PI / 2), tile, -12, mh + 2.2, 8);
        // Gumbazli bino
        put(new THREE.BoxGeometry(17, 11, 17), brick, 8, 5.5, -6);
        put(new THREE.CylinderGeometry(6.4, 6.4, 3.4, 20), brick, 8, 12.6, -6);
        put(new THREE.SphereGeometry(6.7, 22, 12, 0, TAU, 0, Math.PI / 2), tile, 8, 14.2, -6).scale.y = 1.25;
        g.add(q);
        break;
      }
    });
  }

  // =========================================================
  //  Avtomobil (Malibu uslubidagi sedan)
  // =========================================================
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x07090b, metalness: 0, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.5 });
  const blackTrim = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
  const lensMat = new THREE.MeshPhysicalMaterial({ color: 0x15171b, roughness: 0.12, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd0d3d8, metalness: 1, roughness: 0.16, side: THREE.DoubleSide });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.94, side: THREE.DoubleSide });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xaeb2ba, metalness: 0.9, roughness: 0.28, side: THREE.DoubleSide });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf3ff, emissiveIntensity: 1.6, side: THREE.DoubleSide });
  const flameOuter = new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  const flameInner = new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const shieldMat = new THREE.MeshBasicMaterial({ color: 0x5ad1ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });

  const plateMat = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    map: canvasTexture(makeCanvas(256, 56, (g, W, H) => {
      g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, W, H);
      g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4);
      g.fillStyle = '#111'; g.fillRect(58, 4, 3, H - 8);
      g.font = 'bold 34px Arial'; g.textBaseline = 'middle';
      g.fillText('01', 12, H / 2 + 2);
      g.fillText('A 777 AA', 70, H / 2 + 2);
      const fx = 212;
      g.fillStyle = '#1eb5e6'; g.fillRect(fx, 9, 32, 7);
      g.fillStyle = '#ffffff'; g.fillRect(fx, 16, 32, 6);
      g.fillStyle = '#1eb53a'; g.fillRect(fx, 22, 32, 7);
      g.fillStyle = '#111'; g.font = 'bold 15px Arial'; g.fillText('UZ', fx + 6, 41);
    })),
  });

  // Kuzov geometriyasi gfx.js da yasaladi (har model uchun bir marta)
  const innerMat = new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.BackSide });
  const CAR_GEO = {
    flameO: new THREE.ConeGeometry(0.12, 1.0, 10).translate(0, 0.5, 0).rotateX(Math.PI / 2),
    flameI: new THREE.ConeGeometry(0.06, 0.6, 8).translate(0, 0.3, 0).rotateX(Math.PI / 2),
    plate: new THREE.PlaneGeometry(0.52, 0.114),
    shield: new THREE.SphereGeometry(1, 24, 16),
    blob: new THREE.PlaneGeometry(2.7, 5.7),
  };
  const underglowMat = new THREE.MeshBasicMaterial({
    map: glowTex, color: 0x5ad1ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a032, metalness: 1, roughness: 0.28, side: THREE.DoubleSide });
  const rimDark = new THREE.MeshStandardMaterial({ color: 0x4a4d54, metalness: 0.9, roughness: 0.32, side: THREE.DoubleSide });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.5, roughness: 0.6 });
  const CAR_RIM = { m5: rimDark, abdu: goldMat, tulpor: rimDark };
  const CAR_BLOB_MAT = new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false,
    map: canvasTexture(makeCanvas(128, 256, (g, W, H) => {
      // Mashina ostidagi yumshoq soya
      g.filter = 'blur(13px)';
      g.fillStyle = 'rgba(0,0,0,0.85)';
      g.fillRect(27, 30, W - 54, H - 60);
      g.filter = 'none';
    })),
  });
  const headHaloMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0xdfeaff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const tailHaloMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0xff2030, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
  });

  function buildCar(model, color) {
    const G = GFX.carGeo(model);
    const p = G.p;
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.35, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.04 });
    paint.color.convertSRGBToLinear();
    const tail = new THREE.MeshStandardMaterial({ color: 0x2a0002, emissive: 0xff0404, emissiveIntensity: 0.45, side: THREE.DoubleSide });
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const lift = new THREE.Group(); // sakrash uchun
    const shell = new THREE.Group();
    group.add(lift);
    lift.add(shell);

    const mesh = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; return m; };
    const body = mesh(G.paint, paint);
    body.receiveShadow = true;
    shell.add(body, mesh(G.body, innerMat, false), mesh(G.glass, glassMat), mesh(G.black, blackTrim),
      mesh(G.lens, lensMat, false), mesh(G.head, headMat, false), mesh(G.tail, tail, false));
    if (G.chrome) shell.add(mesh(G.chrome, chrome, false));
    if (model === 'abdu') {
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2).rotateX(-Math.PI / 2), underglowMat);
      glow.position.y = 0.03;
      group.add(glow);
    }
    const plate = mesh(CAR_GEO.plate, plateMat, false);
    plate.position.set(G.plate[0], G.plate[1], G.plate[2]);
    shell.add(plate);

    const tailHalos = [];
    G.headPos.forEach(([x, y, z]) => {
      const sp = new THREE.Sprite(headHaloMat);
      sp.position.set(x, y, z);
      sp.scale.setScalar(0.9);
      shell.add(sp);
    });
    G.tailPos.forEach(([x, y, z]) => {
      const sp = new THREE.Sprite(tailHaloMat);
      sp.position.set(x, y, z);
      sp.visible = false;
      sp.scale.setScalar(1.5);
      shell.add(sp);
      tailHalos.push(sp);
    });

    const flames = new THREE.Group();
    flames.position.set(0, p.yb + 0.08, p.zr + 0.08);
    [-0.45, 0.45].forEach((x) => {
      const o = mesh(CAR_GEO.flameO, flameOuter, false);
      const i = mesh(CAR_GEO.flameI, flameInner, false);
      o.position.x = i.position.x = x;
      flames.add(o, i);
    });
    flames.visible = false;
    shell.add(flames);

    const shield = new THREE.Mesh(CAR_GEO.shield, shieldMat);
    shield.scale.set(1.6, 1.15, 3.0);
    shield.position.y = 0.75;
    shield.visible = false;
    lift.add(shield);

    const wheels = [], steerPivots = [];
    [[-1, -p.wz, true], [1, -p.wz, true], [-1, p.wz, false], [1, p.wz, false]].forEach(([s, z, front]) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * p.wx, p.wr, z);
      const w = new THREE.Group();
      w.add(mesh(G.rubber, tireMat), mesh(G.alloy, CAR_RIM[model] || rimMat, false), mesh(G.disc, discMat, false));
      pivot.add(w);
      lift.add(pivot);
      wheels.push(w);
      if (front) steerPivots.push(pivot);
    });

    const blob = new THREE.Mesh(CAR_GEO.blob, CAR_BLOB_MAT);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.035;
    group.add(blob);

    return {
      group, model,
      setColor(c) { paint.color.set(c).convertSRGBToLinear(); },
      pose(dt, o) {
        lift.position.y = o.y || 0;
        shell.rotation.z = o.roll;
        shell.rotation.x = o.pitch;
        wheels.forEach((w) => { w.rotation.x -= (o.vf * dt) / p.wr; });
        steerPivots.forEach((q) => { q.rotation.y = o.steer * 0.45; });
        tail.emissiveIntensity = o.brake ? 3.2 : 0.45;
        tailHalos.forEach((sp) => { sp.visible = !!o.brake; });
        flames.visible = !!o.nitro;
        if (o.nitro) flames.scale.set(1, 1, 0.75 + Math.random() * 0.6);
        shield.visible = !!o.shield;
        if (o.shield) shield.rotation.y += dt * 2;
        blob.visible = (o.y || 0) < 1.5;
      },
      dispose() { paint.dispose(); tail.dispose(); },
    };
  }

  // =========================================================
  //  Zarrachalar: tutun, olov, to'lqin halqasi
  // =========================================================
  const puffTex = canvasTexture(makeCanvas(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }));
  const parts = [];
  for (let i = 0; i < 260; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 }));
    sp.visible = false;
    scene.add(sp);
    parts.push({ sp, life: 0, max: 1, s0: 1, s1: 2, a: 0.4, vx: 0, vy: 0, vz: 0, add: false });
  }
  let partIdx = 0;
  function puff(x, y, z, o) {
    const p = parts[partIdx++ % parts.length];
    p.sp.position.set(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3);
    p.life = 0;
    p.max = o.life * (0.8 + Math.random() * 0.4);
    p.s0 = o.s0; p.s1 = o.s1; p.a = o.a;
    p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
    const add = !!o.add;
    if (p.add !== add) {
      p.add = add;
      p.sp.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
      p.sp.material.needsUpdate = true;
    }
    p.sp.material.color.set(o.color);
    p.sp.visible = true;
    p.sp.scale.setScalar(o.s0);
  }
  const SMOKE = { color: 0xd8d4e0, s0: 0.8, s1: 4.2, a: 0.42, life: 1.1, vy: 0.7 };
  function updateParts(dt) {
    for (const p of parts) {
      if (!p.sp.visible) continue;
      p.life += dt;
      const t = p.life / p.max;
      if (t >= 1) { p.sp.visible = false; continue; }
      p.sp.position.x += p.vx * dt;
      p.sp.position.y += p.vy * dt;
      p.sp.position.z += p.vz * dt;
      p.sp.scale.setScalar(p.s0 + (p.s1 - p.s0) * t);
      p.sp.material.opacity = p.a * (1 - t);
    }
  }

  const ringGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0x5ad1ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.visible = false;
    scene.add(m);
    rings.push({ m, t: 0, max: 0.5, r: 16 });
  }
  let ringIdx = 0;
  // Yo'l balandligi (tekis xaritalarda 0)
  const roadY = (x, z) => (TR && TR.hasY ? TR.yAt(TR.project(x, z).s) : 0);
  function ring(x, z, color, radius) {
    const r = rings[ringIdx++ % rings.length];
    r.m.position.set(x, roadY(x, z) + 0.4, z);
    r.m.material.color.set(color);
    r.t = 0; r.r = radius; r.m.visible = true;
  }
  function updateRings(dt) {
    for (const r of rings) {
      if (!r.m.visible) continue;
      r.t += dt;
      const k = r.t / r.max;
      if (k >= 1) { r.m.visible = false; continue; }
      r.m.scale.setScalar(1 + k * r.r);
      r.m.material.opacity = 0.9 * (1 - k);
    }
  }

  function explosion(x, z, big = 1) {
    const y0 = roadY(x, z);
    for (let i = 0; i < 14 * big; i++) {
      puff(x, y0 + 0.8 + Math.random(), z, {
        color: Math.random() < 0.5 ? 0xffa030 : 0xff5a1f, s0: 1, s1: 4 + Math.random() * 3, a: 0.9, life: 0.55, add: true,
        vx: (Math.random() - 0.5) * 12, vy: 2 + Math.random() * 6, vz: (Math.random() - 0.5) * 12,
      });
    }
    for (let i = 0; i < 8; i++) {
      puff(x, y0 + 1, z, { color: 0x3a3440, s0: 1.5, s1: 6, a: 0.55, life: 1.6, vy: 1.5,
        vx: (Math.random() - 0.5) * 4, vz: (Math.random() - 0.5) * 4 });
    }
    ring(x, z, 0xffa030, 7);
    const d = Math.hypot(camera.position.x - x, camera.position.z - z);
    Sound.boom(Math.max(0, 1 - d / 160));
  }

  // =========================================================
  //  Avtomobil holati (o'yinchi va botlar uchun umumiy)
  // =========================================================
  const CARS = {
    malibu: {
      id: 'malibu', name: 'Malibu', sub: "Sedan · 1.5T · Old g'ildirak", price: 0,
      maxSpeed: 61, accel: 15, brake: 32, rev: 9, coast: 2.2, drag: 0.0009, grip: 9, steer: 1.9,
      bars: [62, 50, 60],
    },
    m5: {
      id: 'm5', name: 'BMW M5', sub: "Sport sedan · 4.4 V8 · To'liq privod", price: 2500,
      maxSpeed: 76, accel: 21, brake: 38, rev: 10, coast: 2.2, drag: 0.0009, grip: 10.5, steer: 2.0,
      bars: [86, 84, 76],
    },
    shamol: {
      id: 'shamol', name: 'Shamol', sub: 'Xetchbek · 1.2 · Yengil va chaqqon', price: 0,
      maxSpeed: 57, accel: 16, brake: 32, rev: 9, coast: 2.2, drag: 0.0009, grip: 9.6, steer: 2.15,
      bars: [56, 54, 72],
    },
    tulpor: {
      id: 'tulpor', name: 'Tulpor', sub: 'Krossover · 2.0 · Baland va mustahkam', price: 0,
      maxSpeed: 60, accel: 14, brake: 30, rev: 9, coast: 2.2, drag: 0.0009, grip: 8.6, steer: 1.8,
      bars: [60, 46, 54],
    },
    abdu: {
      id: 'abdu', name: 'Abdumobil', sub: 'Giperkar · 6.0 V12 · Afsonaviy', price: 10000,
      maxSpeed: 88, accel: 28, brake: 44, rev: 11, coast: 2.2, drag: 0.0009, grip: 12.5, steer: 2.15,
      bars: [100, 100, 94],
    },
  };
  const CAR_ORDER = ['malibu', 'shamol', 'tulpor', 'm5', 'abdu'];
  const SPEED_REF = 61; // kamera va effektlar uchun tayanch tezlik
  const NITRO_COOLDOWN = 4; // nitro tugagach necha soniya ishlamaydi

  function newCar(name, color, isMe, model = 'malibu') {
    return {
      name, color, isMe, id: isMe ? 'me' : null, bot: null,
      model, spec: CARS[model] || CARS.malibu, gy: 0, gp: 0,
      mesh: buildCar(model, color),
      x: 0, z: 0, h: 0, y: 0, vy: 0, vx: 0, vz: 0, vf: 0, vr: 0,
      steer: 0, pitch: 0, roll: 0, throttle: 0, braking: false,
      nitro: 0.4, nitroOn: false, wasNitro: false, boost: 0,
      drifting: false, driftT: 0, lastDrift: 0, driftEndAt: 0, smokeT: 0,
      spin: 0, spinDir: 1, oil: 0, shield: 0, item: null, itemT: 0,
      ti: -1, pj: null, prog: 0, lastS: 0, lapsDone: 0, lapStart: 0, lapTimes: [], finish: null,
      cd: new Map(), lastHit: 0, mineN: 0,
    };
  }

  function placeCar(c, x, z, h) {
    Object.assign(c, {
      x, z, h, y: 0, vy: 0, vx: 0, vz: 0, vf: 0, vr: 0, steer: 0, pitch: 0, roll: 0,
      nitro: 0.4, nitroOn: false, wasNitro: false, boost: 0, drifting: false, driftT: 0, lastDrift: 0, nitroLock: 0,
      spin: 0, oil: 0, shield: 0, item: null, itemT: 0, throttle: 0, braking: false, ti: -1, pj: null,
    });
    c.cd.clear();
    c.gy = TR && TR.hasY ? TR.yAt(TR.project(x, z).s) : 0;
    c.gp = 0;
  }

  function setCarModel(c, model) {
    if (!CARS[model]) model = 'malibu';
    c.spec = CARS[model];
    if (c.model === model && c.mesh) return;
    c.model = model;
    const parent = c.mesh.group.parent;
    if (parent) parent.remove(c.mesh.group);
    c.mesh.dispose();
    c.mesh = buildCar(model, c.color);
    if (parent) parent.add(c.mesh.group);
  }

  const S = {
    mode: 'loading', paused: false, world: 'hw', mapSel: 'oval',
    camH: 0, orbit: 0.6, shake: 0, flash: 0, dist: 0,
    name: '', color: '#a3121e', car: 'malibu', freeMap: 'mount',
    race: null, evs: [], evSeq: 0, clean: 0, lastCrash: 0, gfx: 'high', god: false, infNitro: false, fly: false, inv: false, device: 'pc',
  };
  const keys = {};
  const NO_INPUT = { gas: false, brake: false, steer: 0, hand: false, nitro: false };

  const me = newCar('', S.color, true);
  scene.add(me.mesh.group);
  let bots = [];

  // Sensorli boshqaruv holati (telefon)
  const T = { left: false, right: false, gas: false, brake: false, hand: false, nitro: false, down: false, ang: 0, held: null };
  const Ctl = { mode: 'arrows', side: 'left' };
  function touchSteer() {
    if (S.device !== 'phone') return 0;
    if (Ctl.mode === 'wheel') return clamp(-T.ang / 1.6, -1, 1);
    return (T.left ? 1 : 0) - (T.right ? 1 : 0);
  }
  function readInput() {
    const kb = ((keys.KeyA || keys.ArrowLeft) ? 1 : 0) - ((keys.KeyD || keys.ArrowRight) ? 1 : 0);
    return {
      gas: !!(keys.KeyW || keys.ArrowUp || T.gas),
      brake: !!(keys.KeyS || keys.ArrowDown || T.brake),
      steer: kb || touchSteer(),
      hand: !!(keys.Space || T.hand),
      nitro: !!(keys.ShiftLeft || keys.ShiftRight || T.nitro),
    };
  }

  function setWorld(w) {
    S.world = w;
    hwWorld.visible = w === 'hw';
    if (WORLD_BUILD[w] && !WORLDS[w]) WORLDS[w] = WORLD_BUILD[w]();
    Object.keys(WORLDS).forEach((k) => { WORLDS[k].group.visible = k === w; });
    TR = TRACKS[w] || null;
    WD = WORLDS[w] || null;
    if (WD && WD.raceObjs) WD.raceObjs.visible = S.mode === 'racemenu' || S.mode === 'lobby' || S.mode === 'race' || S.mode === 'results';
    if (w === 'hw') { scene.fog.near = 70; scene.fog.far = 560; }
    else if (isLand(w)) { scene.fog.near = 260; scene.fog.far = 1900; }
    else { scene.fog.near = 150; scene.fog.far = 1100; }
    clearTraffic();
  }

  // =========================================================
  //  Fizika
  // =========================================================
  function stepCar(c, dt, inp) {
    if (c.spin > 0) inp = NO_INPUT;
    const P = c.spec;
    const sh = Math.sin(c.h), ch = Math.cos(c.h);
    const fx = -sh, fz = -ch, rx = ch, rz = -sh;
    let vf = c.vx * fx + c.vz * fz;
    let vr = c.vx * rx + c.vz * rz;
    const prev = vf;

    if (c.isMe && S.infNitro) { c.nitro = 1; c.nitroLock = 0; }
    if (c.nitroLock > 0) c.nitroLock -= dt;
    c.nitroOn = inp.nitro && c.nitro > 0.01 && vf > 3 && !(c.nitroLock > 0);
    if (c.nitroOn) {
      c.nitro = Math.max(0, c.nitro - 0.3 * dt);
      if (!c.wasNitro && c.isMe) Sound.whoosh();
      if (c.nitro <= 0.01) {
        // Nitro tugadi: bir muddat ishlamaydi
        c.nitroLock = NITRO_COOLDOWN;
        if (c.isMe) banner(`Nitro qizib ketdi: ${NITRO_COOLDOWN} soniya kuting`, 1500);
      }
    }
    c.wasNitro = c.nitroOn;
    c.nitro = Math.min(1, c.nitro + 0.012 * dt);
    if (c.boost > 0) c.boost -= dt;
    const turbo = c.nitroOn || c.boost > 0;
    const top = P.maxSpeed * (turbo ? 1.3 : 1);

    if (inp.gas) {
      if (vf >= 0) vf += P.accel * Math.max(0, 1 - Math.pow(vf / top, 1.6)) * dt;
      else vf = Math.min(P.accel * dt, vf + P.brake * dt); // 0 da to'xtab qolmaydi, aks holda tepalikda qo'zg'alolmaydi
    }
    if (turbo && vf < top) vf += 16 * dt;
    if (inp.brake) {
      if (vf > 0.3) vf = Math.max(0, vf - P.brake * dt);
      else vf = Math.max(-P.rev, vf - P.accel * 0.5 * dt);
    }
    if (!inp.gas && !inp.brake) {
      const dec = (P.coast + P.drag * vf * vf) * dt;
      vf = Math.abs(vf) <= dec ? 0 : vf - Math.sign(vf) * dec;
    }
    if (vf > top) vf = Math.max(top, vf - 10 * dt);
    if (inp.hand && Math.abs(vf) > 1) vf -= Math.sign(vf) * 4 * dt;
    if (c.gp && (inp.gas || inp.brake || Math.abs(vf) > 0.2)) vf -=9.8 * c.gp * 0.8 * dt; // qiyalik: tepaga sekinlashadi, pastga tezlashadi
    c.throttle = inp.gas ? 1 : 0;
    c.braking = (inp.brake && vf > 0.5) || (inp.hand && Math.abs(vf) > 1);

    c.steer += (inp.steer - c.steer) * Math.min(1, (inp.steer === 0 ? 8 : 5) * dt);
    const sp = Math.abs(vf);
    let yaw = c.steer * P.steer * Math.min(sp / 7, 1) / (1 + sp / 32) * Math.sign(vf || 1);
    const sliding = inp.hand && sp > 10;
    if (sliding) yaw *= 1.35;
    else if (c.drifting) yaw *= 1.2;
    if (c.spin > 0) {
      c.spin -= dt;
      yaw = c.spinDir * 9 * Math.min(1, c.spin / 0.4 + 0.2);
    }
    if (c.oil > 0) {
      c.oil -= dt;
      yaw += Math.sin(performance.now() * 0.012) * 0.8;
    }
    c.h += yaw * dt;

    let grip = sliding ? 1.6 : (c.drifting ? 3.4 : P.grip);
    if (c.oil > 0) grip = 0.9;
    if (c.spin > 0) grip = 0.7;
    if (c.y > 0.05) grip *= 0.2;
    const vr2 = vr * Math.exp(-grip * dt);
    vf += Math.abs(vr - vr2) * 0.35 * Math.sign(vf || 1);
    vr = vr2;

    c.vx = fx * vf + rx * vr;
    c.vz = fz * vf + rz * vr;
    c.vf = vf;
    c.vr = vr;

    const slip = Math.atan2(Math.abs(vr), Math.abs(vf) + 0.01);
    c.drifting = c.spin <= 0 && sp > 12 && (slip > 0.14 || (sliding && Math.abs(c.steer) > 0.3));
    if (c.drifting) {
      c.driftT += dt;
      c.nitro = Math.min(1, c.nitro + 0.2 * dt * Math.min(1, 0.4 + slip * 2));
      c.smokeT += dt;
      if (c.smokeT > 0.035) {
        c.smokeT = 0;
        rearWheels(c).forEach(([x, z]) => puff(x, c.gy + 0.35, z, SMOKE));
      }
    } else if (c.driftT > 0) {
      c.lastDrift = c.driftT;
      c.driftEndAt = performance.now();
      c.driftT = 0;
    }

    // Sakrash (zarbadan keyin)
    if (c.y > 0 || c.vy > 0) {
      c.vy -= 22 * dt;
      c.y += c.vy * dt;
      if (c.y <= 0) {
        c.y = 0;
        if (c.vy < -4 && c.isMe) { Sound.bump(Math.min(14, -c.vy)); S.shake = Math.min(1, S.shake + 0.3); }
        c.vy = 0;
      }
    }

    c.x += c.vx * dt;
    c.z += c.vz * dt;
    collideWalls(c, dt);

    const acc = (vf - prev) / Math.max(dt, 1e-4);
    c.pitch += (clamp(acc * 0.0015, -0.08, 0.06) - c.pitch) * Math.min(1, 6 * dt);
    c.roll += ((-c.steer * (sp / P.maxSpeed) * 0.05 - vr * 0.004) - c.roll) * Math.min(1, 6 * dt);
  }

  // Yo'l balandligi va qiyaligi (faqat tog' yo'lida)
  function groundFollow(c, pj) {
    if (!TR || !TR.hasY) { c.gy = 0; c.gp = 0; return; }
    const g = TR.center(pj.s);
    c.gy = g.y;
    c.gp = g.g * (-Math.sin(c.h) * g.tx - Math.cos(c.h) * g.tz);
  }

  // ---------- Uchish (admin, J) ----------
  function groundH(x, z) {
    if (!isLand(S.world) || !WD) return 0;
    const pj = TR.project(x, z);
    if (Math.abs(pj.d) < TR.half + 1) return TR.center(pj.s).y;
    return Math.max(0.4, WD.hAt(x, z));
  }
  function flyStep(c, dt, inp) {
    const k = Math.min(1, 2.6 * dt);
    const want = (inp.gas ? 46 : inp.brake ? -24 : 0) * (inp.nitro ? 2.3 : 1);
    c.vf += (want - c.vf) * k;
    c.steer += (inp.steer - c.steer) * Math.min(1, 6 * dt);
    c.h += c.steer * 1.5 * dt;
    let lift = ((inp.hand ? 1 : 0) - (keys.KeyC || T.down ? 1 : 0)) * 20;
    if (!lift && c.y < 2) lift = 5; // yoqilganda yerdan ko'tariladi
    c.flyV = (c.flyV || 0) + (lift - (c.flyV || 0)) * Math.min(1, 5 * dt);
    const alt = c.gy + c.y + c.flyV * dt;
    c.vx = -Math.sin(c.h) * c.vf;
    c.vz = -Math.cos(c.h) * c.vf;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    if (S.world === 'hw') c.x = clamp(c.x, -260, 260);
    else {
      c.x = clamp(c.x, TR.minX - 350, TR.maxX + 350);
      c.z = clamp(c.z, TR.minZ - 350, TR.maxZ + 350);
      c.pj = TR.project(c.x, c.z);
      c.ti = c.pj.i;
    }
    c.gy = groundH(c.x, c.z);
    c.y = clamp(alt - c.gy, 0.4, 180);
    c.gp = 0; c.vy = 0; c.vr = 0; c.spin = 0; c.oil = 0; c.driftT = 0;
    c.drifting = false; c.braking = false;
    c.throttle = inp.gas ? 1 : 0;
    c.nitroOn = inp.nitro && inp.gas;
    c.pitch += (clamp(c.flyV * 0.012 - c.vf * 0.0016, -0.3, 0.3) - c.pitch) * k;
    c.roll += (c.steer * 0.38 - c.roll) * k;
  }
  // Uchish o'chsa: mashina yo'l ustiga qaytadi va pastga tushadi
  function flyEnd(c) {
    const alt = c.gy + c.y;
    c.flyV = 0;
    if (S.world !== 'hw' && TR) {
      const pj = TR.project(c.x, c.z);
      const d = clamp(pj.d, -TR.limit + 1, TR.limit - 1);
      const g = TR.center(pj.s);
      if (d !== pj.d) { c.x = g.x - g.tz * d; c.z = g.z + g.tx * d; c.vx = c.vz = 0; c.h = TR.heading(pj.s); }
      c.ti = pj.i;
      c.gy = g.y;
    }
    c.y = Math.max(0.01, alt - c.gy);
  }

  // ---------- Teskari boshqaruv (admin, H) ----------
  const flip = (inp) => Object.assign({}, inp, { gas: inp.brake, brake: inp.gas, nitro: false });
  let invWas = false;
  function invertedByAdmin() {
    const on = !!(S.race && S.race.online && Net.list.some((p) => !p.me && p.state.iv === 1));
    if (on !== invWas) {
      invWas = on; // o'yinchiga hech qanday yozuv chiqmaydi
      S.race.wrong = -4; // o'chgandan keyin ham "Teskari yo'nalish" bir oz chiqmaydi
    }
    return on;
  }

  function rearWheels(c) {
    const co = Math.cos(c.h), si = Math.sin(c.h);
    return [-0.8, 0.8].map((lx) => [c.x + lx * co + 1.45 * si, c.z - lx * si + 1.45 * co]);
  }

  function wallHit(c, vn) {
    if (!c.isMe) return;
    S.shake = Math.min(1, S.shake + vn * 0.05);
    const now = performance.now();
    if (vn > 3 && now - c.lastHit > 250) { c.lastHit = now; Sound.thud(vn); }
  }

  function collideWalls(c, dt) {
    if (S.world === 'hw') {
      const lim = BARRIER_X - 1.05;
      if (Math.abs(c.x) > lim) {
        const sgn = Math.sign(c.x);
        c.x = sgn * lim;
        const vn = c.vx * sgn;
        if (vn > 0) { c.vx -= sgn * vn * 1.3; wallHit(c, vn); }
        c.vz *= 1 - 1.2 * dt;
      }
      return;
    }
    const pj = TR.project(c.x, c.z, c.ti);
    c.ti = pj.i;
    c.pj = pj;
    groundFollow(c, pj);
    if (Math.abs(pj.d) > TR.limit) {
      const i = pj.i;
      const sgn = Math.sign(pj.d);
      const nx = -TR.tzs[i] * sgn, nz = TR.txs[i] * sgn;
      const over = Math.abs(pj.d) - TR.limit;
      c.x -= nx * over;
      c.z -= nz * over;
      const vn = c.vx * nx + c.vz * nz;
      if (vn > 0) {
        c.vx -= nx * vn * 1.3;
        c.vz -= nz * vn * 1.3;
        wallHit(c, vn);
      }
      c.vx *= 1 - 1.2 * dt;
      c.vz *= 1 - 1.2 * dt;
    }
  }

  // Mashinalar to'qnashuvi: har mashina 2 ta doira, impuls bilan
  const CIRC_R = 1.02;
  function carCircles(c) {
    const fx = -Math.sin(c.h), fz = -Math.cos(c.h);
    return [[c.x + fx * 1.25, c.z + fz * 1.25], [c.x - fx * 1.25, c.z - fz * 1.25]];
  }
  function collideCars(list) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const ma = a.remote ? 0 : 1, mb = b.remote ? 0 : 1;
        if (!ma && !mb) continue;
        if (Math.abs(a.x - b.x) > 6 || Math.abs(a.z - b.z) > 6) continue;
        if ((a.y || 0) > 1.2 || (b.y || 0) > 1.2) continue;
        const ca = carCircles(a), cb = carCircles(b);
        let best = 0, nx = 0, nz = 0;
        for (const p of ca) {
          for (const q of cb) {
            const dx = p[0] - q[0], dz = p[1] - q[1];
            const d = Math.hypot(dx, dz);
            const pen = 2 * CIRC_R - d;
            if (pen > best && d > 1e-4) { best = pen; nx = dx / d; nz = dz / d; }
          }
        }
        if (best <= 0) continue;
        const tot = ma + mb;
        a.x += nx * best * (ma / tot); a.z += nz * best * (ma / tot);
        b.x -= nx * best * (mb / tot); b.z -= nz * best * (mb / tot);
        const rv = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rv < 0) {
          const jimp = (-(1 + 0.35) * rv) / tot;
          a.vx += nx * jimp * ma; a.vz += nz * jimp * ma;
          b.vx -= nx * jimp * mb; b.vz -= nz * jimp * mb;
          if ((a.isMe || b.isMe) && -rv > 3) {
            const now = performance.now();
            if (now - me.lastHit > 200) { me.lastHit = now; Sound.bump(-rv); S.shake = Math.min(1, S.shake - rv * 0.04); }
            const other = a.isMe ? b : a;
            if (other.traffic) trafficCrash(other, -rv);
          }
        }
      }
    }
  }

  // =========================================================
  //  Bonuslar va qurollar
  // =========================================================
  const ITEMS = {
    raketa: { name: 'Raketa', color: '#ff5a3c', w: 30 },
    mina: { name: 'Mina', color: '#ff3d7f', w: 24 },
    qalqon: { name: 'Qalqon', color: '#5ad1ff', w: 16 },
    zarba: { name: "Zarba to'lqini", color: '#c9a0ff', w: 15 },
    turbo: { name: 'Turbo', color: '#ffb347', w: 15 },
  };
  function randomItem() {
    const tot = Object.values(ITEMS).reduce((a, b) => a + b.w, 0);
    let r = Math.random() * tot;
    for (const k in ITEMS) { r -= ITEMS[k].w; if (r <= 0) return k; }
    return 'turbo';
  }

  // Raketalar
  const rocketGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.9, 10).rotateX(Math.PI / 2);
  const rocketNose = new THREE.ConeGeometry(0.11, 0.3, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.6);
  const rocketMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.6, roughness: 0.3 });
  const rocketNoseMat = new THREE.MeshStandardMaterial({ color: 0xff3d3d, emissive: 0xff2020, emissiveIntensity: 0.8 });
  const rockets = [];
  function spawnRocket(x, z, h, owner, target) {
    const m = new THREE.Group();
    m.add(new THREE.Mesh(rocketGeo, rocketMat), new THREE.Mesh(rocketNose, rocketNoseMat));
    const fx = -Math.sin(h), fz = -Math.cos(h);
    m.position.set(x + fx * 3, roadY(x, z) + 0.9, z + fz * 3);
    scene.add(m);
    rockets.push({ m, x: m.position.x, z: m.position.z, h, owner, target, life: 3.5, ti: -1, trail: 0 });
    const d = Math.hypot(camera.position.x - x, camera.position.z - z);
    if (d < 120) Sound.fire();
  }
  function updateRockets(dt, cars) {
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.life -= dt;
      const t = r.target;
      if (t && !t.gone) {
        const want = Math.atan2(-(t.x - r.x), -(t.z - r.z));
        r.h += clamp(wrapA(want - r.h), -3.5 * dt, 3.5 * dt);
      }
      const v = 85;
      r.x += -Math.sin(r.h) * v * dt;
      r.z += -Math.cos(r.h) * v * dt;
      if (TR && TR.hasY) { const pj = TR.project(r.x, r.z, r.ti); r.ti = pj.i; r.y = TR.yAt(pj.s) + 0.9; } else r.y = 0.9;
      r.m.position.set(r.x, r.y, r.z);
      r.m.rotation.y = r.h;
      r.trail += dt;
      if (r.trail > 0.02) {
        r.trail = 0;
        puff(r.x, r.y, r.z, { color: 0xffb070, s0: 0.4, s1: 1.6, a: 0.8, life: 0.25, add: true });
        puff(r.x, r.y, r.z, { color: 0xbab4c4, s0: 0.5, s1: 2.4, a: 0.35, life: 0.9, vy: 0.4 });
      }
      let boom = r.life <= 0;
      let victim = null;
      if (!boom) {
        for (const c of cars) {
          if (c === r.owner || (c.y || 0) > 2) continue;
          if (Math.hypot(c.x - r.x, c.z - r.z) < 2.2) { victim = c; boom = true; break; }
        }
      }
      if (!boom && TR) {
        const pj = TR.project(r.x, r.z, r.ti);
        r.ti = pj.i;
        if (Math.abs(pj.d) > TR.half + 0.5) boom = true;
      }
      if (boom) {
        explosion(r.x, r.z);
        if (victim && !victim.remote) applyHit(victim, 1);
        scene.remove(r.m);
        rockets.splice(i, 1);
      }
    }
  }

  // Minalar
  const mineGeo = new THREE.SphereGeometry(0.45, 14, 10).scale(1, 0.45, 1);
  const mineMat = new THREE.MeshStandardMaterial({ color: 0x2a2230, metalness: 0.7, roughness: 0.35 });
  const mineLightGeo = new THREE.SphereGeometry(0.1, 8, 6);
  const mineLightMat = new THREE.MeshBasicMaterial({ color: 0xff2040 });
  const mines = new Map();
  function spawnMine(id, x, z, owner) {
    if (mines.has(id)) return;
    const m = new THREE.Group();
    const body = new THREE.Mesh(mineGeo, mineMat);
    body.castShadow = true;
    const light = new THREE.Mesh(mineLightGeo, mineLightMat);
    light.position.y = 0.22;
    m.add(body, light);
    m.position.set(x, roadY(x, z) + 0.2, z);
    scene.add(m);
    mines.set(id, { id, x, z, owner, arm: 0.6, life: 45, m, light });
  }
  function removeMine(id, boom) {
    const mn = mines.get(id);
    if (!mn) return;
    if (boom) explosion(mn.x, mn.z);
    scene.remove(mn.m);
    mines.delete(id);
  }
  function updateMines(dt, now, locals) {
    mines.forEach((mn) => {
      mn.arm -= dt;
      mn.life -= dt;
      mn.light.visible = Math.sin(now * 0.012) > 0;
      if (mn.life <= 0) { removeMine(mn.id, false); return; }
      for (const c of locals) {
        if ((c.y || 0) > 0.8) continue;
        if (c === mn.owner && mn.arm > -1.5) continue;
        if (mn.arm > 0) continue;
        if (Math.hypot(c.x - mn.x, c.z - mn.z) < 1.9) {
          applyHit(c, 1.1);
          removeMine(mn.id, true);
          sendEvent({ k: 'mx', id: mn.id });
          return;
        }
      }
    });
  }

  function clearWeapons() {
    rockets.forEach((r) => scene.remove(r.m));
    rockets.length = 0;
    mines.forEach((mn) => scene.remove(mn.m));
    mines.clear();
  }

  function applyHit(c, power = 1) {
    if (c.isMe && S.god) return false; // ko'rinmas qalqon
    if (c.shield > 0) {
      c.shield = 0;
      ring(c.x, c.z, 0x5ad1ff, 5);
      if (c.isMe) { Sound.shield(); banner('Qalqon himoya qildi!', 1500); }
      return false;
    }
    c.spin = 0.85 * power;
    c.spinDir = Math.random() < 0.5 ? -1 : 1;
    c.vx *= 0.3;
    c.vz *= 0.3;
    c.vy = 5.5 * power;
    c.y = Math.max(c.y, 0.01);
    if (c.isMe) { S.shake = 1; S.flash = 1; }
    return true;
  }

  function shockAt(x, z, src, locals) {
    ring(x, z, 0xc9a0ff, 16);
    const d0 = Math.hypot(camera.position.x - x, camera.position.z - z);
    if (d0 < 120) Sound.shock();
    for (const c of locals) {
      if (c === src || (c.isMe && S.god)) continue;
      const dx = c.x - x, dz = c.z - z;
      const d = Math.hypot(dx, dz);
      if (d > 16 || d < 0.01) continue;
      if (c.shield > 0) { applyHit(c); continue; }
      const k = (1 - d / 16) * 20 + 6;
      c.vx += (dx / d) * k;
      c.vz += (dz / d) * k;
      c.vy = Math.max(c.vy, 3);
      c.y = Math.max(c.y, 0.01);
      c.spin = Math.max(c.spin, 0.35);
      c.spinDir = Math.random() < 0.5 ? -1 : 1;
      if (c.isMe) { S.shake = 1; S.flash = 0.6; }
    }
  }

  function allCars() {
    const arr = [me];
    bots.forEach((b) => arr.push(b));
    remotes.forEach((r) => { if (r.live) arr.push(r); });
    return arr;
  }
  function localCars() {
    return [me].concat(bots);
  }

  function findTarget(c) {
    let best = null, bd = Infinity;
    for (const o of allCars()) {
      if (o === c) continue;
      const ahead = (o.prog || 0) - (c.prog || 0);
      if (ahead > 0 && ahead < 160 && ahead < bd) { bd = ahead; best = o; }
    }
    if (best) return best;
    const fx = -Math.sin(c.h), fz = -Math.cos(c.h);
    for (const o of allCars()) {
      if (o === c) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      const d = Math.hypot(dx, dz);
      if (d < 120 && (dx * fx + dz * fz) / (d || 1) > 0.5 && d < bd) { bd = d; best = o; }
    }
    return best;
  }

  function useItem(c) {
    const it = c.item;
    if (!it) return;
    c.item = null;
    if (it === 'raketa') {
      const t = findTarget(c);
      spawnRocket(c.x, c.z, c.h, c, t);
      sendEvent({ k: 'rk', x: r2(c.x), z: r2(c.z), h: r3(c.h), tg: t ? (t === me ? Net.myId : t.id) : null, o: botId(c) });
    } else if (it === 'mina') {
      const bx = c.x + Math.sin(c.h) * 3.4, bz = c.z + Math.cos(c.h) * 3.4;
      const id = `${String(Net.myId || '').slice(-24)}/${c.id || 'x'}:${++c.mineN}`;
      spawnMine(id, bx, bz, c);
      sendEvent({ k: 'mn', id, x: r2(bx), z: r2(bz), o: botId(c) });
    } else if (it === 'qalqon') {
      c.shield = 8;
      if (c.isMe) Sound.shield();
    } else if (it === 'zarba') {
      shockAt(c.x, c.z, c, localCars());
      sendEvent({ k: 'sw', x: r2(c.x), z: r2(c.z), o: botId(c) });
    } else if (it === 'turbo') {
      c.nitro = 1;
      c.boost = 1.6;
      if (c.isMe) Sound.boost();
    }
  }

  // Trassa bonuslari va tuzoqlari bilan aloqa
  function trackInteract(c, now) {
    if (!WD || !c.pj) return;
    const pj = c.pj;
    if (!c.item) {
      WD.boxes.forEach((b, i) => {
        if (!b.active) return;
        if (c.y < 3 && Math.hypot(b.x - c.x, b.z - c.z) < 2.4) {
          b.active = false;
          b.back = now + 8000;
          b.mesh.visible = false;
          c.item = randomItem();
          c.itemT = 0;
          if (c.isMe) { Sound.pickup(); banner(ITEMS[c.item].name, 1200); }
          sendEvent({ k: 'pk', i });
        }
      });
    }
    if ((c.y || 0) > 0.6) return;
    WD.traps.forEach((t, i) => {
      if (!t.active) return;
      const until = c.cd.get(i) || 0;
      if (now < until) return;
      let hit = false;
      if (t.type === 'oil') {
        hit = Math.hypot(TR.diff(pj.s, t.s), pj.d - t.d) < t.r;
      } else if (t.type === 'spike') {
        hit = Math.abs(TR.diff(pj.s, t.s)) < 1.1 && pj.d > t.d0 - 0.8 && pj.d < t.d1 + 0.8;
      } else if (t.type === 'barrel') {
        hit = Math.hypot(t.mesh.position.x - c.x, t.mesh.position.z - c.z) < 2.0;
      } else if (t.type === 'boost') {
        hit = Math.abs(TR.diff(pj.s, t.s)) < 3.2 && Math.abs(pj.d - t.d) < 2.6;
      }
      if (!hit) return;
      c.cd.set(i, now + 1500);
      if (c.isMe && S.god && t.type !== 'boost' && t.type !== 'barrel') return;
      if (t.type === 'oil') {
        if (c.shield > 0) return;
        c.oil = 1.3;
        c.h += (Math.random() - 0.5) * 0.5;
        if (c.isMe) { Sound.splash(); banner('Moy!', 900); }
      } else if (t.type === 'spike') {
        if (c.shield > 0) { applyHit(c); return; }
        c.vx *= 0.45; c.vz *= 0.45;
        c.vy = 2.5; c.y = Math.max(c.y, 0.01);
        if (c.isMe) { Sound.spikes(); S.shake = 1; banner('Tikanlar!', 900); }
      } else if (t.type === 'barrel') {
        t.active = false;
        t.back = now + 12000;
        t.mesh.visible = false;
        explosion(t.mesh.position.x, t.mesh.position.z, 1.3);
        applyHit(c, 1);
        sendEvent({ k: 'bx', i });
      } else if (t.type === 'boost') {
        c.boost = Math.max(c.boost, 1.1);
        if (c.isMe) Sound.boost();
      }
    });
  }

  function updateTrackObjects(dt, now) {
    if (!WD) return;
    WD.boxes.forEach((b) => {
      if (!b.active && now >= b.back) { b.active = true; b.mesh.visible = true; }
      if (b.active) {
        b.phase += dt;
        b.mesh.rotation.y += dt * 1.6;
        b.mesh.rotation.x = Math.sin(b.phase) * 0.4;
        b.mesh.position.y = b.y + 1.1 + Math.sin(b.phase * 2) * 0.2;
      }
    });
    WD.traps.forEach((t) => {
      if (t.type === 'barrel' && !t.active && now >= t.back) { t.active = true; t.mesh.visible = true; }
    });
    boostTex.offset.y -= dt * 1.5;
  }

  function resetTrackObjects() {
    Object.values(WORLDS).forEach((w) => {
      w.boxes.forEach((b) => { b.active = true; b.mesh.visible = true; });
      w.traps.forEach((t) => { t.active = true; t.mesh.visible = true; });
    });
  }

  // =========================================================
  //  Botlar (yakka poyga)
  // =========================================================
  const BOT_NAMES = ['Jasur', 'Dilnoza', 'Sardor', 'Malika', 'Bobur', 'Kamola', 'Otabek', 'Nilufar', 'Aziz'];
  const BOT_COLORS = ['#1d4fa8', '#f2a900', '#e9ecef', '#15171c', '#2e9e5b', '#8a3ffc', '#ff6b1a', '#a3121e', '#8d939c'];

  function clearBots() {
    bots.forEach((b) => { scene.remove(b.mesh.group); b.mesh.dispose(); });
    bots = [];
  }

  const botId = (c) => (c.bot ? c.id : undefined);
  // Onlayn: botlarni faqat xost yurgizadi, holatini qolganlarga yuboradi
  const roomBots = (players) => Math.max(0, Math.min(Opt.nb, MAX_BOTS, Net.MAX - players));
  function packBots() {
    return bots.map((b) => [r2(b.x), r2(b.z), r3(b.h), r2(b.y), r2(b.vf), r1(b.prog), b.finish,
      (b.nitroOn || b.boost > 0 ? 1 : 0) | (b.drifting ? 2 : 0) | (b.shield > 0 ? 4 : 0), Math.max(0, BOT_COLORS.indexOf(b.color))]);
  }
  const GB = { st: null, race: null, list: [] };
  // Mehmon uchun: xost yuborgan botlar oddiy o'yinchi ko'rinishida qaytadi
  function guestBots(keep) {
    const hid = Net.hostId();
    const host = Net.list.find((p) => p.id === hid);
    const rid = S.race && S.race.online ? S.race.id : null;
    if (GB.race !== rid) { GB.race = rid; GB.st = null; GB.list = []; }
    if (!rid || !host || host.me) return [];
    const st = host.state;
    const fresh = st.r === rid && st.st !== 'lobby' && Array.isArray(st.b);
    if (fresh && st !== GB.st) {
      GB.st = st;
      GB.list = st.b.slice(0, MAX_BOTS).filter(Array.isArray).map((a, i) => ({
        id: 'b' + i, me: false, bot: true,
        state: {
          n: BOT_NAMES[i], c: BOT_COLORS[a[8]] || BOT_COLORS[0], m: st.bm, st: 'race', r: rid,
          x: a[0], z: a[1], h: a[2], y: a[3], s: a[4], p: a[5], f: a[6], nt: a[7] & 1 ? 1 : 0, d: a[7] & 2 ? 1 : 0, sh: a[7] & 4 ? 1 : 0,
        },
      }));
    }
    return fresh || keep ? GB.list : [];
  }

  function makeBots(n) {
    clearBots();
    const cols = BOT_COLORS.filter((c) => c.toLowerCase() !== S.color.toLowerCase());
    for (let i = 0; i < n; i++) {
      const c = newCar(BOT_NAMES[i % BOT_NAMES.length], cols[i % cols.length], false, S.car);
      c.id = 'b' + i;
      c.bot = {
        L: LEVELS[Opt.lvl],
        top: c.spec.maxSpeed * (LEVELS[Opt.lvl].top + Math.random() * LEVELS[Opt.lvl].topR),
        lat: LEVELS[Opt.lvl].lat + Math.random() * LEVELS[Opt.lvl].latR,
        lane: 0, laneTarget: 0, laneT: 0, stuck: 0, rev: 0, lastSteer: 0,
      };
      scene.add(c.mesh.group);
      bots.push(c);
    }
  }

  function botInput(c, dt) {
    const b = c.bot;
    const r = S.race;
    if (!r || r.phase === 'count' || !c.pj) return NO_INPUT;
    if (c.finish != null) return { ...NO_INPUT, brake: c.vf > 8 };
    const sp = Math.max(0, c.vf);
    if (r.phase === 'go' && sp < 2 && c.spin <= 0) b.stuck += dt; else b.stuck = Math.max(0, b.stuck - dt);
    if (b.stuck > 4.5) {
      const g = TR.center(c.pj.s);
      placeCar(c, g.x, g.z, TR.heading(c.pj.s));
      b.stuck = 0;
    } else if (b.stuck > 1.4 && b.rev <= 0) { b.rev = 1; }
    if (b.rev > 0) {
      b.rev -= dt;
      return { gas: false, brake: true, steer: -b.lastSteer, hand: false, nitro: false };
    }

    b.laneT -= dt;
    if (b.laneT <= 0) { b.laneT = 2 + Math.random() * 4; b.laneTarget = (Math.random() * 2 - 1) * (TR.half - 3.5); }
    // Tuzoq va minalardan qochish
    const s0 = c.pj.s;
    const avoid = (s, d) => {
      const ah = TR.diff(s, s0);
      if (ah > 4 && ah < 45 && Math.abs(d - b.lane) < 3.2) {
        b.laneTarget = clamp(d + (d > 0 ? -6 : 6), -(TR.half - 2.5), TR.half - 2.5);
        b.laneT = 1.5;
      }
    };
    if (WD) WD.traps.forEach((t) => {
      if (!t.active || t.type === 'boost') return;
      avoid(t.s, t.type === 'spike' ? (t.d0 + t.d1) / 2 : t.d);
    });
    mines.forEach((mn) => { const p = TR.project(mn.x, mn.z); avoid(p.s, p.d); });
    b.lane += (b.laneTarget - b.lane) * Math.min(1, dt * 1.2);

    const look = 9 + sp * 0.5;
    const cp = TR.center(s0 + look);
    const tx = cp.x - cp.tz * b.lane, tz = cp.z + cp.tx * b.lane;
    const want = Math.atan2(-(tx - c.x), -(tz - c.z));
    const steer = clamp(wrapA(want - c.h) * 2.5, -1, 1);
    b.lastSteer = steer;

    const k = TR.maxCurv(s0, 15 + sp * 1.6);
    let front = me.prog; // eng oldindagi odam
    remotes.forEach((o) => { if (o.live) front = Math.max(front, o.prog); });
    const lead = c.prog - front;
    const rubber = lead > 120 ? b.L.front : lead < -120 ? b.L.back : 1;
    if (b.L.regen) c.nitro = Math.min(1, c.nitro + b.L.regen * dt);
    const vmax = Math.min(b.top * rubber, Math.sqrt(b.lat / Math.max(k, 1e-4)));
    const nitro = b.L.nitro && c.nitro > 0.3 && k < 0.003 && sp > 20 && sp < vmax - 2;

    // Bonusdan foydalanish
    if (c.item) {
      c.itemT += dt;
      const ready = c.itemT > b.L.item;
      const others = allCars().filter((o) => o !== c);
      const near = others.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 11);
      const behind = others.some((o) => { const d = c.prog - (o.prog || 0); return d > 3 && d < 45; });
      const it = c.item;
      if (ready && ((it === 'raketa' && findTarget(c) && c.itemT > 0.6) ||
          (it === 'mina' && (behind || c.itemT > 9)) ||
          (it === 'qalqon' && c.itemT > 1.2) ||
          (it === 'zarba' && (near || c.itemT > 10)) ||
          (it === 'turbo' && k < 0.004 && c.itemT > 0.5))) {
        useItem(c);
      }
    }
    return { gas: sp < vmax, brake: sp > vmax + 5, steer, hand: false, nitro };
  }

  // =========================================================
  //  Poyga
  // =========================================================
  function gridSlot(i) {
    const row = Math.floor(i / 2), col = i % 2;
    const s = -12 - row * 9 - col * 4;
    const c = TR.center(s);
    const k = TR === MOUNT ? 3 : 3.6, d = col ? k : -k;
    return { x: c.x - c.tz * d, z: c.z + c.tx * d, h: TR.heading(s), s };
  }

  function initRacer(c, slot) {
    const g = gridSlot(slot);
    placeCar(c, g.x, g.z, g.h);
    c.nitro = 0.35;
    c.prog = TR.diff(g.s, 0);
    c.lastS = TR.wrapS(g.s);
    c.lapsDone = 0;
    c.lapStart = 0;
    c.lapTimes = [];
    c.finish = null;
  }

  function startRace(online, id, map, laps) {
    setWorld(TRACKS[map] ? map : 'oval');
    clearWeapons();
    resetTrackObjects();
    S.shake = 0;
    if (online) {
      clearBots();
      const lobbyList = Net.list.filter((p) => p.state.st === 'lobby');
      if (amHost()) {
        makeBots(roomBots(Net.list.length));
        bots.forEach((b, i) => initRacer(b, Math.max(1, lobbyList.length) + i));
      }
      initRacer(me, clamp(lobbyList.findIndex((p) => p.me), 0, 9));
      NetS.myRaceId = id;
    } else {
      makeBots(Opt.bots);
      const mine = Math.min(Opt.bots, 4); // o'yinchi 5-o'rindan, bot kam bo'lsa oxiridan boshlaydi
      bots.forEach((b, i) => initRacer(b, i < mine ? i : i + 1));
      initRacer(me, mine);
    }
    S.race = {
      online, id, map: S.world, laps: okInt(laps, 1, MAX_LAPS, lapsSel(S.world)), phase: 'count', count: 3, time: 0,
      otherFinishAt: null, wrong: 0, wrongShown: 0, resultsAt: 0,
    };
    setMode('race');
    snapCamera();
    showHint();
    showCount('3');
    Sound.beep(false);
    if (online) publish(performance.now(), true);
  }

  function trackProgress(c, dt) {
    const pj = TR.project(c.x, c.z, c.ti);
    c.ti = pj.i;
    c.pj = pj;
    const ds = TR.diff(pj.s, c.lastS);
    c.lastS = pj.s;
    c.prog += ds;
  }

  function checkLaps(c, r) {
    const laps = Math.floor(c.prog / TR.P);
    if (laps > c.lapsDone && c.finish == null) {
      c.lapTimes.push(r.time - c.lapStart);
      c.lapStart = r.time;
      c.lapsDone = laps;
      if (laps >= r.laps) {
        c.finish = Math.round(r.time * 1000);
        if (c.isMe) finishRace(false);
        return;
      }
      if (c.isMe) {
        Sound.lap();
        banner(laps === r.laps - 1 ? 'Oxirgi aylana!' : `${laps + 1}-aylana`);
      }
    }
  }

  function raceTick(dt, now) {
    const r = S.race;
    if (r.phase === 'count') {
      const before = Math.ceil(r.count);
      r.count -= dt;
      if (r.count <= 0) {
        r.phase = 'go';
        showCount('START', true);
        Sound.beep(true);
      } else if (Math.ceil(r.count) !== before) {
        showCount(String(Math.ceil(r.count)));
        Sound.beep(false);
      }
      return;
    }
    r.time += dt;
    for (const c of localCars()) {
      if (r.phase === 'go' || c.finish == null) checkLaps(c, r);
    }
    const pj = me.pj;
    if (pj && r.phase === 'go') {
      const i = pj.i;
      const along = me.vx * TR.txs[i] + me.vz * TR.tzs[i];
      r.wrong = along < -4 ? r.wrong + dt : 0;
      if (r.wrong > 1.2 && !invWas && now - r.wrongShown > 2500) { r.wrongShown = now; banner("Teskari yo'nalish!"); }
    }
    if (r.phase === 'go' && r.online) {
      const first = standings().find((e) => !e.me && !e.bot && e.f != null); // bot marrasi vaqtni cheklamaydi
      if (first && r.otherFinishAt == null) {
        r.otherFinishAt = now;
        banner(`${first.name} marraga birinchi yetdi!`, 3200);
      }
      if (r.otherFinishAt != null && now - r.otherFinishAt > Math.max(TR.P > 4000 ? 60000 : 30000, r.time * 250)) finishRace(true);
    }
    if (r.phase === 'done' && now >= r.resultsAt && S.mode === 'race') {
      setMode('results');
      renderResults();
    }
  }

  function finishRace(dnf) {
    const r = S.race;
    if (r.phase === 'done') return;
    r.phase = 'done';
    if (dnf) me.finish = null;
    r.resultsAt = performance.now() + (dnf ? 1200 : 2800);
    if (dnf) {
      banner('Vaqt tugadi', 2000);
    } else {
      const place = standings().findIndex((e) => e.me) + 1;
      if (place === 1) { Sound.win(); banner("G'alaba! 1-o'rin", 2800); }
      else { Sound.finish(); banner(`Marra! ${place}-o'rin`, 2800); }
      if (!r.online) saveBest(r.map, r.laps, me.finish);
    }
    r.reward = raceReward(dnf);
    addCoins(r.reward);
    if (r.online) publish(performance.now(), true);
  }

  function standings() {
    const r = S.race;
    const arr = [{ me: true, name: S.name, color: S.color, f: me.finish, p: me.prog }];
    if (r) bots.forEach((b) => arr.push({ me: false, bot: true, name: b.name, color: b.color, f: b.finish, p: b.prog }));
    if (r && r.online) {
      for (const p of Net.list.concat(guestBots(true))) {
        if (p.me) continue;
        const st = p.state;
        if (st.r !== r.id) continue;
        arr.push({
          me: false, bot: !!p.bot, name: str(st.n, 14) || "O'yinchi", color: hexColor(st.c),
          f: typeof st.f === 'number' && Number.isFinite(st.f) ? st.f : null, p: num(st.p),
        });
      }
    }
    arr.sort((a, b) => {
      if (a.f != null && b.f != null) return a.f - b.f;
      if (a.f != null) return -1;
      if (b.f != null) return 1;
      return b.p - a.p;
    });
    return arr;
  }

  // Rekord har xarita va aylanalar soni uchun alohida
  const bestKey = (map, laps) => 'neon.best.' + map + (laps === defLaps(map) ? '' : '.' + laps);
  function getBest(map, laps) { const v = Number(store.get(bestKey(map, laps))); return v > 0 ? v : null; }
  function saveBest(map, laps, ms) {
    if (ms == null) return;
    const b = getBest(map, laps);
    if (!b || ms < b) store.set(bestKey(map, laps), String(ms));
  }
  function fmt(sec) {
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return `${m}:${s.toFixed(2).padStart(5, '0')}`;
  }

  // =========================================================
  //  Onlayn
  // =========================================================
  const NetS = {
    code: '', joining: false, lastRaceId: null, myRaceId: null, lastPub: 0, seen: new Map(),
  };
  Net.list = [];

  const netReady = Net.init().then(updateNetStatus, updateNetStatus);
  Net.onLost = (reason) => {
    clearRemotes();
    NetS.myRaceId = null;
    Net.list = [];
    const wasOnline = S.mode === 'lobby' || (S.race && S.race.online);
    if (wasOnline) {
      toRaceMenu();
      setNet(reason === 'host' ? "Xost xonadan chiqdi, xona yopildi." : 'Xona bilan aloqa uzildi.', 'err');
    }
  };

  function sendEvent(ev) {
    if (!S.race || !S.race.online) return;
    S.evSeq += 1;
    S.evs.push(Object.assign({ q: S.evSeq, r: S.race.id }, ev));
    if (S.evs.length > 20) S.evs.shift();
    publish(performance.now(), true);
  }

  function amHost() {
    return Net.connected() && Net.hostId() === Net.myId;
  }

  function publish(now, force) {
    if (!Net.connected()) return;
    const racing = S.mode === 'race' || (S.mode === 'results' && bots.length > 0);
    if (!force && now - NetS.lastPub < (racing ? 66 : 400)) return;
    NetS.lastPub = now;
    const st = S.mode === 'race' ? 'race' : S.mode === 'results' ? 'res' : 'lobby';
    const host = amHost();
    const pr = {
      n: S.name, c: S.color, m: S.car, st, r: NetS.myRaceId,
      mp: host ? S.mapSel : null, lp: host ? lapsSel(S.mapSel) : null,
      bn: host ? roomBots(Net.list.length) : null, bv: host ? Opt.lvl : null,
      b: host && S.race && S.race.online && bots.length ? packBots() : null, bm: host && bots.length ? bots[0].model : null,
      race: host && NetS.lastRaceId ? { id: NetS.lastRaceId, map: NetS.lastMap || 'oval', laps: NetS.lastLaps } : null,
    };
    if (S.race && S.race.online) {
      Object.assign(pr, {
        x: r2(me.x), z: r2(me.z), h: r3(me.h), y: r2(me.y), s: r2(me.vf), p: r1(me.prog),
        f: me.finish, nt: me.nitroOn || me.boost > 0 ? 1 : 0, d: me.drifting ? 1 : 0,
        sh: me.shield > 0 ? 1 : 0, ev: S.evs, iv: S.inv ? 1 : null,
      });
    }
    Net.setState(pr);
  }

  function handleEvent(fromId, e) {
    if (!S.race || !S.race.online || e.r !== S.race.id || S.world !== S.race.map) return;
    const src = remotes.get(typeof e.o === 'string' ? e.o : fromId);
    if (e.k === 'rk') {
      const tgId = typeof e.tg === 'string' ? e.tg : null;
      const target = tgId && tgId === Net.myId ? me : (tgId ? remotes.get(tgId) || bots.find((b) => b.id === tgId) || null : null);
      spawnRocket(num(e.x), num(e.z), num(e.h), src || null, target);
    } else if (e.k === 'mn') {
      const id = str(e.id, 64);
      if (id) spawnMine(id, num(e.x), num(e.z), src || null);
    } else if (e.k === 'mx') {
      removeMine(str(e.id, 64), true);
    } else if (e.k === 'sw') {
      shockAt(num(e.x), num(e.z), src || null, localCars());
    } else if (e.k === 'pk') {
      const b = WD && WD.boxes[e.i | 0];
      if (b && b.active) { b.active = false; b.back = performance.now() + 8000; b.mesh.visible = false; }
    } else if (e.k === 'bx') {
      const t = WD && WD.traps[e.i | 0];
      if (t && t.type === 'barrel' && t.active) {
        t.active = false; t.back = performance.now() + 12000; t.mesh.visible = false;
        explosion(t.mesh.position.x, t.mesh.position.z, 1.3);
      }
    }
  }

  function netTick(now) {
    if (!Net.connected()) { Net.list = []; return; }
    Net.list = Net.peers();
    const hid = Net.hostId();
    const host = Net.list.find((p) => p.id === hid);
    if (host && !host.me) {
      const race = host.state.race;
      if (race && typeof race === 'object' && typeof race.id === 'string') {
        const id = race.id.slice(0, 16);
        if (id !== NetS.lastRaceId) {
          NetS.lastRaceId = id;
          NetS.lastMap = TRACKS[race.map] ? race.map : 'oval';
          NetS.lastLaps = okInt(race.laps, 1, MAX_LAPS, defLaps(NetS.lastMap));
          if (S.mode === 'lobby') startRace(true, id, NetS.lastMap, NetS.lastLaps);
        }
      }
      const mp = host.state.mp;
      if (S.mode === 'lobby' && typeof mp === 'string' && TRACKS[mp] && mp !== S.mapSel) {
        S.mapSel = mp;
        setWorld(mp);
        renderMaps();
      }
      const lp = okInt(host.state.lp, 1, MAX_LAPS, null);
      if (S.mode === 'lobby' && lp !== NetS.hostLaps) { NetS.hostLaps = lp; renderMaps(); }
      NetS.hostBots = okInt(host.state.bn, 0, MAX_BOTS, 0);
      NetS.hostLvl = okInt(host.state.bv, 0, LEVELS.length - 1, 1);
    }
    // Hodisalar (raketa, mina ...)
    for (const p of Net.list) {
      if (p.me) continue;
      const ev = p.state.ev;
      if (!Array.isArray(ev)) continue;
      let last = NetS.seen.get(p.id);
      let max = last == null ? 0 : last;
      if (last == null) {
        ev.forEach((e) => { if (e && typeof e.q === 'number') max = Math.max(max, e.q); });
        NetS.seen.set(p.id, max);
        continue;
      }
      for (const e of ev.slice(0, 20)) {
        if (!e || typeof e !== 'object' || typeof e.q !== 'number' || e.q <= last) continue;
        max = Math.max(max, e.q);
        handleEvent(p.id, e);
      }
      NetS.seen.set(p.id, max);
    }
    publish(now, false);
  }

  function hostStart() {
    if (!amHost()) return;
    const id = Math.random().toString(36).slice(2, 10);
    NetS.lastRaceId = id;
    NetS.lastMap = S.mapSel;
    NetS.lastLaps = lapsSel(S.mapSel);
    startRace(true, id, S.mapSel, NetS.lastLaps);
  }

  Net.onWait = () => { if (NetS.joining) setNet("Xost javob bermayapti. Xonani yaratgan odam o'yin sahifasini ochib tursin…"); };
  async function enterRoom(code, create) {
    if (Net.status !== 'ready') return;
    const tok = NetS.tok = (NetS.tok || 0) + 1; // yangi urinish eskisini bekor qiladi
    NetS.joining = true;
    setNet(create ? 'Xona yaratilmoqda…' : 'Xonaga ulanmoqda…');
    S.mapSel = S.mapSel || 'oval';
    Net.setState({ n: S.name, c: S.color, m: S.car, st: 'lobby' });
    const res = create ? await Net.create(code) : await Net.join(code);
    if (tok !== NetS.tok) return;
    NetS.joining = false;
    if (res.ok && S.mode !== 'racemenu') { Net.leave(); return; } // kutmasdan boshqa bo'limga o'tib ketdi
    if (!res.ok) {
      const msg = {
        full: "Xona to'la: 10 kishi.",
        notfound: "Xona topilmadi. Kodni tekshiring, xonani yaratgan odam o'yin sahifasini ochib tursin va ikkovingiz ham bitta havoladan kiring.",
        taken: 'Bu kod band, boshqa kod bilan yarating.',
        network: "Ulanib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.",
      }[res.err] || "Ulanib bo'lmadi.";
      setNet(msg, 'err');
      return;
    }
    Net.setState({ n: S.name, c: S.color, m: S.car, st: 'lobby' });
    NetS.code = code;
    NetS.hostLaps = null;
    NetS.lastRaceId = null;
    NetS.myRaceId = null;
    NetS.seen = new Map();
    Net.list = Net.peers();
    const hid = Net.hostId();
    const host = Net.list.find((p) => p.id === hid);
    if (host && !host.me && host.state.race && typeof host.state.race.id === 'string') {
      NetS.lastRaceId = host.state.race.id.slice(0, 16);
    }
    enterLobby();
  }

  async function leaveRoom() {
    await Net.leave();
    Net.list = [];
    NetS.myRaceId = null;
    NetS.lastRaceId = null;
    clearRemotes();
  }

  // Boshqa o'yinchilar
  const remotes = new Map();
  function makeRemote(id) {
    let car = buildCar('malibu', '#888888');
    const lc = document.createElement('canvas');
    lc.width = 256;
    lc.height = 64;
    const tex = new THREE.CanvasTexture(lc);
    tex.encoding = THREE.sRGBEncoding;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    label.scale.set(3.2, 0.8, 1);
    label.position.y = 2.4;
    car.group.add(label);
    scene.add(car.group);
    return {
      id, remote: true, mesh: car, x: 0, z: 0, h: 0, y: 0, gy: 0, vx: 0, vz: 0, vf: 0, s: 0, prog: 0,
      snap: null, snapState: null, live: false, ti: -1, name: null, color: null, smokeT: 0, model: 'malibu',
      setLook(color, name, model) {
        if (CARS[model] && model !== this.model) {
          this.model = model;
          scene.remove(car.group);
          car.group.remove(label);
          car.dispose();
          car = buildCar(model, color);
          car.group.add(label);
          scene.add(car.group);
          this.mesh = car;
          this.color = null;
        }
        if (color !== this.color) { this.color = color; car.setColor(color); }
        if (name !== this.name) {
          this.name = name;
          const g = lc.getContext('2d');
          g.clearRect(0, 0, 256, 64);
          g.fillStyle = 'rgba(12,9,32,0.75)';
          g.fillRect(8, 8, 240, 48);
          g.fillStyle = color;
          g.fillRect(8, 8, 8, 48);
          g.fillStyle = '#ffffff';
          g.font = 'bold 28px Arial';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(name, 132, 33, 220);
          tex.needsUpdate = true;
        }
      },
      dispose() {
        this.gone = true;
        scene.remove(car.group);
        car.dispose();
        tex.dispose();
        label.material.dispose();
      },
    };
  }
  function clearRemotes() {
    remotes.forEach((rc) => rc.dispose());
    remotes.clear();
  }

  function syncRemotes(dt, now) {
    const seen = new Set();
    if (Net.connected() && TR) {
      const lobbyList = Net.list.filter((p) => p.state.st === 'lobby');
      for (const p of Net.list.concat(guestBots())) {
        if (p.me) continue;
        const st = p.state;
        let how = null;
        if (S.mode === 'lobby' && st.st === 'lobby') how = 'grid';
        else if ((S.mode === 'race' || S.mode === 'results') && NetS.myRaceId && st.r === NetS.myRaceId && st.st !== 'lobby') how = 'live';
        if (!how) continue;
        seen.add(p.id);
        let rc = remotes.get(p.id);
        if (!rc) { rc = makeRemote(p.id); remotes.set(p.id, rc); }
        rc.setLook(hexColor(st.c), str(st.n, 14) || "O'yinchi", str(st.m, 10));
        if (how === 'grid') {
          const g = gridSlot(clamp(lobbyList.indexOf(p), 0, 9));
          rc.x = g.x; rc.z = g.z; rc.h = g.h; rc.s = 0; rc.y = 0; rc.live = false; rc.snapState = null;
        } else {
          if (st !== rc.snapState) {
            rc.snapState = st;
            rc.snap = { x: num(st.x), z: num(st.z), h: num(st.h), s: clamp(num(st.s), -20, 100), t: now };
            if (!rc.live) { rc.x = rc.snap.x; rc.z = rc.snap.z; rc.h = rc.snap.h; }
            rc.live = true;
          }
          const sn = rc.snap;
          const age = Math.min((now - sn.t) / 1000, 0.3);
          const tx = sn.x - Math.sin(sn.h) * sn.s * age;
          const tz = sn.z - Math.cos(sn.h) * sn.s * age;
          const k = Math.min(1, 12 * dt);
          rc.x += (tx - rc.x) * k;
          rc.z += (tz - rc.z) * k;
          rc.h += wrapA(sn.h - rc.h) * k;
          rc.s = sn.s;
          rc.vf = sn.s;
          rc.vx = -Math.sin(rc.h) * rc.s;
          rc.vz = -Math.cos(rc.h) * rc.s;
          rc.y += (clamp(num(st.y), 0, 200) - rc.y) * k;
          rc.prog = num(st.p);
          if (st.d === 1 && Math.abs(rc.s) > 10) {
            rc.smokeT += dt;
            if (rc.smokeT > 0.06) { rc.smokeT = 0; rearWheels(rc).forEach(([x, z]) => puff(x, rc.gy + 0.35, z, SMOKE)); }
          }
        }
        rc.gy = 0;
        let gp = 0;
        if (TR.hasY) {
          const pj = TR.project(rc.x, rc.z, rc.ti);
          rc.ti = pj.i;
          const g = TR.center(pj.s);
          if (Math.abs(pj.d) < TR.half + 1) { rc.gy = g.y; if (rc.y < 0.5) gp = g.g * (-Math.sin(rc.h) * g.tx - Math.cos(rc.h) * g.tz); }
          else rc.gy = WD ? Math.max(0.4, WD.hAt(rc.x, rc.z)) : g.y;
        }
        rc.mesh.group.position.set(rc.x, rc.gy, rc.z);
        rc.mesh.group.rotation.set(Math.atan(gp), rc.h, 0);
        rc.mesh.pose(dt, { vf: rc.s, steer: 0, roll: 0, pitch: 0, y: rc.y, brake: false,
          nitro: how === 'live' && st.nt === 1, shield: how === 'live' && st.sh === 1 });
      }
    }
    for (const [k, rc] of remotes) {
      if (!seen.has(k)) { rc.dispose(); remotes.delete(k); }
    }
  }

  // =========================================================
  //  Yo'ldagi transport (erkin haydash)
  // =========================================================
  const TRAFFIC_COLORS = ['#e9ecef', '#15171c', '#8d939c', '#1d4fa8', '#2e9e5b', '#a3121e', '#f2a900', '#6b4f3a', '#3b5b7a'];
  const HW_LANES = [-5.4, -1.8, 1.8, 5.4];
  let traffic = [];

  function clearTraffic() {
    traffic.forEach((t) => { scene.remove(t.mesh.group); t.mesh.dispose(); });
    traffic = [];
  }

  function makeTrafficCar(i) {
    const pool = ['malibu', 'malibu', 'shamol', 'shamol', 'tulpor', 'tulpor', 'm5'];
    const model = pool[(Math.random() * pool.length) | 0];
    const color = TRAFFIC_COLORS[(i * 5 + ((Math.random() * 3) | 0)) % TRAFFIC_COLORS.length];
    const mesh = buildCar(model, color);
    scene.add(mesh.group);
    const v = 17 + Math.random() * 12;
    return {
      traffic: true, remote: true, mesh, x: 0, z: 0, h: 0, y: 0, gy: 0, vx: 0, vz: 0, vf: v,
      v, vBase: v, s: 0, d: 0, dir: 1, stop: 0, pitch: 0, braking: false,
    };
  }

  // Shosseda: x>0 bo'lak o'yinchi bilan bir yo'nalishda (-z), x<0 qarama-qarshi
  function hwPlace(t, initial) {
    for (let tries = 0; tries < 20; tries++) {
      const lane = HW_LANES[(Math.random() * 4) | 0];
      const z = me.z - (initial ? 70 + Math.random() * 750 : 480 + Math.random() * 320);
      if (traffic.some((o) => o !== t && Math.abs(o.x - lane) < 1 && Math.abs(o.z - z) < 45)) continue;
      t.x = lane; t.z = z;
      t.dir = lane > 0 ? 1 : -1;
      t.h = t.dir > 0 ? 0 : Math.PI;
      t.vBase = t.v = (t.dir > 0 ? 17 : 22) + Math.random() * 11;
      t.stop = 0;
      return;
    }
    t.z = me.z - 2000;
  }

  function spawnTraffic() {
    clearTraffic();
    if (S.world === 'hw') {
      for (let i = 0; i < 14; i++) { const t = makeTrafficCar(i); traffic.push(t); hwPlace(t, true); }
    } else if (isLand(S.world)) {
      const n = S.world === 'desert' ? 26 : 16;
      for (let i = 0; i < n; i++) {
        const t = makeTrafficCar(i);
        t.dir = i % 2 ? -1 : 1;
        t.d = t.dir * (S.world === 'desert' ? (i % 4 < 2 ? 2.5 : 7) : 3.1);
        t.s = TR.wrapS(140 + (i / n) * (TR.P - 260) + Math.random() * 40);
        traffic.push(t);
      }
    }
  }

  function updateTraffic(dt) {
    if (!traffic.length) return;
    const mount = isLand(S.world);
    const mePj = mount ? me.pj : null;
    for (const t of traffic) {
      // Oldindagi mashinaga yaqinlashsa sekinlashadi
      let gap = Infinity, gapV = 0;
      const check = (o, oLat, oAlong, oV) => {
        if (Math.abs(oLat - (mount ? t.d : t.x)) > 1.9) return;
        const ahead = oAlong;
        if (ahead > 0 && ahead < gap) { gap = ahead; gapV = oV; }
      };
      for (const o of traffic) {
        if (o === t) continue;
        if (mount) check(o, o.d, TR.diff(o.s, t.s) * t.dir, o.dir === t.dir ? o.v : -o.v);
        else check(o, o.x, (t.z - o.z) * t.dir, o.dir === t.dir ? o.v : -o.v);
      }
      if (mount && mePj) {
        const along = me.vx * TR.txs[mePj.i] + me.vz * TR.tzs[mePj.i];
        check(me, mePj.d, TR.diff(mePj.s, t.s) * t.dir, along * t.dir);
      } else if (!mount) {
        check(me, me.x, (t.z - me.z) * t.dir, -me.vz * t.dir);
      }
      let want = t.vBase;
      if (gap < 40) want = Math.min(want, Math.max(0, gapV) + (gap - 11) * 0.6);
      if (t.stop > 0) { t.stop -= dt; want = 0; }
      want = Math.max(0, want);
      t.braking = want < t.v - 0.5;
      t.v += clamp(want - t.v, -14 * dt, 4 * dt);

      if (mount) {
        t.s = TR.wrapS(t.s + t.dir * t.v * dt);
        const c = TR.center(t.s);
        t.x = c.x - c.tz * t.d;
        t.z = c.z + c.tx * t.d;
        t.gy = c.y;
        t.h = Math.atan2(-c.tx * t.dir, -c.tz * t.dir);
        t.pitch = Math.atan(c.g * t.dir);
        t.vx = c.tx * t.dir * t.v;
        t.vz = c.tz * t.dir * t.v;
      } else {
        t.z -= t.dir * t.v * dt;
        t.vx = 0;
        t.vz = -t.dir * t.v;
        if (t.z > me.z + 160 || t.z < me.z - 1100) hwPlace(t, false);
      }
      t.vf = t.v;
      const far = Math.abs(t.x - me.x) + Math.abs(t.z - me.z) > 520;
      t.mesh.group.visible = !far;
      if (far) continue;
      t.mesh.group.position.set(t.x, t.gy, t.z);
      t.mesh.group.rotation.set(t.pitch, t.h, 0);
      t.mesh.pose(dt, { vf: t.v, steer: 0, roll: 0, pitch: 0, y: 0, brake: t.braking, nitro: false, shield: false });
    }
  }

  function trafficCrash(t, v) {
    t.stop = 2.5;
    const now = performance.now();
    if (S.mode !== 'free' || now - S.lastCrash < 1500 || S.god) return;
    S.lastCrash = now;
    const had = S.clean > 150;
    S.clean = 0;
    S.cleanPaid = 0;
    if (v > 12) { me.spin = Math.max(me.spin, 0.45); me.spinDir = Math.random() < 0.5 ? -1 : 1; }
    S.flash = Math.max(S.flash, 0.45);
    banner(had ? "Avariya! Toza yo'l seriyasi uzildi" : 'Avariya!', 1800);
  }

  // =========================================================
  //  NeoCoin, garaj, promokod
  // =========================================================
  const FREE_CARS = CAR_ORDER.filter((k) => CARS[k].price === 0);
  const Eco = { coins: 0, owned: FREE_CARS.slice(), used: [], adm: false };
  function loadEco() {
    Eco.coins = Math.max(0, parseInt(store.get('neon.coins'), 10) || 0);
    try {
      const o = JSON.parse(store.get('neon.owned') || '[]');
      if (Array.isArray(o)) Eco.owned = FREE_CARS.concat(o.filter((k) => CARS[k] && !FREE_CARS.includes(k)));
    } catch (e) { /* bo'sh */ }
    Eco.adm = store.get('neon.ux') === ADM_MARK;
    document.body.classList.toggle('adm', Eco.adm);
    try {
      const u = JSON.parse(store.get('neon.promo') || '[]');
      if (Array.isArray(u)) Eco.used = u.filter((k) => typeof k === 'string').slice(0, 50);
    } catch (e) { /* bo'sh */ }
  }
  function saveEco() {
    store.set('neon.coins', String(Eco.coins));
    store.set('neon.owned', JSON.stringify(Eco.owned));
    store.set('neon.promo', JSON.stringify(Eco.used));
  }
  function addCoins(n) {
    Eco.coins += n;
    saveEco();
    renderCoins();
  }
  function renderCoins() {
    renderPromoList();
    document.querySelectorAll('.coin-val').forEach((el) => { el.textContent = Eco.coins.toLocaleString('en-US').replace(/,/g, ' '); });
  }

  // Menyuda eslatma bo'lib turadigan promokodlar (admin kodlari bu yerga yozilmaydi)
  const PROMO_SHOWN = ['YANGIYIL', 'CHEMPION', 'OLTIN', 'NAVRUZ', 'NEON2026', 'TOSHKENT', 'SAMARQAND', 'TULPOR', 'BUXORO', 'XIVA',
    'DOSTLAR', 'NITRO2026', 'POYGACHI', 'TEZLIK', 'GARAJ', 'DRIFT', 'MALIBU', 'NEOCOIN'];
  function renderPromoList() {
    $('promo-codes').replaceChildren(...PROMO_SHOWN.map((code) => {
      const h = fnv(code), li = document.createElement('li');
      const b = document.createElement('b'), v = document.createElement('span');
      b.textContent = code;
      v.textContent = Eco.used.includes(h) ? 'olingan' : `+${PROMOS[h]}`;
      li.classList.toggle('used', Eco.used.includes(h));
      li.append(b, v);
      return li;
    }));
  }
  const PROMOS = {
    c469ce53: 500, a9f8b17e: 250, ad291e70: 150, d883ccc: 2500,
    c1d657c9: 500, '25ee227b': 500, c21dc83e: 400, a473702f: 400, '7de3844f': 600, ec8aa1a7: 1000,
    a702f077: 300, '3063950c': 300, '3893944': 250, '44e002c1': 350, '88522e13': 450,
    fb81b469: 750, a13fce1a: 1000, '18b01732': 400, '28c8f682': 300, '38dc6675': 250,
  };
  const ADM_HASH = 'e35dc977';
  const ADM_MARK = '3f9c1a';
  const ADM_OFF_HASH = '8836f5bf';
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
  }
  function redeem(raw) {
    const code = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!code) return { ok: false, msg: 'Promokodni yozing.' };
    const h = fnv(code);
    if (h === ADM_HASH) {
      Eco.adm = true;
      document.body.classList.add('adm');
      store.set('neon.ux', ADM_MARK);
      return { ok: true, msg: 'Promokod qabul qilindi.' };
    }
    if (h === ADM_OFF_HASH) {
      // Admin rejimini o'chirish: panel yopiladi, qalqon va nitro o'chadi
      Eco.adm = false;
      S.god = false;
      S.infNitro = false;
      S.inv = false;
      if (S.fly) { S.fly = false; flyEnd(me); }
      document.body.classList.remove('adm');
      store.set('neon.ux', '');
      if (modEl) modEl.classList.add('hidden');
      renderMod();
      return { ok: true, msg: 'Promokod qabul qilindi.' };
    }
    const v = PROMOS[h];
    if (!v) return { ok: false, msg: "Bunday promokod yo'q." };
    if (Eco.used.includes(h)) return { ok: false, msg: 'Bu promokod allaqachon ishlatilgan.' };
    Eco.used.push(h);
    addCoins(v);
    return { ok: true, msg: `+${v} NeoCoin qo'shildi!` };
  }

  const PLACE_COINS = [300, 200, 140, 90, 60, 40];
  function raceReward(dnf) {
    const r = S.race;
    if (dnf) return 20;
    const list = standings();
    const place = list.findIndex((e) => e.me);
    let v = PLACE_COINS[place] != null ? PLACE_COINS[place] : 30;
    if (r.map !== 'oval') v *= 1.4;
    // Uzoqroq poyga, ko'proq va kuchliroq bot = ko'proq tanga (odatdagi sozlamada o'zgarmaydi)
    v *= clamp(r.laps / defLaps(r.map), 0.35, 4);
    const botN = list.filter((e) => e.bot).length;
    if (list.length - botN < 2) v *= botN ? LEVELS[Opt.lvl].coin * (botN < 5 ? 0.4 + 0.12 * botN : 1 + 0.05 * (botN - 5)) : 0.25;
    return Math.round(v / 5) * 5;
  }

  // =========================================================
  //  Kamera
  // =========================================================
  const tmp = new THREE.Vector3();

  // Tezlik chiziqlari (kameraga biriktirilgan)
  scene.add(camera);
  const SL_N = 70;
  const slPos = new Float32Array(SL_N * 6);
  const slData = [];
  for (let i = 0; i < SL_N; i++) {
    const a = Math.random() * TAU, r = 1.6 + Math.random() * 3.4;
    slData.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.7, z: -6 - Math.random() * 40, len: 1.5 + Math.random() * 3 });
  }
  const slGeo = new THREE.BufferGeometry();
  slGeo.setAttribute('position', new THREE.BufferAttribute(slPos, 3));
  const slMat = new THREE.LineBasicMaterial({
    color: 0xcfe8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const speedLines = new THREE.LineSegments(slGeo, slMat);
  speedLines.frustumCulled = false;
  speedLines.visible = false;
  camera.add(speedLines);
  function updateSpeedLines(dt, sp, turbo) {
    const k = clamp((sp - 32) / 30, 0, 1);
    const op = Math.max(k * 0.35, turbo ? 0.55 : 0);
    speedLines.visible = op > 0.01;
    if (!speedLines.visible) return;
    slMat.opacity = op;
    slMat.color.setHex(turbo ? 0x8fd0ff : 0xcfe8ff);
    const v = sp * 1.6 + 20;
    slData.forEach((d, i) => {
      d.z += v * dt;
      if (d.z > -3) d.z -= 44;
      const L = d.len * (turbo ? 2 : 1);
      slPos.set([d.x, d.y, d.z, d.x, d.y, d.z - L], i * 6);
    });
    slGeo.attributes.position.needsUpdate = true;
  }

  function snapCamera() {
    S.camH = me.h;
    camera.position.set(me.x + Math.sin(me.h) * 6.4, me.gy + 2.3, me.z + Math.cos(me.h) * 6.4);
  }

  function updateCamera(dt) {
    const sp = Math.hypot(me.vx, me.vz);
    const frac = Math.min(1.3, sp / SPEED_REF);
    let fov = 62;
    const m = S.mode;
    if (m === 'menu' || m === 'loading' || m === 'garage' || m === 'device' || m === 'controls') {
      S.orbit += dt * (m === 'garage' ? 0.3 : 0.22);
      const R = m === 'garage' ? 7.4 : 7.2;
      camera.position.set(me.x + Math.sin(S.orbit) * R, me.gy + 2.0 + Math.sin(S.orbit * 0.5) * 0.3, me.z + Math.cos(S.orbit) * R);
      camera.lookAt(me.x, me.gy + 0.75, me.z);
      fov = 50;
    } else if (m === 'freemenu' || (m === 'racemenu' && isLand(S.world))) {
      S.orbit += dt * 0.08;
      const R = isLand(S.world) ? 46 : 26;
      camera.position.set(me.x + Math.sin(S.orbit) * R, me.gy + R * 0.32, me.z + Math.cos(S.orbit) * R);
      camera.lookAt(me.x, me.gy + 1, me.z);
      fov = 55;
    } else if (m === 'racemenu') {
      S.orbit += dt * 0.05;
      const cx = (TR.minX + TR.maxX) / 2, cz = (TR.minZ + TR.maxZ) / 2;
      const R = Math.max(TR.maxX - TR.minX, TR.maxZ - TR.minZ) * 0.75 + 80;
      camera.position.set(cx + Math.sin(S.orbit) * R, R * 0.38, cz + Math.cos(S.orbit) * R);
      camera.lookAt(cx, 0, cz);
      fov = 55;
    } else if (m === 'lobby') {
      S.orbit += dt * 0.12;
      const c = TR.center(-30);
      camera.position.set(c.x + Math.sin(S.orbit) * 32, c.y + 10, c.z + Math.cos(S.orbit) * 32);
      camera.lookAt(c.x, c.y + 0.5, c.z);
      fov = 55;
    } else if (m === 'results') {
      S.orbit += dt * 0.25;
      camera.position.set(me.x + Math.sin(S.orbit) * 9, me.gy + 3, me.z + Math.cos(S.orbit) * 9);
      camera.lookAt(me.x, me.gy + 0.8, me.z);
      fov = 55;
    } else {
      let target = me.h;
      if (sp > 5 && me.vf > 0 && me.spin <= 0) {
        const va = Math.atan2(-me.vx, -me.vz);
        target = me.h + wrapA(va - me.h) * 0.55;
      }
      if (me.spin > 0) target = S.camH;
      S.camH += wrapA(target - S.camH) * Math.min(1, 4 * dt);
      const back = 6.2 + frac * 1.6;
      const up = 2.25 - frac * 0.25 + (me.y < 3 ? me.y * 0.6 : me.y - 1.2);
      // Qiyalikda kamera yo'l bilan birga ko'tariladi/tushadi
      const gHere = TR && TR.hasY && me.pj && !S.fly && me.y < 3 ? TR.center(me.pj.s).g : 0;
      const fwdT = TR && TR.hasY && me.pj ? -Math.sin(S.camH) * TR.txs[me.pj.i] - Math.cos(S.camH) * TR.tzs[me.pj.i] : 0;
      const gb = me.gy - gHere * fwdT * back;
      tmp.set(me.x + Math.sin(S.camH) * back, gb + up, me.z + Math.cos(S.camH) * back);
      if (S.fly && isLand(S.world)) tmp.y = Math.max(tmp.y, groundH(tmp.x, tmp.z) + 1.2);
      camera.position.lerp(tmp, 1 - Math.exp(-10 * dt));
      const turbo = me.nitroOn || me.boost > 0;
      const shake = S.shake * 0.18 + frac * frac * 0.02 + (turbo ? 0.03 : 0);
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      const ga = me.gy + gHere * fwdT * 5;
      camera.lookAt(me.x - Math.sin(S.camH) * 5, ga + 1.0 + (me.y < 3 ? me.y * 0.5 : me.y - 1.5), me.z - Math.cos(S.camH) * 5);
      fov = 62 + Math.min(1, frac) * 16 + (turbo ? 9 : 0);
    }
    S.shake *= 1 - Math.min(1, 6 * dt);
    updateSpeedLines(dt, driving() ? sp : 0, me.nitroOn || me.boost > 0);
    // Garajda mashina ekranning o'ng tomonida ko'rinsin (keng ekranda)
    const W = window.innerWidth, H = window.innerHeight;
    if (m === 'garage' && W > 900) camera.setViewOffset(W, H, -W * 0.33, 0, W, H);
    else if (camera.view && camera.view.enabled) camera.clearViewOffset();
    // Tik ekranda yo'l tor ko'rinmasligi uchun burchak kengaytiriladi
    if (W / H < 0.9) fov = 2 * Math.atan(Math.tan(fov * Math.PI / 360) * clamp(0.95 * H / W, 1, 1.6)) * 180 / Math.PI;
    camera.fov += (Math.min(100, fov) - camera.fov) * Math.min(1, 3 * dt);
    camera.updateProjectionMatrix();
    sky.position.copy(camera.position);
  }

  // =========================================================
  //  Interfeys
  // =========================================================
  const ui = {
    loading: $('loading'), menu: $('menu'), raceMenu: $('race-menu'), lobby: $('lobby'),
    results: $('results'), hud: $('hud'), pause: $('pause'),
    hudFree: $('hud-free'), hudRace: $('hud-race'), minimap: $('minimap'),
    speed: $('speed'), gear: $('gear'), dist: $('dist'), arc: $('arc'),
    lap: $('lap'), pos: $('pos'), time: $('time'), nitro: $('nitro'),
    countdown: $('countdown'), banner: $('banner'), drift: $('drift'), flash: $('flash'),
    item: $('item'), itemName: $('item-name'), shieldBar: $('shield'),
    hint: $('hud-hint'), speedfx: $('speedfx'), sound: $('btn-sound'),
    name: $('name'), roomCode: $('room-code'), netStatus: $('net-status'), best: $('best'),
    btnCreate: $('btn-create'), btnJoin: $('btn-join'), maps: $('maps'), lobbyMaps: $('lobby-maps'),
    lobbyCode: $('lobby-code'), lobbyCount: $('lobby-count'), lobbyList: $('lobby-list'),
    lobbyNote: $('lobby-note'), btnStart: $('btn-start'), btnCopy: $('btn-copy'),
    pauseNote: $('pause-note'), btnRestart: $('btn-restart'),
    winner: $('winner'), resList: $('results-list'), resNote: $('results-note'),
    btnAgain: $('btn-again'), btnResExit: $('btn-res-exit'), resCoins: $('results-coins'),
    freeMenu: $('free-menu'), freeMaps: $('free-maps'), garage: $('garage'), clean: $('clean'),
    carName: $('car-name'), carSub: $('car-sub'), gName: $('g-name'), gSub: $('g-sub'),
    btnBuy: $('btn-buy'), cars: $('cars'), gfx: $('btn-gfx'),
    device: $('device'), controls: $('controls'), touch: $('touch'), wheel: $('t-wheel'), wheelIn: $('t-wheel-in'),
    ctlMode: $('ctl-mode'), ctlSide: $('ctl-side'), ctlPreview: $('ctl-preview'), deviceLabel: $('device-label'),
  };
  const ARC_LEN = 377;
  const show = (el, on) => el.classList.toggle('hidden', !on);
  const btnLabel = (btn, text) => { btn.querySelector('span').textContent = text; };

  function setMode(mode) {
    S.mode = mode;
    Object.values(WORLDS).forEach((w) => { if (w.raceObjs) w.raceObjs.visible = mode === 'racemenu' || mode === 'lobby' || mode === 'race' || mode === 'results'; });
    S.paused = false;
    S.fly = false;
    ui.touch.classList.remove('fly');
    renderMod();
    show($('promo-note'), mode === 'menu' || mode === 'racemenu' || mode === 'garage');
    show(ui.loading, mode === 'loading');
    show(ui.menu, mode === 'menu');
    show(ui.raceMenu, mode === 'racemenu');
    show(ui.lobby, mode === 'lobby');
    show(ui.results, mode === 'results');
    show(ui.freeMenu, mode === 'freemenu');
    show(ui.garage, mode === 'garage');
    show(ui.device, mode === 'device');
    show(ui.controls, mode === 'controls');
    const drive = mode === 'free' || mode === 'race';
    show(ui.touch, drive && S.device === 'phone');
    ui.touch.classList.toggle('race', mode === 'race');
    releaseTouch();
    show(ui.hud, drive);
    show(ui.hudFree, mode === 'free');
    show(ui.hudRace, mode === 'race');
    show(ui.minimap, mode === 'race');
    show(ui.item, mode === 'race');
    show(ui.pause, false);
    document.body.classList.toggle('driving', drive);
    for (const k in keys) keys[k] = false;
    if (drive) canvas.focus();
  }

  let hintTimer = null;
  function showHint() {
    ui.hint.style.opacity = '1';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { ui.hint.style.opacity = '0'; }, 8000);
  }
  function showCount(text, go) {
    const el = ui.countdown;
    el.textContent = text;
    el.className = '';
    void el.offsetWidth;
    el.className = go ? 'pop go' : 'pop';
  }
  let bannerTimer = null;
  function banner(text, ms = 2200) {
    ui.banner.textContent = text;
    ui.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => ui.banner.classList.remove('show'), ms);
  }
  function setNet(text, kind) {
    ui.netStatus.textContent = text;
    ui.netStatus.className = 'net-status' + (kind ? ' ' + kind : '');
  }
  function updateNetStatus() {
    const ready = Net.status === 'ready';
    show($('site-link'), Net.status !== 'wait' && Net.kind !== 'peer'); // claude.ai sahifasidan asosiy saytga
    ui.btnCreate.disabled = !ready;
    ui.btnJoin.disabled = !ready;
    if (Net.status === 'wait') setNet('Onlayn tizimga ulanmoqda…');
    else if (!ready) setNet("Do'stlar bilan o'ynash uchun asosiy saytni oching: u yerda akkaunt kerak emas. Bu sahifada faqat yakka poyga ishlaydi.", 'err');
    else setNet('Onlayn tayyor: xona yarating yoki kod bilan kiring.', 'ok');
  }

  function renderMaps() {
    [ui.maps, ui.lobbyMaps].forEach((box) => {
      box.querySelectorAll('.map-card').forEach((b) => {
        b.classList.toggle('active', b.dataset.map === S.mapSel);
        const tr = TRACKS[b.dataset.map];
        const len = b.querySelector('.len');
        if (tr && len) len.textContent = `${(tr.P / 1000).toFixed(1)} km`;
      });
    });
    const mapSub = $('map-sub');
    const laps = lapsSel(S.mapSel);
    if (mapSub) mapSub.textContent = `Jami ${((laps * TRACKS[S.mapSel].P) / 1000).toFixed(1)} km · bonuslar va tuzoqlar · birinchi bo'lib marraga yetgan yutadi`;
    const b = getBest(S.mapSel, laps);
    ui.best.textContent = b ? `rekord ${fmt(b / 1000)}` : "rekord yo'q";
    renderOpts();
  }
  // ---------- Aylana / bot / qiyinlik tugmalari ----------
  function setStep(el, val, min, max, text) {
    el.querySelector('b').textContent = text || String(val);
    el.querySelector('[data-d="-1"]').disabled = val <= min;
    el.querySelector('[data-d="1"]').disabled = val >= max;
  }
  function renderOpts() {
    const laps = lapsSel(S.mapSel);
    setStep($('opt-laps'), laps, 1, MAX_LAPS);
    setStep($('opt-bots'), Opt.bots, 0, MAX_BOTS);
    const guest = S.mode === 'lobby' && !amHost();
    const shown = guest ? NetS.hostLaps || defLaps(S.mapSel) : laps;
    setStep($('lobby-laps'), shown, guest ? shown : 1, guest ? shown : MAX_LAPS);
    const maxB = Math.min(MAX_BOTS, Net.MAX - Math.max(1, Net.list.length)); // jami 10 ta mashina
    const nb = guest ? NetS.hostBots || 0 : Math.min(Opt.nb, maxB);
    setStep($('lobby-bots'), nb, guest ? nb : 0, guest ? nb : maxB);
    const seg = (id, lvl, off) => {
      $(id).classList.toggle('off', off);
      $(id).querySelectorAll('button').forEach((b, i) => {
        b.classList.toggle('active', i === lvl);
        b.setAttribute('aria-pressed', String(i === lvl));
        b.disabled = off;
      });
    };
    seg('opt-lvl', Opt.lvl, !Opt.bots);
    seg('lobby-lvl', guest ? NetS.hostLvl : Opt.lvl, guest || !nb);
    btnLabel($('btn-solo'), Opt.bots ? `Yakka poyga · ${Opt.bots} bot` : 'Yakka poyga · botsiz');
  }
  function setOpt(kind, v) {
    if (kind === 'laps') Opt.laps[S.mapSel] = clamp(v, 1, MAX_LAPS);
    else if (kind === 'bots') Opt.bots = clamp(v, 0, MAX_BOTS);
    else if (kind === 'nb') Opt.nb = clamp(v, 0, MAX_BOTS);
    else if (kind === 'lvl') Opt.lvl = clamp(v, 0, LEVELS.length - 1);
    store.set('neon.opt', JSON.stringify(Opt));
    renderMaps();
    if (S.mode === 'lobby') publish(performance.now(), true);
  }
  function selectMap(m) {
    if (!TRACKS[m]) return;
    S.mapSel = m;
    store.set('neon.map', m);
    renderMaps();
    if (S.mode === 'racemenu' || S.mode === 'lobby') {
      setWorld(m);
      const g = gridSlot(0);
      placeCar(me, g.x, g.z, g.h);
    }
    if (S.mode === 'lobby') publish(performance.now(), true);
  }

  // ---------- Ekranlar ----------
  function toMenu() {
    setWorld('hw');
    S.race = null;
    clearBots();
    clearWeapons();
    placeCar(me, 1.8, 0, 0);
    setMode('menu');
  }
  function toRaceMenu() {
    setWorld(S.mapSel);
    S.race = null;
    clearBots();
    clearWeapons();
    const g = gridSlot(0);
    placeCar(me, g.x, g.z, g.h);
    setMode('racemenu');
    if (!NetS.joining) updateNetStatus();
    renderMaps();
  }
  function placeFreeStart() {
    if (isLand(S.world)) {
      const c = TR.center(0), d = S.world === 'desert' ? 2.5 : 3.1;
      placeCar(me, c.x - c.tz * d, c.z + c.tx * d, TR.heading(0));
    } else {
      placeCar(me, 1.8, 0, 0);
    }
  }
  function renderFreeMaps() {
    ui.freeMaps.querySelectorAll('.map-card').forEach((b) => b.classList.toggle('active', b.dataset.free === S.freeMap));
  }
  function toFreeMenu() {
    S.race = null;
    clearBots();
    clearWeapons();
    setWorld(S.freeMap);
    placeFreeStart();
    syncWorld(0);
    setMode('freemenu');
    renderFreeMaps();
  }
  function selectFree(m) {
    if (!isLand(m) && m !== 'hw') return;
    S.freeMap = m;
    store.set('neon.free', m);
    setWorld(m);
    placeFreeStart();
    renderFreeMaps();
  }
  function startFree() {
    setWorld(S.freeMap);
    S.race = null;
    clearBots();
    clearWeapons();
    placeFreeStart();
    spawnTraffic();
    S.dist = 0;
    S.clean = 0;
    S.cleanPaid = 0;
    setMode('free');
    snapCamera();
    showHint();
  }

  // ---------- Garaj ----------
  let garageSel = 'malibu';
  function toGarage() {
    setWorld('hw');
    S.race = null;
    clearBots();
    clearWeapons();
    placeCar(me, 1.8, 0, 0);
    garageSel = S.car;
    clearPromoStatus();
    setMode('garage');
    renderGarage();
  }
  function leaveGarage() {
    setCarModel(me, S.car);
    renderCarCard();
    toMenu();
  }
  function setBars(prefix, spec) {
    spec.bars.forEach((v, i) => { const el = $(`${prefix}${i}`); if (el) el.style.width = `${v}%`; });
  }
  function renderCarCard() {
    const sp = CARS[S.car];
    ui.carName.textContent = sp.name;
    ui.carSub.textContent = sp.sub;
    setBars('m-bar', sp);
  }
  function renderGarage() {
    const sp = CARS[garageSel];
    setCarModel(me, garageSel);
    ui.gName.textContent = sp.name;
    ui.gSub.textContent = `${sp.sub} · ${Math.round(sp.maxSpeed * 3.6)} km/soat`;
    setBars('g-bar', sp);
    if (!ui.cars.children.length) {
      CAR_ORDER.forEach((k) => {
        const b = document.createElement('button');
        b.className = 'map-card car-opt';
        b.dataset.car = k;
        const nm = document.createElement('b');
        nm.textContent = CARS[k].name;
        const pr = document.createElement('small');
        pr.className = 'price';
        b.append(nm, pr);
        ui.cars.append(b);
      });
    }
    ui.cars.querySelectorAll('.car-opt').forEach((b) => {
      const k = b.dataset.car;
      b.classList.toggle('active', k === garageSel);
      b.classList.toggle('legend', k === 'abdu');
      const pr = b.querySelector('.price');
      pr.textContent = k === S.car ? 'Tanlangan' : Eco.owned.includes(k) ? (CARS[k].price ? 'Sizda bor' : 'Tekin') : `${CARS[k].price} NeoCoin`;
    });
    const owned = Eco.owned.includes(garageSel);
    ui.btnBuy.disabled = false;
    if (garageSel === S.car) { btnLabel(ui.btnBuy, 'Tanlangan'); ui.btnBuy.disabled = true; }
    else if (owned) btnLabel(ui.btnBuy, 'Tanlash');
    else if (Eco.coins >= sp.price) btnLabel(ui.btnBuy, `Sotib olish · ${sp.price} NeoCoin`);
    else { btnLabel(ui.btnBuy, `Yana ${sp.price - Eco.coins} NeoCoin kerak`); ui.btnBuy.disabled = true; }
    renderCoins();
  }
  function buyOrSelect() {
    const k = garageSel;
    if (!Eco.owned.includes(k)) {
      const price = CARS[k].price;
      if (Eco.coins < price) return;
      Eco.coins -= price;
      Eco.owned.push(k);
      saveEco();
      Sound.win();
    }
    S.car = k;
    store.set('neon.car', k);
    renderGarage();
    renderCarCard();
  }
  function applyPromo(box) {
    const inp = box.querySelector('.promo-in'), st = box.querySelector('.promo-st');
    const res = redeem(inp.value);
    st.textContent = res.msg;
    st.className = 'net-status promo-st ' + (res.ok ? 'ok' : 'err');
    if (res.ok) { inp.value = ''; Sound.pickup(); }
    if (S.mode === 'garage') renderGarage();
    renderCoins();
  }
  function clearPromoStatus() {
    document.querySelectorAll('.promo-st').forEach((st) => { st.textContent = ''; st.className = 'net-status promo-st'; });
  }

  // ---------- Admin panel (yashirin) ----------
  let modEl = null;
  function modMenu() {
    if (modEl) return modEl;
    modEl = document.createElement('div');
    modEl.className = 'modmenu hidden';
    const head = document.createElement('div');
    head.className = 'mm-head';
    head.textContent = 'MOD MENU';
    const sm = document.createElement('button');
    sm.className = 'mm-close';
    sm.textContent = 'Yopish (M)';
    sm.addEventListener('click', openMod);
    head.append(sm);
    modEl.append(head);
    const item = (key, label, flag) => {
      const b = document.createElement('button');
      b.className = 'mm-item';
      b.dataset.flag = flag;
      const t = document.createElement('span'); t.textContent = label;
      const k = document.createElement('kbd'); k.textContent = key;
      const st = document.createElement('b');
      b.append(t, k, st);
      b.addEventListener('click', () => { toggleCheat(flag); if (driving()) canvas.focus(); });
      modEl.append(b);
    };
    item('L', "Ko'rinmas qalqon", 'god');
    item('K', 'Tugamas nitro', 'infNitro');
    item('J', 'Uchish', 'fly');
    item('H', "Boshqalar W/S teskari", 'inv');
    const help = document.createElement('p');
    help.className = 'mm-help';
    help.textContent = "Uchishda: W/S oldinga-orqaga, A/D burilish, Probel yuqoriga, C pastga, Shift tez. Telefonda YUQORI va PAST tugmalari.";
    modEl.append(help);
    document.body.append(modEl);
    renderMod();
    return modEl;
  }
  function renderMod() {
    if (!modEl) return;
    modEl.querySelectorAll('.mm-item').forEach((b) => {
      const on = !!S[b.dataset.flag];
      b.classList.toggle('on', on);
      b.querySelector('b').textContent = on ? 'YONIQ' : "O'CHIQ";
    });
  }
  function openMod() {
    if (!Eco.adm) return;
    modMenu().classList.toggle('hidden');
    renderMod();
    if (driving()) canvas.focus();
  }
  const CHEATS = { god: "Ko'rinmas qalqon", infNitro: 'Tugamas nitro', fly: 'Uchish', inv: 'Boshqalar W/S teskari' };
  function toggleCheat(flag) {
    if (!Eco.adm) return;
    if (flag === 'fly' && !S.fly && (!driving() || S.paused || (S.race && S.race.phase !== 'go'))) return;
    S[flag] = !S[flag];
    Sound.click();
    renderMod();
    if (flag === 'fly') {
      ui.touch.classList.toggle('fly', S.fly);
      if (!S.fly) flyEnd(me);
      banner(S.fly ? (S.device === 'phone' ? 'Uchish yoniq' : 'Uchish yoniq: Probel yuqoriga, C pastga') : "Uchish o'chiq", 1800);
      return;
    }
    if (flag === 'inv') {
      publish(performance.now(), true);
      banner(S.mode === 'free' ? "Erkin haydashda boshqa o'yinchi yo'q" : S.inv ? 'Boshqalarda W orqaga, S oldinga' : "Boshqalarning tugmalari joyiga qaytdi", 1800);
      return;
    }
    if (!modEl || modEl.classList.contains('hidden')) banner(`${CHEATS[flag]}: ${S[flag] ? 'yoniq' : "o'chiq"}`, 900);
  }
  // ---------- Qurilma: telefon yoki kompyuter ----------
  const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  const TOUCH_DEV = mq('(pointer: coarse)') || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  // Haydashni to'xtatmasdan boshqaruv turini almashtiradi. Tanlov saqlanmaydi:
  // sayt har ochilganda qurilmani o'zi aniqlaydi, adashib bosish keyin xalal bermaydi.
  function setDevice(d) {
    S.device = d === 'phone' ? 'phone' : 'pc';
    const ph = S.device === 'phone';
    document.body.classList.toggle('touch', ph);
    document.body.classList.toggle('mouse-touch', ph && !TOUCH_DEV);
    ui.deviceLabel.textContent = ph ? 'Qurilma: Telefon' : 'Qurilma: Kompyuter';
    btnLabel($('btn-pause-dev'), ph ? "Kompyuter rejimiga o'tish" : "Telefon rejimiga o'tish");
    releaseTouch();
    show(ui.touch, driving() && ph);
    applyGfx(store.get('neon.gfx') || (ph ? 'low' : 'high'), false);
  }
  function goFull() {
    if (!TOUCH_DEV || document.fullscreenElement) return;
    try {
      const el = document.documentElement;
      const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : null;
      if (p && p.then) {
        p.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* bo'sh */ } }).catch(() => {});
      }
    } catch (e) { /* bo'sh */ }
  }
  function chooseDevice(d) {
    setDevice(d);
    if (S.device === 'phone') goFull();
    toMenu();
  }
  // Boshqa qurilma ishlatilsa, rejim o'zi almashadi
  const DRIVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  window.addEventListener('keydown', (e) => {
    if (S.device === 'phone' && DRIVE_KEYS.has(e.code) && !isField(e.target)) {
      setDevice('pc');
      if (driving()) banner('Klaviatura rejimi', 1200);
    }
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (S.device === 'pc' && e.pointerType === 'touch') setDevice('phone');
  }, true);  function toDevice() {
    document.querySelectorAll('.device-card').forEach((b) => b.classList.toggle('active', b.dataset.device === S.device));
    setMode('device');
  }

  // ---------- Telefon boshqaruvi sozlamalari ----------
  function applyCtl() {
    ui.touch.classList.toggle('steer-left', Ctl.side === 'left');
    ui.touch.classList.toggle('steer-right', Ctl.side === 'right');
    ui.touch.classList.toggle('mode-wheel', Ctl.mode === 'wheel');
    ui.touch.classList.toggle('mode-arrows', Ctl.mode === 'arrows');
  }
  function renderCtl() {
    ui.ctlMode.querySelectorAll('.map-card').forEach((b) => b.classList.toggle('active', b.dataset.mode === Ctl.mode));
    ui.ctlSide.querySelectorAll('.map-card').forEach((b) => b.classList.toggle('active', b.dataset.side === Ctl.side));
    $('ctl-side-label').textContent = Ctl.mode === 'wheel' ? 'Rul qaysi tomonda' : 'Strelkalar qaysi tomonda';
    ui.ctlPreview.querySelector('.pv-steer').textContent = Ctl.mode === 'wheel' ? '( RUL )' : '◀  ▶';
    ui.ctlPreview.classList.toggle('flip', Ctl.side === 'right');
    applyCtl();
  }
  function setCtl(patch) {
    Object.assign(Ctl, patch);
    store.set('neon.ctl', JSON.stringify(Ctl));
    renderCtl();
  }
  function toControls() {
    setMode('controls');
    renderCtl();
  }

  // ---------- Sensorli tugmalar ----------
  function tryUseItem() {
    if (S.mode === 'race' && !S.paused && S.race && S.race.phase === 'go' && me.spin <= 0) useItem(me);
  }
  function releaseTouch() {
    T.left = T.right = T.gas = T.brake = T.hand = T.nitro = T.down = false;
    T.held = null;
    ui.touch.querySelectorAll('.t-btn.on').forEach((b) => b.classList.remove('on'));
  }
  ui.touch.querySelectorAll('.t-btn').forEach((b) => {
    const k = b.dataset.t;
    const down = (e) => {
      e.preventDefault();
      Sound.init();
      try { b.setPointerCapture(e.pointerId); } catch (err) { /* bo'sh */ }
      b.classList.add('on');
      if (k === 'item') { tryUseItem(); return; }
      if (k === 'pause') { togglePause(); return; }
      if (k === 'adm') { openMod(); return; }
      T[k] = true;
    };
    const up = () => {
      b.classList.remove('on');
      if (k !== 'item' && k !== 'pause' && k !== 'adm') T[k] = false;
    };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('lostpointercapture', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  // Rul: barmoq bilan aylantiriladi, qo'yib yuborilsa o'z holiga qaytadi
  const fingerAngle = (e, h) => Math.atan2(e.clientX - h.cx, h.cy - e.clientY);
  ui.wheel.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    Sound.init();
    const r = ui.wheel.getBoundingClientRect();
    const h = { id: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    h.last = fingerAngle(e, h);
    T.held = h;
    try { ui.wheel.setPointerCapture(e.pointerId); } catch (err) { /* bo'sh */ }
  });
  ui.wheel.addEventListener('pointermove', (e) => {
    const h = T.held;
    if (!h || h.id !== e.pointerId) return;
    const a = fingerAngle(e, h);
    T.ang = clamp(T.ang + wrapA(a - h.last), -2.2, 2.2);
    h.last = a;
  });
  const wheelUp = (e) => { if (T.held && T.held.id === e.pointerId) T.held = null; };
  ui.wheel.addEventListener('pointerup', wheelUp);
  ui.wheel.addEventListener('pointercancel', wheelUp);
  function touchTick(dt) {
    if (S.device !== 'phone') return;
    if (!T.held) T.ang *= Math.exp(-9 * dt);
    if (Math.abs(T.ang) < 0.002) T.ang = 0;
    ui.wheelIn.style.transform = `rotate(${T.ang}rad)`;
  }

  // ---------- Grafika sifati ----------
  function applyGfx(q, save = true) {
    S.gfx = q === 'low' ? 'low' : 'high';
    if (save) store.set('neon.gfx', S.gfx);
    const low = S.gfx === 'low';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, low ? (S.device === 'phone' ? 1.5 : 1) : 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = !low;
    sunLight.castShadow = !low;
    ui.gfx.textContent = low ? 'Grafika: past' : 'Grafika: yuqori';
  }
  function enterLobby() {
    setWorld(S.mapSel);
    S.race = null;
    clearBots();
    clearWeapons();
    setMode('lobby');
    ui.lobbyCode.textContent = NetS.code;
    show($('btn-link'), Net.kind === 'peer');
    show($('lobby-tip'), Net.kind !== 'peer');
    renderMaps();
    renderLobby();
    publish(performance.now(), true);
  }

  function togglePause() {
    if (!driving()) return;
    S.paused = !S.paused;
    show(ui.pause, S.paused);
    const online = !!(S.race && S.race.online);
    show(ui.btnRestart, !online);
    ui.pauseNote.textContent = online ? "Onlayn poyga to'xtamaydi, boshqalar haydashda davom etadi." : '';
    for (const k in keys) keys[k] = false;
    if (!S.paused) canvas.focus();
  }
  function restart() {
    if (S.mode === 'free') startFree();
    else if (S.mode === 'race' && S.race && !S.race.online) startRace(false, null, S.race.map);
  }
  function exitDrive() {
    if (S.mode === 'free') toMenu();
    else if (S.race && S.race.online) leaveRoom().then(toRaceMenu);
    else toRaceMenu();
  }

  // ---------- Xona ro'yxati ----------
  let lastLobbyRender = 0;
  function tag(text, cls) {
    const t = document.createElement('span');
    t.className = 'tag ' + cls;
    t.textContent = text;
    return t;
  }
  function renderLobby() {
    const list = Net.list;
    const hid = Net.hostId();
    renderOpts();
    const nb = amHost() ? roomBots(list.length) : NetS.hostBots || 0;
    ui.lobbyCount.textContent = `${list.length} / ${Net.MAX}${nb ? ` · ${nb} bot` : ''}`;
    ui.lobbyList.replaceChildren(...list.map((p) => {
      const li = document.createElement('li');
      const dot = document.createElement('i');
      dot.className = 'pdot';
      dot.style.background = hexColor(p.state.c);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = str(p.state.n, 14);
      li.append(dot, name);
      const st = p.state.st;
      if (st === 'race' || st === 'res') li.append(tag(st === 'race' ? 'poygada' : 'natijada', ''));
      if (p.id === hid) li.append(tag('Xost', 'host'));
      if (p.me) li.append(tag('Siz', 'me'));
      return li;
    }));
    const iHost = amHost();
    show(ui.btnStart, iHost);
    ui.lobbyMaps.classList.toggle('locked', !iHost);
    const host = list.find((p) => p.id === hid);
    if (iHost) ui.lobbyNote.textContent = 'Siz xostsiz: xarita, aylana va botlarni tanlang, hamma kirgach poygani boshlang.';
    else if (host && host.state.st === 'race') ui.lobbyNote.textContent = 'Poyga ketmoqda. Keyingisini kuting.';
    else ui.lobbyNote.textContent = 'Xost poygani boshlashini kuting.';
  }

  // ---------- Natijalar ----------
  let lastResRender = 0;
  function renderResults() {
    const r = S.race;
    if (!r) return;
    const list = standings();
    ui.resList.replaceChildren(...list.map((e, i) => {
      const li = document.createElement('li');
      if (e.me) li.className = 'me';
      const place = document.createElement('span');
      place.className = 'place';
      place.textContent = String(i + 1);
      const dot = document.createElement('i');
      dot.className = 'pdot';
      dot.style.background = e.color;
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = e.me ? `${e.name} (siz)` : e.name;
      const time = document.createElement('span');
      time.className = 'rtime';
      time.textContent = e.f != null ? fmt(e.f / 1000) : `${clamp(Math.floor(Math.max(0, e.p) / TR.P) + 1, 1, r.laps)}/${r.laps} aylana`;
      li.append(place, dot, name, time);
      return li;
    }));
    const w = list[0];
    ui.winner.textContent = w && w.f != null ? (w.me ? 'Siz yutdingiz!' : `G'olib: ${w.name}`) : 'Poyga tugadi';
    ui.resCoins.textContent = r.reward ? `+${r.reward} NeoCoin  ·  jami ${Eco.coins}` : '';
    if (r.online) {
      ui.resNote.textContent = "Boshqalar marraga yetgani sari ro'yxat yangilanadi.";
      btnLabel(ui.btnAgain, 'Lobbiga qaytish');
      btnLabel(ui.btnResExit, 'Xonadan chiqish');
    } else {
      const best = getBest(r.map, r.laps);
      ui.resNote.textContent = `${TRACKS[r.map].name}${bots.length ? ' · ' + LEVELS[Opt.lvl].name : ''}. Aylanalar: ${me.lapTimes.map((t) => fmt(t)).join(' · ')}` +
        (best ? `. Rekord: ${fmt(best / 1000)}` : '');
      btnLabel(ui.btnAgain, 'Yana poyga');
      btnLabel(ui.btnResExit, 'Poyga menyusi');
    }
  }

  // ---------- Mini xarita ----------
  const mctx = ui.minimap.getContext('2d');
  ui.minimap.width = 320;
  ui.minimap.height = 440;
  const mmCache = {};
  function mmInfo(tr) {
    if (mmCache[tr.id]) return mmCache[tr.id];
    const pad = 34;
    const wx = tr.maxX - tr.minX + 30, wz = tr.maxZ - tr.minZ + 30;
    const sc = Math.min((320 - 2 * pad) / wx, (440 - 2 * pad) / wz);
    const cx = (tr.minX + tr.maxX) / 2, cz = (tr.minZ + tr.maxZ) / 2;
    const pt = (x, z) => [160 + (x - cx) * sc, 220 + (z - cz) * sc];
    const img = makeCanvas(320, 440, (g) => {
      g.lineJoin = 'round';
      g.beginPath();
      for (let s = 0; s <= tr.P; s += 6) {
        const c = tr.center(s);
        const [x, y] = pt(c.x, c.z);
        if (s === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath();
      g.strokeStyle = 'rgba(255,255,255,0.22)';
      g.lineWidth = 16;
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.lineWidth = 2;
      g.stroke();
      const c = tr.center(0);
      const [x, y] = pt(c.x, c.z);
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
    });
    mmCache[tr.id] = { pt, img };
    return mmCache[tr.id];
  }
  function drawMinimap() {
    if (!TR) return;
    const { pt, img } = mmInfo(TR);
    mctx.clearRect(0, 0, 320, 440);
    mctx.drawImage(img, 0, 0);
    const dot = (x, z, col, r) => {
      const [px, py] = pt(x, z);
      mctx.beginPath();
      mctx.arc(px, py, r, 0, TAU);
      mctx.fillStyle = col;
      mctx.fill();
    };
    bots.forEach((b) => dot(b.x, b.z, b.color, 8));
    remotes.forEach((rc) => { if (rc.live) dot(rc.x, rc.z, rc.color || '#888', 8); });
    const [x, y] = pt(me.x, me.z);
    mctx.beginPath();
    mctx.arc(x, y, 11, 0, TAU);
    mctx.fillStyle = '#ffffff';
    mctx.fill();
    mctx.lineWidth = 4;
    mctx.strokeStyle = '#ff3d7f';
    mctx.stroke();
  }

  // ---------- HUD ----------
  function gearFor(vf) {
    if (vf < -0.3) return 'R';
    const kmh = vf * 3.6;
    if (kmh < 1) return 'N';
    const limits = [25, 50, 80, 115, 155];
    for (let i = 0; i < limits.length; i++) if (kmh < limits[i]) return String(i + 1);
    return '6';
  }
  function rpmFor(vf) {
    const kmh = Math.abs(vf) * 3.6;
    if (kmh < 1) return 0.18;
    const lim = [0, 25, 50, 80, 115, 155, 290];
    for (let i = 1; i < lim.length; i++) {
      if (kmh < lim[i]) return 0.3 + ((kmh - lim[i - 1]) / (lim[i] - lim[i - 1])) * 0.7;
    }
    return 1;
  }

  let lastItem = undefined;
  function updateHud(now, dt) {
    S.flash = Math.max(0, S.flash - dt * 2.5);
    ui.flash.style.opacity = String(S.flash * 0.6);
    if (!driving()) { ui.speedfx.style.opacity = '0'; return; }
    const kmh = Math.abs(me.vf) * 3.6;
    const frac = Math.min(1, Math.abs(me.vf) / me.spec.maxSpeed);
    ui.speed.textContent = Math.round(kmh);
    ui.gear.textContent = gearFor(me.vf);
    ui.arc.style.strokeDashoffset = String(ARC_LEN * (1 - frac));
    ui.nitro.style.width = `${Math.round(me.nitro * 100)}%`;
    ui.nitro.classList.toggle('lock', me.nitroLock > 0);
    const turbo = me.nitroOn || me.boost > 0;
    ui.speedfx.classList.toggle('nitro', turbo);
    ui.speedfx.style.opacity = turbo ? '1' : String(Math.max(0, (frac - 0.45) * 1.6));

    if (me.drifting && me.driftT > 0.25) {
      ui.drift.textContent = `DRIFT ${me.driftT.toFixed(1)}s`;
      ui.drift.classList.add('on');
    } else if (me.lastDrift > 0.8 && now - me.driftEndAt < 900) {
      ui.drift.textContent = '+NITRO';
      ui.drift.classList.add('on');
    } else {
      ui.drift.classList.remove('on');
    }

    if (S.mode === 'free') {
      ui.dist.textContent = (S.dist / 1000).toFixed(2);
      ui.clean.textContent = `${Math.floor(S.clean % 1000)} / 1000 m`;
    } else if (S.race) {
      const r = S.race;
      const list = standings();
      ui.lap.textContent = `${clamp(me.lapsDone + 1, 1, r.laps)}/${r.laps}`;
      ui.pos.textContent = `${list.findIndex((e) => e.me) + 1}/${list.length}`;
      ui.time.textContent = fmt(me.finish != null ? me.finish / 1000 : r.time);
      if (me.item !== lastItem) {
        lastItem = me.item;
        ui.itemName.textContent = me.item ? ITEMS[me.item].name : "Bo'sh";
        ui.item.style.setProperty('--ic', me.item ? ITEMS[me.item].color : 'rgba(255,255,255,0.25)');
        ui.item.classList.toggle('has', !!me.item);
      }
      ui.shieldBar.style.width = `${Math.round(clamp(me.shield / 8, 0, 1) * 100)}%`;
      drawMinimap();
    }
  }

  function audioTick() {
    const online = !!(S.race && S.race.online);
    const on = (S.mode === 'free' || S.mode === 'race' || S.mode === 'results') && !(S.paused && !online);
    Sound.drive({
      on,
      rpm: S.mode === 'race' && S.race && S.race.phase === 'count' ? 0.18 + me.throttle * 0.6 : rpmFor(me.vf),
      throttle: me.throttle,
      speed: Math.hypot(me.vx, me.vz) / SPEED_REF,
      skid: me.drifting || me.spin > 0 ? Math.min(1, Math.abs(me.vr) / 8 + 0.3) : 0,
      nitro: me.nitroOn || me.boost > 0,
    });
  }

  // ---------- Tugmalar ----------
  function updateSoundBtn() {
    ui.sound.textContent = Sound.muted ? "Ovoz: o'chiq" : 'Ovoz: yoqiq';
    ui.sound.classList.toggle('off', Sound.muted);
  }
  function toggleSound() { Sound.init(); Sound.toggleMute(); updateSoundBtn(); }
  function cleanName(v) {
    const n = String(v || '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯]/g, '').trim().slice(0, 14);
    return n || S.name || 'Poygachi';
  }
  const cleanCode = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  function randCode() {
    const a = 'abcdefghjkmnpqrstuvwxyz23456789';
    let s = '';
    for (let i = 0; i < 5; i++) s += a[(Math.random() * a.length) | 0];
    return s;
  }

  document.addEventListener('pointerdown', () => Sound.init(), true);
  const onClick = (id, fn) => $(id).addEventListener('click', () => { Sound.init(); Sound.click(); fn(); });

  onClick('btn-race', toRaceMenu);
  onClick('btn-free', toFreeMenu);
  onClick('btn-free-go', startFree);
  onClick('btn-free-back', toMenu);
  onClick('btn-garage', toGarage);
  onClick('btn-controls', toControls);
  onClick('btn-device', toDevice);
  onClick('btn-pause-dev', () => setDevice(S.device === 'phone' ? 'pc' : 'phone'));
  onClick('btn-to-pc', () => setDevice('pc'));
  onClick('btn-ctl-back', toMenu);
  document.querySelectorAll('.device-card').forEach((b) => b.addEventListener('click', () => {
    Sound.init(); Sound.click(); chooseDevice(b.dataset.device);
  }));
  ui.ctlMode.addEventListener('click', (e) => {
    const b = e.target.closest('.map-card');
    if (b) { Sound.init(); Sound.click(); setCtl({ mode: b.dataset.mode === 'wheel' ? 'wheel' : 'arrows' }); }
  });
  ui.ctlSide.addEventListener('click', (e) => {
    const b = e.target.closest('.map-card');
    if (b) { Sound.init(); Sound.click(); setCtl({ side: b.dataset.side === 'right' ? 'right' : 'left' }); }
  });
  onClick('btn-garage-back', leaveGarage);
  onClick('btn-buy', buyOrSelect);
  document.querySelectorAll('.promo-box').forEach((box) => {
    box.querySelector('.promo-btn').addEventListener('click', () => { Sound.init(); Sound.click(); applyPromo(box); });
  });
  ui.gfx.addEventListener('click', () => { Sound.init(); Sound.click(); applyGfx(S.gfx === 'low' ? 'high' : 'low'); });
  ui.freeMaps.addEventListener('click', (e) => {
    const b = e.target.closest('.map-card');
    if (!b) return;
    Sound.init(); Sound.click();
    selectFree(b.dataset.free);
  });
  ui.cars.addEventListener('click', (e) => {
    const b = e.target.closest('.car-opt');
    if (!b || !CARS[b.dataset.car]) return;
    Sound.init(); Sound.click();
    garageSel = b.dataset.car;
    renderGarage();
  });
  onClick('btn-back', toMenu);
  onClick('btn-solo', () => startRace(false, null, S.mapSel));
  onClick('btn-create', () => { const code = randCode(); ui.roomCode.value = code; enterRoom(code, true); });
  onClick('btn-join', () => {
    const code = cleanCode(ui.roomCode.value);
    ui.roomCode.value = code;
    if (code.length < 3) { setNet('Xona kodini yozing (kamida 3 belgi).', 'err'); return; }
    enterRoom(code, false);
  });
  onClick('btn-copy', () => {
    const done = (t) => { btnLabel(ui.btnCopy, t); setTimeout(() => btnLabel(ui.btnCopy, 'Nusxa olish'), 1500); };
    try { navigator.clipboard.writeText(NetS.code).then(() => done('Nusxalandi'), () => done("Bo'lmadi")); }
    catch (e) { done("Bo'lmadi"); }
  });
  onClick('btn-link', () => {
    const url = `${location.origin}${location.pathname}#xona-${NetS.code}`;
    const done = (t) => { btnLabel($('btn-link'), t); setTimeout(() => btnLabel($('btn-link'), "Do'stga havola yuborish"), 2000); };
    if (TOUCH_DEV && navigator.share) {
      navigator.share({ title: 'Neon Trassa', text: `Neon Trassa xonamga kir! Kod: ${NetS.code}`, url }).catch(() => {});
      return;
    }
    try { navigator.clipboard.writeText(url).then(() => done("Nusxalandi, do'stingizga yuboring"), () => done("Bo'lmadi")); }
    catch (e) { done("Bo'lmadi"); }
  });
  onClick('btn-start', hostStart);
  onClick('btn-leave', () => leaveRoom().then(toRaceMenu));
  onClick('btn-resume', togglePause);
  onClick('btn-restart', restart);
  onClick('btn-exit', exitDrive);
  onClick('btn-again', () => {
    if (S.race && S.race.online) { if (Net.connected()) enterLobby(); else toRaceMenu(); }
    else startRace(false, null, S.race ? S.race.map : S.mapSel);
  });
  onClick('btn-res-exit', () => {
    if (S.race && S.race.online) leaveRoom().then(toRaceMenu);
    else toRaceMenu();
  });
  ui.sound.addEventListener('click', toggleSound);
  [ui.maps, ui.lobbyMaps].forEach((box) => box.addEventListener('click', (e) => {
    const b = e.target.closest('.map-card');
    if (!b) return;
    if (box === ui.lobbyMaps && !amHost()) return;
    Sound.init(); Sound.click();
    selectMap(b.dataset.map);
  }));

  [['opt-laps', 'laps'], ['lobby-laps', 'laps'], ['opt-bots', 'bots'], ['lobby-bots', 'nb']].forEach(([id, kind]) => $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || (id.startsWith('lobby') && !amHost())) return;
    Sound.init(); Sound.click();
    setOpt(kind, (kind === 'laps' ? lapsSel(S.mapSel) : kind === 'nb' ? roomBots(Net.list.length) : Opt.bots) + Number(b.dataset.d));
  }));
  ['opt-lvl', 'lobby-lvl'].forEach((id) => $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    Sound.init(); Sound.click();
    setOpt('lvl', Number(b.dataset.lvl));
  }));
  onClick('promo-toggle', () => {
    const open = $('promo-note').classList.toggle('open');
    $('promo-toggle').setAttribute('aria-expanded', String(open));
  });

  ui.name.addEventListener('change', () => {
    S.name = cleanName(ui.name.value);
    ui.name.value = S.name;
    me.name = S.name;
    store.set('neon.name', S.name);
  });
  $('swatches').addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (b) setColor(b.dataset.color);
  });
  function setColor(c) {
    S.color = hexColor(c);
    document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('active', s.dataset.color === S.color));
    me.mesh.setColor(S.color);
    me.color = S.color;
    store.set('neon.color', S.color);
  }

  window.addEventListener('keydown', (e) => {
    if (isField(e.target)) {
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && e.target === ui.roomCode) ui.btnJoin.click();
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && e.target === ui.name) ui.name.blur();
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && e.target.classList.contains('promo-in')) {
        applyPromo(e.target.closest('.promo-box'));
      }
      return;
    }
    Sound.init();
    if (e.code === 'KeyM' && !e.repeat) {
      // Admin bo'lsa M (rus tartibida "ь") mod menyuni ochadi, aks holda ovoz
      if (Eco.adm) openMod();
      else toggleSound();
      return;
    }
    const cheat = { KeyL: 'god', KeyK: 'infNitro', KeyJ: 'fly', KeyH: 'inv' }[e.code];
    if (Eco.adm && cheat) {
      if (!e.repeat) toggleCheat(cheat);
      return;
    }
    const onButton = e.target && e.target.tagName === 'BUTTON';
    if (S.mode === 'menu' && !onButton && (e.code === 'Enter' || e.code === 'NumpadEnter')) { toRaceMenu(); return; }
    if (S.mode === 'freemenu' && !onButton && (e.code === 'Enter' || e.code === 'NumpadEnter')) { startFree(); return; }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (driving()) togglePause();
      else if (S.mode === 'racemenu' || S.mode === 'freemenu' || S.mode === 'controls') toMenu();
      else if (S.mode === 'garage') leaveGarage();
      return;
    }
    if (e.code === 'KeyR' && driving() && !(S.race && S.race.online)) { restart(); return; }
    if (e.code === 'KeyF' && !e.repeat && S.mode === 'race') { tryUseItem(); return; }
    if (driving() && !S.paused) keys[e.code] = true;
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    // Telefonda oyna fokusi tez-tez yo'qoladi, shuning uchun u yerda faqat sahifa yopilganda pauza
    if (S.device === 'pc' && driving() && !S.paused) togglePause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && driving() && !S.paused) togglePause();
  });
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  // =========================================================
  //  Asosiy sikl
  // =========================================================
  function poseCar(c, dt) {
    c.mesh.group.position.set(c.x, c.gy || 0, c.z);
    c.mesh.group.rotation.set(Math.atan(c.gp || 0), c.h, 0);
    c.mesh.pose(dt, {
      vf: c.vf, steer: c.steer, roll: c.roll, pitch: c.pitch, y: c.y, brake: c.braking,
      nitro: c.nitroOn || c.boost > 0, shield: c.shield > 0,
    });
  }

  function syncWorld(dt) {
    poseCar(me, dt);
    bots.forEach((b) => poseCar(b, dt));
    if (S.world === 'hw') {
      hwTrack.position.z = Math.floor(me.z / TRACK_PERIOD) * TRACK_PERIOD;
      hwScenery.position.z = Math.floor(me.z / SCENERY_PERIOD) * SCENERY_PERIOD;
    }
    const gy = me.gy || 0;
    sunLight.position.set(me.x + GFX.SUN.x * 110, gy + GFX.SUN.y * 110, me.z + GFX.SUN.z * 110);
    sunLight.target.position.set(me.x, gy, me.z);
  }

  const clock = new THREE.Clock();
  function loop() {
    requestAnimationFrame(loop);
    frame(Math.min(clock.getDelta(), 0.05));
  }
  function frame(dt) {
    const now = performance.now();
    const online = !!(S.race && S.race.online);
    const frozen = S.paused && !online;

    netTick(now);

    if ((S.mode === 'free' || S.mode === 'race' || S.mode === 'results') && !frozen) {
      const r = S.race;
      const live = !S.paused && (S.mode === 'free' || (S.mode === 'race' && r.phase === 'go' && me.finish == null));
      const inverted = invertedByAdmin();
      let inp = live ? readInput() : NO_INPUT;
      if (inverted) inp = flip(inp);
      if (S.fly && driving() && (S.mode === 'free' || (r.phase === 'go' && me.finish == null))) flyStep(me, dt, inp);
      else stepCar(me, dt, inp);
      if (S.mode === 'race' && r.phase === 'count') me.throttle = !S.paused && readInput().gas ? 1 : 0;
      if (me.finish != null || S.mode === 'results') {
        me.vx *= 1 - Math.min(1, 0.9 * dt);
        me.vz *= 1 - Math.min(1, 0.9 * dt);
      }
      if (me.shield > 0) me.shield -= dt;
      if (r) {
        for (const b of bots) {
          let bi = botInput(b, dt);
          if ((S.inv || inverted) && b.finish == null) { b.bot.stuck = 0; b.bot.rev = 0; bi = flip(bi); }
          stepCar(b, dt, bi);
          if (b.shield > 0) b.shield -= dt;
        }
      }
      if (TR && r) {
        for (const c of localCars()) trackProgress(c, dt);
        syncRemotes(dt, now);
        collideCars(allCars());
        if (r.phase !== 'count') {
          for (const c of localCars()) trackInteract(c, now);
          updateMines(dt, now, localCars());
        }
        updateRockets(dt, allCars());
        raceTick(dt, now);
      } else {
        syncRemotes(dt, now);
      }
      if (S.mode === 'free') {
        updateTraffic(dt);
        collideCars([me].concat(traffic));
        const step = Math.hypot(me.vx, me.vz) * dt;
        S.dist += step;
        if (!S.fly) S.clean += step;
        const km = Math.floor(S.clean / 1000);
        if (km > S.cleanPaid) {
          addCoins(10 * (km - S.cleanPaid));
          S.cleanPaid = km;
          Sound.pickup();
          banner(`+10 NeoCoin · ${km} km toza yo'l`, 1800);
        }
      }
    } else {
      if (S.mode === 'lobby' && TR) {
        const i = clamp(Net.list.filter((p) => p.state.st === 'lobby').findIndex((p) => p.me), 0, 9);
        const g = gridSlot(i);
        if (me.x !== g.x || me.z !== g.z) placeCar(me, g.x, g.z, g.h);
        if (now - lastLobbyRender > 300) { lastLobbyRender = now; renderLobby(); }
      }
      syncRemotes(dt, now);
    }
    if (S.mode === 'results' && now - lastResRender > 500) { lastResRender = now; renderResults(); }

    touchTick(dt);
    updateTrackObjects(dt, now);
    syncWorld(frozen ? 0 : dt);
    updateParts(dt);
    updateRings(dt);
    if (!frozen) updateCamera(dt);
    updateHud(now, dt);
    audioTick();
    if (!NO_RENDER) renderer.render(scene, camera);
  }
  const NO_RENDER = location.hash.includes('norender');

  // =========================================================
  //  Boshlash
  // =========================================================
  S.name = cleanName(store.get('neon.name') || `Poygachi${10 + ((Math.random() * 90) | 0)}`);
  me.name = S.name;
  ui.name.value = S.name;
  S.mapSel = TRACKS[store.get('neon.map')] ? store.get('neon.map') : 'oval';
  try {
    const o = JSON.parse(store.get('neon.opt') || '{}');
    if (o.laps && typeof o.laps === 'object') Object.keys(TRACKS).forEach((k) => { if (okInt(o.laps[k], 1, MAX_LAPS, 0)) Opt.laps[k] = o.laps[k]; });
    Opt.bots = okInt(o.bots, 0, MAX_BOTS, 5);
    Opt.nb = okInt(o.nb, 0, MAX_BOTS, 0);
    Opt.lvl = okInt(o.lvl, 0, LEVELS.length - 1, 1);
  } catch (e) { /* bo'sh */ }
  setColor(store.get('neon.color') || '#a3121e');
  loadEco();
  S.car = Eco.owned.includes(store.get('neon.car')) ? store.get('neon.car') : 'malibu';
  setCarModel(me, S.car);
  S.freeMap = ['hw', 'desert'].includes(store.get('neon.free')) ? store.get('neon.free') : 'mount';
  applyGfx(store.get('neon.gfx') || 'high', false);
  renderCarCard();
  renderCoins();
  try {
    const c = JSON.parse(store.get('neon.ctl') || '{}');
    if (c.mode === 'wheel' || c.mode === 'arrows') Ctl.mode = c.mode;
    if (c.side === 'left' || c.side === 'right') Ctl.side = c.side;
  } catch (e) { /* bo'sh */ }
  applyCtl();
  const phoneLink = /telefon|phone/i.test(location.search + location.hash);
  setDevice(phoneLink || TOUCH_DEV ? 'phone' : 'pc');
  updateSoundBtn();
  renderMaps();
  updateNetStatus();

  if (location.hash.startsWith('#debug')) {
    window.__neon = {
      S, me, Eco, renderer, camera, scene, WORLDS, get bots() { return bots; }, get traffic() { return traffic; }, TRACKS, MOUNT, Opt, setOpt,
      startFree, toGarage, buyOrSelect, redeem, keys, setCarModel, startRace, selectFree, chooseDevice, setDevice, toggleCheat, frame, flip, Net, NetS, invertedByAdmin, syncRemotes, remotes, groundH, PROMOS, setCtl, toControls, T, Ctl,
      sel(k) { garageSel = k; renderGarage(); },
    };
  }

  setWorld('hw');
  placeCar(me, 1.8, 0, 0);
  syncWorld(0);
  updateCamera(0.016);
  renderer.render(scene, camera);
  // Telefonda birinchi teginishda to'liq ekran (brauzer ruxsat bersa)
  if (TOUCH_DEV) {
    document.addEventListener('pointerup', goFull, { once: true });
  }
  toMenu();
  // Taklif havolasi (#xona-kod): to'g'ri xonaga kiradi
  const inv = /^#xona-([a-z0-9]{3,12})$/i.exec(location.hash);
  if (inv) {
    toRaceMenu();
    ui.roomCode.value = cleanCode(inv[1]);
    netReady.then(() => { if (S.mode === 'racemenu') enterRoom(ui.roomCode.value, false); });
  }  loop();
})();