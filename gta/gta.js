// GTA: Toshkent (veb, yengil versiya). Koordinatalar: x = sharq, z = janub (metr), y = yuqori.
'use strict';
(() => {
const TOUCH = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window || /touch/.test(location.search);
if (TOUCH) document.body.classList.add('touch');
const VIEW = TOUCH ? 520 : 900;
const $ = id => document.getElementById(id);
const cv = $('v');
const R = new THREE.WebGLRenderer({ canvas: cv, antialias: !TOUCH, powerPreference: 'high-performance' });
R.setPixelRatio(Math.min(devicePixelRatio || 1, TOUCH ? 1.5 : 2));
R.outputEncoding = THREE.sRGBEncoding;
const scene = new THREE.Scene();
const SKY = new THREE.Color(0xb9cde0);
scene.background = SKY; scene.fog = new THREE.Fog(0xc3d0dc, VIEW * .35, VIEW * .98);
const cam = new THREE.PerspectiveCamera(62, 1, .3, VIEW + 50);
scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x6d6252, .78));
const sun = new THREE.DirectionalLight(0xfff1dc, .85); sun.position.set(-.45, 1, .35); scene.add(sun);
function resize() { const w = innerWidth, h = innerHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ---------- teksturalar
function canvasTex(w, h, draw, rep) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } t.anisotropy = 4; return t; }
function noise(g, w, h, base, amp, n) { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { const v = (Math.random() - .5) * amp; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); } }
const asphalt = canvasTex(256, 256, (g, w, h) => { noise(g, w, h, '#77797c', .2, 9000); for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(30,30,30,.25)'; g.beginPath(); let x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - .5) * 30; y += (Math.random() - .5) * 30; g.lineTo(x, y); } g.stroke(); } }, true);
const paving = canvasTex(128, 128, (g, w, h) => { noise(g, w, h, '#a8a39a', .15, 3000); g.strokeStyle = 'rgba(60,55,50,.35)'; for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 16, 0); g.lineTo(i * 16, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 16); g.lineTo(w, i * 16); g.stroke(); } }, true);
const grassT = canvasTex(256, 256, (g, w, h) => { noise(g, w, h, '#6f8a45', .35, 14000); }, true);
const dirtT = canvasTex(256, 256, (g, w, h) => { noise(g, w, h, '#a59a84', .22, 12000); for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(110,120,70,${Math.random() * .25})`; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 4 + Math.random() * 14, 0, 7); g.fill(); } }, true);
// fasad: 1 plitka = 3 m x 3 m (bir qavat), oyna o'rtada; burchak (0..0.12) toza devor - tom uchun
const facade = canvasTex(128, 128, (g, w, h) => { noise(g, w, h, '#ffffff', .06, 1500); g.fillStyle = '#c9c9c9'; g.fillRect(0, h - 6, w, 6); g.fillStyle = '#e8e8e8'; g.fillRect(34, 30, 60, 62); g.fillStyle = '#3a4653'; g.fillRect(38, 34, 52, 54); const gr = g.createLinearGradient(38, 34, 90, 88); gr.addColorStop(0, 'rgba(255,255,255,.28)'); gr.addColorStop(.5, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(38, 34, 52, 54); g.fillStyle = '#e8e8e8'; g.fillRect(62, 34, 4, 54); g.fillStyle = '#bdbdbd'; g.fillRect(32, 92, 64, 5); }, true);
const roofUV = .04;

// ---------- materiallar
const M = {
  road: new THREE.MeshLambertMaterial({ map: asphalt, side: THREE.DoubleSide }),
  walk: new THREE.MeshLambertMaterial({ map: paving, side: THREE.DoubleSide }),
  grass: new THREE.MeshLambertMaterial({ map: grassT, side: THREE.DoubleSide }),
  water: new THREE.MeshPhongMaterial({ color: 0x3f6f86, shininess: 80, specular: 0x88aacc, side: THREE.DoubleSide }),
  bld: new THREE.MeshLambertMaterial({ map: facade, vertexColors: true }),
  line: new THREE.MeshBasicMaterial({ color: 0xe9e9e2, side: THREE.DoubleSide, fog: true }),
  trunk: new THREE.MeshLambertMaterial({ color: 0x5b4632 }),
  crown: new THREE.MeshLambertMaterial({ color: 0x4f7a32 }),
};
const LAYY = { grass: .03, walk: .07, road: .1, water: .02 }, LAYS = { road: 1 / 7, walk: 1 / 2.4, grass: 1 / 9, water: 1 };
const ground = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshLambertMaterial({ map: dirtT }));
ground.rotation.x = -Math.PI / 2; dirtT.repeat.set(30000 / 14, 30000 / 14); scene.add(ground);

// ---------- yuklash
const bar = $('bar').firstChild, lt = $('lt');
addEventListener('error', e => { lt.textContent = 'Xato: ' + e.message + ' @' + (e.lineno || ''); });
addEventListener('unhandledrejection', e => { lt.textContent = 'Xato: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason); });
async function getCity() {
  const r = await fetch('city.json'); const tot = +r.headers.get('content-length') || 0; const rd = r.body && r.body.getReader ? r.body.getReader() : null;
  if (!rd) return r.json();
  const parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; lt.textContent = `Xarita yuklanmoqda… ${(got / 1048576).toFixed(1)} MB`; bar.style.width = (tot && tot > got ? got / tot * 80 : Math.min(80, got / 250000)) + '%'; }
  const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(all));
}

// ---------- to'qnashuv to'ri (bino devorlari)
const GC = 24; const wallGrid = new Map(); const gk = (i, j) => i * 100003 + j;
function addWall(x0, z0, x1, z1) { const i0 = Math.floor(Math.min(x0, x1) / GC), i1 = Math.floor(Math.max(x0, x1) / GC), j0 = Math.floor(Math.min(z0, z1) / GC), j1 = Math.floor(Math.max(z0, z1) / GC); const s = [x0, z0, x1, z1]; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = gk(i, j); let l = wallGrid.get(k); if (!l) wallGrid.set(k, l = []); l.push(s); } }
const roadGrid = new Map(); const RC = 40;
function addRoadSeg(x0, z0, x1, z1, e) { const i0 = Math.floor(Math.min(x0, x1) / RC), i1 = Math.floor(Math.max(x0, x1) / RC), j0 = Math.floor(Math.min(z0, z1) / RC), j1 = Math.floor(Math.max(z0, z1) / RC); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = gk(i, j); let l = roadGrid.get(k); if (!l) roadGrid.set(k, l = []); l.push([x0, z0, x1, z1, e]); } }
function nearRoad(x, z, maxD, minC) { let best = null, bd = maxD * maxD; const i = Math.floor(x / RC), j = Math.floor(z / RC); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const l = roadGrid.get(gk(a, b)); if (!l) continue; for (const s of l) { if (minC && s[4].c < minC) continue; const dx = s[2] - s[0], dz = s[3] - s[1], q = dx * dx + dz * dz; const t = q < 1e-6 ? 0 : Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / q)); const px = s[0] + dx * t, pz = s[1] + dz * t, d = (x - px) ** 2 + (z - pz) ** 2; if (d < bd) { bd = d; best = { x: px, z: pz, h: Math.atan2(dx, dz), e: s[4] }; } } } return best; }

// ---------- shahar qurish
const chunks = []; let C, names, pois = [], compass = null, korz = [];
function chunkOf(x, z) { return Math.floor(x / C.cs) + ',' + Math.floor(z / C.cs); }
const groups = new Map();
function group(key) { let g = groups.get(key); if (!g) { const [i, j] = key.split(',').map(Number); g = new THREE.Group(); g.userData.c = new THREE.Vector2((i + .5) * C.cs, (j + .5) * C.cs); groups.set(key, g); scene.add(g); chunks.push(g); } return g; }

function buildSurfaces() {
  for (const key in C.S) { const g = group(key); const L = C.S[key];
    for (const k in L) { const [v, ix] = L[k]; const n = v.length / 2, pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), y = LAYY[k], s = LAYS[k];
      for (let i = 0; i < n; i++) { const x = v[i * 2] / 10, z = v[i * 2 + 1] / 10; pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; uv[i * 2] = x * s; uv[i * 2 + 1] = z * s; }
      const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(pos, 3)); ge.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); const nm = new Float32Array(n * 3); for (let i = 0; i < n; i++) nm[i * 3 + 1] = 1; ge.setAttribute('normal', new THREE.BufferAttribute(nm, 3)); ge.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(ix, 1) : new THREE.Uint16BufferAttribute(ix, 1));
      const m = new THREE.Mesh(ge, M[k]); m.matrixAutoUpdate = false; g.add(m); } }
}

function buildBuildings() {
  const per = new Map();
  for (const b of C.B) { const r = b[0], n = r.length / 2; let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += r[i * 2]; cz += r[i * 2 + 1]; } cx /= n * 10; cz /= n * 10; const key = chunkOf(cx, cz); let l = per.get(key); if (!l) per.set(key, l = []); l.push(b); b.cx = cx; b.cz = cz;
    if (b[4] & 2) compass = b; if (b[4] & 1) korz.push(b); }
  const col = new THREE.Color();
  for (const [key, list] of per) {
    const P = [], N = [], U = [], CO = [], I = []; let vb = 0;
    for (const b of list) {
      const r = b[0], n = r.length / 2, h = b[1] / 10, y0 = b[5] / 10; col.setHex(b[3]); const sh = 1;
      // rangni biroz ochroq/yorqin qilish
      let cr = Math.min(1, col.r * 1.25 + .08), cg = Math.min(1, col.g * 1.25 + .08), cb = Math.min(1, col.b * 1.25 + .08);
      if (b[4] & 2) { cr = .93; cg = .93; cb = .95; } if (b[4] & 1) { cr = .95; cg = .93; cb = .9; }
      let A = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; } const sg = A > 0 ? 1 : -1;
      const floors = Math.max(1, Math.round((h - y0) / 3)), vv = (h - y0) / 3; let u = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; const x0 = r[i * 2] / 10, z0 = r[i * 2 + 1] / 10, x1 = r[j * 2] / 10, z1 = r[j * 2 + 1] / 10, dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < .05) continue;
        let nx = dz / L * sg, nz = -dx / L * sg; addWall(x0, z0, x1, z1);
        const u1 = u + Math.max(1, Math.round(L / 3)); const lit = .82 + .18 * Math.abs(nx * -.45 + nz * .35);
        P.push(x0, y0, z0, x1, y0, z1, x1, h, z1, x0, h, z0); for (let k = 0; k < 4; k++) { N.push(nx, 0, nz); CO.push(cr * lit, cg * lit, cb * lit); } if (b[4]) U.push(roofUV, roofUV, roofUV, roofUV, roofUV, roofUV, roofUV, roofUV); else U.push(u, 0, u1, 0, u1, vv, u, vv);
        // yuzaning normali (-dz, dx) yo'nalishida: kerak bo'lsa tartibni almashtiramiz
        if (-dz * nx + dx * nz > 0) I.push(vb, vb + 1, vb + 2, vb, vb + 2, vb + 3); else I.push(vb, vb + 2, vb + 1, vb, vb + 3, vb + 2); vb += 4; u = u1 % 64; }
      // tom
      const pts = []; for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(r[i * 2] / 10, r[i * 2 + 1] / 10));
      let tri; try { tri = THREE.ShapeUtils.triangulateShape(pts, []); } catch (e) { tri = []; }
      const rc = .72; for (let i = 0; i < n; i++) { P.push(pts[i].x, h, pts[i].y); N.push(0, 1, 0); U.push(roofUV, roofUV); CO.push(cr * rc, cg * rc, cb * rc); }
      for (const t of tri) { const a = pts[t[0]], b2 = pts[t[1]], c2 = pts[t[2]]; const cy = (b2.x - a.x) * (c2.y - a.y) - (b2.y - a.y) * (c2.x - a.x); if (cy < 0) I.push(vb + t[0], vb + t[1], vb + t[2]); else I.push(vb + t[0], vb + t[2], vb + t[1]); }
      vb += n;
    }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); ge.setAttribute('color', new THREE.Float32BufferAttribute(CO, 3)); ge.setIndex(vb > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    const m = new THREE.Mesh(ge, M.bld); m.matrixAutoUpdate = false; group(key).add(m);
  }
}

function buildLines() {
  const per = new Map();
  for (const e of C.R) { const p = e[0], n = p.length / 2; e.c = e[1]; e.name = names[e[4]] || ''; e.pts = []; for (let i = 0; i < n; i++) e.pts.push([p[i * 2] / 10, p[i * 2 + 1] / 10]);
    for (let i = 1; i < n; i++) addRoadSeg(e.pts[i - 1][0], e.pts[i - 1][1], e.pts[i][0], e.pts[i][1], e);
    if (e.c < 2 || e[3] || e[6]) continue; // faqat ikki tomonlama katta yo'llarda o'rta chiziq
    let acc = 0;
    for (let i = 1; i < n; i++) { const [x0, z0] = e.pts[i - 1], [x1, z1] = e.pts[i]; const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < .01) continue; const fx = dx / L, fz = dz / L, sx = -fz * .07, sz = fx * .07;
      for (let s = (6 - acc % 6) % 6; s < L; s += 6) { const a = s, b = Math.min(L, s + 3); const ax = x0 + fx * a, az = z0 + fz * a, bx = x0 + fx * b, bz = z0 + fz * b; const key = chunkOf(ax, az); let l = per.get(key); if (!l) per.set(key, l = []); l.push(ax - sx, az - sz, ax + sx, az + sz, bx + sx, bz + sz, bx - sx, bz - sz); }
      acc += L; }
  }
  for (const [key, l] of per) { const n = l.length / 2, pos = new Float32Array(n * 3), I = []; for (let i = 0; i < n; i++) { pos[i * 3] = l[i * 2]; pos[i * 3 + 1] = .13; pos[i * 3 + 2] = l[i * 2 + 1]; } for (let q = 0; q < n; q += 4) I.push(q, q + 1, q + 2, q, q + 2, q + 3); const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(pos, 3)); ge.setIndex(I); const m = new THREE.Mesh(ge, M.line); m.matrixAutoUpdate = false; group(key).add(m); }
}

function buildTrees() {
  const per = new Map(); for (const t of C.T) { const x = t[0] / 10, z = t[1] / 10, key = chunkOf(x, z); let l = per.get(key); if (!l) per.set(key, l = []); l.push([x, z]); }
  const tg = new THREE.CylinderGeometry(.16, .22, 3, 5); tg.translate(0, 1.5, 0); const cg = new THREE.IcosahedronGeometry(2.4, 0); cg.translate(0, 4.6, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  for (const [key, l] of per) { const a = new THREE.InstancedMesh(tg, M.trunk, l.length), b = new THREE.InstancedMesh(cg, M.crown, l.length);
    l.forEach((t, i) => { const h = .75 + ((Math.sin(t[0] * 12.9898 + t[1] * 78.233) * 43758.5453) % 1 + 1) % 1 * .7; q.setFromAxisAngle(Y, t[0] * 3.1 + t[1]); s.set(h, h, h); p.set(t[0], 0, t[1]); m4.compose(p, q, s); a.setMatrixAt(i, m4); b.setMatrixAt(i, m4); col.setHSL(.24 + (h - 1) * .05, .45, .26 + (h - .75) * .1); b.setColorAt(i, col); });
    if (b.instanceColor) b.instanceColor.needsUpdate = true; group(key).add(a, b); }
}

function label(text, bg, fg, w) { const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d'); g.fillStyle = bg; g.beginPath(); g.roundRect ? g.roundRect(4, 4, 504, 120, 22) : g.rect(4, 4, 504, 120); g.fill(); g.fillStyle = fg; g.font = 'bold 74px system-ui,Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 68); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, fog: false, depthTest: true })); sp.scale.set(w, w / 4, 1); return sp; }
function buildSigns() {
  if (compass) { const s = label('COMPASS', '#1b1f2a', '#ffffff', 34); s.position.set(compass.cx, compass[1] / 10 + 8, compass.cz); scene.add(s); pois.push({ x: compass.cx, z: compass.cz, t: 'C' }); }
  for (const b of korz) { const s = label('korzinka', '#e3141b', '#ffffff', 18); s.position.set(b.cx, b[1] / 10 + 5, b.cz); scene.add(s); pois.push({ x: b.cx, z: b.cz, t: 'K' }); }
  for (const m of C.M || []) pois.push({ x: m[0] / 10, z: m[1] / 10, t: 'M' });
}

// ---------- mini xarita
let mapC, MK = .3;
function buildMap() { const [X0, Z0, X1, Z1] = C.win; mapC = document.createElement('canvas'); mapC.width = Math.ceil((X1 - X0 + 400) * MK); mapC.height = Math.ceil((Z1 - Z0 + 400) * MK); const g = mapC.getContext('2d'); const ox = X0 - 200, oz = Z0 - 200; mapC.ox = ox; mapC.oz = oz;
  g.fillStyle = '#26303a'; g.fillRect(0, 0, mapC.width, mapC.height);
  g.fillStyle = '#3e4c58'; for (const b of C.B) { const r = b[0]; g.beginPath(); for (let i = 0; i < r.length; i += 2) { const x = (r[i] / 10 - ox) * MK, y = (r[i + 1] / 10 - oz) * MK; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const pass of [0, 1]) for (const e of C.R) { if (pass === 1 && e.c < 2) continue; g.strokeStyle = pass ? (e.c >= 4 ? '#f2b33d' : '#e0e3e6') : '#9aa3ab'; g.lineWidth = Math.max(1.2, (e[5] / 10) * 2 * MK * (pass ? 1 : 1)); g.beginPath(); e.pts.forEach((p, i) => { const x = (p[0] - ox) * MK, y = (p[1] - oz) * MK; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
}
const mc = $('map'), mg = mc.getContext('2d');
function drawMap() { const W = mc.width, H = mc.height, z = 2.4; mg.save(); mg.fillStyle = '#26303a'; mg.fillRect(0, 0, W, H); mg.translate(W / 2, H * .62); mg.rotate(-Math.PI / 2 - Math.atan2(Math.cos(car.h), Math.sin(car.h))); mg.scale(z, z); mg.drawImage(mapC, -(car.x - mapC.ox) * MK, -(car.z - mapC.oz) * MK);
  for (const p of pois) { const x = (p.x - car.x) * MK, y = (p.z - car.z) * MK; if (Math.abs(x) > 120 || Math.abs(y) > 120) continue; mg.fillStyle = p.t === 'K' ? '#e3141b' : p.t === 'C' ? '#2b6cff' : '#1aa34a'; mg.beginPath(); mg.arc(x, y, 5 / z * 1.6, 0, 7); mg.fill(); mg.fillStyle = '#fff'; mg.font = `bold ${9 / z * 1.6}px system-ui`; mg.textAlign = 'center'; mg.textBaseline = 'middle'; mg.fillText(p.t, x, y + .3); }
  mg.restore(); mg.fillStyle = '#fff'; mg.beginPath(); mg.moveTo(W / 2, H * .62 - 9); mg.lineTo(W / 2 - 7, H * .62 + 7); mg.lineTo(W / 2 + 7, H * .62 + 7); mg.fill(); }

// ---------- mashina
function makeCar(color) { const g = new THREE.Group(); const body = new THREE.MeshLambertMaterial({ color }), dark = new THREE.MeshLambertMaterial({ color: 0x1c2228 }), glass = new THREE.MeshPhongMaterial({ color: 0x24313d, shininess: 90, specular: 0x666666 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(1.8, .62, 4.3), body); b.position.y = .62; g.add(b);
  const c = new THREE.Mesh(new THREE.BoxGeometry(1.56, .55, 2.2), glass); c.position.set(0, 1.2, -.15); g.add(c);
  const rf = new THREE.Mesh(new THREE.BoxGeometry(1.5, .08, 2.0), body); rf.position.set(0, 1.5, -.2); g.add(rf);
  const wg = new THREE.CylinderGeometry(.34, .34, .26, 12); wg.rotateZ(Math.PI / 2); for (const [x, z] of [[-.85, 1.35], [.85, 1.35], [-.85, -1.35], [.85, -1.35]]) { const w = new THREE.Mesh(wg, dark); w.position.set(x, .34, z); g.add(w); }
  const hl = new THREE.MeshBasicMaterial({ color: 0xfff6d8 }), tl = new THREE.MeshBasicMaterial({ color: 0xc0121a }); for (const x of [-.6, .6]) { const a = new THREE.Mesh(new THREE.BoxGeometry(.4, .14, .05), hl); a.position.set(x, .72, 2.16); g.add(a); const t = new THREE.Mesh(new THREE.BoxGeometry(.4, .14, .05), tl); t.position.set(x, .78, -2.16); g.add(t); }
  scene.add(g); return g; }
const car = { x: 0, z: 0, h: 0, v: 0, steer: 0, mesh: null };
const keys = {}; addEventListener('keydown', e => { keys[e.code] = 1; }); addEventListener('keyup', e => { keys[e.code] = 0; });
const tbtn = { tl: 0, tr: 0, tg: 0, tbk: 0 };
for (const id in tbtn) { const el = $(id); const on = e => { e.preventDefault(); tbtn[id] = 1; el.classList.add('on'); }, off = e => { e.preventDefault(); tbtn[id] = 0; el.classList.remove('on'); }; el.addEventListener('touchstart', on, { passive: false }); el.addEventListener('touchend', off, { passive: false }); el.addEventListener('touchcancel', off, { passive: false }); el.addEventListener('mousedown', on); el.addEventListener('mouseup', off); el.addEventListener('mouseleave', off); }

function collide(o, r, onHit) { const i = Math.floor(o.x / GC), j = Math.floor(o.z / GC); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const l = wallGrid.get(gk(a, b)); if (!l) continue; for (const s of l) { const dx = s[2] - s[0], dz = s[3] - s[1], q = dx * dx + dz * dz; const t = q < 1e-6 ? 0 : Math.max(0, Math.min(1, ((o.x - s[0]) * dx + (o.z - s[1]) * dz) / q)); const px = s[0] + dx * t, pz = s[1] + dz * t, ex = o.x - px, ez = o.z - pz, d = Math.hypot(ex, ez); if (d < r && d > 1e-4) { o.x = px + ex / d * r; o.z = pz + ez / d * r; onHit && onHit(ex / d, ez / d); } } } }

function drive(dt) {
  const gas = keys.KeyW || keys.ArrowUp || tbtn.tg, brk = keys.KeyS || keys.ArrowDown || tbtn.tbk, lf = keys.KeyA || keys.ArrowLeft || tbtn.tl, rt = keys.KeyD || keys.ArrowRight || tbtn.tr, hb = keys.Space;
  const target = (lf ? 1 : 0) - (rt ? 1 : 0), maxS = .55 / (1 + Math.abs(car.v) * .045); car.steer += (target * maxS - car.steer) * Math.min(1, dt * 6);
  if (gas) car.v += (car.v < 0 ? 14 : 8.5 * (1 - car.v / 38)) * dt; else if (brk) car.v -= (car.v > 0 ? 16 : 6 * (1 + car.v / 9)) * dt; else car.v -= Math.sign(car.v) * Math.min(Math.abs(car.v), (1.2 + Math.abs(car.v) * .03) * dt);
  if (hb) car.v -= Math.sign(car.v) * Math.min(Math.abs(car.v), 20 * dt);
  car.h += car.v * Math.tan(car.steer) / 2.7 * dt; car.x += Math.sin(car.h) * car.v * dt; car.z += Math.cos(car.h) * car.v * dt;
  collide(car, 1.7, (nx, nz) => { const fv = Math.sin(car.h) * nx + Math.cos(car.h) * nz; if (car.v * fv < 0) car.v *= .35; });
  for (const t of traffic) { const dx = car.x - t.x, dz = car.z - t.z, d = Math.hypot(dx, dz); if (d < 3.4 && d > 1e-3) { car.x = t.x + dx / d * 3.4; car.z = t.z + dz / d * 3.4; car.v *= .4; t.wait = 2; } }
  const [X0, Z0, X1, Z1] = C.win; car.x = Math.max(X0, Math.min(X1, car.x)); car.z = Math.max(Z0, Math.min(Z1, car.z));
  car.mesh.position.set(car.x, 0, car.z); car.mesh.rotation.y = car.h;
}

// ---------- oddiy transport oqimi
const traffic = []; const COLORS = [0xf2f2f2, 0x1e1e1e, 0xb8bcc0, 0x2c4f8a, 0x9c1b1b, 0xe8c547, 0x5a6b4a, 0xffffff];
function placeTraffic(t) { for (let k = 0; k < 40; k++) { const a = Math.random() * 6.283, d = 60 + Math.random() * 300; const r = nearRoad(car.x + Math.sin(a) * d, car.z + Math.cos(a) * d, 40, 2); if (!r || r.e.pts.length < 2) continue; const e = r.e; let best = 0, bd = 1e9; e.pts.forEach((p, i) => { const q = (p[0] - r.x) ** 2 + (p[1] - r.z) ** 2; if (q < bd) { bd = q; best = i; } }); t.e = e; t.i = Math.min(best, e.pts.length - 2); t.f = 0; t.dir = e[3] ? 1 : (Math.random() < .5 ? 1 : -1); if (t.dir < 0) t.i = Math.max(1, t.i + 1); t.sp = 9 + Math.random() * 6; t.wait = 0; return true; } return false; }
function stepTraffic(dt) {
  for (const t of traffic) {
    if (!t.e || Math.hypot(t.x - car.x, t.z - car.z) > 480) { if (!placeTraffic(t)) { t.mesh.visible = false; continue; } t.mesh.visible = true; }
    const P = t.e.pts; if (t.wait > 0) { t.wait -= dt; } else t.f += t.sp * dt;
    let a = P[t.i], b = P[t.i + t.dir], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || .01;
    while (t.f > L) { t.f -= L; t.i += t.dir; if (t.i + t.dir < 0 || t.i + t.dir >= P.length) { t.dir = t.e[3] ? t.dir : -t.dir; if (t.e[3]) { t.e = null; break; } } a = P[t.i]; b = P[t.i + t.dir]; L = Math.hypot(b[0] - a[0], b[1] - a[1]) || .01; }
    if (!t.e) continue;
    const fx = (b[0] - a[0]) / L, fz = (b[1] - a[1]) / L, off = t.e[3] ? 0 : Math.min(3.2, t.e[5] / 10 * .45 + .4), k = t.f / L;
    t.x = a[0] + (b[0] - a[0]) * k - fz * off; t.z = a[1] + (b[1] - a[1]) * k + fx * off; const h = Math.atan2(fx, fz);
    t.mesh.position.set(t.x, 0, t.z); t.mesh.rotation.y = h;
  }
}

// ---------- kamera, ko'rinish, HUD
const camP = new THREE.Vector3(), look = new THREE.Vector3(); let camInit = false, streetT = 0;
function updateCam(dt) { const d = 8.5 + Math.abs(car.v) * .12, hgt = 3.3 + Math.abs(car.v) * .03; const tx = car.x - Math.sin(car.h) * d, tz = car.z - Math.cos(car.h) * d; if (!camInit) { camP.set(tx, hgt, tz); camInit = true; } const k = Math.min(1, dt * 5); camP.x += (tx - camP.x) * k; camP.z += (tz - camP.z) * k; camP.y += (hgt - camP.y) * k; cam.position.copy(camP); look.set(car.x + Math.sin(car.h) * 4, 1.3, car.z + Math.cos(car.h) * 4); cam.lookAt(look); cam.fov = 62 + Math.min(12, Math.abs(car.v) * .3); cam.updateProjectionMatrix(); }
function cull() { const v2 = new THREE.Vector2(car.x, car.z), R2 = (VIEW + C.cs) ** 2; const fx = Math.sin(car.h), fz = Math.cos(car.h); for (const g of chunks) { const dx = g.userData.c.x - car.x, dz = g.userData.c.y - car.z, d2 = dx * dx + dz * dz; g.visible = d2 < R2 && (d2 < (C.cs * 1.6) ** 2 || dx * fx + dz * fz > -C.cs * 1.2); } }
const spdEl = $('spd').firstChild, stEl = $('street');
function hud(dt) { spdEl.textContent = Math.round(Math.abs(car.v) * 3.6); streetT -= dt; if (streetT < 0) { streetT = .4; const r = nearRoad(car.x, car.z, 30); const n = r && r.e.name; stEl.style.display = n ? '' : 'none'; if (n) stEl.textContent = n; } drawMap(); }

function teleport(b) { if (!b) return; const r = nearRoad(b.cx, b.cz, 300, 1) || nearRoad(b.cx, b.cz, 600); if (!r) return; car.x = r.x; car.z = r.z; car.h = r.h; car.v = 0; camInit = false; for (const t of traffic) t.e = null; }
$('gC').onclick = () => teleport(compass); $('gK').onclick = () => { teleport(korz[(teleport.k = ((teleport.k || 0) + 1)) % Math.max(1, korz.length)]); };

let last = 0;
function loop(t) { requestAnimationFrame(loop); const dt = Math.min(.05, (t - last) / 1000 || .016); last = t; drive(dt); stepTraffic(dt); updateCam(dt); cull(); hud(dt); R.render(scene, cam); }

(async () => {
  try { C = await getCity(); } catch (e) { lt.textContent = 'Xarita yuklanmadi. Sahifani yangilang.'; return; }
  names = C.N; lt.textContent = 'Shahar qurilmoqda…'; bar.style.width = '85%'; await new Promise(r => setTimeout(r, 30));
  const T0 = performance.now(); buildSurfaces(); bar.style.width = '88%'; console.log('surf', performance.now() - T0); await new Promise(r => setTimeout(r, 0));
  buildBuildings(); bar.style.width = '93%'; await new Promise(r => setTimeout(r, 0));
  buildLines(); buildTrees(); buildSigns(); console.log('mid', performance.now() - T0); buildMap(); bar.style.width = '100%'; console.log('build', performance.now() - T0);
  car.mesh = makeCar(0xc81e1e); for (let i = 0; i < (TOUCH ? 14 : 26); i++) traffic.push({ mesh: makeCar(COLORS[i % COLORS.length]), x: 0, z: 0, e: null });
  teleport(compass || C.B[0]);
  lt.textContent = TOUCH ? 'Boshqaruv: ◀ ▶ rul, ▲ gaz, ▼ tormoz' : 'Boshqaruv: W A S D yoki strelkalar, Probel — tormoz';
  const st = $('start'); st.style.display = 'block'; st.onclick = () => { $('load').style.display = 'none'; }; if (/auto/.test(location.search)) { st.onclick(); keys.KeyW = 1; }
  requestAnimationFrame(loop);
})();
})();
