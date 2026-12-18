// Onlayn ulanish qatlami.
//  - claude.ai ichida: platformaning "room" imkoniyati.
//  - Boshqa har qanday saytda (github.io): PeerJS (WebRTC, to'g'ridan-to'g'ri) va
//    zaxira sifatida ochiq MQTT server (WebSocket). Qaysi biri ishlasa, o'sha ishlatiladi.
//    Xonani yaratgan o'yinchi "xost" bo'ladi, qolganlar unga ulanadi.
// Ikkala holatda ham o'yin bir xil interfeysni ko'radi:
//   setState(patch), peers() -> [{id, me, state}], hostId(), leave()
window.NeonNet = (() => {
  'use strict';

  const MAX = 10;
  const PREFIX = 'neontrassa-v5-';
  const N = { kind: null, status: 'wait', myId: null, isHost: false, onLost: null, onWait: null, MAX };

  let room = null;     // claude room namespace
  let sub = null;      // nomli xona (room backend)
  let peer = null;     // PeerJS
  let hostConn = null; // mijoz -> xost
  let pump = null;
  let relays = [];     // zaxira serverlar
  let active = false;  // PeerJS/zaxira xonasi ichidamiz
  let gen = 0;         // har yangi ulanish eskisini bekor qiladi
  let byeFn = null;
  let hostId = null;
  let myState = {};
  let states = new Map();
  const conns = new Map();

  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

  N.init = async function () {
    const c = window.claude;
    if (c && typeof c.use === 'function') {
      try {
        const r = await Promise.race([c.use('room'), new Promise((res) => setTimeout(() => res(null), 25000))]);
        if (r) { room = r; N.kind = 'room'; N.status = 'ready'; return; }
      } catch (e) { /* bo'sh */ }
      N.status = 'off';
      return;
    }
    if (typeof window.Peer === 'function' || typeof WebSocket === 'function') { N.kind = 'peer'; N.status = 'ready'; return; }
    N.status = 'off';
  };

  function lost(reason) {
    const cb = N.onLost;
    cleanup();
    if (cb) cb(reason);
  }

  function sayBye() { if (active && byeFn) { try { byeFn(); } catch (e) { /* bo'sh */ } } }

  function cleanup() {
    gen++;
    active = false;
    byeFn = null;
    relays.forEach((r) => r.close());
    relays = [];
    if (pump) { clearInterval(pump); pump = null; }
    conns.forEach((c) => { try { if (c.conn) c.conn.close(); } catch (e) { /* bo'sh */ } });
    conns.clear();
    if (peer) { const p = peer; peer = null; setTimeout(() => { try { p.destroy(); } catch (e) { /* bo'sh */ } }, 300); }
    if (sub) { const s = sub; sub = null; s.leave().catch(() => {}); }
    hostConn = null;
    hostId = null;
    states = new Map();
    myState = {};
    N.myId = null;
    N.isHost = false;
  }

  // ---------------- room backend ----------------
  async function roomEnter(code) {
    let s;
    try { s = await room.join('neon-' + code); } catch (e) { return { ok: false, err: 'network' }; }
    sub = s;
    s.onPeers(() => {}, () => { if (sub === s) lost('network'); });
    await new Promise((r) => setTimeout(r, 1500));
    if (sub !== s) return { ok: false, err: 'network' };
    const others = N.peers().filter((p) => !p.me).length;
    if (others >= MAX) { cleanup(); return { ok: false, err: 'full' }; }
    return { ok: true };
  }

  // ---------------- Zaxira yo'l: ochiq MQTT serverlar (WebSocket) ----------------
  // Mobil internet WebRTC'ni to'sib qo'ysa ham, oddiy WebSocket deyarli har doim ishlaydi.
  const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
  const enc = new TextEncoder(), dec = new TextDecoder();
  const rid = (n) => { let s = ''; while (s.length < n) s += Math.random().toString(36).slice(2); return s.slice(0, n); };

  function packet(head, parts) {
    let len = 0;
    parts.forEach((p) => { len += p.length; });
    const pre = [head];
    let x = len;
    do { let b = x % 128; x = Math.floor(x / 128); if (x > 0) b |= 128; pre.push(b); } while (x > 0);
    const out = new Uint8Array(pre.length + len);
    out.set(pre, 0);
    let o = pre.length;
    parts.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  }
  const mstr = (s) => { const b = enc.encode(s); const o = new Uint8Array(b.length + 2); o[0] = b.length >> 8; o[1] = b.length & 255; o.set(b, 2); return o; };

  // Bitta serverga ulanish: uzilsa o'zi qayta ulanadi
  function openRelay(url, topic, onMsg) {
    const R = { up: false, dead: false };
    let ws = null, buf = new Uint8Array(0), idle = 0, retry = null;
    function drop(w) {
      if (w !== ws) return;
      ws = null; R.up = false;
      try { w.close(); } catch (e) { /* bo'sh */ }
      if (!R.dead && !retry) retry = setTimeout(() => { retry = null; connect(); }, 1500);
    }
    function connect() {
      if (R.dead || ws) return;
      let w;
      try { w = new WebSocket(url, 'mqtt'); } catch (e) { return; }
      ws = w; buf = new Uint8Array(0); idle = 0;
      w.binaryType = 'arraybuffer';
      w.onopen = () => w.send(packet(0x10, [mstr('MQTT'), new Uint8Array([4, 2, 0, 60]), mstr('nt' + rid(16))]));
      w.onclose = () => drop(w);
      w.onerror = () => drop(w);
      w.onmessage = (ev) => {
        if (w !== ws) return;
        idle = 0;
        const add = new Uint8Array(ev.data);
        const all = new Uint8Array(buf.length + add.length);
        all.set(buf); all.set(add, buf.length);
        buf = all;
        for (;;) {
          if (buf.length < 2) return;
          let len = 0, mul = 1, i = 1, b;
          do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128 && i < 5);
          if (len > 262144) { drop(w); return; }
          if (buf.length < i + len) return;
          const type = buf[0] >> 4, body = buf.subarray(i, i + len);
          buf = buf.slice(i + len);
          if (type === 2) {
            if (body[1] !== 0) { drop(w); return; }
            w.send(packet(0x82, [new Uint8Array([0, 1]), mstr(topic), new Uint8Array([0])]));
          } else if (type === 9) R.up = true;
          else if (type === 3) {
            const tl = (body[0] << 8) | body[1];
            let d = null;
            try { d = JSON.parse(dec.decode(body.subarray(2 + tl))); } catch (e) { /* bo'sh */ }
            if (isObj(d)) onMsg(d, R);
          }
        }
      };
    }
    R.send = (to, text) => {
      if (!R.up || !ws || ws.readyState !== 1 || ws.bufferedAmount > 60000) return;
      try { ws.send(packet(0x30, [mstr(to), enc.encode(text)])); } catch (e) { /* bo'sh */ }
    };
    // har soniyada: server jim bo'lsa tekshiradi, javob bo'lmasa qayta ulanadi
    const tick = () => {
      if (!ws) return;
      idle += 1;
      if (!R.up && idle > 6) { drop(ws); return; }
      if (idle === 8 || idle === 12) { if (ws.readyState === 1 && R.up) { try { ws.send(new Uint8Array([0xc0, 0])); } catch (e) { /* bo'sh */ } } }
      if (idle > 16) drop(ws);
    };
    const timer = setInterval(tick, 1000);
    R.wake = () => {
      if (retry) { clearTimeout(retry); retry = null; }
      if (ws && ws.readyState > 1) drop(ws); else if (!ws) connect(); else idle = Math.max(idle, 7);
    };
    R.close = () => { R.dead = true; clearInterval(timer); if (retry) clearTimeout(retry); const w = ws; ws = null; R.up = false; if (w) setTimeout(() => { try { w.close(); } catch (e) { /* bo'sh */ } }, 300); };
    connect();
    return R;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) relays.forEach((r) => r.wake()); });
  window.addEventListener('online', () => relays.forEach((r) => r.wake()));
  window.addEventListener('pagehide', (e) => { if (!e.persisted) sayBye(); });

  // ---------------- To'g'ridan-to'g'ri yo'l: PeerJS (tezroq, imkon bo'lsa) ----------------
  function openPeer(id) {
    return new Promise((resolve, reject) => {
      if (typeof window.Peer !== 'function') { reject({ type: 'none' }); return; }
      let opened = false;
      const p = id ? new window.Peer(id, { debug: 0 }) : new window.Peer({ debug: 0 });
      const to = setTimeout(() => { if (!opened) { try { p.destroy(); } catch (e) { /* bo'sh */ } reject({ type: 'timeout' }); } }, 15000);
      p.on('open', () => { if (!opened) { opened = true; clearTimeout(to); resolve(p); } });
      p.on('error', (e) => {
        if (!opened) { clearTimeout(to); try { p.destroy(); } catch (x) { /* bo'sh */ } reject(e || {}); }
      });
      p.on('disconnected', () => {
        if (opened) setTimeout(() => { try { if (!p.destroyed && p.disconnected) p.reconnect(); } catch (e) { /* bo'sh */ } }, 3000);
      });
    });
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const topicH = (code) => `neontrassa5/${code}/h`; // xostdan mijozlarga
  const topicC = (code) => `neontrassa5/${code}/c`; // mijozlardan xostga
  const anyUp = () => relays.some((r) => r.up);
  const csend = (conn, msg) => { try { if (conn && conn.open) conn.send(msg); } catch (e) { /* bo'sh */ } };
  const FRESH = 3;   // soniya: shu vaqt jim bo'lsa boshqa yo'lga o'tiladi
  const GONE = 45;   // soniya: shu vaqt jim bo'lsa ketgan hisoblanadi (telefonda boshqa ilovaga o'tib qaytish mumkin)

  // Uxlab turgan sahifa uyg'onganda hammani "ketgan" deb o'ylamasligi uchun vaqt bo'laklab sanaladi
  function startPump(step) {
    if (pump) clearInterval(pump);
    let last = performance.now();
    pump = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.5, (now - last) / 1000);
      last = now;
      step(dt, now);
    }, 66);
  }
  // Serverga ortiqcha yuk bermaslik uchun: bir xil holat soniyada bir marta, o'zgarsa 9 marta
  function throttled(sender) {
    let at = 0, prev = '';
    return (now, msg) => {
      if (now - at < 105) return;
      const text = JSON.stringify(msg);
      if (text === prev && now - at < 1000) return;
      at = now; prev = text;
      sender(text);
    };
  }

  // ---------- Xost ----------
  async function peerCreate(code) {
    const g = gen;
    const TH = topicH(code);
    const admit = (id) => {
      let c = conns.get(id);
      if (!c) {
        if (conns.size >= MAX - 1) return null;
        c = { conn: null, relay: null, quiet: 0, quietP: 99 };
        conns.set(id, c);
      }
      return c;
    };
    const gone = (id) => { const c = conns.get(id); if (c && c.conn) { try { c.conn.close(); } catch (e) { /* bo'sh */ } } conns.delete(id); states.delete(id); };
    const ID = /^c[a-z0-9]{8,20}$/;

    relays = BROKERS.map((u) => openRelay(u, topicC(code), (d, R) => {
      if (g !== gen || typeof d.id !== 'string' || !ID.test(d.id)) return;
      if (d.t === 'bye') { gone(d.id); return; }
      if (d.t !== 'hi' && d.t !== 'st') return;
      const c = admit(d.id);
      if (!c) { R.send(TH, JSON.stringify({ t: 'full', to: d.id })); return; }
      c.quiet = 0;
      c.relay = R;
      if (d.t === 'hi') R.send(TH, JSON.stringify({ t: 'welcome', to: d.id }));
      else if (isObj(d.s)) states.set(d.id, d.s);
    }));

    let perr = null;
    const pp = openPeer(PREFIX + code).then((p) => {
      if (g !== gen) { p.destroy(); return; }
      peer = p;
      p.on('connection', (conn) => {
        const mid = conn.metadata && conn.metadata.id;
        const id = typeof mid === 'string' && ID.test(mid) ? mid : null;
        if (!id) { try { conn.close(); } catch (e) { /* bo'sh */ } return; }
        conn.on('open', () => {
          const c = g === gen && admit(id);
          if (!c) { csend(conn, { t: 'full' }); setTimeout(() => { try { conn.close(); } catch (e) { /* bo'sh */ } }, 500); return; }
          c.conn = conn; c.quiet = c.quietP = 0;
          csend(conn, { t: 'welcome' });
        });
        conn.on('data', (d) => {
          const c = conns.get(id);
          if (!c || c.conn !== conn || !isObj(d)) return;
          c.quiet = c.quietP = 0;
          if (d.t === 'st' && isObj(d.s)) states.set(id, d.s);
          else if (d.t === 'bye') gone(id);
        });
        const off = () => { const c = conns.get(id); if (c && c.conn === conn) c.conn = null; };
        conn.on('close', off);
        conn.on('error', off);
      });
    }, (e) => { perr = e || {}; });

    // Ikki yo'ldan bittasi tayyor bo'lsa yetarli
    for (let t = 0; t < 160 && g === gen; t++) {
      if (perr && perr.type === 'unavailable-id') { cleanup(); return { ok: false, err: 'taken' }; }
      if (peer || (anyUp() && t > 15)) break;
      await sleep(100);
    }
    if (g !== gen) return { ok: false, err: 'cancel' };
    if (!peer && !anyUp()) { cleanup(); return { ok: false, err: 'network' }; }
    active = true;
    hostId = N.myId = PREFIX + code;
    N.isHost = true;
    byeFn = () => {
      conns.forEach((c) => csend(c.conn, { t: 'bye' }));
      relays.forEach((r) => r.send(TH, '{"t":"bye"}'));
    };
    const viaRelay = throttled((text) => {
      const used = new Set();
      conns.forEach((c) => { if (c.relay && !(c.conn && c.conn.open && c.quietP < FRESH)) used.add(c.relay); });
      used.forEach((r) => r.send(TH, text));
    });
    startPump((dt, now) => {
      conns.forEach((c, id) => { c.quiet += dt; c.quietP += dt; if (c.quiet > GONE) gone(id); });
      const all = {};
      states.forEach((s, id) => { all[id] = s; });
      all[N.myId] = myState;
      const msg = { t: 'all', s: all };
      conns.forEach((c) => csend(c.conn, msg));
      viaRelay(now, msg);
    });
    return { ok: true };
  }

  // ---------- Mijoz ----------
  async function peerJoin(code) {
    const g = gen;
    const me = 'c' + rid(14);
    const TC = topicC(code);
    let result = null, best = null, quiet = 0, quietP = 99, quietB = 0;
    const onHost = (d, R) => {
      if (g !== gen) return;
      if (R && d.to && d.to !== me) return;
      if (d.t === 'full') { if (!active) result = { ok: false, err: 'full' }; return; }
      if (d.t === 'bye') { if (active) lost('host'); return; }
      quiet = 0;
      if (!R) quietP = 0;
      else if (R === best) quietB = 0;
      else if (!best || !best.up || quietB > FRESH || (R === relays[0] && d.t === 'welcome')) { best = R; quietB = 0; }
      if (d.t === 'welcome') { if (!result) result = { ok: true }; return; }
      if (d.t === 'all' && isObj(d.s)) {
        if (R && quietP < 1) return; // tezroq yo'l ishlayapti
        const m = new Map();
        Object.keys(d.s).slice(0, MAX + 2).forEach((k) => { if (k !== me && isObj(d.s[k])) m.set(k, d.s[k]); });
        states = m;
      }
    };
    relays = BROKERS.map((u) => openRelay(u, topicH(code), onHost));

    const dial = () => {
      if (g !== gen || !peer || (hostConn && hostConn.open)) return;
      let conn;
      try { conn = peer.connect(PREFIX + code, { serialization: 'json', reliable: true, metadata: { id: me } }); } catch (e) { return; }
      if (!conn) return;
      conn.on('data', (d) => { if (isObj(d)) { hostConn = conn; onHost(d, null); } });
      const off = () => { if (hostConn === conn) { hostConn = null; quietP = 99; } };
      conn.on('close', off);
      conn.on('error', off);
    };
    openPeer(null).then((p) => { if (g !== gen) { p.destroy(); return; } peer = p; dial(); }, () => {});

    const hi = JSON.stringify({ t: 'hi', id: me });
    for (let t = 0; t < 300 && g === gen && !result; t++) {
      if (t % 12 === 0) relays.forEach((r) => r.send(TC, hi));
      if (t % 70 === 69) dial();
      if (t === 60 && N.onWait) N.onWait();
      if (t === 150 && !peer && !anyUp()) result = { ok: false, err: 'network' };
      await sleep(100);
    }
    if (g !== gen) return { ok: false, err: 'cancel' };
    if (!result || !result.ok) { cleanup(); return result || { ok: false, err: 'notfound' }; }

    active = true;
    N.myId = me;
    hostId = PREFIX + code;
    N.isHost = false;
    byeFn = () => {
      csend(hostConn, { t: 'bye' });
      relays.forEach((r) => r.send(TC, JSON.stringify({ t: 'bye', id: me })));
    };
    const viaRelay = throttled((text) => {
      if (best && best.up && quietB < FRESH) best.send(TC, text);
      else relays.forEach((r) => r.send(TC, text));
    });
    let redial = 0, tries = 0, probe = 0, probes = 0;
    startPump((dt, now) => {
      quiet += dt; quietP += dt; quietB += dt; redial += dt;
      // Birinchi server tezroq: xost u yerda ham javob bersa, o'shanga o'tiladi
      probe += dt;
      if (probe > 4 && probes < 4 && relays[0].up && best !== relays[0]) { probe = 0; probes++; relays[0].send(TC, hi); }
      if (quiet > GONE) { lost('host'); return; }
      if (redial > 8 && tries < 4 && !(hostConn && hostConn.open)) { redial = 0; tries++; dial(); }
      const msg = { t: 'st', id: me, s: myState };
      csend(hostConn, msg);
      if (!(hostConn && hostConn.open && quietP < FRESH)) viaRelay(now, msg);
    });
    return { ok: true };
  }
  // ---------------- umumiy ----------------
  N.create = async function (code) {
    sayBye();
    cleanup();
    if (N.kind === 'room') return roomEnter(code);
    if (N.kind === 'peer') return peerCreate(code);
    return { ok: false, err: 'off' };
  };

  N.join = async function (code) {
    sayBye();
    cleanup();
    if (N.kind === 'room') return roomEnter(code);
    if (N.kind === 'peer') return peerJoin(code);
    return { ok: false, err: 'off' };
  };

  N.connected = () => !!(sub || active);

  N.setState = function (patch) {
    for (const k in patch) {
      if (patch[k] === null || patch[k] === undefined) delete myState[k];
      else myState[k] = patch[k];
    }
    if (sub) {
      const clean = {};
      for (const k in patch) clean[k] = patch[k] === undefined ? null : patch[k];
      sub.presence(clean).catch(() => {});
    }
  };

  // Sinov va tekshiruv uchun: hozir qaysi yo'l ishlayapti
  N.info = () => ({ active, relays: relays.map((r) => r.up), p2p: N.isHost ? [...conns.values()].map((c) => !!(c.conn && c.conn.open && c.quietP < FRESH)) : !!(hostConn && hostConn.open) });

  N.peers = function () {
    const out = [];
    if (sub) {
      let arr = [];
      try { arr = sub.peers(); } catch (e) { return out; }
      for (const p of arr) {
        if (!p || p.kind !== 'viewer' || !isObj(p.presence)) continue;
        if (typeof p.presence.n !== 'string' || !p.presence.n) continue;
        out.push({ id: p.peer, me: !!p.sameTab, state: p.presence });
        if (p.sameTab) N.myId = p.peer;
      }
    } else if (active) {
      states.forEach((s, id) => {
        if (id !== N.myId && typeof s.n === 'string' && s.n) out.push({ id, me: false, state: s });
      });
      if (typeof myState.n === 'string' && myState.n) out.push({ id: N.myId, me: true, state: myState });
    }
    return out.sort(byId);
  };

  N.hostId = function () {
    if (sub) { const l = N.peers(); return l.length ? l[0].id : null; }
    return hostId;
  };

  N.leave = async function () { sayBye(); cleanup(); };

  return N;
})();
