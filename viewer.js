'use strict';

const $ = (id) => document.getElementById(id);
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function decrypt(blob, password) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(blob.salt), iterations: blob.iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(blob.iv) }, key, b64(blob.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('err').textContent = '';
  try {
    const blob = await (await fetch('data.enc.json', { cache: 'no-cache' })).json();
    const data = await decrypt(blob, $('pw').value);
    $('pw').value = '';
    $('gate').style.display = 'none';
    $('app').style.display = 'block';
    start(data);
  } catch (err) {
    $('err').textContent = 'Contrasena incorrecta o datos no disponibles.';
  }
});

// Contraseña en el fragmento (#k=...): no se envía al servidor ni en el Referer.
// Se borra de la barra de direcciones y del historial al leerla.
{
  const k = new URLSearchParams(location.hash.slice(1)).get('k');
  if (k) {
    history.replaceState(null, '', location.pathname + location.search);
    $('pw').value = k;
    $('f').requestSubmit();
  }
}

// ---- Escena ----
function start(d) {
  const T = THREE;
  const canvas = $('c');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  renderer.setClearColor(dark ? 0x14171b : 0xf4f5f7);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(45, 1, 0.1, 200);
  const controls = new T.OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI - 0.15;   // deja mirar hacia arriba desde dentro (techos de las versiones)
  window.__vista = { camera, controls };  // para inspeccionar desde la consola

  scene.add(new T.HemisphereLight(0xffffff, 0x667788, 0.85));
  const sun = new T.DirectionalLight(0xffffff, 0.6);
  sun.position.set(-8, 14, -6);
  scene.add(sun);

  // plano (x,y) -> three (x, altura, y)
  const H = d.altura, t = d.grosor, hp = d.alturaPuerta, LI = 0.02;  // LI: forro interior del embellecedor
  const wallMat = new T.MeshLambertMaterial({ color: dark ? 0xb8bec6 : 0xe9e6df });
  const lintelMat = wallMat;
  const floorColors = [0xcfe3f5, 0xf5e6cf, 0xd8efd9, 0xf1d6e3, 0xe4dcf5, 0xf5f1c8];
  const floors = [];
  const gF = new T.Group(), gW = new T.Group(), gM = new T.Group(), gS = new T.Group(), gZ = new T.Group(), gT = new T.Group();
  scene.add(gF, gW, gM, gS, gZ, gT);
  let cur = gF;
  const box = (x0, z0, x1, z1, y0, y1, mat) => {
    const m = new T.Mesh(new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    cur.add(m);
    return m;
  };

  d.estancias.forEach((r, i) => {
    const m = box(r.x, r.y, r.x + r.w, r.y + r.h, -0.05, 0, new T.MeshLambertMaterial({ color: floorColors[i % floorColors.length] }));
    m.userData.nombre = r.nombre + ' - ' + (r.w * r.h).toFixed(2) + ' m2';
    floors.push(m);
  });

  cur = gW;
  d.paredes.forEach((w) => {
    const horiz = w.y1 === w.y2;
    const a = horiz ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2);
    const b = horiz ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2);
    const c = horiz ? w.y1 : w.x1;
    const ops = d.aberturas
      .filter((o) => (horiz ? o.y1 === o.y2 && o.y1 === c : o.x1 === o.x2 && o.x1 === c))
      .map((o) => { const li = o.marco === false ? 0 : LI; return { a: (horiz ? Math.min(o.x1, o.x2) : Math.min(o.y1, o.y2)) - li, b: (horiz ? Math.max(o.x1, o.x2) : Math.max(o.y1, o.y2)) + li, tipo: o.tipo, li }; })
      .filter((o) => o.b > a && o.a < b)
      .sort((p, q) => p.a - q.a);
    const seg = (s0, s1, y0, y1) => {
      if (s1 - s0 < 1e-6) return;
      const e = t / 2; // alarga para cerrar esquinas
      const A = s0 === a ? s0 - e : s0, B = s1 === b ? s1 + e : s1;
      if (horiz) box(A, c - e, B, c + e, y0, y1, wallMat);
      else box(c - e, A, c + e, B, y0, y1, wallMat);
    };
    let cur = a;
    ops.forEach((o) => {
      seg(cur, o.a, 0, H);
      if (o.tipo === 'puerta') seg(o.a, o.b, hp + o.li, H);
      cur = o.b;
    });
    seg(cur, b, 0, H);
  });

  // embellecedores (marco) y hojas de puertas: batiente entreabierta o corredera
  cur = gW;
  const trimMat = new T.MeshLambertMaterial({ color: 0xf6f6f2 });
  const leafMat = new T.MeshLambertMaterial({ color: 0xfafaf7 });
  const glassMat = new T.MeshLambertMaterial({ color: 0x9fc4d6, transparent: true, opacity: 0.55, side: T.DoubleSide });
  d.aberturas.forEach((o) => {
    const horiz = o.y1 === o.y2;
    const a = horiz ? Math.min(o.x1, o.x2) : Math.min(o.y1, o.y2), b = horiz ? Math.max(o.x1, o.x2) : Math.max(o.y1, o.y2);
    const c = horiz ? o.y1 : o.x1;
    const put = (s0, s1, p0, p1, y0, y1, mat) => horiz ? box(s0, p0, s1, p1, y0, y1, mat) : box(p0, s0, p1, s1, y0, y1, mat);
    const emb = o.emb || 0.08, li = LI, tw = emb - li, tp = 0.015;   // emb = (ancho total - hueco libre)/2
    if (o.marco !== false) {
      const A = a - li, B = b + li;
      put(A, a, c - t / 2, c + t / 2, 0, hp, trimMat); put(b, B, c - t / 2, c + t / 2, 0, hp, trimMat);   // forro interior
      put(A, B, c - t / 2, c + t / 2, hp, hp + li, trimMat);
      [-1, 1].forEach((f) => {  // embellecedor en las dos caras
        const p0 = f < 0 ? c - t / 2 - tp : c + t / 2, p1 = f < 0 ? c - t / 2 : c + t / 2 + tp;
        put(A - tw, A, p0, p1, 0, hp + li + tw, trimMat); put(B, B + tw, p0, p1, 0, hp + li + tw, trimMat);
        put(A - tw, B + tw, p0, p1, hp + li, hp + li + tw, trimMat);
      });
    }
    if (!o.hoja) return;
    const n = o.cara || [-1, 0];  // lado hacia el que se abre / donde va la hoja
    const nn = horiz ? n[1] : n[0];   // componente perpendicular a la pared (+1 / -1)
    const lt = 0.04, lh = hp - 0.02;
    if (o.hoja === 'corredera') {
      const w = b - a + 0.04, sh = (o.desliza || 1) * ((b - a) + 0.04);  // abierta del todo
      const p0 = nn > 0 ? c + t / 2 + 0.02 : c - t / 2 - 0.02 - lt;
      put(a - 0.02 + sh, a - 0.02 + sh + w, p0, p0 + lt, 0.01, lh, leafMat);
      return;
    }
    // batiente
    const L = b - a - 0.02, ang = (o.ang === undefined ? 40 : o.ang) * Math.PI / 180;
    const hingeA = (o.bisagra || 'a') === 'a';
    const sdir = hingeA ? 1 : -1, s0 = hingeA ? a + 0.03 : b - 0.03;
    const u = horiz ? [sdir, 0] : [0, sdir];           // direccion de la hoja cerrada (x, z)
    const dv = [Math.cos(ang) * u[0] + Math.sin(ang) * n[0], Math.cos(ang) * u[1] + Math.sin(ang) * n[1]];
    const g = new T.Group();
    const addB = (w, h, dd, x, y, m) => { const q = new T.Mesh(new T.BoxGeometry(w, h, dd), m); q.position.set(x, y, 0); g.add(q); return q; };
    if (o.vidrio) {  // marco PVC + cristal semitranslucido (se ve a traves)
      const fw = 0.09, y0 = 0.01;
      addB(L, fw, lt, L / 2, y0 + fw / 2, leafMat); addB(L, fw, lt, L / 2, y0 + lh - fw / 2, leafMat);
      addB(fw, lh, lt, fw / 2, y0 + lh / 2, leafMat); addB(fw, lh, lt, L - fw / 2, y0 + lh / 2, leafMat);
      addB(L - 2 * fw, lh - 2 * fw, 0.012, L / 2, y0 + lh / 2, glassMat);
    } else addB(L, lh, lt, L / 2, lh / 2 + 0.01, leafMat);
    if (o.maneta) {  // maneta negra mate (roseta cuadrada + palanca con tira blanca) y cerradero en el canto libre
      const blk = new T.MeshLambertMaterial({ color: 0x1b1b1d }), wht = new T.MeshLambertMaterial({ color: 0xf1f1ee }), stl = new T.MeshLambertMaterial({ color: 0xaab1b9 });
      const hy = 1.0;
      [-1, 1].forEach((f) => {
        addB(0.055, 0.055, 0.02, L - 0.06, hy, blk).position.z = f * (lt / 2 + 0.01);
        addB(0.12, 0.022, 0.032, L - 0.06 - 0.055, hy + 0.012, blk).position.z = f * (lt / 2 + 0.036);
        addB(0.11, 0.004, 0.034, L - 0.06 - 0.055, hy + 0.001, wht).position.z = f * (lt / 2 + 0.036);
      });
      addB(0.004, 0.24, 0.02, L, hy, stl);
    }
    g.rotation.y = Math.atan2(-dv[1], dv[0]);
    const hp0 = c + nn * (lt / 2);   // la hoja no atraviesa el eje de la pared
    g.position.set(horiz ? s0 : hp0, 0, horiz ? hp0 : s0);
    cur.add(g);
  });

  // rejas de barrotes (verticales cada 12 cm + travesanos arriba y abajo)
  const barMat = new T.MeshLambertMaterial({ color: 0x3a3f46 });
  (d.rejas || []).forEach((r) => {
    cur = gW;
    const horiz = r.y1 === r.y2, bt = 0.025;
    const a = horiz ? Math.min(r.x1, r.x2) : Math.min(r.y1, r.y2), b = horiz ? Math.max(r.x1, r.x2) : Math.max(r.y1, r.y2);
    const c = horiz ? r.y1 : r.x1;
    const put = (s0, s1, y0, y1) => horiz ? box(s0, c - bt, s1, c + bt, y0, y1, barMat) : box(c - bt, s0, c + bt, s1, y0, y1, barMat);
    put(a, b, r.alto - 0.04, r.alto); put(a, b, 0, 0.04);
    for (let s = a; s <= b + 1e-6; s += 0.12) put(Math.min(s, b) - bt, Math.min(s, b) + bt, 0, r.alto);
  });

  // zocalos (capa base): por el interior de cada sala marcada, saltando puertas y pasos
  const zc = d.zocalo || { alto: 0.08, grosor: 0.012 };
  const zMat = new T.MeshLambertMaterial({ color: 0x23262b });
  cur = gZ;
  d.estancias.filter((r) => r.zocalo).forEach((r) => {
    const h2 = t / 2, zt = zc.grosor;
    [[r.x + h2, r.x + r.w - h2, r.y, true, 1], [r.x + h2, r.x + r.w - h2, r.y + r.h, true, -1],
     [r.y + h2, r.y + r.h - h2, r.x, false, 1], [r.y + h2, r.y + r.h - h2, r.x + r.w, false, -1]].forEach(([a, b, c, horiz, dir]) => {
      const ops = d.aberturas
        .filter((o) => (horiz ? o.y1 === o.y2 && o.y1 === c : o.x1 === o.x2 && o.x1 === c))
        .map((o) => ({ a: horiz ? Math.min(o.x1, o.x2) : Math.min(o.y1, o.y2), b: horiz ? Math.max(o.x1, o.x2) : Math.max(o.y1, o.y2) }))
        .filter((o) => o.b > a && o.a < b).sort((p, q) => p.a - q.a);
      const off = dir * (h2 + zt / 2), lo = c + off - zt / 2, hi = c + off + zt / 2;
      const seg = (s0, s1) => { if (s1 - s0 < 1e-6) return;
        if (horiz) box(s0, Math.min(lo, hi), s1, Math.max(lo, hi), 0, zc.alto, zMat);
        else box(Math.min(lo, hi), s0, Math.max(lo, hi), s1, 0, zc.alto, zMat); };
      let p0 = a; ops.forEach((o) => { seg(p0, o.a); p0 = o.b; }); seg(p0, b);
    });
  });

  // capa de muebles y elementos sueltos (cajas o cilindros), con nombre al pasar el raton
  const gU = new T.Group(); scene.add(gU);
  const muebles = [];
  (d.muebles || []).forEach((u) => {
    const mat = new T.MeshLambertMaterial({ color: u.color || 0xcccccc, transparent: u.opacidad !== undefined, opacity: u.opacidad === undefined ? 1 : u.opacidad });
    const w = u.x1 - u.x0, h = u.y1 - u.y0, dd = u.z1 - u.z0;
    const geo = u.forma === 'cil' ? new T.CylinderGeometry(Math.min(w, dd) / 2, Math.min(w, dd) / 2, h, 24) : new T.BoxGeometry(w, h, dd);
    const m = new T.Mesh(geo, mat);
    m.position.set((u.x0 + u.x1) / 2, (u.y0 + u.y1) / 2, (u.z0 + u.z1) / 2);
    m.userData.nombre = u.nombre;
    gU.add(m); muebles.push(m);
  });

  // capa tech: fuente, controlador, enchufe, cables y tira LED
  if (d.tech) {
    const k = d.tech; cur = gT;
    const cbox = (o, mat) => { const m = new T.Mesh(new T.BoxGeometry(o.w, o.h, o.d), mat); m.position.set(o.x, o.y, o.z); m.rotation.y = (o.rot || 0) * Math.PI / 180; gT.add(m); return m; };
    cbox(k.enchufe, new T.MeshLambertMaterial({ color: 0xf2f2f2 }));
    cbox(k.controlador, new T.MeshLambertMaterial({ color: 0xe8f5e9, emissive: 0x1d6b2a }));
    if (k.caja && d.modelos) {
      const ldr = new T.STLLoader();
      k.caja.modelos.forEach((m) => {
        if (!d.modelos[m.stl]) return;
        const g = ldr.parse(b64(d.modelos[m.stl]).buffer);
        const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ color: m.color, roughness: m.metal ? 0.35 : 0.55, metalness: m.metal ? 0.6 : 0, side: T.DoubleSide }));
        mesh.scale.setScalar(0.001);                 // STL en mm -> m
        mesh.rotation.y = (k.caja.rot || 0) * Math.PI / 180;   // giro sobre el eje vertical
        mesh.position.set(k.caja.x, k.caja.y, k.caja.z);   // x ancho, y alto, z desde la pared
        gT.add(mesh);
      });
    }
    const cabMat = new T.MeshLambertMaterial({ color: 0x15171a });
    k.cables.forEach((pts) => {
      const curve = new T.CatmullRomCurve3(pts.map((q) => new T.Vector3(q[0], q[1], q[2])));
      gT.add(new T.Mesh(new T.TubeGeometry(curve, 24, 0.006, 6, false), cabMat));
    });
    const ledMat = new T.MeshBasicMaterial({ color: 0xffe9b0 });
    k.leds.forEach((l) => {
      const hz = l.y1 === l.y2, ly = k.ledAltura || 0.025, w = 0.012;
      const a = hz ? Math.min(l.x1, l.x2) : Math.min(l.y1, l.y2), b = hz ? Math.max(l.x1, l.x2) : Math.max(l.y1, l.y2);
      const m = new T.Mesh(new T.BoxGeometry(hz ? b - a : w, w, hz ? w : b - a), ledMat);
      m.position.set(hz ? (a + b) / 2 : l.x1, ly, hz ? l.y1 : (a + b) / 2); gT.add(m);
    });
  }

  // ---- versiones: actual / transicion / ideal (elementos encima de la base comun) ----
  const verMat = {
    blanco: new T.MeshLambertMaterial({ color: 0xf4f4f1 }), techo: new T.MeshLambertMaterial({ color: dark ? 0xc9ced4 : 0xf1efea }),
    alu: new T.MeshLambertMaterial({ color: 0xc2c6c9 }), rejilla: new T.MeshLambertMaterial({ color: 0x6f7477 }),
    oscuro: new T.MeshLambertMaterial({ color: 0x1a1c1d }), halo: new T.MeshBasicMaterial({ color: 0xffd9a0 }),
    led: new T.MeshBasicMaterial({ color: 0xfff0d8 }), tira: new T.MeshBasicMaterial({ color: 0xffe3b5, side: T.DoubleSide })
  };
  const sala = (id) => { const r = d.estancias.find((e) => e.id === id); return { x0: r.x + t / 2, x1: r.x + r.w - t / 2, z0: r.y + t / 2, z1: r.y + r.h - t / 2 }; };
  const esquinas = (s, off) => [[s.x0 + off, s.z0 + off], [s.x1 - off, s.z0 + off], [s.x0 + off, s.z1 - off], [s.x1 - off, s.z1 - off]];
  const disco = (g, r, x, y, z, mat, alto = 0.006) => { const m = new T.Mesh(new T.CylinderGeometry(r, r, alto, 24), mat); m.position.set(x, y, z); g.add(m); return m; };
  const rrect = (p, x0, z0, w, h, r) => {
    p.moveTo(x0 + r, z0); p.lineTo(x0 + w - r, z0); p.quadraticCurveTo(x0 + w, z0, x0 + w, z0 + r);
    p.lineTo(x0 + w, z0 + h - r); p.quadraticCurveTo(x0 + w, z0 + h, x0 + w - r, z0 + h);
    p.lineTo(x0 + r, z0 + h); p.quadraticCurveTo(x0, z0 + h, x0, z0 + h - r);
    p.lineTo(x0, z0 + r); p.quadraticCurveTo(x0, z0, x0 + r, z0); return p;
  };
  const ELEMENTOS = {
    moldura(g, e) {
      const s = sala(e.sala), l = e.lado || 0.06, y0 = H - l;
      cur = g;
      box(s.x0, s.z0, s.x1, s.z0 + l, y0, H, verMat.blanco); box(s.x0, s.z1 - l, s.x1, s.z1, y0, H, verMat.blanco);
      box(s.x0, s.z0, s.x0 + l, s.z1, y0, H, verMat.blanco); box(s.x1 - l, s.z0, s.x1, s.z1, y0, H, verMat.blanco);
    },
    focos(g, e) {
      esquinas(sala(e.sala), e.sep || 0.85).forEach(([x, z], i) => {
        disco(g, 0.045, x, H - 0.005, z, verMat.alu, 0.01);
        const apagado = (e.fundidos || []).includes(i);
        disco(g, 0.03, x, H - 0.012, z, apagado ? verMat.oscuro : (e.luz === 'led' ? verMat.led : verMat.halo), 0.004);
      });
    },
    altavoces(g, e) {
      const s = sala(e.sala), y = e.y || H;
      esquinas(s, e.off || 0.09).slice(0, e.n || 4).forEach(([x, z]) => {
        if (e.montaje === 'caja') { cur = g; box(x - 0.08, z - 0.08, x + 0.08, z + 0.08, y - 0.12, y, verMat.blanco); disco(g, 0.055, x, y - 0.122, z, verMat.rejilla, 0.004); }
        else disco(g, 0.1, x, y - 0.003, z, verMat.rejilla);
      });
    },
    plafon(g, e) {
      const s = sala(e.sala), l = e.lado || 0.385, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
      cur = g; box(cx - l / 2, cz - l / 2, cx + l / 2, cz + l / 2, H - 0.06, H, verMat.blanco);
      box(cx - l / 2 + 0.015, cz - l / 2 + 0.015, cx + l / 2 - 0.015, cz + l / 2 - 0.015, H - 0.062, H - 0.06, verMat.led);
    },
    // Franja perimetral bajada con canto redondeado (bisel de la extrusion) y hueco central de esquinas curvas
    foseado(g, e) {
      const s = sala(e.sala), B = e.ancho || 0.4, yb = e.bajo || 2.33, gr = e.grueso || 0.1, bt = Math.min(0.035, gr / 3), core = gr - 2 * bt;
      const rc = Math.max(e.radio || 0.02, 0.02), W = s.x1 - s.x0, D = s.z1 - s.z0;
      const forma = new T.Shape();
      forma.moveTo(s.x0 + bt, s.z0 + bt); forma.lineTo(s.x1 - bt, s.z0 + bt); forma.lineTo(s.x1 - bt, s.z1 - bt); forma.lineTo(s.x0 + bt, s.z1 - bt); forma.lineTo(s.x0 + bt, s.z0 + bt);
      forma.holes.push(rrect(new T.Path(), s.x0 + B - bt, s.z0 + B - bt, W - 2 * B + 2 * bt, D - 2 * B + 2 * bt, rc + bt));
      const geo = new T.ExtrudeGeometry(forma, { depth: core, bevelEnabled: true, bevelThickness: bt, bevelSize: bt, bevelSegments: 6, curveSegments: 20 });
      geo.rotateX(Math.PI / 2); geo.translate(0, yb + gr - bt, 0);
      g.add(new T.Mesh(geo, verMat.techo));
      // tira LED encima de la franja, 6 cm por detras del canto
      const tl = 0.06, ani = rrect(new T.Shape(), s.x0 + B - tl - 0.012, s.z0 + B - tl - 0.012, W - 2 * B + 2 * tl + 0.024, D - 2 * B + 2 * tl + 0.024, rc + tl + 0.012);
      ani.holes.push(rrect(new T.Path(), s.x0 + B - tl + 0.012, s.z0 + B - tl + 0.012, W - 2 * B + 2 * tl - 0.024, D - 2 * B + 2 * tl - 0.024, rc + tl - 0.012));
      const ga = new T.ShapeGeometry(ani, 20); ga.rotateX(Math.PI / 2); ga.translate(0, yb + gr + 0.003, 0);
      g.add(new T.Mesh(ga, verMat.tira));
      // focos pequenos en la parte de abajo de la franja
      const m = B / 2, n = e.focos || 0;
      if (n) [[s.x0 + W / 3, s.z0 + m], [s.x0 + 2 * W / 3, s.z0 + m], [s.x0 + W / 3, s.z1 - m], [s.x0 + 2 * W / 3, s.z1 - m],
              [s.x0 + m, s.z0 + D / 3], [s.x0 + m, s.z0 + 2 * D / 3], [s.x1 - m, s.z0 + D / 3], [s.x1 - m, s.z0 + 2 * D / 3]].slice(0, n)
        .forEach(([x, z]) => { disco(g, 0.035, x, yb - 0.003, z, verMat.alu); disco(g, 0.024, x, yb - 0.007, z, verMat.led, 0.002); });
      if (e.altavoces) esquinas(s, 0.2).forEach(([x, z]) => disco(g, 0.1, x, yb - 0.003, z, verMat.rejilla));
    }
  };
  const versiones = (d.versiones && d.versiones.lista) || [];
  const gVer = {};
  versiones.forEach((v) => {
    const g = new T.Group(); scene.add(g); gVer[v.id] = g;
    (v.elementos || []).forEach((e) => { if (ELEMENTOS[e.tipo]) ELEMENTOS[e.tipo](g, e); });
    // techo de las salas con elementos: solo se ve desde abajo, así la vista desde arriba sigue abierta
    [...new Set((v.elementos || []).map((e) => e.sala).filter(Boolean))].forEach((id) => {
      const s = sala(id), p = new T.Mesh(new T.PlaneGeometry(s.x1 - s.x0, s.z1 - s.z0), verMat.techo);
      p.rotation.x = Math.PI / 2; p.position.set((s.x0 + s.x1) / 2, H, (s.z0 + s.z1) / 2); g.add(p);
    });
  });
  const barVer = $('ver'), info = $('verinfo');
  const elegirVersion = (id) => {
    versiones.forEach((v) => { gVer[v.id].visible = v.id === id; });
    if (barVer) barVer.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === id)));
    const v = versiones.find((x) => x.id === id);
    if (info && v) { info.textContent = v.nombre + ': ' + v.descripcion; info.style.display = 'block'; }
    try { localStorage.setItem('casa-version', id); } catch (e) { /* sin almacenamiento */ }
  };
  if (barVer && versiones.length) {
    versiones.forEach((v) => {
      const b = document.createElement('button'); b.textContent = v.nombre; b.dataset.v = v.id;
      b.onclick = () => elegirVersion(v.id); barVer.appendChild(b);
    });
    let ini = versiones[0].id;
    try { const g = localStorage.getItem('casa-version'); if (gVer[g]) ini = g; } catch (e) { /* idem */ }
    elegirVersion(ini);
  }

  // capa de medidas (cotas del boceto)
  const ink = dark ? '#e6e8eb' : '#1b1f24';
  const lineMat = new T.LineBasicMaterial({ color: dark ? 0x6ea0ff : 0x2563eb, depthTest: false });
  const label = (txt, wide) => {
    const cv = document.createElement('canvas'); cv.width = wide ? 768 : 256; cv.height = 80;
    const g = cv.getContext('2d');
    g.fillStyle = dark ? 'rgba(20,23,27,.85)' : 'rgba(255,255,255,.88)';
    g.fillRect(0, 0, cv.width, 80);
    g.fillStyle = ink; g.font = 'bold 44px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, cv.width / 2, 42);
    const sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(cv), depthTest: false }));
    sp.scale.set(wide ? 2.4 : 0.8, 0.25, 1); sp.renderOrder = 10;
    return sp;
  };
  (d.cotas || []).forEach((k) => {
    const y = 0.03, tk = 0.08, vert = k.x1 === k.x2;
    const P = (x, z) => new T.Vector3(x, y, z);
    const pts = [P(k.x1, k.y1), P(k.x2, k.y2)];
    pts.push(...(vert ? [P(k.x1 - tk, k.y1), P(k.x1 + tk, k.y1), P(k.x2 - tk, k.y2), P(k.x2 + tk, k.y2)]
                      : [P(k.x1, k.y1 - tk), P(k.x1, k.y1 + tk), P(k.x2, k.y2 - tk), P(k.x2, k.y2 + tk)]));
    const ln = new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), lineMat);
    ln.renderOrder = 9; gM.add(ln);
    const sp = label(k.texto); sp.position.set((k.x1 + k.x2) / 2, 0.2, (k.y1 + k.y2) / 2); gM.add(sp);
  });
  // capa de salas: ids de estancias y puertas (para identificarlas)
  d.estancias.forEach((r) => {
    const sp = label(r.id + ' - ' + r.nombre.split(' (')[0], true);
    sp.position.set(r.x + r.w / 2, 1.2, r.y + r.h / 2); gS.add(sp);
  });
  d.aberturas.forEach((o) => {
    const sp = label((o.tipo === 'puerta' ? '' : 'paso ') + o.id);
    sp.position.set((o.x1 + o.x2) / 2, 2.35, (o.y1 + o.y2) / 2); gS.add(sp);
  });
  [['lw', gW], ['lf', gF], ['lz', gZ], ['lu', gU], ['lt', gT], ['lm', gM], ['ls', gS]].forEach(([id, grp]) => {
    const b = $(id); if (!b) return;
    grp.visible = b.getAttribute('aria-pressed') !== 'false';   // estado inicial segun el HTML
    b.onclick = () => { grp.visible = !grp.visible; b.setAttribute('aria-pressed', grp.visible); };
  });

  // encuadre
  const xs = d.estancias.flatMap((r) => [r.x, r.x + r.w]);
  const ys = d.estancias.flatMap((r) => [r.y, r.y + r.h]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  controls.target.set(cx, 0, cz);
  const view3d = () => { camera.position.set(cx - span * 0.6, span * 0.9, cz + span * 1.0); camera.up.set(0, 1, 0); controls.update(); };
  const viewTop = () => { camera.position.set(cx, span * 1.8, cz + 0.001); controls.update(); };
  $('v3d').onclick = view3d; $('vtop').onclick = viewTop;
  view3d();

  // etiqueta al pasar sobre una estancia
  const ray = new T.Raycaster(), mouse = new T.Vector2(), tip = $('tip');
  canvas.addEventListener('pointermove', (ev) => {
    mouse.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = (gU.visible && ray.intersectObjects(muebles)[0]) || ray.intersectObjects(floors)[0];
    tip.style.display = hit ? 'block' : 'none';
    if (hit) tip.textContent = hit.object.userData.nombre;
  });

  const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize();
  (function loop() { controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); })();
}
