// Yarim realistik grafika: osmon, daraxt, bino va mashina kuzovlari.
// Hammasi kodda yasaladi, tashqi rasm yoki model kerak emas.
window.NeonGfx = (() => {
  'use strict';
  const T = window.THREE;
  if (!T) return null;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const SUN = new T.Vector3(-0.62, 0.55, 0.42).normalize();
  const FOG = 0xc9d7e1;

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function canvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  // ---------------------------------------------------------
  //  Osmon (equirect): ko'k gumbaz, bulutlar, quyosh nuri
  // ---------------------------------------------------------
  const perm = new Float32Array(4096);
  { const r = rng(5); for (let i = 0; i < 4096; i++) perm[i] = r(); }
  function vn(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let u = x - xi, v = y - yi;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const h = (a, b) => perm[((a & 63) + (b & 63) * 64) & 4095];
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y) {
    let s = 0, a = 0.5, n = 0;
    for (let o = 0; o < 5; o++) { s += vn(x, y) * a; n += a; a *= 0.52; x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; }
    return s / n;
  }
  function skyCanvas() {
    return canvas(1024, 512, (g, W, H) => {
      const img = g.createImageData(W, H), d = img.data;
      const hor = [(FOG >> 16) & 255, (FOG >> 8) & 255, FOG & 255];
      for (let j = 0; j < H; j++) {
        const th = ((j + 0.5) / H) * Math.PI, y = Math.cos(th), st = Math.sin(th);
        for (let i = 0; i < W; i++) {
          const ph = ((i + 0.5) / W) * Math.PI * 2;
          const x = -Math.cos(ph) * st, z = Math.sin(ph) * st;
          const k = (j * W + i) * 4;
          let r, gg, b;
          if (y <= 0) {
            const t = smooth(0.02, 0.5, -y);
            r = lerp(hor[0], 104, t); gg = lerp(hor[1], 102, t); b = lerp(hor[2], 92, t);
          } else {
            const t = Math.pow(1 - y, 3.2);
            r = lerp(52, hor[0], t); gg = lerp(106, hor[1], t); b = lerp(178, hor[2], t);
            const sd = Math.max(0, x * SUN.x + y * SUN.y + z * SUN.z);
            const glow = Math.pow(sd, 9) * 0.42 + Math.pow(sd, 120) * 0.6;
            r += (255 - r) * Math.min(1, glow); gg += (246 - gg) * Math.min(1, glow); b += (222 - b) * Math.min(1, glow * 0.85);
            if (y > 0.015) {
              const px = (x / (y + 0.16)) * 1.5 + 20, pz = (z / (y + 0.16)) * 1.5 + 20;
              const n = fbm(px, pz);
              const a = smooth(0.5, 0.7, n) * smooth(0.015, 0.16, y) * 0.94;
              if (a > 0) {
                const n2 = fbm(px + SUN.x * 0.28, pz + SUN.z * 0.28);
                const l = clamp(0.8 + (n - n2) * 2.6, 0.45, 1);
                r = lerp(r, lerp(150, 255, l), a); gg = lerp(gg, lerp(160, 251, l), a); b = lerp(b, lerp(178, 244, l), a);
              }
            }
            const disc = smooth(0.9990, 0.9996, sd);
            r = lerp(r, 255, disc); gg = lerp(gg, 252, disc); b = lerp(b, 238, disc);
          }
          d[k] = r; d[k + 1] = gg; d[k + 2] = b; d[k + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    });
  }

  // ---------------------------------------------------------
  //  Yer qoplamalari
  // ---------------------------------------------------------
  function grassCanvas() {
    return canvas(512, 512, (g, W, H) => {
      const r = rng(12);
      g.fillStyle = '#4d5f34'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 260; i++) {
        const x = r() * W, y = r() * H, R = 20 + r() * 50;
        const c = r() < 0.5 ? '112,120,66' : '58,78,40';
        for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) {
          if (x + ox < -R || x + ox > W + R || y + oy < -R || y + oy > H + R) continue;
          const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, R);
          gr.addColorStop(0, `rgba(${c},0.22)`); gr.addColorStop(1, `rgba(${c},0)`);
          g.fillStyle = gr; g.fillRect(x + ox - R, y + oy - R, 2 * R, 2 * R);
        }
      }
      for (let i = 0; i < 26000; i++) {
        const x = r() * W, y = r() * H, l = 3 + r() * 6, h = 66 + r() * 30, li = 17 + r() * 24;
        g.strokeStyle = `hsla(${h},${28 + r() * 18}%,${li}%,0.55)`;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 4, y - l); g.stroke();
      }
    });
  }
  // Katta maydonda takrorlanish sezilmasligi uchun sekin o'zgaruvchi tus
  function groundMat(map) {
    const m = new T.MeshStandardMaterial({ map, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
    m.envMapIntensity = 0.5;
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float gn = sin(vUv.x*0.61+sin(vUv.y*0.37)*1.7)*sin(vUv.y*0.53+sin(vUv.x*0.29)*1.9);
        float gm = sin(vUv.x*2.3+vUv.y*1.1)*sin(vUv.y*1.9-vUv.x*0.7);
        diffuseColor.rgb *= vec3(1.0+0.22*gn+0.08*gm, 1.0+0.15*gn+0.06*gm, 1.0+0.08*gn);`);
    };
    return m;
  }
  function asphalt(g, x0, w, H, seed = 3) {
    const r = rng(seed);
    g.fillStyle = '#4b4c4e'; g.fillRect(x0, 0, w, H);
    const n = Math.round(w * H * 0.16);
    for (let i = 0; i < n; i++) {
      const v = 48 + r() * 70;
      g.fillStyle = `rgba(${v},${v},${v + 2},0.42)`;
      g.fillRect(x0 + r() * w, r() * H, 1 + r(), 1 + r());
    }
    for (let i = 0; i < 9; i++) {
      const cx = x0 + r() * w, rw = 12 + r() * 26;
      const gr = g.createLinearGradient(cx - rw, 0, cx + rw, 0);
      gr.addColorStop(0, 'rgba(20,20,22,0)'); gr.addColorStop(0.5, 'rgba(20,20,22,0.2)'); gr.addColorStop(1, 'rgba(20,20,22,0)');
      g.fillStyle = gr; g.fillRect(Math.max(x0, cx - rw), 0, Math.min(2 * rw, x0 + w - cx + rw), H);
    }
    g.strokeStyle = 'rgba(26,26,28,0.22)'; g.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      let x = x0 + r() * w, y = r() * H * 0.7;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 12; k++) { x = clamp(x + (r() - 0.5) * 12, x0, x0 + w); y += r() * 9; g.lineTo(x, y); }
      g.stroke();
    }
  }

  // ---------------------------------------------------------
  //  Daraxtlar: kesishgan tekisliklar, bargli tekstura
  // ---------------------------------------------------------
  function pineCanvas() {
    return canvas(512, 512, (g) => {
      const r = rng(31);
      g.fillStyle = '#4a3a2c'; g.fillRect(248, 60, 16, 452);
      g.lineCap = 'round';
      for (let i = 0; i < 7200; i++) {
        const t = Math.pow(i / 7200, 0.8), y = 14 + t * 446;
        const saw = (t * 11) % 1;
        const hw = (5 + t * 196) * (0.58 + 0.42 * saw);
        const x = (r() * 2 - 1) * hw, e = Math.abs(x) / (hw + 1);
        const li = 11 + r() * 12 + (1 - saw) * 6 + (x < 0 ? 6 : 0) + e * 5;
        g.strokeStyle = `hsl(${100 + r() * 28},${24 + r() * 16}%,${li}%)`;
        g.lineWidth = 2 + r() * 2.2;
        const s = Math.sign(x) || 1, l = 7 + r() * 13;
        g.beginPath(); g.moveTo(256 + x, y + e * 16); g.lineTo(256 + x + s * l, y + e * 16 + 4 + r() * 9); g.stroke();
      }
    });
  }
  function leafCanvas() {
    return canvas(512, 512, (g) => {
      const r = rng(77);
      g.strokeStyle = '#54453a'; g.lineCap = 'round';
      const branch = (x, y, a, l, w) => {
        const nx = x + Math.cos(a) * l, ny = y + Math.sin(a) * l;
        g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        if (w > 3) { branch(nx, ny, a - 0.35 - r() * 0.3, l * 0.74, w * 0.64); branch(nx, ny, a + 0.35 + r() * 0.3, l * 0.74, w * 0.64); }
      };
      branch(256, 512, -Math.PI / 2, 150, 24);
      const blobs = [];
      for (let i = 0; i < 40; i++) {
        const a = r() * 6.283, q = Math.sqrt(r());
        blobs.push([256 + Math.cos(a) * q * 168, 186 + Math.sin(a) * q * 132, 34 + r() * 34]);
      }
      blobs.sort((a, b) => b[1] - a[1]);
      for (const [bx, by, R] of blobs) {
        for (let i = 0; i < 250; i++) {
          const a = r() * 6.283, q = Math.sqrt(r()) * R;
          const x = bx + Math.cos(a) * q * 1.15, y = by + Math.sin(a) * q * 0.9;
          const lit = clamp(0.5 - Math.sin(a) * q / R * 0.4 - Math.cos(a) * q / R * 0.16 + (200 - by) / 420, 0, 1);
          g.fillStyle = `hsl(${78 + r() * 30},${30 + r() * 18}%,${13 + lit * 25 + r() * 5}%)`;
          g.beginPath(); g.ellipse(x, y, 2.5 + r() * 4, 1.8 + r() * 2.4, r() * 3, 0, 6.283); g.fill();
        }
      }
    });
  }
  function crossGeo() {
    const pos = [], nor = [], uv = [], idx = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI, c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5, b = k * 4;
      pos.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s);
      nor.push(-c * 0.9, 0.55, -s * 0.9, c * 0.9, 0.55, s * 0.9, c * 0.7, 1, s * 0.7, -c * 0.7, 1, -s * 0.7);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b + 2, b + 1, b, b + 3, b + 2, b); // ikki tomoni ham, normallari bir xil
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.normalizeNormals();
    return g;
  }
  function treeKit(aniso) {
    const mk = (cv) => {
      const map = new T.CanvasTexture(cv);
      map.encoding = T.sRGBEncoding; map.anisotropy = Math.min(4, aniso);
      const mat = new T.MeshStandardMaterial({ map, alphaTest: 0.36, roughness: 1 });
      mat.envMapIntensity = 0.6;
      return { mat, depth: new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: 0.36 }) };
    };
    return { geo: crossGeo(), pine: mk(pineCanvas()), leaf: mk(leafCanvas()) };
  }

  // ---------------------------------------------------------
  //  Binolar: derazalar haqiqiy o'lchamda (3.2 m) takrorlanadi
  // ---------------------------------------------------------
  function buildingMat() {
    const r = rng(8);
    const cv = canvas(512, 512, (g, W) => {
      g.fillStyle = '#e6e3dd'; g.fillRect(0, 0, W, W);
      for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(90,84,76,${r() * 0.09})`; g.fillRect(r() * W, r() * W, 2, 3); }
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const X = x * 128 + 22, Y = y * 128 + 20, w = 84, h = 82;
        g.fillStyle = 'rgba(60,56,52,0.35)'; g.fillRect(X - 4, Y - 4, w + 8, h + 10);
        const b = r(), gr = g.createLinearGradient(X, Y, X + w * 0.4, Y + h);
        gr.addColorStop(0, b < 0.5 ? '#8fa9bd' : '#6f889b'); gr.addColorStop(0.45, '#3d4d5a'); gr.addColorStop(1, '#222c35');
        g.fillStyle = gr; g.fillRect(X, Y, w, h);
        if (r() < 0.4) { g.fillStyle = 'rgba(226,216,196,0.5)'; g.fillRect(X, Y, w, h * (0.25 + r() * 0.5)); }
        g.fillStyle = '#d9d6d0'; g.fillRect(X + w / 2 - 2, Y, 4, h);
        g.fillStyle = '#f2efe9'; g.fillRect(X - 6, Y + h + 4, w + 12, 5);
      }
    });
    const map = new T.CanvasTexture(cv);
    map.encoding = T.sRGBEncoding; map.wrapS = map.wrapT = T.RepeatWrapping; map.anisotropy = 4;
    const m = new T.MeshStandardMaterial({ map, roughness: 0.78 });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', `
        #ifdef USE_INSTANCING
          vec3 bs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          float bw = abs(normal.x) > 0.5 ? bs.z : bs.x;
          vUv = abs(normal.y) > 0.5 ? vec2(0.004) : vec2(uv.x * floor(bw / 3.2 + 0.5), uv.y * floor(bs.y / 3.2 + 0.5)) * 0.25;
        #else
          vUv = uv;
        #endif`);
    };
    return m;
  }
  const FACADES = [0xd8cfc0, 0xb9b4ac, 0xc79c7c, 0xe8e4dc, 0xa7b2ba, 0xb0805f, 0xcfc3a6, 0x8f989f]
    .map((c) => new T.Color(c).convertSRGBToLinear());

  // ---------------------------------------------------------
  //  Mashina kuzovi: kesimlar bo'yicha silliq sirt
  // ---------------------------------------------------------
  const SPECS = {
    malibu: { zf: -2.45, zr: 2.47, hw: 0.93, yb: 0.27, wx: 0.79, wz: 1.45, wr: 0.35, tw: 0.24, roof: 1.45, spokes: 5,
      top: [[-2.45, 0.63], [-2.25, 0.75], [-1.8, 0.85], [-1.1, 0.95], [0, 0.98], [1.6, 1.01], [2.2, 1.0], [2.47, 0.9]], cab: [-1.22, -0.32, 0.8, 1.82] },
    m5: { zf: -2.5, zr: 2.5, hw: 0.97, yb: 0.2, wx: 0.83, wz: 1.5, wr: 0.36, tw: 0.29, roof: 1.39, spokes: 10,
      top: [[-2.5, 0.62], [-2.3, 0.74], [-1.8, 0.83], [-1.1, 0.91], [0, 0.94], [1.6, 0.98], [2.25, 0.98], [2.5, 0.88]], cab: [-1.15, -0.25, 0.72, 1.85] },
    shamol: { zf: -2.05, zr: 1.98, hw: 0.87, yb: 0.28, wx: 0.74, wz: 1.25, wr: 0.33, tw: 0.22, roof: 1.5, spokes: 5,
      top: [[-2.05, 0.66], [-1.88, 0.79], [-1.5, 0.88], [-0.95, 0.97], [0, 1.0], [1.4, 1.03], [1.98, 0.98]], cab: [-1.08, -0.2, 1.4, 1.9] },
    tulpor: { zf: -2.42, zr: 2.36, hw: 0.98, yb: 0.4, wx: 0.84, wz: 1.45, wr: 0.42, tw: 0.28, roof: 1.82, spokes: 5,
      top: [[-2.42, 0.88], [-2.25, 1.04], [-1.8, 1.12], [-1.2, 1.18], [0, 1.2], [1.6, 1.23], [2.36, 1.16]], cab: [-1.3, -0.5, 1.65, 2.25] },
    abdu: { zf: -2.33, zr: 2.3, hw: 1.02, yb: 0.17, wx: 0.86, wz: 1.4, wr: 0.36, tw: 0.33, roof: 1.17, spokes: 10,
      top: [[-2.33, 0.43], [-2.05, 0.58], [-1.5, 0.76], [-0.9, 0.8], [0, 0.82], [1.2, 0.95], [1.8, 0.95], [2.3, 0.84]], cab: [-1.1, -0.22, 0.3, 1.6] },
  };

  function curve(p) {
    const n = p.length;
    const m = p.map((_, i) => {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)];
      return (b[1] - a[1]) / (b[0] - a[0]);
    });
    return (x) => {
      if (x <= p[0][0]) return p[0][1];
      if (x >= p[n - 1][0]) return p[n - 1][1];
      let i = 0; while (x > p[i + 1][0]) i++;
      const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
    };
  }
  function indexed(pos, idx) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const flat = (g) => { const o = g.index ? g.toNonIndexed() : g; if (!o.attributes.normal) o.computeVertexNormals(); return o; };
  function merge(list) {
    const pos = [], nor = [];
    for (const g0 of list) {
      const g = flat(g0);
      const a = g.attributes.position.array, b = g.attributes.normal.array;
      for (let i = 0; i < a.length; i++) { pos.push(a[i]); nor.push(b[i]); }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    return g;
  }
  const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { if (rz) g.rotateZ(rz); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); return g.translate(x, y, z); };
  const box = (w, h, d, x, y, z, rx, ry, rz) => at(new T.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);

  const SEC = [[0.93, 0], [0.972, 0.07], [0.99, 0.24], [1, 0.46], [0.996, 0.62], [0.972, 0.69], [0.968, 0.8], [0.945, 0.9], [0.885, 0.965], [0.76, 0.995], [0.5, 1.012], [0, 1.025]];

  function makeBody(p) {
    const top = curve(p.top), R = p.wr + 0.075, zs = [];
    for (let i = 0; i <= 46; i++) zs.push(lerp(p.zf, p.zr, i / 46));
    [-p.wz, p.wz].forEach((w) => {
      for (let k = -9; k <= 9; k++) zs.push(w + R * Math.sin((k / 18) * Math.PI));
      zs.push(w - R - 0.013, w + R + 0.013);
    });
    zs.sort((a, b) => a - b);
    const st = zs.filter((z, i) => i === 0 || z - zs[i - 1] > 0.004);
    const arch = (z) => {
      const d = Math.min(Math.abs(z - p.wz), Math.abs(z + p.wz));
      return d <= R ? p.wr + Math.sqrt(Math.max(0, R * R - d * d)) : 0;
    };
    const width = (z) => {
      const a = Math.max(0, 1 - (z - p.zf) / 0.75), b = Math.max(0, 1 - (p.zr - z) / 0.6);
      const d = Math.min(Math.abs(z - p.wz), Math.abs(z + p.wz));
      return p.hw * (1 - 0.15 * a * a - 0.1 * b * b) + 0.022 * smooth(R + 0.16, R, d);
    };
    const pos = [], idx = [], n = SEC.length, M = 2 * n - 1;
    const ring = (z, sc, oz, cy) => {
      const w = width(z), yt = top(z), ar = arch(z);
      for (let j = 0; j < M; j++) {
        const sg = j < n ? 1 : -1, s = SEC[j < n ? j : 2 * n - 2 - j];
        let x = w * s[0] * sg, y = p.yb + (yt - p.yb) * s[1];
        if (ar && y < ar) y = Math.min(ar, yt - 0.03);
        if (sc !== 1) { x *= sc; y = cy + (y - cy) * (0.9 + 0.1 * sc); }
        pos.push(x, y, z + oz);
      }
    };
    const cf = (p.yb + top(p.zf)) / 2, cr = (p.yb + top(p.zr)) / 2;
    ring(p.zf, 0, -0.085, cf); ring(p.zf, 0.6, -0.08, cf); ring(p.zf, 0.88, -0.055, cf);
    st.forEach((z) => ring(z, 1, 0, 0));
    ring(p.zr, 0.9, 0.05, cr); ring(p.zr, 0.6, 0.07, cr); ring(p.zr, 0, 0.075, cr);
    const rows = pos.length / 3 / M;
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = a + M, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    return { geo: indexed(pos, idx), top, width };
  }

  function makeCabin(p, B) {
    const [z0, z1, z2, z3] = p.cab;
    const b0 = B.top(z0) - 0.03, b3 = B.top(z3) - 0.03;
    const yc = curve([[z0, b0], [lerp(z0, z1, 0.5), lerp(b0, p.roof, 0.56)], [z1, p.roof - 0.035], [lerp(z1, z2, 0.45), p.roof],
      [z2, p.roof - 0.04], [lerp(z2, z3, 0.5), lerp(p.roof, b3, 0.4)], [z3, b3]]);
    const zs = [];
    for (let i = 0; i <= 40; i++) zs.push(lerp(z0, z3, i / 40));
    const rw = p.hw * 0.69;
    const pts = [[0], [0.09], [0.83], [0.94], [1], [1.02], [1.03]];
    const n = pts.length, M = 2 * n - 1, pos = [];
    zs.forEach((z) => {
      const be = B.top(z) - 0.035, h = Math.max(0.004, yc(z) - be), wb = B.width(z) * 0.885;
      const xa = (f) => wb - ((f * h) / (p.roof - be)) * (wb - rw);
      for (let j = 0; j < M; j++) {
        const sg = j < n ? 1 : -1, k = j < n ? j : 2 * n - 2 - j, f = pts[k][0];
        const x = k === 6 ? 0 : k === 5 ? xa(1) * 0.5 : k === 4 ? xa(1) - 0.09 : k === 3 ? xa(0.94) - 0.018 : xa(f);
        pos.push(x * sg, be + h * f, z);
      }
    });
    const paint = [], glass = [], black = [], all = [];
    for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = a + M, d = c + 1, tri = [a, b, c, b, d, c];
      const k = j < n - 1 ? j : 2 * n - 3 - j, zm = (zs[i] + zs[i + 1]) / 2;
      let to = paint;
      if (k === 0) to = black;
      else if (k === 1) {
        const bp = lerp(z1, z2, 0.52);
        if (zm < lerp(z0, z1, 0.3)) to = black;
        else if (Math.abs(zm - bp) < 0.045) to = black;
        else if (zm > lerp(z2, z3, 0.42)) to = paint;
        else to = glass;
      } else if (k >= 4) to = zm > z1 + 0.02 && zm < z2 - 0.02 ? paint : glass;
      to.push(...tri); all.push(...tri);
    }
    const full = indexed(pos, all);
    const part = (id) => { const g = full.clone(); g.setIndex(id); return g.toNonIndexed(); };
    return { paint: part(paint), glass: part(glass), black: part(black) };
  }

  function makeCar(model) {
    const p = SPECS[model] || SPECS.malibu;
    const B = makeBody(p), C = makeCabin(p, B);
    const ray = new T.Raycaster(), o = new T.Vector3(), dir = new T.Vector3();
    const hull = new T.Mesh(B.geo, new T.MeshBasicMaterial({ side: T.DoubleSide }));
    hull.updateMatrixWorld();
    // Kuzov sirtiga yopishib turadigan qoplama (fara, panjara, eshik chizig'i)
    function patch(side, u0, u1, v0, v1, off = 0.006, slant = 0, nu = 8, nv = 3) {
      const pos = [], idx = [];
      const ax = side === 'f' || side === 'r' ? 'z' : 'x', sg = side === 'f' || side === 'l' ? -1 : 1;
      let last = null;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const u = lerp(u0, u1, i / nu), v = lerp(v0, v1, j / nv) + slant * Math.abs(u - u0);
        if (ax === 'z') { o.set(u, v, sg * 6); dir.set(0, 0, -sg); } else { o.set(sg * 4, v, u); dir.set(-sg, 0, 0); }
        ray.set(o, dir);
        const h = ray.intersectObject(hull)[0];
        const d = h ? (ax === 'z' ? h.point.z : h.point.x) : last;
        if (d == null) return new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([], 3));
        last = d;
        if (ax === 'z') pos.push(u, v, d + sg * off); else pos.push(d + sg * off, v, u);
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
      let g = indexed(pos, idx);
      const nn = g.attributes.normal; let s = 0;
      for (let i = 0; i < nn.count; i++) s += (ax === 'z' ? nn.getZ(i) : nn.getX(i)) * sg;
      if (s < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; } g = indexed(pos, idx); }
      return g;
    }
    const hF = B.top(p.zf), hR = B.top(p.zr), yb = p.yb, W = p.hw;
    const paint = [B.geo, C.paint], black = [C.black], chrome = [], head = [], tail = [], lens = [];
    const headPos = [], tailPos = [];
    const lowSpan = hF - yb;
    for (const s of [1, -1]) {
      const a = s * W * 0.42, b = s * W * 0.81;
      lens.push(patch('f', a, b, hF - 0.085, hF + 0.02, 0.005, 0.07));
      head.push(patch('f', s * W * 0.46, s * W * 0.79, hF - 0.07, hF - 0.045, 0.011, 0.07, 8, 1));
      head.push(patch('f', s * W * 0.56, s * W * 0.64, hF - 0.035, hF + 0.005, 0.011, 0.07, 3, 2));
      black.push(patch('f', s * W * 0.56, s * W * 0.79, yb + 0.04, yb + 0.04 + lowSpan * 0.3));
      headPos.push([s * W * 0.62, hF - 0.03, p.zf - 0.06]);
      lens.push(patch('r', s * W * 0.36, s * W * 0.86, hR - 0.21, hR - 0.075, 0.005));
      tail.push(patch('r', s * W * 0.4, s * W * 0.84, hR - 0.137, hR - 0.086, 0.011, 0, 8, 1));
      tail.push(patch('r', s * W * 0.62, s * W * 0.84, hR - 0.202, hR - 0.15, 0.011, 0, 6, 1));
      tailPos.push([s * W * 0.62, hR - 0.13, p.zr + 0.1]);
      const sd = s > 0 ? 'x' : 'l';
      const e = p.wr + 0.1;
      black.push(patch(sd, -p.wz + e, p.wz - e, yb + 0.005, yb + 0.07, 0.008, 0, 10, 1));
      const bp = lerp(p.cab[1], p.cab[2], 0.52), bt = B.top(0) - 0.09;
      for (const z of [-p.wz + e + 0.08, bp, p.wz - e - 0.03]) black.push(patch(sd, z - 0.006, z + 0.006, yb + 0.09, bt, 0.003, 0, 1, 8));
      for (const z of [bp - 0.2, p.wz - e - 0.2]) if (z > -0.6) chrome.push(patch(sd, z - 0.09, z + 0.09, bt - 0.115, bt - 0.09, 0.022, 0, 3, 1));
      const mir = new T.SphereGeometry(1, 14, 10).scale(0.11, 0.07, 0.085);
      paint.push(at(mir, s * (W + 0.06), B.top(p.cab[0]) + 0.1, p.cab[0] + 0.42));
      black.push(box(0.14, 0.025, 0.05, s * (W - 0.04), B.top(p.cab[0]) + 0.05, p.cab[0] + 0.42));
    }
    // Old panjara, bamper, orqa diffuzor
    const gx = model === 'abdu' ? 0.34 : 0.39;
    black.push(patch('f', -W * 0.5, W * 0.5, yb + 0.04, yb + 0.04 + lowSpan * 0.27, 0.006, 0, 12, 2));
    if (model === 'm5') {
      for (const s of [1, -1]) {
        chrome.push(patch('f', s * 0.02, s * 0.31, hF - 0.2, hF - 0.005, 0.007, 0, 5, 4));
        black.push(patch('f', s * 0.037, s * 0.293, hF - 0.185, hF - 0.02, 0.013, 0, 5, 4));
      }
    } else if (model !== 'abdu') {
      black.push(patch('f', -W * gx, W * gx, hF - 0.15, hF - 0.03, 0.007, 0, 12, 3));
      for (const y of [0.145, 0.09, 0.035]) chrome.push(patch('f', -W * gx, W * gx, hF - y, hF - y + 0.012, 0.015, 0, 12, 1));
    }
    black.push(patch('r', -W * 0.8, W * 0.8, yb + 0.01, yb + 0.2, 0.007, 0, 12, 3));
    for (const s of [1, -1]) black.push(patch('r', s * W * 0.6, s * W * 0.606, hR - 0.4, hR - 0.21, 0.004, 0, 1, 4));
    black.push(patch('r', -W * 0.6, W * 0.6, hR - 0.406, hR - 0.4, 0.004, 0, 12, 1));
    black.push(patch('r', -W * 0.84, W * 0.84, hR - 0.048, hR - 0.04, 0.005, 0, 12, 1));
    if (model !== 'shamol' && model !== 'tulpor') tail.push(patch('r', -W * 0.38, W * 0.38, hR - 0.113, hR - 0.101, 0.01, 0, 10, 1));
    // Tagi va g'ildirak ichki qismi
    black.push(box(2 * (p.wx - p.tw / 2 - 0.04), 0.3, p.zr - p.zf - 0.3, 0, yb + 0.14, (p.zr + p.zf) / 2));
    const pipe = (x, r) => {
      chrome.push(at(new T.CylinderGeometry(r, r, 0.14, 16, 1, true), x, yb + 0.07, p.zr + 0.06, Math.PI / 2));
      black.push(at(new T.CircleGeometry(r * 0.95, 14), x, yb + 0.07, p.zr + 0.075));
    };
    if (model === 'm5') [-0.6, -0.46, 0.46, 0.6].forEach((x) => pipe(x, 0.052));
    else if (model === 'abdu') [-0.2, 0.2].forEach((x) => pipe(x, 0.085));
    else if (model !== 'tulpor') [-0.5, 0.5].forEach((x) => pipe(x, 0.042));
    if (model === 'm5') paint.push(box(1.36, 0.018, 0.16, 0, B.top(2.3) + 0.03, 2.34, 0.16));
    if (model === 'shamol') paint.push(box(1.12, 0.03, 0.26, 0, p.roof - 0.03, p.cab[2] + 0.16, 0.06));
    if (model === 'tulpor') for (const s of [1, -1]) chrome.push(box(0.035, 0.035, 1.9, s * 0.62, p.roof + 0.045, 0.6));
    if (model === 'abdu') {
      for (const s of [1, -1]) {
        black.push(box(0.04, 0.3, 0.16, s * 0.55, 1.05, 1.92));
        black.push(box(0.03, 0.2, 0.46, s * 0.96, 1.2, 1.98));
        black.push(patch(s > 0 ? 'x' : 'l', 0.42, 0.86, 0.5, 0.76, 0.008, 0, 5, 4));
      }
      paint.push(box(1.92, 0.035, 0.4, 0, 1.21, 1.98, 0.1));
      black.push(patch('f', -W * 0.82, W * 0.82, yb - 0.0, yb + 0.03, 0.05, 0, 12, 1));
    }

    // G'ildiraklar
    const r = p.wr, w = p.tw;
    const lathe = (pts) => new T.LatheGeometry(pts.map(([a, b]) => new T.Vector2(a, b)), 36).rotateZ(Math.PI / 2);
    const rubber = merge([lathe([[r * 0.68, -w * 0.46], [r * 0.8, -w * 0.5], [r * 0.93, -w * 0.48], [r, -w * 0.36], [r, 0], [r, w * 0.36], [r * 0.93, w * 0.48], [r * 0.8, w * 0.5], [r * 0.68, w * 0.46]])]);
    const alloy = [], dark = [];
    for (const s of [1, -1]) {
      const X = s * w * 0.34;
      alloy.push(lathe(s > 0 ? [[r * 0.6, w * 0.2], [r * 0.65, w * 0.36], [r * 0.69, w * 0.47], [r * 0.71, w * 0.45]] : [[r * 0.71, -w * 0.45], [r * 0.69, -w * 0.47], [r * 0.65, -w * 0.36], [r * 0.6, -w * 0.2]]));
      alloy.push(new T.CylinderGeometry(r * 0.17, r * 0.17, 0.05, 18).rotateZ(Math.PI / 2).translate(X, 0, 0));
      for (let i = 0; i < p.spokes; i++) {
        const a = (i / p.spokes) * Math.PI * 2;
        const pr = p.spokes > 6 ? [[0, 0.028]] : [[-0.13, 0.032], [0.13, 0.032]];
        for (const [da, th] of pr) alloy.push(new T.BoxGeometry(0.035, r * 0.56, th).translate(0, r * 0.37, 0).rotateX(a + da).translate(X, 0, 0));
      }
      dark.push(new T.CircleGeometry(r * 0.68, 28).rotateY(s * Math.PI / 2).translate(s * w * 0.12, 0, 0));
    }
    const plateZ = patch('r', -0.26, 0.26, hR - 0.36, hR - 0.246, 0.012, 0, 1, 1);
    const zz = plateZ.attributes.position;
    return {
      p, body: B.geo, paint: merge(paint), glass: C.glass, black: merge(black), chrome: chrome.length ? merge(chrome) : null,
      head: merge(head), tail: merge(tail), lens: merge(lens), rubber, alloy: merge(alloy), disc: merge(dark),
      headPos, tailPos, plate: [0, hR - 0.303, zz.count ? zz.getZ(0) + 0.01 : p.zr + 0.09],
    };
  }
  const cache = {};
  const carGeo = (m) => cache[m] || (cache[m] = makeCar(SPECS[m] ? m : 'malibu'));

  return { SUN, FOG, rng, skyCanvas, grassCanvas, groundMat, asphalt, treeKit, buildingMat, FACADES, carGeo, SPECS };
})();
