// 3D F1 car built from code. Local frame: x forward (nose at +x), y up, z to the
// driver's right; origin at the centre of gravity, ground at y = 0. Dimensions follow
// a current F1 car: 5.6 m long, 2.0 m wide, 3.6 m wheelbase, 18 inch wheels.
(function (G) {
  'use strict';
  const F1 = G.F1;

  // Loft: superelliptic cross-sections along x. stations: {x, w, h, y, z}
  // Catmull-Rom resampling of the stations so the surface curves smoothly between them
  // (a gloss clear coat shows every facet as a band in the reflection otherwise).
  function smoothStations(st, sub) {
    const out = [], keys = ['x', 'w', 'h', 'y', 'z'];
    const at = (i, k) => (st[Math.max(0, Math.min(st.length - 1, i))][k] || 0);
    for (let i = 0; i < st.length - 1; i++) for (let q = 0; q < sub; q++) {
      const t = q / sub, o = {};
      for (const k of keys) {
        const p0 = at(i - 1, k), p1 = at(i, k), p2 = at(i + 1, k), p3 = at(i + 2, k);
        o[k] = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
      }
      o.w = Math.max(0.01, o.w); o.h = Math.max(0.01, o.h);
      out.push(o);
    }
    out.push(Object.assign({ z: 0 }, st[st.length - 1]));
    return out;
  }

  function loft(stations, segs, colorAt, n = 2.6) {
    stations = smoothStations(stations, 4);
    segs = Math.max(segs, 36);
    const pos = [], col = [], idx = [];
    const c = new THREE.Color();
    stations.forEach((st, si) => {
      for (let k = 0; k < segs; k++) {
        const a = k / segs * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const px = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n) * st.w / 2;
        const py = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n) * st.h / 2;
        pos.push(st.x, st.y + py, (st.z || 0) + px);
        c.set(colorAt(si / (stations.length - 1), sa, ca));
        col.push(c.r, c.g, c.b);
      }
    });
    const S = stations.length;
    // Winding must face outward. That depends on which way the stations run along x:
    // listed nose-to-tail (x falling), the natural order would point every face inward.
    const rev = stations[0].x > stations[S - 1].x;
    for (let si = 0; si < S - 1; si++) for (let k = 0; k < segs; k++) {
      const a = si * segs + k, b = si * segs + (k + 1) % segs, d = (si + 1) * segs + k, e = (si + 1) * segs + (k + 1) % segs;
      if (rev) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
    }
    // end caps
    for (const [si, first] of [[0, true], [S - 1, false]]) {
      const ci = pos.length / 3, st = stations[si];
      pos.push(st.x, st.y, st.z || 0);
      c.set(colorAt(si / (S - 1), 0, 1)); col.push(c.r, c.g, c.b);
      for (let k = 0; k < segs; k++) {
        const a = si * segs + k, b = si * segs + (k + 1) % segs;
        if (first !== rev) idx.push(ci, b, a); else idx.push(ci, a, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    return g;
  }

  function beam(p1, p2, r) {
    const a = new THREE.Vector3(...p1), b = new THREE.Vector3(...p2);
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r, r, len, 6);
    const m = new THREE.Matrix4();
    const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    m.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    return g;
  }

  function merge(geos) {
    // merge non-indexed copies (enough for static car parts)
    const parts = geos.map(g => (g.index ? g.toNonIndexed() : g));
    let n = 0; for (const g of parts) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    for (const g of parts) {
      if (!g.attributes.normal) g.computeVertexNormals();
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      o += g.attributes.position.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  }

  const shared = {};
  function mats() {
    if (shared.carbon) return shared;
    const T = F1.R3T, cf = T.carbon();
    const weave = (rep, o) => {
      const m = cf.map.clone(), nm = cf.normal.clone();
      m.repeat.set(rep, rep); nm.repeat.set(rep, rep); m.needsUpdate = nm.needsUpdate = true;
      return Object.assign({ map: m, normalMap: nm, normalScale: new THREE.Vector2(0.35, 0.35) }, o);
    };
    // carbon fibre: the weave is resin-filled, so a dielectric base under a clear resin coat
    shared.carbon = new THREE.MeshPhysicalMaterial(weave(14, { roughness: 0.5, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
    shared.floor = new THREE.MeshPhysicalMaterial(weave(14, { roughness: 0.62, metalness: 0, color: 0x9a9a9a }));
    shared.carbonGloss = new THREE.MeshPhysicalMaterial(weave(6, { roughness: 0.4, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04 }));
    // slick tyre: dark rubber, fairly rough, a faint sheen once warm
    shared.tyre = new THREE.MeshPhysicalMaterial({ color: 0x1c1c1e, roughness: 0.78, metalness: 0, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x303034) });
    if (T.has('rubber')) {
      shared.tyre.normalMap = T.photo('rubber_n', [10, 1], false); shared.tyre.normalScale.set(0.35, 0.35);
      shared.tyre.roughnessMap = T.photo('rubber_arm', [10, 1], false);
    }
    shared.sidewall = new THREE.MeshStandardMaterial({ map: T.sidewall(), roughness: 0.85, metalness: 0 });
    // forged magnesium rims, painted satin anthracite
    shared.rim = new THREE.MeshPhysicalMaterial({ color: 0x24272b, roughness: 0.38, metalness: 0.85, clearcoat: 0.3, clearcoatRoughness: 0.3 });
    // titanium halo, painted gloss black
    shared.halo = new THREE.MeshPhysicalMaterial({ color: 0x0a0b0c, roughness: 0.4, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.12 });
    // iridium visor: thin-film interference gives the blue-gold shift
    shared.visor = new THREE.MeshPhysicalMaterial({ color: 0x0b0d10, roughness: 0.06, metalness: 0.7, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [250, 550] });
    shared.mirror = new THREE.MeshStandardMaterial({ color: 0x9aa4ae, roughness: 0.05, metalness: 1 });
    shared.cockpit = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.9 });
    return shared;
  }

  const teamCache = new Map();
  const FINISH = { vanta: 'satin', ferro: 'gloss', meridian: 'satin', halcyon: 'gloss', norrland: 'satin', solenne: 'gloss', kodiak: 'satin', tessera: 'gloss', brightwater: 'gloss', aurex: 'satin' };

  function teamParts(team) {
    if (teamCache.has(team.id)) return teamCache.get(team.id);
    const M = mats();
    const base = team.base, acc = team.accent, third = team.third;
    const dark = '#16181c';
    // Livery finish: modern cars run either a satin (matte) wrap to save weight or a gloss
    // clear-coated paint. Both are dielectric base coats; the difference is the clear coat.
    const finish = FINISH[team.id] === 'satin'
      ? { roughness: 0.5, metalness: 0, clearcoat: 0.2, clearcoatRoughness: 0.5 }
      : { roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 };
    const paint = new THREE.MeshPhysicalMaterial(Object.assign({ vertexColors: true }, finish));
    const accMat = new THREE.MeshPhysicalMaterial(Object.assign({ color: new THREE.Color(acc) }, finish));
    const baseMat = new THREE.MeshPhysicalMaterial(Object.assign({ color: new THREE.Color(base) }, finish));
    const helmetMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(third), roughness: 0.25, metalness: 0.1, clearcoat: 1 });

    // monocoque, nose and engine cover: accent stripe along the spine
    const chassis = loft([
      { x: 2.95, w: 0.16, h: 0.11, y: 0.31 },
      { x: 2.55, w: 0.26, h: 0.18, y: 0.34 },
      { x: 1.95, w: 0.38, h: 0.28, y: 0.4 },
      { x: 1.3, w: 0.5, h: 0.4, y: 0.46 },
      { x: 0.85, w: 0.62, h: 0.48, y: 0.5 },
      { x: 0.2, w: 0.7, h: 0.5, y: 0.52 },
      { x: -0.35, w: 0.66, h: 0.66, y: 0.6 },
      { x: -0.75, w: 0.56, h: 0.64, y: 0.6 },
      { x: -1.35, w: 0.44, h: 0.5, y: 0.54 },
      { x: -1.95, w: 0.26, h: 0.34, y: 0.46 },
      { x: -2.35, w: 0.14, h: 0.2, y: 0.42 },
    ], 22, (t, sa) => (sa > 0.82 && t > 0.05 && t < 0.92 ? acc : sa < -0.55 ? dark : base));

    // sidepods with an undercut: carbon below, base above, accent sweep through the middle
    const pod = side => loft([
      { x: 0.42, w: 0.4, h: 0.3, y: 0.4, z: 0.6 * side },
      { x: 0.22, w: 0.52, h: 0.4, y: 0.42, z: 0.66 * side },
      { x: -0.3, w: 0.54, h: 0.42, y: 0.42, z: 0.64 * side },
      { x: -0.95, w: 0.42, h: 0.36, y: 0.4, z: 0.54 * side },
      { x: -1.5, w: 0.26, h: 0.28, y: 0.36, z: 0.4 * side },
      { x: -1.95, w: 0.12, h: 0.18, y: 0.33, z: 0.28 * side },
    ], 18, (t, sa) => (sa < -0.25 ? dark : sa > 0.05 && sa < 0.45 && t < 0.8 ? acc : base), 2.3);

    // airbox and roll hoop rising behind the helmet, blending into the engine cover
    const airbox = loft([
      { x: 0.06, w: 0.2, h: 0.16, y: 0.93 },
      { x: -0.12, w: 0.3, h: 0.26, y: 0.95 },
      { x: -0.5, w: 0.3, h: 0.26, y: 0.9 },
      { x: -0.95, w: 0.22, h: 0.2, y: 0.82 },
      { x: -1.45, w: 0.1, h: 0.1, y: 0.72 },
    ], 16, (t, sa) => (sa > 0.7 ? acc : base));
    const intake = new THREE.CircleGeometry(0.075, 14); intake.scale(1, 1.25, 1); intake.rotateY(Math.PI / 2); intake.translate(0.065, 0.94, 0);
    // floor and plank
    const floorShape = new THREE.Shape();
    [[1.2, -0.42], [0.8, -0.98], [-1.2, -0.98], [-1.75, -0.62], [-1.75, 0.62], [-1.2, 0.98], [0.8, 0.98], [1.2, 0.42]].forEach(([x, z], k) => (k ? floorShape.lineTo(x, z) : floorShape.moveTo(x, z)));
    const floor = new THREE.ExtrudeGeometry(floorShape, { depth: 0.035, bevelEnabled: false });
    floor.rotateX(Math.PI / 2); floor.translate(0, 0.085, 0);

    // front wing: main plane, two flaps, endplates
    const fw = merge([
      box(0.3, 0.025, 1.9, 2.74, 0.1, 0),
      box(0.18, 0.02, 1.62, 2.66, 0.15, 0, 0, 0, 0.32),
      box(0.15, 0.02, 1.5, 2.58, 0.2, 0, 0, 0, 0.5),
    ]);
    const fwEnd = merge([box(0.42, 0.24, 0.025, 2.7, 0.17, -0.96), box(0.42, 0.24, 0.025, 2.7, 0.17, 0.96)]);
    const nosePylon = merge([box(0.3, 0.16, 0.05, 2.65, 0.2, -0.12), box(0.3, 0.16, 0.05, 2.65, 0.2, 0.12)]);

    // rear wing: endplates, main plane, beam wing, pylon; the DRS flap is separate
    const rwEnd = merge([box(0.62, 0.62, 0.025, -2.42, 0.78, -0.52), box(0.62, 0.62, 0.025, -2.42, 0.78, 0.52)]);
    const rwMain = merge([box(0.32, 0.03, 1.02, -2.42, 0.86, 0, 0, 0, -0.12), box(0.22, 0.025, 0.8, -2.3, 0.42, 0, 0, 0, -0.2), box(0.12, 0.42, 0.06, -2.36, 0.62, 0)]);
    const flapGeo = box(0.24, 0.022, 1.02, 0, 0, 0, 0, 0, -0.55); // pivots about its leading edge

    // engine-cover fin (number goes on it), cockpit, mirrors
    const fin = box(1.2, 0.2, 0.02, -1.25, 0.86, 0);
    const cockpit = loft([{ x: 0.75, w: 0.36, h: 0.06, y: 0.77 }, { x: 0.15, w: 0.5, h: 0.08, y: 0.78 }, { x: -0.18, w: 0.42, h: 0.06, y: 0.79 }], 14, () => '#050506');
    const mirrors = merge([box(0.07, 0.05, 0.12, 0.82, 0.66, -0.47), box(0.07, 0.05, 0.12, 0.82, 0.66, 0.47), beam([0.82, 0.6, -0.3], [0.82, 0.66, -0.42], 0.012), beam([0.82, 0.6, 0.3], [0.82, 0.66, 0.42], 0.012)]);

    // halo
    const pillar = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.98, 0.56, 0), new THREE.Vector3(0.86, 0.78, 0), new THREE.Vector3(0.7, 0.89, 0)]), 8, 0.03, 6);
    const hoop = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.08, 0.66, -0.31), new THREE.Vector3(0.18, 0.86, -0.3), new THREE.Vector3(0.52, 0.91, -0.19), new THREE.Vector3(0.7, 0.89, 0),
      new THREE.Vector3(0.52, 0.91, 0.19), new THREE.Vector3(0.18, 0.86, 0.3), new THREE.Vector3(-0.08, 0.66, 0.31)]), 24, 0.032, 6);

    // suspension: upper and lower wishbones plus a push/pull rod per corner
    const sus = [];
    for (const [wx, wz, inner] of [[1.96, 0.8, 0.28], [-1.62, 0.78, 0.3]]) for (const sd of [-1, 1]) {
      sus.push(beam([wx + 0.25, 0.48, inner * sd], [wx, 0.46, (wz - 0.12) * sd], 0.016));
      sus.push(beam([wx - 0.3, 0.46, inner * sd], [wx, 0.46, (wz - 0.12) * sd], 0.016));
      sus.push(beam([wx + 0.25, 0.26, inner * sd], [wx, 0.26, (wz - 0.12) * sd], 0.016));
      sus.push(beam([wx - 0.3, 0.26, inner * sd], [wx, 0.26, (wz - 0.12) * sd], 0.016));
      sus.push(beam([wx - 0.1, 0.5, inner * sd], [wx, 0.28, (wz - 0.14) * sd], 0.014));
    }
    const suspension = merge(sus);
    const helmet = new THREE.SphereGeometry(0.135, 18, 12); helmet.translate(0.27, 0.76, 0);
    const visor = new THREE.SphereGeometry(0.138, 18, 8, -0.9, 1.8, 1.2, 0.45); visor.translate(0.27, 0.76, 0);
    const rainLight = box(0.04, 0.07, 0.11, -2.66, 0.36, 0);

    const parts = {
      paint, accMat, baseMat, helmetMat,
      list: [
        [chassis, paint, true], [pod(1), paint, true], [pod(-1), paint, true], [airbox, paint, true], [intake, M.cockpit, false],
        [floor, M.floor, true], [fw, baseMat, true], [fwEnd, accMat, false], [nosePylon, M.carbon, false],
        [rwEnd, baseMat, true], [rwMain, M.carbonGloss, true], [fin, baseMat, false], [cockpit, M.cockpit, false],
        [mirrors, M.carbonGloss, false], [pillar, M.halo, true], [hoop, M.halo, true], [suspension, M.carbon, false],
        [helmet, helmetMat, false], [visor, M.visor, false],
      ],
      flapGeo, rainLight,
    };
    teamCache.set(team.id, parts);
    return parts;
  }

  // wheel geometry (shared): tyre, rim, compound stripe on the outer sidewall
  const wheelGeo = {};
  function wheelParts(width) {
    if (wheelGeo[width]) return wheelGeo[width];
    const R = 0.36;
    const tyre = new THREE.CylinderGeometry(R, R, width, 30, 1, false); tyre.rotateX(Math.PI / 2);
    // rounded shoulders: torus at each sidewall edge
    const sh1 = new THREE.TorusGeometry(R - 0.035, 0.035, 8, 30); sh1.translate(0, 0, width / 2 - 0.035);
    const sh2 = new THREE.TorusGeometry(R - 0.035, 0.035, 8, 30); sh2.translate(0, 0, -width / 2 + 0.035);
    const rim = new THREE.CylinderGeometry(0.25, 0.25, width + 0.012, 24); rim.rotateX(Math.PI / 2);
    const stripe = new THREE.TorusGeometry(0.29, 0.011, 6, 36); stripe.translate(0, 0, width / 2 + 0.004);
    const stripe2 = new THREE.TorusGeometry(0.29, 0.011, 6, 36); stripe2.translate(0, 0, -width / 2 - 0.004);
    const spokes = merge([0, 1, 2, 3, 4].map(k => box(0.03, 0.4, 0.015, 0, 0, width / 2 + 0.008, 0, 0, k * Math.PI / 5)));
    const sw1 = new THREE.RingGeometry(0.252, 0.358, 48, 1); sw1.translate(0, 0, width / 2 + 0.002);
    const sw2 = new THREE.RingGeometry(0.252, 0.358, 48, 1); sw2.rotateY(Math.PI); sw2.translate(0, 0, -width / 2 - 0.002);
    return (wheelGeo[width] = { tyre: merge([tyre, sh1, sh2]), rim, stripe: merge([stripe, stripe2]), spokes, side: merge([sw1, sw2]) });
  }

  const compoundMats = {};
  function compoundMat(id) {
    const col = { S: 0xff2d2d, M: 0xffd400, H: 0xf2f2f2 }[id] || 0xffd400;
    // the compound band is paint on the rubber: satin, a little dulled by dust, never glowing
    return compoundMats[id] || (compoundMats[id] = new THREE.MeshStandardMaterial({ color: new THREE.Color(col).multiplyScalar(0.82), roughness: 0.68, metalness: 0 }));
  }

  function makeWheel(width, comp) {
    const M = mats(), W = wheelParts(width);
    const g = new THREE.Group();
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(W.tyre, M.tyre); tyre.castShadow = true;
    const rim = new THREE.Mesh(W.rim, M.rim);
    const spokes = new THREE.Mesh(W.spokes, M.rim);
    const stripe = new THREE.Mesh(W.stripe, compoundMat(comp));
    const side = new THREE.Mesh(W.side, M.sidewall);
    spin.add(tyre, side, rim, spokes, stripe);
    g.add(spin);
    g.userData = { spin, stripe };
    return g;
  }

  // A complete car: body group + four wheels + DRS flap + rain light
  function makeCar(team, num, comp) {
    const P = teamParts(team);
    const root = new THREE.Group();
    for (const [geo, mat, shadow] of P.list) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = shadow; m.receiveShadow = true;
      root.add(m);
    }
    // number on the fin
    const numTex = F1.R3T.number(num, team.accent === '#121212' ? '#121212' : '#ffffff');
    const numMat = new THREE.MeshStandardMaterial({ map: numTex, transparent: true, depthWrite: false, roughness: 0.4 });
    for (const sd of [-1, 1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.21), numMat);
      pl.position.set(-1.2, 0.87, 0.012 * sd);
      if (sd < 0) pl.rotation.y = Math.PI;
      root.add(pl);
    }
    const flapPivot = new THREE.Group();
    flapPivot.position.set(-2.32, 0.99, 0);
    const flap = new THREE.Mesh(P.flapGeo, P.baseMat); flap.position.set(-0.1, 0, 0); flap.castShadow = true;
    flapPivot.add(flap);
    root.add(flapPivot);
    const rainMat = new THREE.MeshStandardMaterial({ color: 0x400808, emissive: 0xff2010, emissiveIntensity: 0 });
    const rain = new THREE.Mesh(P.rainLight, rainMat);
    root.add(rain);
    const wheels = [];
    for (const [x, z, w, front] of [[1.96, -0.8, 0.305, 1], [1.96, 0.8, 0.305, 1], [-1.62, -0.78, 0.405, 0], [-1.62, 0.78, 0.405, 0]]) {
      const wh = makeWheel(w, comp);
      wh.position.set(x, 0.36, z);
      wh.userData.front = !!front;
      root.add(wh);
      wheels.push(wh);
    }
    root.userData = { wheels, flapPivot, rainMat, spin: 0, comp };
    return root;
  }

  function setCompound(root, comp) {
    if (root.userData.comp === comp) return;
    root.userData.comp = comp;
    if (root.userData.tyComp && F1.R3Tyre) root.userData.tyComp.value.copy(F1.R3Tyre.compColor(comp)); // (the 2026 tyre's painted markings)
    for (const w of root.userData.wheels) for (const s of w.userData.stripes || [w.userData.stripe]) s.material = compoundMat(comp);
  }
  // ---------- the 2026 cars (tools/car_prep26.mjs, decoded by js/carmodels.js) ----------
  // Each team races its own car, built from a downloaded model (see CREDITS.md) with all of
  // its own materials and textures. A car file holds two detail levels of the body and the
  // wheels, a one-mesh far level with the textures baked into vertex colours, and the steering
  // wheel in its own frame. A team may run its car in other colours (team.hue: a hue turn in
  // degrees applied to every textured surface).
  // The rim's own pieces that the car files list as not turning. The prep tool (tools/car_prep26.mjs
  // spinsWith) takes a piece as turning only if it is round about the axle by itself, so the spokes,
  // bolts and valve, each of them off the axle, stood still while the rim's barrel and the tyre
  // turned. Every piece in the rim's material belongs to the rim: at full detail (the level where a
  // turning wheel shows) they move into the turning parts, in the wheel's own cambered frame. Done
  // before retyre, so the 2026 tyre's width change takes them along with the rest of the rim.
  const isRimMat = n => /wheel_hub|_wheel(\.|$)/i.test(n);
  function respin(MD) {
    const L = MD.lods[0], q = new THREE.Quaternion();
    for (const W of Object.values(L.wheels)) {
      const move = W.hub.filter(p => isRimMat(MD.mats[p.m].name || ''));
      if (!move.length) continue;
      q.fromArray(W.q).invert(); // (hub parts hang in the wheel's upright frame, turning ones in the cambered one)
      W.hub = W.hub.filter(p => !move.includes(p));
      // (joined to the turning part of the same material where there is one: a draw, not two)
      for (const p of move) {
        const g = p.G.clone().applyQuaternion(q), k = W.parts.findIndex(x => x.m === p.m);
        const j = k < 0 ? null : joinGeo(W.parts[k].G, g);
        if (j) W.parts[k] = { G: j, m: p.m }; else { g.computeBoundingSphere(); W.parts.push({ G: g, m: p.m }); }
      }
    }
  }
  // two indexed geometries with the same attributes as one
  function joinGeo(a, b) {
    const g = new THREE.BufferGeometry(), na = a.attributes.position.count;
    for (const k in a.attributes) {
      const A = a.attributes[k], B = b.attributes[k];
      if (!B) return null;
      const arr = new A.array.constructor(A.array.length + B.array.length);
      arr.set(A.array, 0); arr.set(B.array, A.array.length);
      g.setAttribute(k, new THREE.BufferAttribute(arr, A.itemSize, A.normalized));
    }
    const ia = a.index.array, ib = b.index.array, n = na + b.attributes.position.count;
    const idx = n > 65535 ? new Uint32Array(ia.length + ib.length) : new Uint16Array(ia.length + ib.length);
    idx.set(ia, 0); for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + na;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return g;
  }
  // The 2026 tyre (js/r3-tyre.js) in place of each model's own, at every detail level: the model's
  // tyre meshes go, and the rest of the spinning wheel (rim, cover, disc) is narrowed about its
  // middle to the new width, its face a little inside the sidewall's bulge. The bead sits where the
  // model's did, behind the rim's flange. Debug: G.__oldTyres (before a car is first built).
  const RIM_R = 0.2455; // (an 18 inch rim's bead seat, 228.6 mm, and its flange, about 17 mm)
  function retyre(MD) {
    const T = F1.R3Tyre;
    if (!T || G.__oldTyres) return;
    const ti = MD.mats.length, v = new THREE.Vector3();
    MD.mats.push(T.material());
    MD.meta = Object.assign({}, MD.meta, { mats: MD.meta.mats.concat([{ n: 'tyre26', c: [1, 1, 1, 1], a: 'O' }]) });
    const sets = MD.lods.map((L, k) => [L, k]).concat(MD.farL ? [[MD.farL, 2]] : []);
    for (const [L, lvl] of sets) for (const key of Object.keys(L.wheels)) {
      const W = L.wheels[key], old = W.parts.filter(p => isTyre(MD, p.m));
      if (!old.length) continue;
      let rb = 1e9, hwOld = 0;
      for (const p of old) {
        const P = p.G.attributes.position;
        for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); rb = Math.min(rb, Math.hypot(v.x, v.y)); hwOld = Math.max(hwOld, Math.abs(v.z)); }
      }
      // (the 2026 rules' 18 inch rim: its flange's edge, where the tyre's sidewall meets it, at
      // RIM_R. Some models' rims were drawn about 3% small, their flange at 238 mm: their rim, cover
      // and disc are scaled out to it, so every tyre sits on the same rim)
      const S = T.SIZE[key[0]], k = (S.hw - 0.012) / hwOld, kr = Math.abs(RIM_R / rb - 1) > 0.004 ? RIM_R / rb : 1;
      W.parts = W.parts.filter(p => !isTyre(MD, p.m)).map(p => { const g = p.G.clone(); g.scale(kr, kr, k); return { G: g, m: p.m }; });
      // (each wheel its own copy: its wear attribute marks which wheel it is)
      W.parts.push({ G: T.geometry(S.R, S.hw, kr === 1 ? rb : RIM_R, S.hw - 0.02, lvl).clone(), m: ti });
      W.r = S.R; W.w = S.hw * 2;
    }
    MD.retyred = true;
  }
  // Pieces of a model's own steering wheel that are taken off (owner 2026-12-03): on the Mercedes
  // (w17), the two round knobs on stems on top of the wheel behind its face, and the small dark
  // part standing 2 cm proud of the display. In the wheel's frame (x right, y up, z toward the
  // driver): a material dropped whole, and boxes that drop every separate piece lying wholly inside.
  const SW_DROP = { w17: { mats: /^generics\.007$/, boxes: [[-0.045, 0.068, -0.035, 0.045, 0.09, -0.015]] } };
  function dropSwParts(id, meta, parts) {
    const D = SW_DROP[id];
    if (!D) return parts;
    return parts.filter(p => !(D.mats && D.mats.test(meta.mats[p.m].n))).map(p => {
      const G = p.G, P = G.attributes.position, I = G.index;
      if (!I || !D.boxes) return p;
      // pieces: triangles joined through shared corners (corners matched by position, 0.5 mm)
      const ids = new Map(), par = [], vid = new Int32Array(P.count);
      const f = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
      for (let i = 0; i < P.count; i++) {
        const k = Math.round(P.getX(i) * 2000) + ',' + Math.round(P.getY(i) * 2000) + ',' + Math.round(P.getZ(i) * 2000);
        if (!ids.has(k)) { ids.set(k, par.length); par.push(par.length); }
        vid[i] = ids.get(k);
      }
      for (let t = 0; t < I.count; t += 3) { const r = f(vid[I.getX(t)]); par[f(vid[I.getX(t + 1)])] = r; par[f(vid[I.getX(t + 2)])] = r; }
      const bb = new Map();
      for (let i = 0; i < P.count; i++) {
        const r = f(vid[i]); let b = bb.get(r);
        if (!b) bb.set(r, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.min(b[2], z); b[3] = Math.max(b[3], x); b[4] = Math.max(b[4], y); b[5] = Math.max(b[5], z);
      }
      const inside = b => D.boxes.some(q => b[0] >= q[0] && b[1] >= q[1] && b[2] >= q[2] && b[3] <= q[3] && b[4] <= q[4] && b[5] <= q[5]);
      const gone = new Set([...bb].filter(([, b]) => inside(b)).map(([r]) => r));
      if (!gone.size) return p;
      const keep = [];
      for (let t = 0; t < I.count; t += 3) if (!gone.has(f(vid[I.getX(t)]))) keep.push(I.getX(t), I.getX(t + 1), I.getX(t + 2));
      const g = G.clone(); g.setIndex(keep);
      return { G: g, m: p.m };
    });
  }
  const built = new Map(); // car id + hue -> shared geometries and materials
  function modelFor(team) {
    const id = team && team.car, CM = F1.CarModels;
    if (!id || !CM || !CM.has(id)) return null;
    const key = id + '|' + (team.hue || 0);
    if (built.has(key)) return built.get(key);
    const C = CM.get(id), meta = C.meta;
    const mats = meta.mats.map(o => carMat(o, C, team.hue || 0, bodyU(key)));
    const part = p => ({ G: C.geo(p), m: p.m });
    const MD = {
      id, key, C, meta, mats, hue: team.hue || 0,
      lods: meta.lods.map(L => ({
        body: L.body.map(part),
        wheels: Object.fromEntries(Object.entries(L.wheels).map(([k, w]) => [k, { c: w.c, r: w.r, w: w.w, q: w.q || [0, 0, 0, 1], parts: w.parts.map(part), hub: (w.hub || []).map(part) }])),
      })),
      farL: meta.farL ? { body: meta.farL.body.map(part), wheels: Object.fromEntries(Object.entries(meta.farL.wheels).map(([k, w]) => [k, { c: w.c, r: w.r, w: w.w, q: w.q || [0, 0, 0, 1], parts: w.parts.map(part), hub: (w.hub || []).map(part) }])) } : null,
      sw: meta.sw, swParts: dropSwParts(id, meta, meta.sw.parts.map(part)),
      // the tail light (flashes with the pit limiter and in the rain)
      rear: meta.mats.findIndex(o => /rear_light|rtt_light/i.test(o.n)),
    };
    respin(MD);
    retyre(MD);
    MD.grip = gripOf(MD.swParts);
    MD.hole = HOLE_AT[id] || (MD.grip ? holeOf(MD.swParts, MD.grip) : null);
    MD.thumb = handPose(id) ? THUMB.slice(0, 3).concat(handPose(id).thumb) : thumbFor(MD);
    built.set(key, MD);
    return MD;
  }
  // Where the hands close on this car's own steering wheel (wheel frame: x right, y up, z toward
  // the driver). The grips are the outer bars at the wheel's middle height and they stand back
  // toward the driver from the wheel's centre, by a different amount on every car; a hand put on
  // the centre plane sinks into the wheel body. From the vertices in a band at the grips' height:
  // the outer edge and the grip's back face near that edge; the hand's grip axis goes a bar's
  // half thickness inside both.
  function gripOf(parts) {
    // the grip bar runs the height of the hand; a knob or a thumbwheel beside it sticks out over
    // a few centimetres only. So the outer edge is the median, over 5 mm slices from 6 cm below
    // the middle to 3 cm above it, of each slice's outermost point
    const S0 = -0.06, S = 0.005, NS = 18, slice = new Float32Array(NS), pts = [], v = new THREE.Vector3();
    for (const p of parts) {
      const a = p.G.attributes.position;
      for (let i = 0; i < a.count; i++) {
        v.fromBufferAttribute(a, i);
        const x = Math.abs(v.x), k = Math.floor((v.y - S0) / S);
        if (x < 0.07 || k < 0 || k >= NS) continue;
        slice[k] = Math.max(slice[k], x);
        pts.push(x, v.y, v.z);
      }
    }
    const filled = Array.from(slice).filter(x => x > 0).sort((a, b) => a - b);
    if (filled.length < 6) return null;
    const outer = filled[Math.floor(filled.length / 2)];
    // the grip's back face, toward the driver, just inside that edge at the hands' height
    const zs = [];
    for (let i = 0; i < pts.length; i += 3) if (pts[i] > outer - 0.035 && pts[i] <= outer + 0.003 && pts[i + 1] > -0.042 && pts[i + 1] < 0) zs.push(pts[i + 2]);
    if (zs.length < 10) return null;
    zs.sort((a, b) => a - b);
    const back = zs[Math.floor(zs.length * 0.9)];
    return [outer - 0.018, -0.01, back - 0.022];
  }
  // What a model material is, from its name: the surface values these models came with were
  // set for another renderer's shading (painted bodywork 50 to 100 per cent metallic, mirror
  // carbon, metal tyre sidewalls), so each kind of surface gets physically sound values here.
  // The textures (liveries, logos, carbon weave, tyre lettering) are kept as they are.
  function surface(n) {
    // (2026-12-21: only the rear-view mirror faces are mirrors. The models' glass.* materials are the
    // windscreen deflector and the mirror heads' lenses, and sf26's mirrorlight is a lamp: as chrome they
    // were dark half-clear mirrors)
    if (/mirror/i.test(n) && !/light/i.test(n)) return 'mirror';
    if (/^glass/i.test(n)) return 'glass';
    if (/chrome(?!_ao)/i.test(n)) return 'chrome';
    if (/tyre|tire|tread|sidewall/i.test(n)) return 'tyre';
    if (/wheel_hub|_wheel(\.|$)/i.test(n)) return 'rim';
    if (/disc/i.test(n)) return 'disc';
    if (/lcd|led|kers|indicator|revs|whitelight|tag_|light/i.test(n)) return 'lamp';
    if (/cinture|cockpit|black_s|^black|negro|plastic|foam|chrome_ao/i.test(n)) return 'trim';
    if (/carbon|steeringwhee|_sw(\.|$)|^sw_/i.test(n)) return 'carbon';
    return 'paint'; // liveries, decals, details, generics, numbers, the T-cam pod
  }
  const SURF = {
    // gloss livery: a dielectric base coat under a clear coat (a touch satin, its sky reflection a
    // little under full: a race car's coat is dulled by dust, wax haze and fine wear)
    paint: { metalness: 0, roughness: 0.47, clearcoat: 1, clearcoatRoughness: 0.085, envMapIntensity: 0.88 },
    // carbon fibre: resin-filled weave under a clear resin coat
    carbon: { metalness: 0, roughness: 0.49, clearcoat: 0.6, clearcoatRoughness: 0.21, envMapIntensity: 0.88 },
    tyre: { metalness: 0, roughness: 0.86 },
    rim: { metalness: 0.75, roughness: 0.36, clearcoat: 0.3, clearcoatRoughness: 0.3 },
    disc: { metalness: 0.6, roughness: 0.55 },
    chrome: { metalness: 1, roughness: 0.28 },
    mirror: { metalness: 1, roughness: 0.04 },
    glass: { metalness: 0, roughness: 0.05 },
    trim: { metalness: 0, roughness: 0.82 },
    lamp: { metalness: 0, roughness: 0.4 },
  };
  // The cockpit opening, in the car frame (the cars are placed so their steering wheels line up,
  // so their cockpits do too): the driver sits in a deep, narrow well that the sky and the sun's
  // bounce barely reach. Inside it the light from the sky and the surroundings fades with depth
  // below the rim, and the inboard faces of the painted bodywork read as the bare, matte carbon
  // of a real tub, as on the earlier car.
  const CK_REGION = 'step(-0.12, cP.x) * step(cP.x, 1.15) * step(abs(cP.z), 0.34) * step(0.16, cP.y) * step(cP.y, 0.83)';
  function cockpitPatch(sh, paint) {
    sh.vertexShader = 'varying vec3 cP; varying vec3 cN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  cP = position; cN = normal;');
    sh.fragmentShader = 'varying vec3 cP; varying vec3 cN; uniform float uCkAlb; uniform float uCkAO;\n' + sh.fragmentShader;
    if (paint) sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '  float ckIn = ' + CK_REGION + ' * step(normalize(cN).z * sign(cP.z), 0.25);',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(uCkAlb, uCkAlb * 1.07, uCkAlb * 1.21), ckIn);'].join('\n'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.6, ckIn);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n  material.clearcoat *= 1.0 - ckIn;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', [
      '#include <aomap_fragment>',
      '  { float ckWell = ' + CK_REGION + ' * smoothstep(0.83, 0.4, cP.y);',
      '    float ckAO = 1.0 - uCkAO * ckWell; reflectedLight.indirectDiffuse *= ckAO; reflectedLight.indirectSpecular *= ckAO;',
      // (a clear coat's mirror of the sky is that same light: three keeps it apart, so it is faded too)
      '#ifdef USE_CLEARCOAT',
      '    clearcoatSpecularIndirect *= ckAO;',
      '#endif',
      '  }'].join('\n'));
  }
  // Thumb holes placed by hand where the finder cannot see them: on the W17 the shift paddle sits
  // right behind the opening, so seen through the wheel the opening looks filled. [x, y, w, h] in
  // the wheel's frame, read off the model.
  const HOLE_AT = { w17: [0.106, 0.034, 0.03, 0.035], rb22: [0.085, 0.035, 0.03, 0.035] }; // rb22: the upper opening, by the PC+ button, where the thumb rests (the lower one is the detector's pick)
  // The thumb hole beside each grip: an opening through the wheel between the grip bar and the
  // wheel's body. Every triangle of the wheel at the grips' depth (the shift paddles behind it
  // would fill the holes in) is drawn into a grid on the wheel's face (x across, y up; the right
  // side, the left is its mirror); a hole is an empty patch the grid's open border cannot reach.
  // The thumb's is the one right inboard of the grip, the upper one where there are two.
  // Returns its centre and size [x, y, w, h, cells].
  function holeOf(parts, grip) {
    const C = 0.003, x0 = 0.03, x1 = grip[0] + 0.03, y0 = grip[1] - 0.08, y1 = grip[1] + 0.08;
    const nx = Math.ceil((x1 - x0) / C), ny = Math.ceil((y1 - y0) / C), full = new Uint8Array(nx * ny);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const p of parts) {
      const P = p.G.attributes.position, ix = p.G.index.array;
      for (let t = 0; t < ix.length; t += 3) {
        a.fromBufferAttribute(P, ix[t]); b.fromBufferAttribute(P, ix[t + 1]); c.fromBufferAttribute(P, ix[t + 2]);
        const cz = (a.z + b.z + c.z) / 3;
        if (cz < grip[2] - 0.03 || cz > grip[2] + 0.045) continue;
        // both sides of the wheel count: fold the left onto the right
        a.x = Math.abs(a.x); b.x = Math.abs(b.x); c.x = Math.abs(c.x);
        const minX = Math.min(a.x, b.x, c.x), maxX = Math.max(a.x, b.x, c.x), minY = Math.min(a.y, b.y, c.y), maxY = Math.max(a.y, b.y, c.y);
        if (maxX < x0 || minX > x1 || maxY < y0 || minY > y1) continue;
        // cells whose centre lies inside the triangle (projected on the face), plus its corners
        const i0 = Math.max(0, Math.floor((minX - x0) / C)), i1 = Math.min(nx - 1, Math.floor((maxX - x0) / C));
        const j0 = Math.max(0, Math.floor((minY - y0) / C)), j1 = Math.min(ny - 1, Math.floor((maxY - y0) / C));
        const d = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const px = x0 + (i + 0.5) * C, py = y0 + (j + 0.5) * C;
          const w1 = ((b.x - px) * (c.y - py) - (c.x - px) * (b.y - py)) / d, w2 = ((c.x - px) * (a.y - py) - (a.x - px) * (c.y - py)) / d;
          if (Math.abs(d) < 1e-12 ? false : (w1 >= -0.05 && w2 >= -0.05 && 1 - w1 - w2 >= -0.05)) full[i + j * nx] = 1;
        }
        for (const v of [a, b, c]) { const i = Math.floor((v.x - x0) / C), j = Math.floor((v.y - y0) / C); if (i >= 0 && i < nx && j >= 0 && j < ny) full[i + j * nx] = 1; }
      }
    }
    // flood the empty cells from the border: what it cannot reach is enclosed
    const seen = new Uint8Array(nx * ny), st = [];
    for (let i = 0; i < nx; i++) for (const j of [0, ny - 1]) st.push(i + j * nx);
    for (let j = 0; j < ny; j++) for (const i of [0, nx - 1]) st.push(i + j * nx);
    while (st.length) {
      const k = st.pop(); if (seen[k] || full[k]) continue; seen[k] = 1;
      const i = k % nx, j = (k / nx) | 0;
      if (i > 0) st.push(k - 1); if (i < nx - 1) st.push(k + 1); if (j > 0) st.push(k - nx); if (j < ny - 1) st.push(k + nx);
    }
    // the enclosed empty patches; the hole is the biggest one reaching close to the grip
    let best = null;
    const mark = new Uint8Array(nx * ny);
    for (let k0 = 0; k0 < nx * ny; k0++) {
      if (full[k0] || seen[k0] || mark[k0]) continue;
      const cells = [k0]; mark[k0] = 1;
      for (let q = 0; q < cells.length; q++) {
        const k = cells[q], i = k % nx, j = (k / nx) | 0;
        for (const n of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1]) if (n >= 0 && !full[n] && !mark[n]) { mark[n] = 1; cells.push(n); }
      }
      if (cells.length < 12) continue; // a few millimetres: a gap between two parts, not a hole
      let sx = 0, sy = 0, bx = [1e9, -1e9], by = [1e9, -1e9];
      for (const k of cells) { const x = x0 + ((k % nx) + 0.5) * C, y = y0 + (((k / nx) | 0) + 0.5) * C; sx += x; sy += y; bx[0] = Math.min(bx[0], x); bx[1] = Math.max(bx[1], x); by[0] = Math.min(by[0], y); by[1] = Math.max(by[1], y); }
      const h = [sx / cells.length, sy / cells.length, bx[1] - bx[0] + C, by[1] - by[0] + C, cells.length];
      if (grip[0] - bx[1] > 0.04) continue; // too far inboard of the grip to be its hole
      h[5] = h[4] * (h[1] > grip[1] - 0.015 ? 3 : 1); // the upper hole first
      if (!best || h[5] > best[5]) best = h;
    }
    return best && best.slice(0, 5);
  }
  // The thumb's bend for a car's wheel: the posed thumb curled about its root, as on the earlier
  // wheel (THUMB), by the angle that runs it through the middle of that wheel's thumb hole (a
  // little in front of the grip's axis). The hole lies about halfway along the thumb, so the thumb
  // passes through it and its tip comes out beyond. Only the curl changes: a turn about any other
  // axis twists the thumb's mesh and folds it. The angle stays within a natural thumb's range.
  // A wheel whose openings beside the grip are too small for a thumb (under 1.4 cm across; the
  // W17's grips are solid there) gets the thumb resting on the front of the grip instead, curled
  // a little back so it lies over the face rather than into the wheel.
  const THUMB_REST = -0.22;
  function thumbFor(MD) {
    if (!MD || !armData()) return THUMB;
    if (!MD.hole || MD.hole[2] < 0.014 || MD.hole[3] < 0.014) return [THUMB[0], THUMB[1], THUMB[2], THUMB_REST];
    const [gx, gy, gz] = MD.grip;
    const tgt = new THREE.Vector3(MD.hole[0], MD.hole[1], gz - 0.006).applyMatrix4(handMatrix(1, gx, gy, gz).invert());
    const root = new THREE.Vector3(...TH_ROOT), tip = new THREE.Vector3(...TH_TIP), ax = new THREE.Vector3(THUMB[0], THUMB[1], THUMB[2]).normalize();
    const seg = new THREE.Line3(root, new THREE.Vector3()), near = new THREE.Vector3();
    let best = THUMB[3], bestD = 1e9;
    for (let a = 0.4; a <= 1.3; a += 0.01) {
      seg.end.copy(tip).sub(root).applyAxisAngle(ax, a).add(root);
      const d = seg.closestPointToPoint(tgt, true, near).distanceTo(tgt);
      if (d < bestD) { bestD = d; best = a; }
    }
    return [ax.x, ax.y, ax.z, best];
  }
  // a model material as a three.js material
  // A used slick, over the model's own tyre texture (its lettering and compound band are kept):
  // the rubber itself is a dark charcoal, never pure black; the sidewall is matte with a fine
  // speckle of brake and road dust; the tread is scuffed to a lighter grey in uneven bands across
  // its width, grained in fine lines round the tyre, spotted with darker picked-up rubber, and has
  // the satin sheen of warm rubber (the grey a tyre shows is mostly the sky in it). The wheel's
  // geometry spins about its own z, so a face whose normal runs along z is sidewall and one
  // pointing out from the axle is tread. The noise is sampled on circles round the axle (3D noise
  // at (cos, sin) of the angle), so it closes on itself with no seam.
  // Wear (uTyWear, one value per wheel FL FR RL RR, 0 new to 1 spent; aWi says which wheel a vertex
  // belongs to): a new slick is smooth, even charcoal with a soft satin sheen; the scuffed bands,
  // the graining and the picked-up rubber come in as the tyre loses grip (js/render3d.js updateCars).
  const TY_NEW = { value: new THREE.Vector4() };
  function tyrePatch(sh, wear) {
    sh.uniforms.uTyWear = wear || TY_NEW;
    // the tread's true normal (straight out from the axle) in view space: the model's tread is a
    // ring of flat facets, and on glossy rubber each facet would reflect the sky as its own band
    // (aWc: the wheel's centre in a merged mesh of four wheels; a single wheel has no such attribute and reads zero)
    // (aTyS: the tyre's outer radius and half width, for the rounded shoulder; vTyAx the axle in view space)
    sh.vertexShader = 'attribute vec3 aWc; attribute float aWi; attribute vec2 aTyS; varying vec3 vTyP; varying vec3 vTyN; varying vec3 vTyRad; varying vec3 vTyAx; varying float vTyWi; varying vec2 vTyS;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTyP = position - aWc; vTyN = normal; vTyWi = aWi; vTyS = aTyS; vTyRad = normalMatrix * normalize(vec3(vTyP.xy, 0.0) + vec3(1e-5)); vTyAx = normalMatrix * vec3(0.0, 0.0, 1.0);');
    sh.fragmentShader = [
      'varying vec3 vTyP; varying vec3 vTyN; varying vec3 vTyRad; varying vec3 vTyAx; varying float vTyWi; varying vec2 vTyS; uniform vec4 uTyWear;',
      'float tyH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
      'float tyN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
      '  return mix(mix(mix(tyH(i), tyH(i + vec3(1, 0, 0)), f.x), mix(tyH(i + vec3(0, 1, 0)), tyH(i + vec3(1, 1, 0)), f.x), f.y),',
      '             mix(mix(tyH(i + vec3(0, 0, 1)), tyH(i + vec3(1, 0, 1)), f.x), mix(tyH(i + vec3(0, 1, 1)), tyH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }',
      // noise k times round the tyre (a circle of radius k / 2 pi in noise space), and w along a third axis
      'float tyC(vec2 cs, float k, float w) { return tyN(vec3(cs * (k * 0.159155), w)); }',
    ].join('\n') + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        // A slick's shoulder is round (some 6 to 8 cm), so the light rolls from the tread over onto the
        // sidewall. The model's shoulder is a few hard facets: its normal is worked out here from
        // where the point sits against the tyre's radius and width (tyNn: the rounded normal in the
        // tyre's radial/axial plane), and the tread and sidewall finishes blend along the same curve.
        '  float tyRho = length(vTyP.xy), tyAz = abs(vTyP.z), tyRs = clamp(vTyS.y * 0.42, 0.04, 0.085);',
        '  vec2 tyD = vec2(tyRho - (vTyS.x - tyRs), tyAz - (vTyS.y - tyRs));',
        '  vec2 tyNn = max(tyD, vec2(0.0)); tyNn = dot(tyNn, tyNn) < 1e-8 ? (tyD.y > tyD.x ? vec2(0.0, 1.0) : vec2(1.0, 0.0)) : normalize(tyNn);',
        '  float tyShape = vTyS.x > 0.1 ? smoothstep(vTyS.x - tyRs - 0.03, vTyS.x - tyRs, tyRho) : 0.0;',
        '  float tySide = mix(smoothstep(0.3, 0.9, abs(normalize(vTyN).z)), smoothstep(0.15, 0.95, tyNn.y), tyShape), tyTread = 1.0 - tySide;',
        '  float tyR = length(vTyP.xy); vec2 tyCs = vTyP.xy / max(tyR, 1e-4);',
        // the rubber, not the printing: dark and unsaturated in the texture
        '  float tyMx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), tyMn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));',
        '  float tyRub = (1.0 - smoothstep(0.1, 0.22, tyMx)) * (1.0 - smoothstep(0.05, 0.12, tyMx - tyMn));',
        '  float tyDust = tyC(tyCs, 260.0, tyR * 140.0) * 0.6 + tyC(tyCs, 900.0, tyR * 500.0) * 0.4;',
        '  vec3 tySw = vec3(0.045, 0.045, 0.046) + vec3(0.009, 0.0085, 0.0075) * smoothstep(0.55, 0.95, tyDust);',
        '  float tyBand = tyC(tyCs, 3.0, vTyP.z * 55.0) * 0.6 + tyC(tyCs, 9.0, vTyP.z * 140.0 + 7.0) * 0.4;',
        '  float tyGrain = tyC(tyCs, 1400.0, vTyP.z * 22.0);',
        '  float tyPick = smoothstep(0.72, 0.9, tyC(tyCs, 420.0, vTyP.z * 180.0 + 3.0));',
        '  float tyW = clamp(dot(uTyWear, vec4(equal(vec4(floor(vTyWi + 0.5)), vec4(0.0, 1.0, 2.0, 3.0)))), 0.0, 1.0);',
        // (worn: the scuffed, grained, spotted tread; new: one even charcoal, the dust on the sidewall only a trace)
        '  vec3 tyTr = mix(vec3(0.058, 0.058, 0.059), vec3(0.06, 0.059, 0.057) * (0.8 + 0.4 * tyBand) * (0.9 + 0.2 * tyGrain) * (1.0 - 0.4 * tyPick), tyW);',
        '  tySw = mix(vec3(0.045, 0.045, 0.046) + (tySw - vec3(0.045, 0.045, 0.046)) * 0.3, tySw, tyW);',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, mix(tySw, tyTr, tyTread), tyRub);',
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, mix(0.52 + 0.1 * tyDust, mix(0.42, 0.38 + 0.18 * tyBand + 0.12 * tyPick, tyW), tyTread), tyRub);')
      .replace('#include <normal_fragment_maps>', [
        '#include <normal_fragment_maps>',
        '  { vec3 tyRn = normalize(vTyRad); tyRn *= sign(dot(tyRn, normal) + 1e-4);',
        '    vec3 tyAx = normalize(vTyAx) * sign(vTyP.z + 1e-6), tySh = normalize(tyNn.x * normalize(vTyRad) + tyNn.y * tyAx); tySh *= sign(dot(tySh, normal) + 1e-4);',
        '    normal = normalize(mix(mix(normal, tyRn, smoothstep(0.35, 0.95, tyTread)), tySh, tyShape)); }'].join('\n'));
  }
  // Body shading tweaks (the F7 panel, js/r3-tyretune.js): per team (a car model in a team's hue),
  // on top of the values for all cars. Every body material of a car (not its tyres, rims or discs)
  // reads its team's uniforms, at the near, mid and far levels alike, so a change shows at once.
  //   uBdA: sun highlight (x), sky reflection (x), clear coat (x), clear coat roughness (+)
  //   uBdB: roughness (+), metalness (+), colour brightness (x), colour saturation (x)
  //   uBdC: sunlit diffuse light (x), shade diffuse light (x)
  const BODY_DEF = { spec: 1, env: 1, cc: 1, ccr: 0, rough: 0, metal: 0, bright: 1, sat: 1, sun: 1, shade: 1 }, BODY_ADD = { ccr: 1, rough: 1, metal: 1 };
  const BODY = new Map(), BODY_CAR = new Map(), BODY_ALL = Object.assign({}, BODY_DEF);
  const bodyKey = team => team.car + '|' + (team.hue || 0);
  function bodyApply(key) {
    const u = BODY.get(key); if (!u) return;
    const c = BODY_CAR.get(key) || {}, v = {};
    for (const k in BODY_DEF) { const b = c[k] != null ? c[k] : BODY_DEF[k]; v[k] = BODY_ADD[k] ? BODY_ALL[k] + b : BODY_ALL[k] * b; }
    u.uBdA.value.set(v.spec, v.env, v.cc, v.ccr); u.uBdB.value.set(v.rough, v.metal, v.bright, v.sat); u.uBdC.value.set(v.sun, v.shade, 0, 0);
  }
  function bodyU(key) {
    if (!BODY.has(key)) { BODY.set(key, { uBdA: { value: new THREE.Vector4() }, uBdB: { value: new THREE.Vector4() }, uBdC: { value: new THREE.Vector4() } }); bodyApply(key); }
    return BODY.get(key);
  }
  // team null: the values for all cars
  function bodyTune(team, vals) {
    if (!team) { Object.assign(BODY_ALL, vals); for (const k of BODY.keys()) bodyApply(k); return; }
    const key = bodyKey(team); BODY_CAR.set(key, Object.assign(BODY_CAR.get(key) || {}, vals)); bodyApply(key);
  }
  function bodyPatch(sh, U) {
    Object.assign(sh.uniforms, U);
    sh.fragmentShader = 'uniform vec4 uBdA; uniform vec4 uBdB; uniform vec4 uBdC;\n' + sh.fragmentShader
      // (the colour after its texture and hue turn, before the cockpit's own)
      .replace('#include <color_fragment>', '  { float bdL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = max(mix(vec3(bdL), diffuseColor.rgb, uBdB.w) * uBdB.z, 0.0); }\n#include <color_fragment>')
      .replace('#include <lights_physical_fragment>', '  roughnessFactor = clamp(roughnessFactor + uBdB.x, 0.0, 1.0); metalnessFactor = clamp(metalnessFactor + uBdB.y, 0.0, 1.0);\n#include <lights_physical_fragment>')
      // (after every other setting of the clear coat: the far level's per-vertex one, the cockpit's)
      .replace('#include <lights_fragment_begin>', '#ifdef USE_CLEARCOAT\n  material.clearcoat = clamp(material.clearcoat * uBdA.z, 0.0, 1.0); material.clearcoatRoughness = clamp(material.clearcoatRoughness + uBdA.w, 0.0525, 1.0);\n#endif\n#include <lights_fragment_begin>')
      // (the clear coat's own highlight and reflection too: on the paint they are most of the gloss)
      .replace('#include <aomap_fragment>', '  reflectedLight.directSpecular *= uBdA.x; reflectedLight.indirectSpecular *= uBdA.y; reflectedLight.directDiffuse *= uBdC.x; reflectedLight.indirectDiffuse *= uBdC.y;\n#ifdef USE_CLEARCOAT\n  clearcoatSpecularDirect *= uBdA.x; clearcoatSpecularIndirect *= uBdA.y;\n#endif\n#include <aomap_fragment>');
  }
  const DECAL = /decal/i;
  function carMat(o, C, hue, BU) {
    const T = i => (i >= 0 ? C.tex[i] : null), kind = surface(o.n);
    const p = Object.assign({
      color: new THREE.Color().setRGB(o.c[0], o.c[1], o.c[2]), map: T(o.map), normalMap: o.ns ? T(o.nmap) : null,
      emissiveMap: T(o.emap), emissive: new THREE.Color().setRGB(o.e[0], o.e[1], o.e[2]),
      side: THREE.DoubleSide, transparent: o.a === 'B', opacity: o.c[3], alphaTest: o.a === 'M' ? o.cut : 0,
    }, SURF[kind]);
    if (p.normalMap) p.normalScale = new THREE.Vector2(o.ns, o.ns);
    if (o.spec) { p.specularIntensity = Math.min(1, o.spec[0] * 2.5); p.specularColor = new THREE.Color().setRGB(o.spec[1], o.spec[2], o.spec[3]); }
    // a mirror's file texture (about 0.3 linear on mac26, fw48, vf26) became its reflectance through the full
    // metalness, so the glass gave back a third of what it saw and read black: a real mirror reflects about 85%
    if (kind === 'mirror') { p.map = null; p.color = new THREE.Color(0.85, 0.85, 0.85); p.envMapIntensity = 1; }
    const m = new THREE.MeshPhysicalMaterial(p);
    if (p.transparent) {
      // decals lie on the paint: drawn after it, pulled toward the eye so they never fight it
      m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;
      // (a decal's two faces in one pass: it lies flat on opaque bodywork, which hides whichever
      // face is behind it, so the back-then-front order three draws two-sided see-through things in
      // changes nothing on it and was a second draw per decal; glass keeps it)
      if (DECAL.test(o.n)) m.forceSinglePass = true;
    }
    m.name = o.n;
    const a = (hue * Math.PI) / 180, turn = hue && p.map;
    m.userData.patchKey = (kind === 'tyre' || kind === 'rim' || kind === 'disc' ? 'w' + kind : 'ck' + (kind === 'paint' ? 'p' : '')) + (turn ? '_hue' + hue : '');
    // (no sheen: on rubber it lit every tyre's silhouette as a pale rim, against its own shadow most of all)
    // (rubber reflects as any dielectric does, F0 about 0.04: the model's halved specular left the
    // tyres without the satin sheen that rolls over a real slick's shoulder)
    if (kind === 'tyre') { m.envMapIntensity = 1.4; m.specularIntensity = 1; }
    m.userData.patchExtra = sh => {
      // (not on the wheels: the cockpit's region is in the car's frame, but a wheel's mesh sits in its
      // own, where the region's hard edges fell across the tyre as a line)
      if (kind !== 'tyre' && kind !== 'rim' && kind !== 'disc') { cockpitPatch(sh, kind === 'paint'); if (BU) bodyPatch(sh, BU); }
      if (kind === 'tyre') tyrePatch(sh, null);
      // a team running this car in its own colours: the base colour's hue turned (luma kept)
      if (turn) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', [
        '#include <map_fragment>',
        '  { const mat3 toY = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);',
        '    const mat3 toR = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);',
        `    vec3 yiq = toY * diffuseColor.rgb; float c = ${Math.cos(a).toFixed(5)}, s = ${Math.sin(a).toFixed(5)};`,
        '    yiq.yz = vec2(yiq.y * c - yiq.z * s, yiq.y * s + yiq.z * c);',
        '    diffuseColor.rgb = max(toR * yiq, 0.0); }',
      ].join('\n'));
    };
    return m;
  }

  // Far detail level: the car's third model merged into one mesh (and a second for the transparent
  // decals), so a distant car costs two draw calls. It keeps the car's look because it keeps its
  // surfaces: the same UVs as the nearer levels, its textures gathered into one atlas made on the
  // GPU when first needed, and each surface's own gloss and clear coat carried per vertex. The
  // wheels neither turn nor steer at this level.
  let farMatS = null;
  const FAR_SHADOW = () => farMatS || (farMatS = new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide }));
  function farPatch(sh, U, cut) {
    cockpitPatch(sh, true);
    sh.uniforms.uFarAtlas = U;
    sh.vertexShader = 'attribute vec2 aFaUv; attribute vec4 aFaRect; attribute vec4 aFaSurf; attribute float aFaSpec; varying vec2 vFaUv; varying vec4 vFaRect; varying vec4 vFaSurf; varying float vFaSpec;\n'
      + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFaUv = aFaUv; vFaRect = aFaRect; vFaSurf = aFaSurf; vFaSpec = aFaSpec;');
    sh.fragmentShader = 'uniform sampler2D uFarAtlas; varying vec2 vFaUv; varying vec4 vFaRect; varying vec4 vFaSurf; varying float vFaSpec;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', [
        '  vec2 faUv = vFaRect.xy + fract(vFaUv) * vFaRect.zw;',
        // the gradients of the unwrapped UVs: fract() would pick a tiny mip level along every wrap
        '  diffuseColor *= textureGrad(uFarAtlas, faUv, dFdx(vFaUv) * vFaRect.zw, dFdy(vFaUv) * vFaRect.zw);',
      ].concat(cut ? ['  if (diffuseColor.a < 0.5) discard;', '  diffuseColor.a = 1.0;'] : []).join('\n'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = vFaSurf.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = vFaSurf.y;')
      // (each surface's own specular strength: most of the car's materials have 0.5, not three's 1)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularF90 = mix(vFaSpec, 1.0, metalnessFactor);\n  material.specularColor = mix(vec3(min(pow2((material.ior - 1.0) / (material.ior + 1.0)), 1.0)) * vFaSpec, diffuseColor.rgb, metalnessFactor);\n#ifdef USE_CLEARCOAT\n  material.clearcoat = vFaSurf.z;\n  material.clearcoatRoughness = clamp(vFaSurf.w, 0.0525, 1.0);\n#endif');
  }
  const meta2 = MD => (MD.meta.shadow ? MD.C.geo(MD.meta.shadow) : MD.farG[0][0]);
  function farMaterial(MD, decal) {
    const m = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.9, side: THREE.DoubleSide, transparent: decal });
    if (decal) { m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; m.forceSinglePass = true; } // (one pass: see carMat)
    m.name = 'far' + (decal ? '_decal' : '');
    m.userData.carAO = { lift: 0, k: 0.55 };
    m.userData.patchKey = 'farA' + (decal ? 'd' : '');
    m.userData.patchExtra = sh => { farPatch(sh, MD.farU, !decal); bodyPatch(sh, bodyU(MD.key)); };
    return m;
  }
  // one square chart per surface, each a power of two in size, sized by how much of the car it covers
  // (the charts cover the surfaces of both merged levels, far and mid, which share the atlas)
  function farCharts(MD) {
    const L = MD.farL || MD.lods[1], parts = L.body.map(p => [p.m, p.G]).concat(wheelsLowGeo(MD, L)), mid = midParts(MD);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), charts = new Map();
    const keyOf = m => { const M = MD.mats[m], o = MD.meta.mats[m]; return (M.map ? M.map.uuid : 'flat') + '|' + o.c.join() + '|' + o.a + '|' + (surface(M.name || '') === 'tyre' ? 't' : ''); };
    for (const [m, g] of parts.concat(mid)) {
      const k = keyOf(m), P = g.attributes.position, ix = g.index;
      const ch = charts.get(k) || { key: k, m, area: 0, flat: !MD.mats[m].map };
      charts.set(k, ch);
      for (let t = 0; t < ix.count; t += 3) {
        a.fromBufferAttribute(P, ix.getX(t)); b.fromBufferAttribute(P, ix.getX(t + 1)); c.fromBufferAttribute(P, ix.getX(t + 2));
        ch.area += b.sub(a).cross(c.sub(a)).length() / 2;
      }
    }
    return { parts, mid, charts, keyOf };
  }
  // The mid level (low detail, carNear to carFar): the low-detail model's own parts, merged the far
  // level's way onto the far level's atlas and materials, so a car there costs three draw calls
  // (bodywork, decals, tail light) instead of one per material, some 26. The tail light stays
  // apart: it is each car's own material, which flashes in the rain and at the pit limiter.
  // The tyres stay apart too: their own shader shows their wear.
  const isTyre = (MD, m) => surface(MD.mats[m].name || '') === 'tyre';
  const midParts = MD => MD.lods[1].body.filter(p => p.m !== MD.rear).map(p => [p.m, p.G]).concat(wheelsLowGeo(MD, MD.lods[1]).filter(([m]) => !isTyre(MD, m)));
  const FAR_ATLAS = () => (F1.CarModels && F1.CarModels.small ? 1024 : 2048);
  function farGeo(MD) {
    if (MD.farG) return MD.farG;
    const { parts, mid, charts, keyOf } = farCharts(MD), A = FAR_ATLAS(), list = [...charts.values()];
    const total = list.reduce((s, c) => s + (c.flat ? 0 : c.area), 0) || 1;
    // lay the charts out largest first, shrinking them all until they fit
    for (let k = 1; ; k *= 0.84) {
      for (const c of list) c.s = c.flat ? 16 : Math.min(A / 2, Math.max(32, 2 ** Math.round(Math.log2(Math.sqrt(c.area / total) * A * k))));
      const order = list.slice().sort((p, q) => q.s - p.s), free = [{ x: 0, y: 0, s: A }];
      let ok = true;
      for (const c of order) {
        let i = -1;
        for (let j = 0; j < free.length; j++) if (free[j].s >= c.s && (i < 0 || free[j].s < free[i].s)) i = j;
        if (i < 0) { ok = false; break; }
        let f = free.splice(i, 1)[0];
        while (f.s > c.s) { const h = f.s / 2; free.push({ x: f.x + h, y: f.y, s: h }, { x: f.x, y: f.y + h, s: h }, { x: f.x + h, y: f.y + h, s: h }); f = { x: f.x, y: f.y, s: h }; }
        c.x = f.x; c.y = f.y;
      }
      if (ok) break;
    }
    const build = (want, from = parts) => {
      const use = from.filter(([m]) => (MD.meta.mats[m].a === 'B') === want);
      if (!use.length) return null;
      let nv = 0, ni = 0;
      for (const [, g] of use) { nv += g.attributes.position.count; ni += g.index.count; }
      const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 3), uv = new Float32Array(nv * 2), rect = new Uint16Array(nv * 4), surf = new Uint8Array(nv * 4), spec = new Uint8Array(nv), idx = new Uint32Array(ni);
      let v = 0, n = 0;
      for (const [m, g] of use) {
        const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv, I = g.index, ch = charts.get(keyOf(m));
        const o = MD.mats[m], tyre = surface(o.name || '') === 'tyre', pad = Math.max(1, ch.s >> 6), up = g.userData.yUp || 0, base = v;
        const r = [ch.x + pad, ch.y + pad, ch.s - pad * 2, ch.s - pad * 2].map(x => Math.round(x / A * 65535));
        const s = [tyre ? 0.56 : o.roughness, o.metalness, o.clearcoat || 0, o.clearcoatRoughness || 0].map(x => Math.round(x * 255));
        const sp = Math.round(Math.max(0, Math.min(1, o.specularIntensity == null ? 1 : o.specularIntensity)) * 255);
        for (let i = 0; i < P.count; i++, v++) {
          pos[v * 3] = P.getX(i); pos[v * 3 + 1] = P.getY(i) + up; pos[v * 3 + 2] = P.getZ(i);
          nor[v * 3] = Math.round(N.getX(i) * 127); nor[v * 3 + 1] = Math.round(N.getY(i) * 127); nor[v * 3 + 2] = Math.round(N.getZ(i) * 127);
          uv[v * 2] = T ? T.getX(i) : 0; uv[v * 2 + 1] = T ? T.getY(i) : 0;
          rect.set(r, v * 4); surf.set(s, v * 4); spec[v] = sp;
        }
        for (let i = 0; i < I.count; i++) idx[n++] = base + I.getX(i);
      }
      const G2 = new THREE.BufferGeometry();
      G2.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      G2.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
      G2.setAttribute('aFaUv', new THREE.BufferAttribute(uv, 2));
      G2.setAttribute('aFaRect', new THREE.BufferAttribute(rect, 4, true));
      G2.setAttribute('aFaSurf', new THREE.BufferAttribute(surf, 4, true));
      G2.setAttribute('aFaSpec', new THREE.BufferAttribute(spec, 1, true));
      G2.setIndex(new THREE.BufferAttribute(idx, 1)); G2.computeBoundingSphere();
      return G2;
    };
    MD.farCh = list;
    MD.farU = { value: null };
    MD.farG = [[build(false), farMaterial(MD, false)], [build(true), farMaterial(MD, true)]].filter(x => x[0]);
    MD.midG = [[build(false, mid), MD.farG[0][1]], [build(true, mid), (MD.farG[1] || [])[1] || farMaterial(MD, true)]].filter(x => x[0]);
    return MD.farG;
  }
  // The atlas: each surface's texture drawn into its chart in the car's own colours, the rubber as
  // the tyre shader paints it and a team's hue turn applied. A chart's rim repeats the texture, so
  // lower mip levels do not bleed the neighbouring chart in.
  function bakeFar(MD) {
    if (MD.farU.value) return true;
    if (MD.farFail) return false;
    const R = F1.R3 && F1.R3.renderer;
    if (!R) return false;
    try {
      const A = FAR_ATLAS(), rt = new THREE.WebGLRenderTarget(A, A, { depthBuffer: false, stencilBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, colorSpace: THREE.SRGBColorSpace });
      rt.texture.anisotropy = 8;
      const scene = new THREE.Scene(), cam = new THREE.Camera(), a = (MD.hue * Math.PI) / 180, disp = [];
      for (const ch of MD.farCh) {
        const M = MD.mats[ch.m], o = MD.meta.mats[ch.m], pad = Math.max(1, ch.s >> 6), I = ch.s - pad * 2;
        const x0 = ch.x / A * 2 - 1, x1 = (ch.x + ch.s) / A * 2 - 1, y0 = ch.y / A * 2 - 1, y1 = (ch.y + ch.s) / A * 2 - 1, u0 = -pad / I, u1 = 1 + pad / I;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0]), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, u0, u1, u0, u1, u1, u0, u0, u1, u1, u0, u1]), 2));
        const mat = new THREE.ShaderMaterial({
          uniforms: { uMap: { value: M.map || null }, uCol: { value: new THREE.Vector4(o.c[0], o.c[1], o.c[2], o.a === 'O' ? 1 : o.c[3]) } },
          defines: Object.assign({}, M.map ? { HAS_MAP: 1 } : {}, o.a === 'O' ? { SOLID: 1 } : {}, surface(M.name || '') === 'tyre' ? (M.userData.tyMask ? { TYMASK: 1 } : { TYRE: 1 }) : {}, MD.hue && M.map ? { HUE: 1 } : {}),
          vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader: [
            'uniform sampler2D uMap; uniform vec4 uCol; varying vec2 vU;',
            'void main() {',
            '  vec4 c = uCol;',
            '#ifdef HAS_MAP', '  c *= texture2D(uMap, vU);', '#endif',
            '#ifdef SOLID', '  c.a = 1.0;', '#endif',
            '#ifdef TYRE',
            '  { float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));',
            '    c.rgb = mix(c.rgb, vec3(0.031), (1.0 - smoothstep(0.1, 0.22, mx)) * (1.0 - smoothstep(0.05, 0.12, mx - mn))); }',
            '#endif',
            // (the 2026 tyre's texture is masks: rubber, and its markings in a neutral grey, since the
            // atlas is shared by cars on different compounds)
            '#ifdef TYMASK',
            '  { vec4 m = texture2D(uMap, vU); c = vec4(mix(mix(vec3(0.034), vec3(0.4), m.r), vec3(0.7), m.g), 1.0); }',
            '#endif',
            '#ifdef HUE',
            '  { const mat3 toY = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);',
            '    const mat3 toR = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);',
            `    vec3 yiq = toY * c.rgb; float cs = ${Math.cos(a).toFixed(5)}, sn = ${Math.sin(a).toFixed(5)};`,
            '    yiq.yz = vec2(yiq.y * cs - yiq.z * sn, yiq.y * sn + yiq.z * cs);',
            '    c.rgb = max(toR * yiq, 0.0); }',
            '#endif',
            '  gl_FragColor = c;',
            '}'].join('\n'),
          depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
        });
        const q = new THREE.Mesh(g, mat); q.frustumCulled = false; scene.add(q); disp.push(g, mat);
      }
      const was = R.getRenderTarget(), ac = R.autoClear, cc = new THREE.Color(), ca = R.getClearAlpha(), sm = R.shadowMap.autoUpdate;
      R.getClearColor(cc); R.autoClear = true; R.setClearColor(0x000000, 0); R.shadowMap.autoUpdate = false;
      R.setRenderTarget(rt); R.render(scene, cam); R.setRenderTarget(was);
      R.autoClear = ac; R.setClearColor(cc, ca); R.shadowMap.autoUpdate = sm;
      disp.forEach(d => d.dispose());
      MD.farU.value = rt.texture;
      return true;
    } catch (e) { MD.farFail = true; return false; }
  }
  // The low-detail wheels of all four corners merged into one mesh per material, shared by both
  // cars of a team. Used at the low detail level, where a wheel's turn and steer cannot be seen.
  // The merged mesh's origin stands at wheel-centre height, as a single wheel's does (the road
  // shade measures from it), and each vertex knows its wheel's centre (the tyre shader turns about it).
  const WL_Y = 0.36, WI = { FL: 0, FR: 1, RL: 2, RR: 3 };
  // each wheel's tyre: outer radius and half width (m), measured on the full-detail tyre about its centre
  function tyShape(MD) {
    if (MD.tyS) return MD.tyS;
    const out = {}, v = new THREE.Vector3();
    for (const key of ['FL', 'FR', 'RL', 'RR']) {
      let R = 0, W = 0;
      for (const p of MD.lods[0].wheels[key].parts) {
        if (surface(MD.mats[p.m].name || '') !== 'tyre') continue;
        const P = p.G.attributes.position;
        for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); R = Math.max(R, Math.hypot(v.x, v.y)); W = Math.max(W, Math.abs(v.z)); }
      }
      out[key] = [R, W];
    }
    return (MD.tyS = out);
  }
  function wheelsLowGeo(MD, L = MD.lods[1]) {
    const done = MD.wlOf || (MD.wlOf = new Map());
    if (done.has(L)) return done.get(L);
    const by = new Map(), TS = tyShape(MD);
    const v = new THREE.Vector3(), nv = new THREE.Vector3(), q = new THREE.Quaternion(), q0 = new THREE.Quaternion();
    for (const key of ['FL', 'FR', 'RL', 'RR']) {
      const W = L.wheels[key], c = MD.lods[0].wheels[key].c;
      q.fromArray(W.q);
      for (const { G: Gw, m, hub } of W.parts.map(x => Object.assign({ hub: false }, x)).concat(W.hub.map(x => Object.assign({ hub: true }, x)))) {
        const b = by.get(m) || { pos: [], nor: [], uv: [], idx: [], wc: [], wi: [], ts: [] }, p = Gw.attributes.position, n = Gw.attributes.normal, t = Gw.attributes.uv, base = b.pos.length / 3;
        by.set(m, b);
        const qq = hub ? q0 : q;
        // read through the attributes: the normals are packed (normalised bytes)
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyQuaternion(qq); nv.fromBufferAttribute(n, i).applyQuaternion(qq);
          b.pos.push(v.x + c[0], v.y + c[1] - WL_Y, v.z + c[2]);
          b.wc.push(c[0], c[1] - WL_Y, c[2]); b.wi.push(WI[key]); b.ts.push(TS[key][0], TS[key][1]);
          b.nor.push(nv.x, nv.y, nv.z);
          b.uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
        }
        for (let i = 0; i < Gw.index.count; i++) b.idx.push(base + Gw.index.getX(i));
      }
    }
    const out = [...by].map(([m, b]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('aWc', new THREE.Float32BufferAttribute(b.wc, 3));
      g.setAttribute('aWi', new THREE.BufferAttribute(new Uint8Array(b.wi), 1));
      g.setAttribute('aTyS', new THREE.Float32BufferAttribute(b.ts, 2));
      g.setIndex(b.idx); g.computeBoundingSphere();
      g.userData.yUp = WL_Y;
      return [m, g];
    });
    done.set(L, out);
    return out;
  }

  // A model level's body parts, merged: one geometry per (material, casts a shadow, vertex format),
  // the parts concatenated in their original order (so transparent ones keep their draw order).
  function castsShadow(G2, mat) { return !mat.transparent && (G2.boundingSphere.radius > 0.3 || G2.index.count > 1500); }
  // A model's mirror materials that are the same in every setting (the left and right mirror
  // heads, each its own copy in the file: same texture, same finish) are drawn as one, so the
  // body merge below puts both heads in one draw. Only opaque mirror-class materials, which
  // nothing changes by name later; anything else keeps its own index. canonMat(MD, m): the index to use.
  function matSig(x) {
    const o = [x.type];
    for (const k of Object.keys(x).sort()) {
      if (k === 'uuid' || k === 'name' || k === 'id' || k === 'version' || k[0] === '_') continue;
      const v = x[k];
      o.push(k + '=' + (v == null ? String(v) : v.isTexture ? 't' + v.uuid : v.isColor ? 'c' + v.getHex() : v.toArray ? 'v' + v.toArray().join(',') : typeof v === 'function' ? 'f' : typeof v === 'object' ? (k === 'userData' ? Object.keys(v).sort().join(',') + JSON.stringify(v) : JSON.stringify(v)) : String(v)));
    }
    return o.join('|');
  }
  function canonMat(MD, m) {
    if (!MD.canon) {
      MD.canon = MD.mats.map((x, i) => i);
      const seen = new Map();
      MD.mats.forEach((x, i) => {
        if (!x || x.transparent || i === MD.rear || surface(x.name || '') !== 'mirror') return;
        const key = matSig(x);
        const k0 = seen.get(key);
        if (k0 == null) { seen.set(key, i); return; }
        const y = MD.mats[k0];
        // (each material has its own copies of the shader hooks, closures over the same model's values:
        // the same source, with the patch key in userData already compared, is the same shader)
        const same = f => String(y[f]) === String(x[f]);
        if (String(y.userData.patchExtra) === String(x.userData.patchExtra) && same('onBeforeCompile') && same('customProgramCacheKey') && same('onBeforeRender')) MD.canon[i] = k0;
      });
    }
    return G.__noMatCanon ? m : MD.canon[m];
  }
  function mergedBody(MD, L) {
    if (L.merged) return L.merged;
    const groups = new Map();
    for (const p of L.body) {
      const pm = canonMat(MD, p.m), mat = MD.mats[pm], cast = castsShadow(p.G, mat), A = p.G.attributes;
      const sig = Object.keys(A).sort().map(k => k + A[k].itemSize + A[k].array.constructor.name + (A[k].normalized ? 'n' : '')).join(',');
      const key = pm + '|' + cast + '|' + sig + '|' + !!p.G.index;
      if (!groups.has(key)) groups.set(key, { m: pm, cast, parts: [] });
      groups.get(key).parts.push(p.G);
    }
    L.merged = [];
    for (const { m, cast, parts } of groups.values()) {
      if (parts.length === 1) { L.merged.push({ G: parts[0], m, cast }); continue; }
      const out = new THREE.BufferGeometry(), A0 = parts[0].attributes;
      let nv = 0, ni = 0;
      for (const G2 of parts) { nv += G2.attributes.position.count; ni += G2.index.count; }
      for (const k of Object.keys(A0)) {
        const a0 = A0[k], arr = new a0.array.constructor(nv * a0.itemSize);
        let o = 0;
        for (const G2 of parts) { const a = G2.attributes[k]; arr.set(a.array.subarray(0, a.count * a.itemSize), o); o += a.count * a.itemSize; }
        out.setAttribute(k, new THREE.BufferAttribute(arr, a0.itemSize, a0.normalized));
      }
      const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let io = 0, vo = 0;
      for (const G2 of parts) { const I = G2.index.array; for (let i = 0; i < G2.index.count; i++) idx[io++] = I[i] + vo; vo += G2.attributes.position.count; }
      out.setIndex(new THREE.BufferAttribute(idx, 1));
      out.computeBoundingSphere(); out.computeBoundingBox();
      L.merged.push({ G: out, m, cast });
    }
    if (L === MD.lods[0]) { splitFlap(MD, L.merged); splitHalo(MD, L.merged); trimColumn(MD, L.merged); }
    return L.merged;
  }

  // The rear wing's top flap, which opens in straight mode (2026-12-13). In these models it is part of the body's
  // meshes, so it is found here by shape, once per model, in the full-detail body: the triangles fall into islands
  // (vertices shared), and the flap is the islands at the back, high, wide across the car and short front to back,
  // whose leading edges lie behind the biggest gap in the wing's leading edges (the main plane's edges lie ahead of
  // it). Its triangles go into geometries of their own (the same vertex buffers, an index of their own) that turn
  // about its trailing edge, MD.flap = { x, y }: the leading edge lifts and the slot opens, as on the real cars.
  function flapPick(isl) {
    const W = isl.filter(s => s.hi[0] < -1.5 && s.lo[1] > 0.55 && s.hi[2] - s.lo[2] > 0.3 && s.hi[0] - s.lo[0] < 0.35);
    if (!W.length) return null;
    const yT = Math.max(...W.map(w => w.hi[1])), R = W.filter(w => w.hi[1] > yT - 0.2), xR = Math.min(...R.map(w => w.lo[0]));
    const hx = R.map(w => w.hi[0]).filter(v => v < xR + 0.3).sort((a, b) => a - b);
    let gap = 0, cut = null;
    for (let k = 1; k < hx.length; k++) if (hx[k] - hx[k - 1] > gap) { gap = hx[k] - hx[k - 1]; cut = (hx[k] + hx[k - 1]) / 2; }
    if (cut == null || gap < 0.03) return null;
    const F = R.filter(w => w.hi[0] < cut);
    let x = 9, y = -9; for (const w of F) { x = Math.min(x, w.lo[0]); y = Math.max(y, w.hi[1]); }
    return { F: new Set(F), x, y };
  }
  // The halo's centre pillar, foot and all (2026-12-13), cut out of the full-detail body the same way, so the
  // driver's view can lose it whole (Settings: Halo, js/r3-shaders.js HALO_PILLAR) and not by boxes, which left
  // its curved foot on the dash. The halo's islands: high (above 0.88 m) and not below 0.6 m, from about the
  // driver's back to no further than 1.35 m, within 0.45 m of the centre line (some models build the pillar
  // alone, some the whole halo in one or two pieces), and the narrow pieces on the pillar itself, its decals
  // (within 12 cm of the centre line, ahead of 0.75 m, above 0.75 m). Of those, the triangles ahead of 0.8 m,
  // within 12 cm of the centre line and below the halo's top bar (4 cm under its highest point) are the
  // pillar: the bar where the hoop's arms meet stays with the hoop.
  function splitHalo(MD, merged) {
    if (MD.haloDone) return; MD.haloDone = true;
    const out = [], cand = []; let yTop = -1;
    for (const p of merged.slice()) {
      if (p.flap) continue;
      const P = p.G.attributes.position, I = p.G.index.array, nv = P.count, par = new Int32Array(nv);
      for (let i = 0; i < nv; i++) par[i] = i;
      const f = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
      for (let t = 0; t < I.length; t += 3) { const a = f(I[t]); par[f(I[t + 1])] = a; par[f(I[t + 2])] = a; }
      const box = new Map();
      for (let v = 0; v < nv; v++) {
        const r = f(v); let b = box.get(r); if (!b) box.set(r, b = [9, -9, 9, -9, 0]);
        const X = P.getX(v), Y = P.getY(v), Z = Math.abs(P.getZ(v));
        if (X < b[0]) b[0] = X; if (X > b[1]) b[1] = X; if (Y < b[2]) b[2] = Y; if (Y > b[3]) b[3] = Y; if (Z > b[4]) b[4] = Z;
      }
      const halo = new Set();
      for (const [r, b] of box) if (b[2] > 0.6 && b[1] < 1.35 && (b[3] > 0.88 && b[0] > -0.15 && b[1] > 0.85 && b[4] < 0.45 || b[4] < 0.12 && b[0] > 0.75 && b[3] > 0.75)) { halo.add(r); if (b[4] > 0.12) yTop = Math.max(yTop, b[3]); }
      if (halo.size) cand.push({ p, f, halo });
    }
    if (yTop < 0) yTop = 0.95;
    for (const { p, f, halo } of cand) {
      const P = p.G.attributes.position, I = p.G.index.array;
      const keep = [], pil = [];
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t], b = I[t + 1], c = I[t + 2];
        const cx = (P.getX(a) + P.getX(b) + P.getX(c)) / 3, cy = (P.getY(a) + P.getY(b) + P.getY(c)) / 3, cz = Math.abs((P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3);
        (halo.has(f(a)) && cx > 0.8 && cz < 0.12 && cy < yTop - 0.04 ? pil : keep).push(a, b, c);
      }
      if (!pil.length) continue;
      const T = I.constructor, G2 = new THREE.BufferGeometry();
      for (const k of Object.keys(p.G.attributes)) G2.setAttribute(k, p.G.attributes[k]);
      G2.setIndex(new THREE.BufferAttribute(T.from(pil), 1)); G2.computeBoundingSphere();
      p.G.setIndex(new THREE.BufferAttribute(T.from(keep), 1)); p.G.computeBoundingSphere();
      out.push({ G: G2, m: p.m, cast: p.cast, pillar: true });
    }
    merged.push(...out);
  }
  // The model's own steering column (2026-12-13): a thin rod on the centre line, 1 to 3 cm across, running
  // from the dash back to where the model's own wheel stood. The game puts its wheel at WHEEL_C.x and
  // WHEEL_Y, up to 5 cm off the model's, so on some models (the Mercedes: its tip at 0.77 m) the rod's end
  // came out through the face of the wheel. The rod's front end is pulled back to 2 cm behind the wheel's
  // centre on every model, inside the wheel's back.
  function trimColumn(MD, merged) {
    if (MD.colDone) return; MD.colDone = true;
    const xCut = WHEEL_C.x + 0.02;
    for (const p of merged) {
      if (p.flap || p.pillar) continue;
      const P = p.G.attributes.position, I = p.G.index.array, nv = P.count, par = new Int32Array(nv);
      for (let i = 0; i < nv; i++) par[i] = i;
      const f = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
      for (let t = 0; t < I.length; t += 3) { const a = f(I[t]); par[f(I[t + 1])] = a; par[f(I[t + 2])] = a; }
      const box = new Map();
      for (let v = 0; v < nv; v++) {
        const r = f(v); let b = box.get(r); if (!b) box.set(r, b = [9, -9, 9, -9, 0]);
        const X = P.getX(v), Y = P.getY(v), Z = Math.abs(P.getZ(v));
        if (X < b[0]) b[0] = X; if (X > b[1]) b[1] = X; if (Y < b[2]) b[2] = Y; if (Y > b[3]) b[3] = Y; if (Z > b[4]) b[4] = Z;
      }
      const rod = new Set();
      for (const [r, b] of box) if (b[4] < 0.016 && b[1] - b[0] > 0.15 && b[0] < xCut && b[0] > 0.6 && b[2] > 0.55 && b[3] < 0.75 && b[3] - b[2] < 0.05) rod.add(r);
      if (!rod.size) continue;
      // (its long triangles run the rod's whole length, so its front end is pulled back, not cut off)
      let moved = 0;
      for (let v = 0; v < nv; v++) if (rod.has(f(v)) && P.getX(v) < xCut) { P.setX(v, xCut); moved++; }
      if (moved) { P.needsUpdate = true; p.G.computeBoundingSphere(); }
    }
  }
  // a material's copy for the pillar: the same in every way but the HALO_PILLAR define
  function pillarMat(MD, m) {
    const pm = MD.pillarMats || (MD.pillarMats = new Map());
    if (pm.has(m)) return pm.get(m);
    const src = MD.mats[m], ud = src.userData; src.userData = {};
    const c = src.clone(); src.userData = ud;
    c.userData = Object.assign({}, ud);
    for (const k of ['defaultAttributeValues', 'onBeforeRender', 'onBeforeCompile']) c[k] = src[k];
    if (src.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) c.customProgramCacheKey = src.customProgramCacheKey;
    c.defines = Object.assign({}, src.defines, { HALO_PILLAR: '' });
    pm.set(m, c);
    return c;
  }
  function splitFlap(MD, merged) {
    if (MD.flapDone) return; MD.flapDone = true;
    const isl = [];
    for (const p of merged) {
      const P = p.G.attributes.position, I = p.G.index.array, nv = P.count, par = new Int32Array(nv);
      for (let i = 0; i < nv; i++) par[i] = i;
      const f = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
      for (let t = 0; t < I.length; t += 3) { const a = f(I[t]); par[f(I[t + 1])] = a; par[f(I[t + 2])] = a; }
      const by = new Map();
      for (let v = 0; v < nv; v++) {
        const r = f(v); let s = by.get(r); if (!s) by.set(r, s = { p, root: r, lo: [9, 9, 9], hi: [-9, -9, -9] });
        const X = P.getX(v), Y = P.getY(v), Z = P.getZ(v);
        if (X < s.lo[0]) s.lo[0] = X; if (X > s.hi[0]) s.hi[0] = X; if (Y < s.lo[1]) s.lo[1] = Y; if (Y > s.hi[1]) s.hi[1] = Y; if (Z < s.lo[2]) s.lo[2] = Z; if (Z > s.hi[2]) s.hi[2] = Z;
      }
      p.par = f; isl.push(...by.values());
    }
    const pick = flapPick(isl);
    for (const p of merged) { const f = p.par; delete p.par; if (!pick) continue;
      const roots = new Set([...pick.F].filter(s => s.p === p).map(s => s.root));
      if (!roots.size) continue;
      const I = p.G.index.array, keep = [], flap = [];
      for (let t = 0; t < I.length; t += 3) (roots.has(f(I[t])) ? flap : keep).push(I[t], I[t + 1], I[t + 2]);
      const T = I.constructor, G2 = new THREE.BufferGeometry();
      for (const k of Object.keys(p.G.attributes)) G2.setAttribute(k, p.G.attributes[k]);
      G2.setIndex(new THREE.BufferAttribute(T.from(flap), 1)); G2.computeBoundingSphere();
      p.G.setIndex(new THREE.BufferAttribute(T.from(keep), 1)); p.G.computeBoundingSphere();
      merged.push({ G: G2, m: p.m, cast: p.cast, flap: true });
    }
    if (pick) MD.flap = { x: pick.x, y: pick.y };
  }

  // The full-detail body's shadow in one draw. A car close to the camera is drawn into the near
  // shadow map in full detail, part by part (some 20 to 30 draws a car); its parts that cast and
  // never move against the body are merged here, once per model, into one position-only mesh per
  // kind of face culling, which only the shadow cameras see (layer SHADOW_ONLY). Same triangles,
  // same depth material: the same shadow. Cut-out parts keep their own (their depth needs the
  // texture). The wheels, the wing flap and the driver are not part of it: they move.
  const _sv = new THREE.Vector3();
  function shadowBody(MD) {
    if (MD.shBody) return MD.shBody;
    const by = new Map();
    for (const p of mergedBody(MD, MD.lods[0])) {
      const mat = MD.mats[p.m];
      if (!p.cast || p.flap || mat.alphaTest > 0 || mat.alphaMap || mat.transparent) continue;
      // (the halo's centre pillar casts in a draw of its own, so the driver's view can lose its shadow on
      // the nose along with the pillar: Settings > Halo, hidden)
      // (the halo pillar stays in the merged shadow: a draw of its own per car cost ten shadow draws for a
      // shadow on the nose nobody could see with the halo hidden)
      const key = mat.side + '|' + mat.shadowSide;
      if (!by.has(key)) by.set(key, { side: mat.side, shadowSide: mat.shadowSide, pos: [], idx: [], halo: false });
      const b = by.get(key), P = p.G.attributes.position, I = p.G.index, base = b.pos.length / 3;
      for (let i = 0; i < P.count; i++) { _sv.fromBufferAttribute(P, i); b.pos.push(_sv.x, _sv.y, _sv.z); }
      for (let i = 0; i < I.count; i++) b.idx.push(base + I.getX(i));
    }
    MD.shBody = [...by.values()].map(b => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      g.computeBoundingSphere();
      const m = new THREE.MeshBasicMaterial({ side: b.side, colorWrite: false, depthWrite: false });
      m.shadowSide = b.shadowSide != null ? b.shadowSide : null;
      return { g, m, halo: b.halo };
    });
    return MD.shBody;
  }
  // The halo pillar's shadow, off while the driver's view hides the halo (render3d, the car in focus).
  // With the merged shadow body off (a damaged car) the pillar's own draws cast: those go off too.
  function haloShadow(u, off) {
    if (!!u.haloShOff === off) return;
    u.haloShOff = off;
    const sb = u.shBody;
    if (sb) for (const q of sb.halo) q.castShadow = !off;
    if (u.lodGroups) for (const q of u.lodGroups[0].children) if (q.isMesh && q.material && q.material.defines && 'HALO_PILLAR' in q.material.defines && (!sb || !sb.on)) q.castShadow = !off;
  }
  // Shadow casters that hang from one moving frame (the steering wheel's spin, the wing flap's
  // hinge), merged the way shadowBody merges the body: the parent's direct children that cast and
  // need no texture for their depth go into one position-only mesh per kind of face culling, in
  // the parent's frame, which only the shadow cameras see (layer SHADOW_ONLY); the parts stop
  // casting. Same triangles in the same places, same depth sides: the same shadow, in fewer draws
  // (2026-12-14: the driven car's near shadow map took 21 draws, eight of them the wheel's parts).
  // Returns { meshes, parts }; nothing to merge, nothing changed.
  function mergeCasters(parent, list) {
    const by = new Map(), parts = [], meshes = [];
    for (const q of list) {
      const mat = q.material, g = q.geometry;
      if (!q.isMesh || q.isSkinnedMesh || q.isInstancedMesh || q.parent !== parent || !q.castShadow || q.customDepthMaterial || Array.isArray(mat) || !mat) continue;
      if (mat.transparent || mat.alphaTest > 0 || mat.alphaMap || mat.displacementMap || g.morphAttributes.position || !g.attributes.position) continue;
      const key = mat.side + '|' + mat.shadowSide;
      if (!by.has(key)) by.set(key, { side: mat.side, shadowSide: mat.shadowSide, pos: [], idx: [] });
      const b = by.get(key), P = g.attributes.position, I = g.index, base = b.pos.length / 3;
      q.updateMatrix();
      for (let i = 0; i < P.count; i++) { _sv.fromBufferAttribute(P, i).applyMatrix4(q.matrix); b.pos.push(_sv.x, _sv.y, _sv.z); }
      if (I) for (let i = 0; i < I.count; i++) b.idx.push(base + I.getX(i));
      else for (let i = 0; i < P.count; i++) b.idx.push(base + i);
      parts.push(q);
    }
    if (parts.length < 2) return { meshes, parts: [] };
    for (const b of by.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      g.computeBoundingSphere();
      const m = new THREE.MeshBasicMaterial({ side: b.side, colorWrite: false, depthWrite: false });
      m.shadowSide = b.shadowSide != null ? b.shadowSide : null;
      const q = new THREE.Mesh(g, m);
      q.castShadow = true; q.receiveShadow = false; q.layers.set(F1.R3Shadow.SHADOW_ONLY); if (F1.R3Shadow.CAR_SH) q.layers.enable(F1.R3Shadow.CAR_SH);
      q.userData.shOnly = true; q.userData.noSplit = true;
      parent.add(q); meshes.push(q);
    }
    for (const q of parts) q.castShadow = false;
    for (const q of meshes) q.userData.mergedFrom = parts; // (debug: tools can cast the parts again to compare)
    return { meshes, parts };
  }
  // a damaged car's body loses parts, which the merged mesh would still shadow: its parts cast again
  function shadowBodyOff(u) {
    const sb = u.shBody;
    if (!sb || !sb.on) return;
    sb.on = false;
    for (const q of sb.meshes) q.visible = false;
    for (const m of sb.parts) m.castShadow = true;
    u.haloShOff = false; // (haloShadow applies again to the parts)
  }

  // The full-detail wheels of all four corners in one draw per material (some 14 to 20 draws a car
  // become 3 to 6). The vertices stay in each part's own frame, as they were modelled, and every one
  // knows which of eight frames moves it (aWb: 0 to 3 the turning wheels FL FR RL RR, 4 to 7 the
  // brake ducts and uprights, which steer but do not turn); the car's eight matrices go up as a
  // uniform, and the vertex shader's own matrices are replaced by theirs times the frame's. The
  // rest of the shader (tyre wear, ground occlusion, shadows, fog) reads the same values it did on a
  // separate mesh, so the picture is the same. The materials are this car's own copies, since the
  // uniform is. The wheels' shadow is merged too (one position-only mesh per kind of face culling,
  // layer SHADOW_ONLY). A damaged car, or one that has lost a wheel, goes back to its separate parts.
  // Debug: G.__noWheelMerge.
  const WHL_VERT = [
    'uniform mat4 uWhl[8]; attribute float aWb;',
    'mat4 wMM, wMV; mat3 wNM;',
    'void wInit() { mat4 W = uWhl[int(aWb + 0.5)]; wMM = modelMatrix * W; wMV = modelViewMatrix * W; wNM = normalMatrix * mat3(W); }',
    '#define modelMatrix wMM', '#define modelViewMatrix wMV', '#define normalMatrix wNM'].join('\n') + '\n';
  function whlPatch(sh, hold) {
    sh.uniforms.uWhl = hold;
    sh.vertexShader = WHL_VERT + sh.vertexShader.replace('void main() {', 'void main() {\n  wInit();');
  }
  const WHL_KEYS = ['FL', 'FR', 'RL', 'RR'];
  function whlGeo(MD) {
    if (MD.whl) return MD.whl;
    const by = new Map(), sh = new Map(), v = new THREE.Vector3(), TS = tyShape(MD), L = MD.lods[0], ctr = new THREE.Vector3();
    WHL_KEYS.forEach((key, wi) => {
      const W = L.wheels[key];
      ctr.add(v.fromArray(W.c).multiplyScalar(0.25));
      const add = (p, bone) => {
        const G2 = p.G, P = G2.attributes.position, N = G2.attributes.normal, T = G2.attributes.uv;
        const b = by.get(p.m) || { m: p.m, pos: [], nor: [], uv: [], wi: [], ts: [], wb: [], idx: [] };
        by.set(p.m, b);
        const base = b.wb.length;
        for (let i = 0; i < P.count; i++) {
          b.pos.push(P.getX(i), P.getY(i), P.getZ(i));
          b.nor.push(N.getX(i), N.getY(i), N.getZ(i));
          b.uv.push(T ? T.getX(i) : 0, T ? T.getY(i) : 0);
          b.wi.push(wi); b.ts.push(TS[key][0], TS[key][1]); b.wb.push(bone);
        }
        for (let i = 0; i < G2.index.count; i++) b.idx.push(base + G2.index.getX(i));
        const mat = MD.mats[p.m];
        if (!castsShadow(G2, mat)) return;
        const sk = mat.side + '|' + mat.shadowSide, c = sh.get(sk) || { side: mat.side, shadowSide: mat.shadowSide, pos: [], wb: [], idx: [] };
        sh.set(sk, c);
        const b2 = c.wb.length;
        for (let i = 0; i < P.count; i++) { c.pos.push(P.getX(i), P.getY(i), P.getZ(i)); c.wb.push(bone); }
        for (let i = 0; i < G2.index.count; i++) c.idx.push(b2 + G2.index.getX(i));
      };
      for (const p of W.parts) if (p.G.index.count >= 150) add(p, wi);
      for (const p of W.hub) add(p, 4 + wi);
    });
    let r = 0;
    for (const key of WHL_KEYS) r = Math.max(r, v.fromArray(L.wheels[key].c).distanceTo(ctr) + 0.75); // (a wheel's own reach, its steer and its travel)
    const geo = (b, full) => {
      const g = new THREE.BufferGeometry(), n = b.wb.length;
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      if (full) {
        // (normals as the parts have them: normalised bytes, or floats where the tyre has its own)
        g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
        g.setAttribute('aWi', new THREE.BufferAttribute(new Uint8Array(b.wi), 1));
        g.setAttribute('aTyS', new THREE.Float32BufferAttribute(b.ts, 2));
      }
      g.setAttribute('aWb', new THREE.BufferAttribute(new Uint8Array(b.wb), 1));
      g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      g.boundingSphere = new THREE.Sphere(ctr.clone(), r);
      return g;
    };
    MD.whl = { parts: [...by.values()].map(b => ({ m: b.m, G: geo(b, true) })), shadow: [...sh.values()].map(c => ({ side: c.side, shadowSide: c.shadowSide, G: geo(c, false) })) };
    return MD.whl;
  }
  // (called once the car's materials are settled, js/render3d.js modelFor: the copies take after them)
  function mergeWheels(root) {
    const u = root.userData, MD = u.md;
    if (!MD || u.whl || G.__noWheelMerge) return;
    // each material as this car draws it
    const mats = new Map(), L = MD.lods[0];
    for (let k = 0; k < 4; k++) {
      const w = u.wheels[k], W = L.wheels[WHL_KEYS[k]], ps = W.parts.filter(p => p.G.index.count >= 150);
      w.userData.lods[0].children.forEach((q, i) => mats.set(ps[i].m, q.material));
      w.userData.hubs[0].children.forEach((q, i) => mats.set(W.hub[i].m, q.material));
    }
    for (const m of mats.values()) if (m.transparent || m.alphaTest > 0) return; // (none has one today)
    const hold = { value: Array.from({ length: 8 }, () => new THREE.Matrix4()) }, grp = new THREE.Group();
    for (const { m, G: g } of whlGeo(MD).parts) {
      const src = mats.get(m), ud = src.userData;
      src.userData = {};
      const c = src.clone();
      src.userData = ud;
      const ex = ud.patchExtra;
      c.userData = Object.assign({}, ud, { patchKey: (ud.patchKey || '') + '_whl', patchExtra: sh => { if (ex) ex(sh); whlPatch(sh, hold); } });
      delete c.userData.r3s; delete c.userData.softRow;
      c.onBeforeRender = src.onBeforeRender;
      const q = new THREE.Mesh(g, c);
      q.lodS = u.sL[0]; q.receiveShadow = true;
      grp.add(q);
    }
    if (F1.R3Shadow) for (const s of whlGeo(MD).shadow) {
      const q = new THREE.Mesh(s.G, new THREE.MeshBasicMaterial({ side: s.side, colorWrite: false, depthWrite: false }));
      q.material.shadowSide = s.shadowSide != null ? s.shadowSide : null;
      q.castShadow = true; q.receiveShadow = false; q.layers.set(F1.R3Shadow.SHADOW_ONLY); if (F1.R3Shadow.CAR_SH) q.layers.enable(F1.R3Shadow.CAR_SH);
      q.userData.shOnly = true; q.userData.noSplit = true;
      const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      d.onBeforeCompile = sh => whlPatch(sh, hold);
      d.customProgramCacheKey = () => 'whlDepth';
      q.customDepthMaterial = d;
      grp.add(q);
    }
    for (const q of grp.children) { q.matrixAutoUpdate = false; q.userData.whl = true; }
    grp.matrixAutoUpdate = false;
    // the eight frames, taken from the wheels as the car poses them, whenever the scene's matrices are
    grp.updateMatrixWorld = function (force) {
      const M = hold.value;
      for (let k = 0; k < 4; k++) {
        const w = u.wheels[k], sp = w.userData.spin, tilt = sp && sp.parent;
        if (!tilt) continue;
        w.updateMatrix(); sp.updateMatrix(); tilt.updateMatrix();
        M[4 + k].copy(w.matrix);
        M[k].multiplyMatrices(w.matrix, tilt.matrix).multiply(sp.matrix);
      }
      THREE.Group.prototype.updateMatrixWorld.call(this, force);
    };
    grp.visible = false; root.add(grp); // (in the tree while its materials are patched; levels() takes it from there)
    u.whl = grp; u.useWhl = false;
  }
  // a wheel about to be thrown off takes its own parts with it, whichever way it was being drawn
  function wheelParts(w) {
    const d = w.userData;
    if (!d || !d.lods || !d.lods.length || d.lods.some(g => g.parent)) return;
    d.lods[0].visible = true; d.spin.add(d.lods[0]);
    if (d.hubs && d.hubs[0]) { d.hubs[0].visible = true; w.add(d.hubs[0]); }
  }

  function makeModelCar(team, num, comp) {
    const MD = modelFor(team);
    const root = new THREE.Group();
    const lodGroups = [], wheels = [], flapPivot = new THREE.Group();
    // the tail light: this car's own copy of the model's material, so it can flash alone
    const rainMat = MD.rear >= 0 ? MD.mats[MD.rear].clone() : new THREE.MeshStandardMaterial({ color: 0x400808 });
    rainMat.emissive = new THREE.Color(0xff2010); rainMat.emissiveIntensity = 0;
    // the tyres: this car's own copies of the model's tyre materials, which carry its tyres' wear
    const tyWear = new THREE.Vector4(), tyHold = { value: tyWear }, tyMats = new Map();
    const tyComp = { value: F1.R3Tyre ? F1.R3Tyre.compColor(comp) : new THREE.Color(0xffd400) };
    // (where across the tread each wheel has worn, and its graining and blisters: js/car.js w.wz,
    // w.grain, w.blister, set each frame by js/render3d.js; and which way each wheel's axle points
    // out of the car, so the shader knows its inner shoulder from its outer)
    const tyZ = F1.R3Tyre && F1.R3Tyre.treadUniforms ? F1.R3Tyre.treadUniforms(['FL', 'FR', 'RL', 'RR'].map(key => {
      const W0 = MD.lods[0].wheels[key], ax = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion().fromArray(W0.q));
      return Math.sign(ax.z * W0.c[2]) || 1;
    })) : null;
    const tyMat = m => {
      if (tyMats.has(m)) return tyMats.get(m);
      const src = MD.mats[m], t = src.clone(), ud = Object.assign({}, src.userData);
      delete ud.r3s; // (patched afresh, js/r3-shaders.js)
      const ex = src.userData.patchExtra;
      ud.patchExtra = sh => { if (ex) ex(sh); sh.uniforms.uTyWear = tyHold; sh.uniforms.uTyComp = tyComp; if (tyZ) Object.assign(sh.uniforms, tyZ.u); };
      t.userData = ud;
      tyMats.set(m, t);
      return t;
    };
    // the rear-view mirrors: this car's own copies of the model's mirror glass, so only the car the camera rides
    // shows the live rear view (js/render3d.js mirrorStep, uMirOn 1); every other car keeps the sky probe's
    // reflection on its mirrors
    const mirOn = { value: 0 }, mirMats = new Map();
    const mirMat = m => {
      if (mirMats.has(m)) return mirMats.get(m);
      const src = MD.mats[m], t = src.clone(), ud = Object.assign({}, src.userData);
      delete ud.r3s;
      const ex = src.userData.patchExtra;
      ud.patchExtra = sh => { if (ex) ex(sh); mirPatch(sh, mirOn); };
      ud.patchKey = (ud.patchKey || '') + '_mir';
      t.userData = ud;
      mirMats.set(m, t);
      return t;
    };
    const matOf = m => { const k = m === MD.rear ? '' : surface(MD.mats[m].name || ''); return m === MD.rear ? rainMat : k === 'tyre' ? tyMat(m) : k === 'mirror' ? mirMat(m) : MD.mats[m]; };
    // only the larger, opaque parts cast shadows: the small ones (brackets, lamps, the parts
    // inside the wheels) cannot be told apart in a shadow map's texels and cost a draw each
    const meshOf = (G2, m) => {
      const mat = matOf(m), q = new THREE.Mesh(G2, mat);
      q.castShadow = !mat.transparent && (G2.boundingSphere.radius > 0.3 || G2.index.count > 1500);
      return q;
    };
    // parts hidden inside a wheel (brake discs and the like, a few dozen triangles) are left out
    const wheelPart = p => p.G.index.count >= 150;
    MD.lods.forEach((L, lod) => {
      const g = new THREE.Group();
      // (the body's parts merged by material, once per model: a draw per material instead of one
      // per part. Parts that cast shadows and parts that do not stay apart, as do parts whose
      // vertex formats differ, so the picture and the shadows are the same as before)
      for (const p of mergedBody(MD, L)) {
        const q = meshOf(p.G, p.m); q.castShadow = p.cast;
        if (p.pillar) q.material = pillarMat(MD, p.m);
        // (the flap's parts hang from its hinge, flapPivot, which js/render3d.js turns)
        if (p.flap) { if (!flapPivot.parent) { flapPivot.position.set(MD.flap.x, MD.flap.y, 0); g.add(flapPivot); } q.position.set(-MD.flap.x, -MD.flap.y, 0); flapPivot.add(q); } else g.add(q);
      }
      g.visible = lod === 0;
      root.add(g);
      lodGroups.push(g);
    });
    // (the full-detail body's shadow in one draw, see shadowBody; G.__noShadowBody: part by part)
    const shBody = { on: false, meshes: [], parts: [], halo: [] };
    if (!G.__noShadowBody && F1.R3Shadow) {
      for (const { g, m, halo } of shadowBody(MD)) {
        const q = new THREE.Mesh(g, m);
        q.castShadow = true; q.receiveShadow = false; q.layers.set(F1.R3Shadow.SHADOW_ONLY); if (F1.R3Shadow.CAR_SH) q.layers.enable(F1.R3Shadow.CAR_SH);
        q.userData.shOnly = true; q.userData.noSplit = true;
        lodGroups[0].add(q); shBody.meshes.push(q);
        if (halo) shBody.halo.push(q);
      }
      if (shBody.meshes.length) {
        for (const q of lodGroups[0].children) {
          if (!q.isMesh || q.userData.shOnly || !q.castShadow) continue;
          const mt = q.material;
          if (mt.alphaTest > 0 || mt.alphaMap || mt.transparent) continue;
          q.castShadow = false; shBody.parts.push(q);
        }
        shBody.on = true;
        // (the wing flap's parts, which turn on their hinge, in one draw of their own: mergeCasters;
        // a damaged car's flap parts cast again with the rest, shadowBodyOff)
        if (flapPivot.children.length > 1 && !G.__noCasterMerge) { const r = mergeCasters(flapPivot, flapPivot.children.slice()); shBody.meshes.push(...r.meshes); shBody.parts.push(...r.parts); }
      }
    }
    // A model's tyre is two meshes (tread over the shoulders, and sidewall) meeting in a ring, each
    // with its own normals, so the light broke along the join. Once per model, the normals of every
    // vertex the tyre's meshes share (same place, a tenth of a millimetre) are averaged across both,
    // and the tyre shades as one surface.
    if (!MD.tyresWelded) {
      MD.tyresWelded = true;
      for (const L of MD.lods) for (const key of Object.keys(L.wheels)) {
        const parts = L.wheels[key].parts.filter(p => surface(MD.mats[p.m].name || '') === 'tyre');
        if (!parts.length) continue;
        const acc = new Map(), kOf = (P, i) => Math.round(P.getX(i) * 1e4) + ',' + Math.round(P.getY(i) * 1e4) + ',' + Math.round(P.getZ(i) * 1e4);
        for (const p of parts) {
          const P = p.G.attributes.position, N = p.G.attributes.normal;
          if (!N) continue;
          for (let i = 0; i < P.count; i++) { const k = kOf(P, i), a = acc.get(k) || [0, 0, 0]; a[0] += N.getX(i); a[1] += N.getY(i); a[2] += N.getZ(i); acc.set(k, a); }
        }
        for (const p of parts) {
          const P = p.G.attributes.position, N = p.G.attributes.normal;
          if (!N) continue;
          for (let i = 0; i < P.count; i++) { const a = acc.get(kOf(P, i)), l = Math.hypot(a[0], a[1], a[2]) || 1; N.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
          N.needsUpdate = true;
        }
      }
    }
    // wheels: one pivot per corner (steers), spinning group inside, both LODs
    // (which wheel each tyre vertex belongs to, for its wear: once per model)
    if (!MD.wiDone) {
      MD.wiDone = true;
      const TS = tyShape(MD);
      ['FL', 'FR', 'RL', 'RR'].forEach((key, wi) => { for (const L of MD.lods) for (const p of L.wheels[key].parts) {
        const n = p.G.attributes.position.count;
        if (!p.G.attributes.aWi) p.G.setAttribute('aWi', new THREE.BufferAttribute(new Uint8Array(n).fill(wi), 1));
        if (!p.G.attributes.aTyS) { const a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = TS[key][0]; a[i * 2 + 1] = TS[key][1]; } p.G.setAttribute('aTyS', new THREE.BufferAttribute(a, 2)); }
      } });
    }
    for (const key of ['FL', 'FR', 'RL', 'RR']) {
      const W0 = MD.lods[0].wheels[key];
      const pivot = new THREE.Group();
      pivot.position.set(W0.c[0], W0.c[1], W0.c[2]);
      // the wheel's camber: the spinning group turns about the wheel's own (tilted) axle
      const tilt = new THREE.Group();
      tilt.quaternion.fromArray(W0.q);
      pivot.add(tilt);
      const spin = new THREE.Group();
      tilt.add(spin);
      const lodMeshes = [], hubs = [];
      MD.lods.forEach((L, lod) => {
        const grp = new THREE.Group();
        for (const p of L.wheels[key].parts) if (wheelPart(p)) grp.add(meshOf(p.G, p.m));
        grp.visible = lod === 0;
        spin.add(grp); lodMeshes.push(grp);
        // brake ducts and upright ends: they steer with the wheel but do not spin
        const hg = new THREE.Group();
        for (const p of L.wheels[key].hub) hg.add(meshOf(p.G, p.m));
        hg.visible = lod === 0;
        pivot.add(hg); hubs.push(hg);
      });
      // compound marking on both sidewalls
      const stripes = [];
      for (const sd of MD.retyred ? [] : [-1, 1]) { // (the 2026 tyre carries its markings itself)
        const t = new THREE.Mesh(new THREE.TorusGeometry(W0.r * 0.79, 0.011, 6, 40), compoundMat(comp));
        t.position.z = sd * (W0.w * 0.5 - 0.012);
        spin.add(t); stripes.push(t);
      }
      root.add(pivot);
      pivot.userData = { spin, front: key[0] === 'F', stripes, lods: lodMeshes, hubs };
      wheels.push(pivot);
    }
    // the driver's number on the nose (the model's own race numbers were left out), lying on
    // the nose and reading from the front, following its slope
    const numMat = new THREE.MeshStandardMaterial({ map: F1.R3T.number(num, '#ffffff'), transparent: true, depthWrite: false, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const ns = MD.meta.nose, slope = Math.max(-0.6, Math.min(0.15, ns.slope || 0));
    const ng = new THREE.PlaneGeometry(0.26, 0.13); ng.rotateX(-Math.PI / 2); ng.rotateY(-Math.PI / 2); ng.rotateZ(Math.atan(slope));
    const nose = new THREE.Mesh(ng, numMat);
    nose.position.set(ns.x, ns.y + 0.004, 0);
    root.add(nose);
    const wl = new THREE.Group();
    wl.position.y = WL_Y;
    for (const [m, G2] of wheelsLowGeo(MD)) { const q = meshOf(G2, m); q.receiveShadow = true; wl.add(q); }
    wl.visible = false;
    const farG = new THREE.Group();
    for (const [G2, mat] of farGeo(MD)) { const q = new THREE.Mesh(G2, mat); q.castShadow = !mat.transparent; q.receiveShadow = true; farG.add(q); }
    farG.visible = false;
    root.add(farG);
    const midG = new THREE.Group();
    for (const [G2, mat] of MD.midG) { const q = new THREE.Mesh(G2, mat); q.castShadow = !mat.transparent; q.receiveShadow = true; midG.add(q); }
    for (const p of mergedBody(MD, MD.lods[1])) if (p.m === MD.rear) { const q = meshOf(p.G, p.m); q.castShadow = false; midG.add(q); }
    for (const [m, G2] of wheelsLowGeo(MD)) if (isTyre(MD, m)) { const q = meshOf(G2, m); q.position.y = WL_Y; q.receiveShadow = true; midG.add(q); }
    midG.visible = false;
    root.add(midG);
    const driverIdx = Math.max(0, team.drivers.findIndex(d => d[3] === num));
    const cockpit = buildCockpit(team, driverIdx, MD);
    root.add(cockpit.group);
    // T-cam mount points: the camera is bolted to the pod, so it moves only with the chassis
    const tcamEye = new THREE.Object3D(), tcamLook = new THREE.Object3D();
    // (without a pod of its own (fw48, vf26) the camera goes where the other models' pods put it: at
    // -0.44 it sat inside the airbox, whose glossy inside, mirroring the sky, filled the cockpit)
    tcamEye.position.set(0.05, 1.14, 0); tcamLook.position.set(30, -0.6, 0); // (owner 2026-12-03: a few inches lower, 7.5 cm)
    // the model has its own T-cam pod (the part in the driver's colour): the camera sits on its nose
    {
      const pod = MD.lods[0].body.find(p => /driver_?colou?r|colordriver|_color(\.|$)/i.test(MD.mats[p.m].name));
      if (pod) {
        if (!pod.G.boundingBox) pod.G.computeBoundingBox();
        const b = pod.G.boundingBox;
        tcamEye.position.set(b.max.x + 0.02, b.max.y - 0.04, 0);
      }
    }
    const eyeA = new THREE.Object3D(), lookA = new THREE.Object3D();
    // The onboard eye rides a pivot at the neck that follows the driver's head at a fraction of
    // its turn (eyeP), so the view leans into corners without swinging wildly.
    const eyeP = new THREE.Group(); eyeP.position.copy(cockpit.neck); eyeP.rotation.order = 'YZX'; root.add(eyeP);
    eyeA.position.copy(EYE).sub(cockpit.neck); lookA.position.set(30 - cockpit.neck.x, -2.4 - cockpit.neck.y, 0); // about 6 degrees down: the road, the halo and the wheel share the frame
    eyeP.add(eyeA, lookA);
    // Helmet cam: fixed to the car, above and behind the helmet, looking forward over the visor at the
    // halo, the wheel and the front tyres (centred; the helmet stays in the bottom of the frame)
    const hEye = new THREE.Object3D(), hLook = new THREE.Object3D();
    { const e = G.__helmetEye || [-0.12, 1.46, -6.2]; hEye.position.set(e[0], e[1], 0); hLook.position.set(30, e[2], 0); }
    root.add(hEye, hLook); // bolted to the chassis, not the head
    root.add(tcamEye, tcamLook);
    root.userData = { wheels, wheelsLow: wl, flapPivot, rainMat, spin: 0, comp, lodGroups, farG, midG, tyWear, tyComp, tyZ, shBody, md: MD, shadowGeo: meta2(MD), shadowMat: FAR_SHADOW(), nose, helmet: cockpit.helmet, model: true, carId: MD.id, cockpit, tcamEye, tcamLook, eyeA, lookA, eyeP, hEye, hLook, mirOn };
    // Who fades with what when the level changes. A mesh points at its set's fade value; the car's
    // materials are shared with the team mate, so the value reaches the shader per draw (lodHook).
    const u = root.userData, sL = u.sL = [{ v: 0 }, { v: 0 }, { v: 0 }], sC = u.sC = { v: 0 }, sI = u.sI = { v: 0 };
    const tag = (o, S) => o.traverse(m => { if (m.isMesh) m.lodS = S; });
    lodGroups.forEach((g, k) => tag(g, sL[k]));
    // at low detail only the big shapes reach the shadow maps, whose texels cannot hold the rest
    lodGroups[1].traverse(m => { if (m.isMesh && m.geometry.boundingSphere.radius < 0.9) m.castShadow = false; });
    wl.traverse(m => { if (m.isMesh && surface(m.material.name || '') !== 'tyre') m.castShadow = false; });
    for (const w of wheels) {
      w.userData.lods.forEach((g, k) => tag(g, sL[k]));
      w.userData.hubs.forEach((g, k) => tag(g, sL[k]));
      w.userData.stripes.forEach(m => { m.lodS = sL[0]; });
    }
    tag(wl, sL[1]); tag(midG, sL[1]); tag(farG, sL[2]); tag(nose, sC);
    const hel = new Set(cockpit.helmet || []), ck = cockpit;
    ck.kids = ck.group.children.slice().map(ch => { let h = false; ch.traverse(m => { if (hel.has(m)) h = true; }); tag(ch, h ? sC : sI); return { ch, h }; });
    for (const o of [root, wl]) o.traverse(m => { if (m.isMesh && m.material && !Array.isArray(m.material)) { m.material.userData.lodFade = true; m.material.onBeforeRender = lodHook; } });
    u.lodFrom = -1; u.innerT = -1;
    updateCockpit(root, 0);
    return root;
  }
  // The per-draw fade value (r3-shaders, lodFade). three calls this after it has worked out the
  // mesh's normal matrix and before it uploads it, and the shader normalises its normals anyway, so
  // the matrix's scale is a free per-draw number that needs no uniform and no copy of the material.
  // (the shader reads the fade as the length of the normal matrix's first column, less 1, so the
  // matrix is first brought to unit length: a mesh placed with a scale, as two of the cockpit's
  // are, otherwise read as part faded for good and was drawn as a stipple that moved every frame)
  // (a crashed car's body adds three times its row in the soft-body texture, js/r3-damage.js)
  // The live rear view on the mirror glass of the car the camera rides: js/render3d.js mirrorStep draws the scenery's
  // low-detail copy and the cars behind into a small target from one camera on the car looking back (MIR.vp its view
  // and projection). Each pixel of the glass takes its reflected ray, goes MIR.d metres along it and looks that point up
  // in the target: no fitting to the glass's UVs (each model's are its own), and the left and right faces read their
  // own sides from the one picture. The error is the camera's 0.7 m offset from each mirror, nil at MIR.d and under 2
  // degrees from 8 m out to the horizon.
  // (the ray is the one a driver's eye sees, MIR.eye (js/render3d.js: on the car, between the mirrors, at their
  // height), not the camera's: the T-cam sits 0.35 m over the mirrors and its true reflection looked 19 degrees down at
  // the road just behind the car, the glass a grey smear. A real driver sets the mirrors for their own eye: road and
  // horizon behind, as F1 25's T-cam shows them too.)
  const MIR = { tex: { value: null }, vp: { value: new THREE.Matrix4() }, d: { value: 25 }, eye: { value: new THREE.Vector3() }, up: { value: new THREE.Vector3(0, 1, 0) } };
  function mirPatch(sh, on) {
    sh.uniforms.uMirTex = MIR.tex; sh.uniforms.uMirVP = MIR.vp; sh.uniforms.uMirD = MIR.d; sh.uniforms.uMirEye = MIR.eye; sh.uniforms.uMirUp = MIR.up; sh.uniforms.uMirOn = on;
    sh.vertexShader = 'varying vec3 vMirW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMirW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    // (the picture goes straight into the outgoing light, times the glass's 85 per cent: through the lighting, the
    // car's baked self-shade took the glass, sunk in its housing, for occluded and the picture came out near black)
    sh.fragmentShader = 'varying vec3 vMirW; uniform sampler2D uMirTex; uniform mat4 uMirVP; uniform float uMirD; uniform vec3 uMirEye; uniform vec3 uMirUp; uniform float uMirOn; vec3 mirCol = vec3(0.0); float mirK = 0.0;\n' + sh.fragmentShader
      .replace('#include <opaque_fragment>', '  outgoingLight = mix(outgoingLight, mirCol * 0.85, mirK);\n#include <opaque_fragment>')
      .replace('#include <lights_fragment_maps>', [
        '#include <lights_fragment_maps>',
        '  if (uMirOn > 0.5) {',
        // (the glass taken as upright, its own tilt being each model's, and a touch convex, as a race car's mirror is:
        // the 6 cm glass spans 4 degrees flat, three times that here, centred 2 degrees under the horizon, so it shows the
        // road behind and the skyline above it, as F1 25's do)
        '    vec3 mirN = inverseTransformDirection(geometryNormal, viewMatrix), mirV = normalize(vMirW - uMirEye);',
        '    mirN = normalize(mirN - uMirUp * dot(mirN, uMirUp));',
        '    if (dot(mirN, mirV) > 0.0) mirN = -mirN;',
        '    vec3 mirR = reflect(mirV, mirN);',
        '    { float e = dot(mirR, uMirUp); vec3 hz = mirR - uMirUp * e; float hl = max(length(hz), 1e-4), el = atan(e, hl) * 3.0 - 0.035; mirR = hz / hl * cos(el) + uMirUp * sin(el); }',
        '    vec4 mirC = uMirVP * vec4(vMirW + mirR * uMirD, 1.0);',
        '    if (mirC.w > 0.0) {',
        '      vec2 mirUv = mirC.xy / mirC.w * 0.5 + 0.5;',
        // (past the picture's edge, the edge itself: an outer facet of a two-faced glass (sf26) looks wider than the camera)
        '      mirCol = texture2D(uMirTex, clamp(mirUv, 0.0, 1.0)).rgb; mirK = 1.0;',
        '    }',
        '  }'].join('\n'));
  }
  function lodHook(rn, sc, cam, g, o) {
    const S = o.lodS, e = o.normalMatrix.elements, R = o.softRow;
    const L = Math.hypot(e[0], e[1], e[2]) || 1, k = (1 + (S && S.v ? S.v : 0) + (R && R.v ? 3 * R.v : 0)) / L;
    if (Math.abs(k - 1) < 1e-6) return;
    for (let i = 0; i < 9; i++) e[i] *= k;
  }
  // Every group levels() can take out of the scene graph, in it or out of it now. A car's teardown
  // (js/render3d.js freeCar) has to reach them all: walking the scene graph alone missed the parts
  // unhooked at that moment (the levels not in use, the cockpit of a car seen from outside), and
  // every race left their buffers and textures on the GPU.
  function allParts(root) {
    const u = root.userData, out = [root];
    if (!u.lodGroups) return out;
    out.push(...u.lodGroups);
    for (const w of u.wheels) out.push(...(w.userData.lods || []), ...(w.userData.hubs || []));
    for (const g of [u.whl, u.wheelsLow, u.midG, u.farG]) if (g) out.push(g);
    const ck = u.cockpit;
    if (ck) { out.push(ck.group); for (const { ch } of ck.kids) out.push(ch); }
    return out;
  }
  // Which parts stand in the scene for the levels in mask (bit 0 full, bit 1 low, bit 2 far).
  // Parts not in use are taken out of the scene graph, or three would still update every matrix
  // inside them each frame (the full-detail body, wheels and cockpit of twenty cars is thousands
  // of nodes). inner: whether the cockpit interior is there. From outside a car only its helmet
  // shows in the opening, so beyond a few metres the rest of the cockpit (some eighty meshes: the
  // wheel and its buttons, the arms, harness and pads) goes, and its animation stops with it.
  // The far level for one extra pass (js/render3d.js mirrorStep: the cars in the rear-view mirrors, where a car 10 m
  // back is some 30 pixels and its dozen full-detail draws were most of the pass's time): on, every other part of the
  // car out of sight and the far mesh in; off, back as it was. False when the car has no far mesh to show.
  const _farKids = new Map();
  function farSwap(root, on) {
    const u = root.userData, fg = u.farG;
    if (on) {
      if (!fg || !u.lodGroups || u.lod === 2 || _farKids.has(root) || !bakeFar(u.md) || !u.wheels.every(w => w.userData.lods.length)) return false;
      const hid = [];
      for (const k of root.children) if (k !== fg && k.visible) { k.visible = false; hid.push(k); }
      _farKids.set(root, { hid, had: fg.parent === root, vis: fg.visible });
      if (fg.parent !== root) root.add(fg);
      fg.visible = true;
      return true;
    }
    const st = _farKids.get(root);
    if (!st) return false;
    _farKids.delete(root);
    for (const k of st.hid) k.visible = true;
    if (!st.had) root.remove(fg);
    fg.visible = st.vis;
    return true;
  }
  function levels(u, root, mask, inner) {
    const put = (g, on, par) => { g.visible = on; if (on && !g.parent) par.add(g); else if (!on && g.parent) g.parent.remove(g); };
    // (the mid level stands in for the low-detail model, its body and its wheels)
    const mid = !!u.useMid;
    u.lodGroups.forEach((g, k) => put(g, !!(mask & (1 << k)) && !(k === 1 && mid), root));
    // the compound rings on the sidewalls are a centimetre wide: full detail only. At low detail
    // the four wheels are the merged pair of meshes (unless one has come off in a crash)
    const merged = !!u.wheelsLow && u.wheels.every(w => w.userData.lods.length);
    for (const w of u.wheels) {
      const on = k => !!(mask & (1 << k)) && !(k === 1 && (merged || mid)) && !(k === 0 && u.useWhl);
      w.userData.lods.forEach((g, k) => put(g, on(k), w.userData.spin));
      if (w.userData.hubs) w.userData.hubs.forEach((g, k) => put(g, on(k), w));
      w.userData.stripes.forEach(m => { m.visible = !!(mask & 1); });
    }
    if (u.whl) put(u.whl, !!(mask & 1) && !!u.useWhl, root); // (the full-detail wheels, merged)
    if (u.wheelsLow) put(u.wheelsLow, !!(mask & 2) && merged && !mid, root);
    if (u.midG) put(u.midG, !!(mask & 2) && mid, root);
    if (u.farG) put(u.farG, !!(mask & 4), root);
    // the number and the driver stay on at low detail: they are what the eye goes to on a car
    if (u.nose) u.nose.visible = !!(mask & 3);
    const ck = u.cockpit;
    if (ck) {
      if (u.helmet) u.helmet.forEach(m => { if (m.userData.cast == null) m.userData.cast = m.castShadow; m.castShadow = m.userData.cast && !!(mask & 1); });
      const hm = ck.helmet && ck.helmet.hm;
      if (hm) { const fine = !!(mask & 1), l = fine ? hm.geo.hi : hm.geo.lo; hm.shell.geometry = l.shell; hm.visor.geometry = l.visor; hm.hardware.visible = fine; }
      put(ck.group, !!(mask & 3), root);
      ck.inner = inner;
      for (const { ch, h } of ck.kids) { const on = inner || h; if (on && ch.parent !== ck.group) ck.group.add(ch); else if (!on && ch.parent === ck.group) ck.group.remove(ch); }
    }
  }
  // Going from one level to another the two stand together for a moment, and every pixel of the
  // car moves from the one to the other in turn (a dissolve with no see-through, r3-shaders). dt 0
  // changes at once, for a camera cut onto the car or a level being compiled.
  const FADE_S = 0.32, EASE = t => t * t * (3 - 2 * t);
  function setLod(root, lod, inner = true, dt = 0) {
    const u = root.userData;
    if (!u.lodGroups) return;
    if (u.hurt && u.shBody && u.shBody.on) shadowBodyOff(u);
    // the mid level, unless the car is damaged (it cannot show a dent or a missing wheel either),
    // or the atlas cannot be made; then the low-detail model as it is. Debug: G.__noMid
    const wantMid = !!u.midG && !G.__noMid && !u.hurt && !u.pitWheels && u.wheels.every(w => w.userData.lods.length) && bakeFar(u.md);
    if (wantMid !== !!u.useMid) { u.useMid = wantMid; if (u.lod != null && u.lod >= 0) levels(u, root, (u.lodFrom >= 0 ? 1 << u.lodFrom : 0) | (1 << u.lod), u.inner || u.innerT >= 0); }
    // the merged full-detail wheels, unless the car is damaged (each wheel may hang or come off alone)
    // or its wheels are coming off in a pit stop (pitWheels, js/r3-pitcrew.js: each goes whole, rim and all)
    const wantWhl = !!u.whl && !G.__noWheelMerge && !u.hurt && !u.pitWheels && u.wheels.every(w => w.userData.lods.length);
    if (wantWhl !== !!u.useWhl) { u.useWhl = wantWhl; if (u.lod != null && u.lod >= 0) levels(u, root, (u.lodFrom >= 0 ? 1 << u.lodFrom : 0) | (1 << u.lod), u.inner || u.innerT >= 0); }
    if (u.lod === lod && u.inner === inner && u.lodFrom < 0 && u.innerT < 0 && !(lod === 2 && u.hurt)) return; // settled, as nearly every car is on nearly every frame
    // the far mesh cannot show a dent or a missing wheel, and it needs its atlas
    if (lod === 2 && (u.hurt || !u.wheels.every(w => w.userData.lods.length) || !bakeFar(u.md))) lod = 1;
    const clear = () => { u.sL[0].v = u.sL[1].v = u.sL[2].v = u.sC.v = 0; };
    const mask = () => (u.lodFrom >= 0 ? 1 << u.lodFrom : 0) | (1 << u.lod);
    if (u.lod == null || u.lod < 0 || !dt) {
      if (u.lod === lod && u.lodFrom === -1 && u.inner === inner && u.innerT === -1) return;
      u.lod = lod; u.lodFrom = -1; u.inner = inner; u.innerT = -1; u.sI.v = 0; clear();
      levels(u, root, 1 << lod, inner);
      return;
    }
    if (lod !== u.lod) {
      if (u.lodFrom === lod) { u.lodFrom = u.lod; u.lodT = 1 - u.lodT; } // turned back part way
      else { u.lodFrom = u.lod; u.lodT = 0; clear(); }
      u.lod = lod;
      levels(u, root, mask(), u.inner || u.innerT >= 0);
    }
    if (u.lodFrom >= 0) {
      u.lodT = Math.min(1, u.lodT + dt / FADE_S);
      if (u.lodT >= 1) { u.lodFrom = -1; clear(); levels(u, root, 1 << lod, u.inner || u.innerT >= 0); }
      else {
        const t = Math.max(0.01, EASE(u.lodT)), a = u.lodFrom, b = u.lod;
        u.sL[a].v = 1 + t; u.sL[b].v = t;
        u.sC.v = a === 2 ? t : b === 2 ? 1 + t : 0; // number and driver are the same at full and low detail
      }
    }
    if (inner !== u.inner) {
      u.inner = inner; u.innerT = u.innerT >= 0 ? 1 - u.innerT : 0;
      if (inner) levels(u, root, mask(), true);
    }
    if (u.innerT >= 0) {
      u.innerT = Math.min(1, u.innerT + dt / FADE_S);
      if (u.innerT >= 1) { u.innerT = -1; u.sI.v = 0; if (!inner) levels(u, root, mask(), false); }
      else { const t = Math.max(0.01, EASE(u.innerT)); u.sI.v = inner ? t : 1 + t; }
    }
  }

  // ---------- cockpit: steering wheel, driver, T-cam pod ----------
  // Positions are in the car frame (metres, +X forward, +Z right) measured against the
  // model: the visor sits at X 0.17-0.21, Y 1.09-1.11, the airbox top at about Y 1.09.
  // The onboard eye sits under the halo's top bar, far enough forward that the bar frames
  // the top of the view and the centre pillar runs down to the nose (as on a real onboard);
  // the wheel is about 40 cm ahead and 15 cm below it, with the hands at quarter to three.
  const EYE = new THREE.Vector3(0.52, 0.81, 0), WHEEL_C = new THREE.Vector3(0.85, 0.68, 0), SW_MIN_Y = 0.70;
  // Wheel centre height per car, so the top of each car's wheel stands 2 cm BELOW the top of its own
  // dashboard (it stood 2.54 cm above, and read too high). Measured off the converted models: the dash
  // (flat top of the scuttle ahead of the wheel, off the halo's centre pillar) is 0.707 to 0.770 m up, and
  // the wheel's half height is 0.081 to 0.088 m, so centre = dash top - 0.02 - half height.
  const WHEEL_Y = { amr26: 0.6186, fw48: 0.6026, vf26: 0.6026, mac26: 0.6406, mcl40: 0.6346, r26: 0.6386, rb22: 0.6256, sf26: 0.6616, w17: 0.6426 };
  // steering wheel turn per unit of road-wheel angle: an F1 wheel turns about one full turn
  // lock to lock (about +-180 degrees; a little more at Monaco) for some 20 degrees of front
  // wheel, so full lock here (0.36 rad) is half a turn of the wheel
  const STEER_RATIO = Math.PI / 0.36;
  const GRIP_X = 0.131; // grip centres from the wheel's centre line (the U grips' outer bars)

  // ---------- the wheel's screen: live data for the car being driven ----------
  // drawn in the reference drawing's pixels (DISP_PX: width, height, left, top), twice over
  const DISP_PX = [605, 420, 715, 85], DISP_K = 2;
  // lamp colours in linear HDR: lit ones go well past 1 so they glow (and bloom) in a dark cockpit
  const LED_ON = [new THREE.Color(1, 0.9, 0).multiplyScalar(5), new THREE.Color(0.1, 1, 0.12).multiplyScalar(5), new THREE.Color(1, 0.06, 0.04).multiplyScalar(5)];
  const LED_OFF = [new THREE.Color(0.1, 0.09, 0), new THREE.Color(0.01, 0.07, 0.015), new THREE.Color(0.1, 0.01, 0.01)];
  // Only the car being driven shows live data (updateCockpit); every other car's screen shows the same
  // resting picture. They share one: a canvas and a texture each were 5 MB of video memory a car.
  let restDisp = null;
  function makeDisplay() {
    if (!restDisp) restDisp = newDisplay();
    return { c: restDisp.c, g: restDisp.g, t: restDisp.t.clone(), last: 0, key: '', shared: true };
  }
  // this car's own screen, from the first time it is the one driven
  function ownDisplay(d) {
    const own = newDisplay();
    d.c = own.c; d.g = own.g; d.key = ''; d.shared = false;
    const swap = t => { const n = t.clone(); n.source = own.t.source; n.needsUpdate = true; t.dispose(); return n; };
    const was = d.t; d.t = swap(d.t);
    d.views = (d.views || []).map(swap);
    for (const m of d.mats || []) m.map = m.userData.dispView >= 0 ? d.views[m.userData.dispView] : m.map === was ? d.t : m.map;
  }
  function newDisplay() {
    const c = document.createElement('canvas'); c.width = DISP_PX[0] * DISP_K; c.height = DISP_PX[1] * DISP_K;
    // uploaded as plain RGBA and decoded from sRGB in the screen's shader: Chrome copies a 2D
    // canvas into an sRGB texture by a slow path that cost the GPU about 20 ms on every redraw
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
    const d = { c, g: c.getContext('2d'), t, last: 0, key: '' };
    drawDisplay(d, null);
    return d;
  }
  function drawDisplay(d, car) {
    const g = d.g;
    const kmh = car ? Math.round(car.speed * 3.6) : 0, gear = car ? car.gear : 0;
    const rpmF = car && car.spec ? Math.max(0, Math.min(1, (car.rpm - 9000) / (car.spec.rpmLimit - 9000))) : 0;
    const soc = car && car.soc != null ? car.soc : 0.8;
    const T = car ? car.wheels.map(w => Math.round(w.temp)) : [90, 90, 95, 95];
    const Wr = car ? car.wheels.map(w => Math.round((w.wear || 0) * 100)) : [0, 0, 0, 0];
    const mode = car ? (car.overtake ? 'OVERTAKE' : car.aeroX ? 'X-MODE' : car.deploy > 1000 ? 'DEPLOY' : car.harvest > 1000 ? 'HARVEST' : 'MIX 3') : 'MIX 3';
    const comp = car && car.compound ? car.compound.color : '#ffd400';
    const flash = rpmF > 0.985 && Math.floor(performance.now() / 70) % 2;
    const key = [kmh, gear, Math.round(rpmF * 15), flash, Math.round(soc * 100), mode, T.join(','), Wr.join(','), car ? car.lap + '/' + car.pos + (car.rpm | 0) : ''].join('|');
    if (key === d.key) return;
    d.key = key;
    g.setTransform(DISP_K, 0, 0, DISP_K, -DISP_PX[2] * DISP_K, -DISP_PX[3] * DISP_K);
    g.fillStyle = '#040405'; g.fillRect(DISP_PX[2], DISP_PX[3], DISP_PX[0], DISP_PX[1]);
    // shift lights: five yellow, five green, five red; all flash at the limiter
    const lit = Math.round(rpmF * 15);
    // (the shift lights are real emissive lamps on the wheel, set here from the same data)
    if (d.leds) d.leds.forEach((m, k) => { m.color.copy(!flash && k < lit ? LED_ON[k < 5 ? 0 : k < 10 ? 1 : 2] : LED_OFF[k < 5 ? 0 : k < 10 ? 1 : 2]); });
    // the screen and its grid
    const x0 = 735, x1 = 1300, y0 = 170, y1 = 495;
    g.fillStyle = '#000000'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    const font = (w, s) => `${w} ${s}px Titillium Web, Segoe UI, sans-serif`;
    g.textBaseline = 'middle';
    const txt = (s, x, y, size, col, al = 'center', w = 700) => { g.font = font(w, size); g.fillStyle = col; g.textAlign = al; g.fillText(s, x, y); };
    // row 1: lap, battery, position
    txt('LAP', 785, 193, 28, '#f2f3f5', 'left'); txt(String(car ? Math.max(1, car.lap) : 1), 912, 193, 34, '#f2f3f5', 'right');
    txt('SOC', 962, 193, 20, '#f2f3f5', 'left'); txt(Math.round(soc * 100) + '%', 1075, 193, 22, '#ffd400', 'right');
    txt('POS', 1123, 193, 28, '#f2f3f5', 'left'); txt(String(car ? car.pos : 1), 1262, 193, 34, '#f2f3f5', 'right');
    // gear in the middle column, speed and engine speed on the right, tyre on the left
    const cx0 = 962, cx1 = 1075;
    txt(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), (cx0 + cx1) / 2, 290, 150, '#ffffff', 'center', 800);
    txt(String(kmh), 1290, 240, 50, '#ffffff', 'right');
    txt('KPH', 1110, 240, 20, '#9aa6b2', 'left');
    txt(String(car ? Math.round(car.rpm || 0) : 0), 1245, 290, 38, '#3fe04a', 'right');
    txt('RPM', 1110, 290, 18, '#3fe04a', 'left');
    txt(mode === 'MIX 3' ? '' : mode, 1190, 332, 22, '#3fe04a', 'center');
    txt('P' + (car ? car.pos : 1), 845, 238, 44, '#c46cf2', 'center');
    g.strokeStyle = comp; g.lineWidth = 9; g.beginPath(); g.arc(848, 306, 34, 0, 6.283); g.stroke();
    g.strokeStyle = '#9aa0a8'; g.lineWidth = 3; g.beginPath(); g.arc(848, 306, 18, 0, 6.283); g.stroke();
    // headers and the tyre grid: wear (green, then yellow, then red) and temperature per corner
    txt('Wear', 790, 378, 22, '#f2f3f5'); txt('Temp', 900, 378, 22, '#f2f3f5'); txt('Temp', 1132, 378, 22, '#f2f3f5'); txt('Wear', 1245, 378, 22, '#f2f3f5');
    g.fillStyle = '#f0e400'; g.fillRect(cx0 + 2, 360, cx1 - cx0 - 4, 38);
    txt(mode.length > 7 ? mode.slice(0, 7) : mode, (cx0 + cx1) / 2, 380, 26, '#111111', 'center', 800);
    const wcol = w => (w < 40 ? '#18d81f' : w < 70 ? '#f0e400' : '#ff3322');
    const cell = (x, y, w, h, bg, s, col) => { if (bg) { g.fillStyle = bg; g.fillRect(x, y, w, h); } txt(s, x + w / 2, y + h / 2 + 2, 40, col, 'center', 600); };
    cell(737, 402, 108, 44, wcol(Wr[0]), String(Wr[0]), '#062306'); cell(847, 402, 112, 44, null, String(T[0]), '#ffffff');
    cell(737, 448, 108, 44, wcol(Wr[2]), String(Wr[2]), '#062306'); cell(847, 448, 112, 44, null, String(T[2]), '#ffffff');
    cell(1077, 402, 110, 44, null, String(T[1]), '#ffffff'); cell(1189, 402, 109, 44, wcol(Wr[1]), String(Wr[1]), '#062306');
    cell(1077, 448, 110, 44, null, String(T[3]), '#ffffff'); cell(1189, 448, 109, 44, wcol(Wr[3]), String(Wr[3]), '#062306');
    cell(cx0 + 2, 402, cx1 - cx0 - 4, 44, '#18d81f', 'ERS', '#062306');
    txt(String(Math.round(soc * 100)), (cx0 + cx1) / 2, 472, 40, '#ffffff', 'center', 600);
    g.strokeStyle = '#e8e8e8'; g.lineWidth = 2;
    g.beginPath();
    for (const [a, b, c2, e] of [[x0, 215, x1, 215], [x0, 358, x1, 358], [x0, 260, cx0, 260], [cx1, 260, x1, 260], [cx0, 215, cx0, y1], [cx1, 215, cx1, y1], [x0, 400, x1, 400]]) { g.moveTo(a, b); g.lineTo(c2, e); }
    g.stroke();
    d.t.needsUpdate = true;
    if (d.views) for (const t of d.views) t.needsUpdate = true;
  }

  let _carbonDark = null;
  let _tubMat = null, _padMat = null, _beltMat = null, _ghostMat = null;
  // draws nothing in the view; the shadow pass still renders the mesh's depth
  function shadowOnly() { return _ghostMat || (_ghostMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); }
  function cockpitMats(team, driverIdx) {
    const M = mats();
    // race suit: woven Nomex, matte with a soft sheen at grazing angles
    const suit = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(team.base).multiplyScalar(0.6), roughness: 0.85, metalness: 0, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(team.accent).multiplyScalar(0.5) });
    const panel = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(team.accent), roughness: 0.85, metalness: 0, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff).multiplyScalar(0.4) });
    // gloves: suede palms and knit backs, light grey so they read against the dark tub
    const glove = new THREE.MeshPhysicalMaterial({ color: 0x8f959e, roughness: 0.88, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xc8ccd2), side: THREE.DoubleSide });
    // grips: moulded rubber and alcantara
    const grip = new THREE.MeshPhysicalMaterial({ color: 0x121315, roughness: 0.9, sheen: 0.5, sheenRoughness: 0.7, sheenColor: new THREE.Color(0x3a3d44) });
    // the wheel itself: dark lacquered carbon
    const body = _carbonDark || (_carbonDark = new THREE.MeshPhysicalMaterial({ color: 0x15171a, roughness: 0.42, metalness: 0.1, clearcoat: 0.9, clearcoatRoughness: 0.12 }));
    const trim = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.35, metalness: 0.8 });
    // the T-cam pod colour tells the team's two cars apart: black for the first driver, fluorescent yellow for the second
    const pod = new THREE.MeshPhysicalMaterial({ color: driverIdx === 1 ? 0xd9ef00 : 0x111215, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
    // the tub: bare satin carbon, dark
    // the inside of the survival cell: bare twill weave under a thin satin resin coat
    if (!_tubMat) {
      const cf = F1.R3T.carbon(), wm = cf.map.clone(), wn = cf.normal.clone();
      wm.repeat.set(9, 9); wn.repeat.set(9, 9); wm.needsUpdate = wn.needsUpdate = true;
      // The tub lies deep in the cockpit well. The environment map (and on High and Ultra the live
      // reflection cube) is the world seen from outside the car, with no car in it, so the tub takes
      // it at the bodywork's level, not three times over, and with the same fade with depth below the
      // rim as the well's painted sides (cockpitPatch). At 3x and unshaded, its floor, sides and front
      // bulkhead mirrored the open sky and the grass (bright green on Medium) and, from the T-cam
      // tilted down, where the driver's legs are not drawn, showed as a pale gap in the cockpit floor.
      _tubMat = new THREE.MeshPhysicalMaterial({ map: wm, normalMap: wn, normalScale: new THREE.Vector2(0.3, 0.3), color: 0xb4b7bc, roughness: 0.5, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.25, side: THREE.DoubleSide });
      _tubMat.userData.patchKey = 'tub';
      _tubMat.userData.patchExtra = sh => cockpitPatch(sh, false);
      // energy-absorbing padding covered in black suede (the open cockpit is lit mostly by sky
      // bounce, so these take a little more of the environment than the bodywork)
      _padMat = new THREE.MeshPhysicalMaterial({ color: 0x3b3e44, roughness: 0.9, metalness: 0, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x7a7e88), envMapIntensity: 3 });
      // harness webbing
      _beltMat = new THREE.MeshPhysicalMaterial({ color: 0x24262b, roughness: 0.8, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x5a5e66), side: THREE.DoubleSide });
    }
    return { M, suit, panel, glove, grip, body, trim, pod, tub: _tubMat, pad: _padMat, belt: _beltMat };
  }

  // ---------- driver's gloves, sleeves and the tub they sit in ----------
  // The right hand's grip frame in the wheel's frame (x right, y up, z toward the driver):
  // origin on the grip's axis, x the palm's normal (see below), y up the
  // forearm toward the wrist (down and back toward the elbow in the tub), z = x * y. The
  // left is the mirror image.
  // gx, gy: the grip's centre in the wheel's frame (each car's own wheel has its own span)
  // k: a wider fist round a thicker grip (the hand scaled across the grip, not along the bar)
  function handMatrix(sd, gx = GRIP_X, gy = -0.019, gz = 0, k = 1) {
    // x is the palm's normal: inboard onto the grip, turned a little toward the nose so the
    // back of the glove faces out and back toward the driver
    const X = new THREE.Vector3(...(G.__handX || [-0.9, 0, -0.45])).normalize();
    // y runs back along the hand toward the wrist; the fingers curl about z = x * y, which has
    // to follow the grip's bar (the wheel's y) for the fist to close round it. So the wrist
    // sits behind the grip, toward the driver, dropped about 24 degrees for a forearm that
    // comes up from below.
    const Y = new THREE.Vector3(...(G.__handY || [0, -0.45, 1])); Y.addScaledVector(X, -Y.dot(X)).normalize();
    const Z = new THREE.Vector3().crossVectors(X, Y);
    const M = new THREE.Matrix4().makeTranslation(gx, gy, gz)
      .multiply(new THREE.Matrix4().makeRotationZ(0.06))
      .multiply(new THREE.Matrix4().makeBasis(X, Y, Z));
    if (k !== 1) M.multiply(new THREE.Matrix4().makeScale(k, k, 1));
    return sd > 0 ? M : new THREE.Matrix4().makeScale(-1, 1, 1).multiply(M);
  }
  // The driver's tub: a deep carbon well inside the cockpit opening, wide enough for the elbows.
  function tubGeo() {
    const parts = [];
    const plane = (w, h, x, y, z, rx, ry) => { const g = new THREE.PlaneGeometry(w, h); g.rotateX(rx || 0); g.rotateY(ry || 0); g.translate(x, y, z); parts.push(g); };
    plane(0.9, 0.4, 0.57, 0.24, 0, -Math.PI / 2); // floor
    for (const sd of [-1, 1]) plane(0.9, 0.42, 0.57, 0.45, sd * 0.198, 0, sd > 0 ? Math.PI : 0); // side walls
    plane(0.4, 0.62, 0.1, 0.53, 0, 0, Math.PI / 2); // seat back
    plane(0.4, 0.42, 1.0, 0.45, 0, 0, -Math.PI / 2); // front bulkhead
    return merge(parts);
  }
  // The cockpit as the driver sees it: the painted bodywork of the car itself forms the sides
  // of the opening, the inside of the cell is bare weave, and below the wheel the front
  // bulkhead has the dark mouth of the leg tunnel. From the eye the driver also sees their
  // own chest and the six-point harness under the wheel (povOnly: shown only from inside,
  // where the outside-view torso is hidden).
  const LIP_Y = x => 0.782 - Math.max(0, x - 0.55) * 0.06; // top of the front bulkhead, under the line of sight
  // Each 2026 model's bodywork over the front bulkhead (x 1.02 m, across its 32 cm, the halo left out):
  // its lowest point, measured off the converted models (2026-12-13). The bulkhead's top stays 1.2 cm under
  // it; at the one height for all (0.739 m) it stood up to 5 cm through the dash on 7 of the 9 cars.
  const BULK_SKIN = { amr26: 0.715, fw48: 0.687, vf26: 0.687, mac26: 0.713, mcl40: 0.713, r26: 0.700, rb22: 0.721, sf26: 0.739, w17: 0.741 };
  function cockpitInterior(K, mesh, id) {
    const grp = new THREE.Group(), povOnly = [];
    // front bulkhead with the leg tunnel's dark mouth
    const bs = new THREE.Shape(), bt = Math.min(LIP_Y(1.02) - 0.015, (BULK_SKIN[id] || 9) - 0.012);
    bs.moveTo(-0.16, 0.42); bs.lineTo(0.16, 0.42); bs.lineTo(0.16, bt); bs.lineTo(-0.16, bt); bs.lineTo(-0.16, 0.42);
    const hole = new THREE.Path(); hole.absellipse(0, 0.52, 0.12, 0.075, 0, Math.PI * 2, true); bs.holes.push(hole);
    // (placed in the geometry, not by the mesh: the tub's shading reads positions in the car's frame)
    const bulk = mesh(new THREE.ShapeGeometry(bs, 16).rotateY(-Math.PI / 2).translate(1.02, 0, 0), K.tub, false);
    grp.add(bulk);
    const tunnel = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 20, 1, true), K.M.cockpit, false);
    tunnel.rotation.z = Math.PI / 2; tunnel.scale.z = 0.625; tunnel.position.set(1.27, 0.52, 0); grp.add(tunnel);
    // the driver as seen from their own eyes: chest and stomach lying back under the wheel,
    // thighs running into the tunnel, and the harness over them
    const A = new THREE.Vector3(0.4, 0.575, 0), B = new THREE.Vector3(0.82, 0.465, 0);
    const torso = mesh(new THREE.CapsuleGeometry(0.12, A.distanceTo(B), 6, 16).scale(1, 1, 1.25), K.suit);
    placeBone(torso, A, B, true);
    grp.add(torso); povOnly.push(torso);
    for (const sd of [-1, 1]) {
      const th = mesh(new THREE.CapsuleGeometry(0.068, 0.36, 4, 12), K.suit);
      placeBone(th, new THREE.Vector3(0.84, 0.47, sd * 0.085), new THREE.Vector3(1.18, 0.58, sd * 0.09), true);
      grp.add(th); povOnly.push(th);
    }
    // harness: webbing laid over the chest, shoulder straps and lap straps into a central buckle
    const strap = (a, b, w) => {
      const m = mesh(new THREE.BoxGeometry(w, 1, 0.005), K.belt, false);
      placeBone(m, a, b);
      grp.add(m); povOnly.push(m); return m;
    };
    const buckle = new THREE.Vector3(0.705, 0.598, 0);
    for (const sd of [-1, 1]) {
      strap(new THREE.Vector3(0.43, 0.703, sd * 0.085), buckle.clone().add(new THREE.Vector3(-0.01, 0.002, sd * 0.03)), 0.05);
      strap(new THREE.Vector3(0.79, 0.545, sd * 0.13), buckle.clone().add(new THREE.Vector3(0.015, -0.006, sd * 0.03)), 0.05);
    }
    const disc = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 20), K.trim, false);
    disc.position.copy(buckle); disc.quaternion.setFromUnitVectors(_up, new THREE.Vector3(0.26, 0.97, 0).normalize()); disc.position.y += 0.006;
    grp.add(disc); povOnly.push(disc);
    povOnly.forEach(m => { m.visible = false; });
    return { grp, povOnly };
  }
  // ---------- the steering wheel ----------
  // Modelled on a modern F1 wheel: a carbon body 28 cm across with a screen and shift lights
  // on top, two button spines, five rotaries round a colour-coded multi-function dial, four
  // thumbwheels, and big moulded U grips round two finger holes. Laid out in the pixel space
  // of the reference drawing (1720 px across), converted to metres by WS; wheel frame: x right,
  // y up, z toward the driver, face at z = WF.
  const WS = 0.28 / 1720, WF = 0.013;
  const WX = px => (px - 1010) * WS, WY = py => (665 - py) * WS;
  const OUTLINE_R = [[1010, 75], [1200, 78], [1380, 95], [1520, 140], [1650, 190], [1740, 290], [1810, 450], [1858, 650], [1866, 860],
    [1840, 1060], [1780, 1190], [1690, 1240], [1580, 1225], [1500, 1150], [1420, 1090], [1250, 1075]];
  const GRIP_PATH = [[1640, 240], [1735, 330], [1790, 480], [1815, 680], [1815, 880], [1790, 1050], [1730, 1170], [1630, 1205], [1530, 1150]];
  // x, y, radius (px), cap colour, label, ink
  const BUTTONS = [
    [515, 200, 42, '#2fb2e6', 'N', '#ffffff'], [557, 336, 40, '#2a43c8', 'OV', '#ffffff'], [605, 468, 38, '#f5a524', '+10\n-1', '#1a1a1a'],
    [632, 604, 38, '#f2f2f2', 'BB-', '#1a1a1a'], [634, 742, 38, '#f2f2f2', 'A', '#1a1a1a'], [648, 880, 40, '#f07a1a', 'RCH', '#1a1a1a'],
    [1516, 207, 42, '#f0e400', 'PIT', '#1a1a1a'], [1476, 336, 40, '#e0362b', 'R', '#ffffff'], [1428, 468, 38, '#f5a524', '+1', '#1a1a1a'],
    [1406, 604, 38, '#f2f2f2', 'BB\n+', '#1a1a1a'], [1400, 742, 38, '#f2f2f2', 'OK', '#1a1a1a'], [1388, 877, 40, '#f5a524', 'BO', '#1a1a1a'],
  ];
  // rotaries: x, y, knob radius, pointer angle (radians clockwise from up), scale
  const ROTARIES = [
    { x: 790, y: 680, r: 66, a: -1.2, n: [7, 8, 9, 0, 1, 2, null, null, null, 4, 3, null], label: 'SOC', tag: '#101114' },
    { x: 815, y: 905, r: 68, a: 0.35, n: [1, 2, null, 5, 6, 7, 8, 9, 10, 11, 12, null], label: 'SCENARIO', tag: '#b23ac0' },
    { x: 1235, y: 680, r: 66, a: 0.5, n: [1, 2, 3, 4, 5, 6, null, null, null, 12, 13, 14], label: 'PU', tag: '#101114' },
    { x: 1222, y: 905, r: 68, a: -0.25, n: [6, null, null, 9, 10, 11, 12, 13, 14, 1, 2, null], label: 'HS', tag: '#2fa85a' },
  ];
  const MULTI = { x: 1017, y: 770, r: 85, ring: [95, 148], a: 0.45 };
  const MULTI_SEGS = [['TYRE', '#121214', '#fff'], ['FAIL\nB', '#e2272e', '#fff'], ['EXIT', '#2bb34a', '#fff'], ['BBAL', '#ffffff', '#111'], ['DRY', '#f4e300', '#111'],
    ['DISP', '#cfe9ab', '#111'], ['MODE', '#ffffff', '#111'], ['VOL', '#f4e300', '#111'], ['GAIN', '#ffffff', '#111'], ['DAMP', '#ffffff', '#111'],
    ['AERO', '#ffffff', '#111'], ['SLIP', '#1f3fdc', '#fff'], ['SHIFT', '#ffffff', '#111'], ['FAIL\nA', '#f5a623', '#111']];
  // thumbwheels: x, y, axis angle, label
  const DRUMS = [[330, 330, 0.95, 'ENTRY'], [1690, 330, -0.95, 'MID'], [515, 655, Math.PI / 2, 'BSHAPE'], [1505, 655, Math.PI / 2, 'TORQUE']];

  function wheelOutline() {
    const pts = OUTLINE_R.concat([[1010, 1085]], OUTLINE_R.slice(1).reverse().map(([x, y]) => [2020 - x, y]));
    const s = new THREE.Shape();
    s.moveTo(WX(pts[0][0]), WY(pts[0][1]));
    s.splineThru(pts.slice(1).concat([pts[0]]).map(([x, y]) => new THREE.Vector2(WX(x), WY(y))));
    for (const sd of [1, -1]) {
      // finger holes inside the grips: rounded slots
      const x0 = WX(sd > 0 ? 1530 : 2020 - 1650), x1 = WX(sd > 0 ? 1650 : 2020 - 1530), y0 = WY(1060), y1 = WY(392), r = 55 * WS;
      const h = new THREE.Path();
      h.moveTo(x0 + r, y0); h.lineTo(x1 - r, y0); h.quadraticCurveTo(x1, y0, x1, y0 + r); h.lineTo(x1, y1 - r); h.quadraticCurveTo(x1, y1, x1 - r, y1);
      h.lineTo(x0 + r, y1); h.quadraticCurveTo(x0, y1, x0, y1 - r); h.lineTo(x0, y0 + r); h.quadraticCurveTo(x0, y0, x0 + r, y0);
      s.holes.push(h);
    }
    return s;
  }

  // the printed carbon faceplate: weave, button spines, scales, the multi-function ring, labels
  let _face = null;
  const FACE = { x0: 140, y0: 60, w: 1740, h: 1190 };
  function wheelFace() {
    if (_face) return _face;
    const k = 2048 / FACE.w, c = document.createElement('canvas');
    c.width = 2048; c.height = Math.round(FACE.h * k);
    const g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, -FACE.x0 * k, -FACE.y0 * k);
    // twill weave from the shared carbon tile, one tile per 2.5 cm
    const wv = F1.R3T.carbon().map.image, pat = g.createPattern(wv, 'repeat'), sc = 0.025 / WS / wv.width;
    g.save(); g.scale(sc, sc); g.fillStyle = pat; g.fillRect(FACE.x0 / sc, FACE.y0 / sc, FACE.w / sc, FACE.h / sc); g.restore();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(FACE.x0, FACE.y0, FACE.w, FACE.h);
    // grips' upper housings and the button spines: smooth black mouldings
    const blob = (pts, fill) => {
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
      g.closePath(); g.fillStyle = fill; g.fill();
    };
    for (const m of [1, -1]) {
      const X = x => (m > 0 ? x : 2020 - x);
      blob([[450, 180], [520, 120], [610, 118], [650, 170], [700, 560], [708, 960], [650, 1010], [560, 995], [520, 700], [470, 400]].map(([x, y]) => [X(x), y]), '#0c0d0f');
      blob([[150, 560], [210, 300], [300, 200], [430, 150], [470, 260], [440, 380], [360, 400], [330, 600], [300, 1150], [160, 1000]].map(([x, y]) => [X(x), y]), '#0b0c0e');
      // highlight along the spine's inner edge
      g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 6; g.beginPath(); g.moveTo(X(650), 170); g.quadraticCurveTo(X(700), 560, X(705), 960); g.stroke();
    }
    // screen bezel
    g.fillStyle = '#050506'; g.beginPath(); g.roundRect(712, 82, 612, 426, 26); g.fill();
    // button bezels and the LED dots beside the screen
    for (const [x, y, r] of BUTTONS) { g.fillStyle = '#050506'; g.beginPath(); g.arc(x, y, r + 12, 0, 6.283); g.fill(); }
    for (const x of [668, 1366]) for (const y of [172, 211, 249]) { g.fillStyle = '#f4f6f8'; g.beginPath(); g.arc(x, y, 12, 0, 6.283); g.fill(); }
    // rotary scales and their tags
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const R of ROTARIES) {
      g.fillStyle = '#060607'; g.beginPath(); g.arc(R.x, R.y, R.r + 14, 0, 6.283); g.fill();
      g.font = '700 26px Titillium Web, Segoe UI, sans-serif'; g.fillStyle = '#f2f3f5';
      R.n.forEach((v, i) => { if (v == null) return; const a = (i / R.n.length) * Math.PI * 2 - Math.PI / 2 - 0.5; g.fillText(String(v), R.x + Math.cos(a) * (R.r + 34), R.y + Math.sin(a) * (R.r + 34)); });
      const tx = R.x, ty = R.y - R.r - 78 + (R.label === 'SCENARIO' || R.label === 'HS' ? 0 : 0);
      const ly = R.label === 'SCENARIO' || R.label === 'HS' ? R.y - R.r - 50 : R.y - R.r - 52;
      g.font = '800 26px Titillium Web, Segoe UI, sans-serif';
      const w = g.measureText(R.label).width + 26;
      g.fillStyle = R.tag; g.beginPath(); g.roundRect(tx - w / 2, ly - 18, w, 36, 8); g.fill();
      g.fillStyle = '#ffffff'; g.fillText(R.label, tx, ly + 1);
      void ty;
    }
    // the multi-function ring
    const M = MULTI, n = MULTI_SEGS.length;
    MULTI_SEGS.forEach(([lab, col, ink], i) => {
      const a0 = (i - 0.5) / n * Math.PI * 2 - Math.PI / 2, a1 = (i + 0.5) / n * Math.PI * 2 - Math.PI / 2;
      g.fillStyle = col; g.beginPath(); g.arc(M.x, M.y, M.ring[1], a0, a1); g.arc(M.x, M.y, M.ring[0], a1, a0, true); g.closePath(); g.fill();
      const am = (a0 + a1) / 2, rm = (M.ring[0] + M.ring[1]) / 2;
      g.save(); g.translate(M.x + Math.cos(am) * rm, M.y + Math.sin(am) * rm);
      g.fillStyle = ink; g.font = '800 19px Titillium Web, Segoe UI, sans-serif';
      lab.split('\n').forEach((t, j, all) => g.fillText(t, 0, (j - (all.length - 1) / 2) * 18));
      g.restore();
    });
    g.fillStyle = '#060607'; g.beginPath(); g.arc(M.x, M.y, M.ring[0], 0, 6.283); g.fill();
    // thumbwheel labels
    g.font = '800 30px Titillium Web, Segoe UI, sans-serif'; g.fillStyle = '#f2f3f5';
    for (const [word, x] of [['BSHAPE', 438], ['TORQUE', 1585]]) word.split('').forEach((ch, i) => g.fillText(ch, x, 612 + i * 23));
    for (const [word, x, y, a] of [['ENTRY', 285, 372, 0.62], ['MID', 1740, 372, -0.62]]) {
      g.save(); g.translate(x, y); g.rotate(a);
      g.fillStyle = '#3cc35a'; g.beginPath(); g.roundRect(-55, -15, 110, 30, 6); g.fill();
      g.fillStyle = '#ffffff'; g.font = '800 22px Titillium Web, Segoe UI, sans-serif'; g.fillText(word, 0, 1);
      g.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    // the body's cap UVs are in metres (ExtrudeGeometry): map the drawing's box onto them
    const Wm = FACE.w * WS, Hm = FACE.h * WS;
    t.repeat.set(1 / Wm, 1 / Hm); t.offset.set(-WX(FACE.x0) / Wm, -WY(FACE.y0 + FACE.h) / Hm);
    return (_face = t);
  }
  const _caps = new Map();
  function capTexture(col, label, ink) {
    const key = col + label + ink;
    if (_caps.has(key)) return _caps.get(key);
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(54, 50, 6, 64, 64, 66); grd.addColorStop(0, col); grd.addColorStop(1, col);
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(64, 64, 64, 0, 6.283); g.arc(64, 64, 56, 0, 6.283, true); g.fill();
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = label.split('\n');
    g.font = `800 ${lines.length > 1 ? 34 : label.length > 2 ? 40 : 52}px Titillium Web, Segoe UI, sans-serif`;
    lines.forEach((t, j) => g.fillText(t, 64, 66 + (j - (lines.length - 1) / 2) * 34));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; // the cylinder's cap is turned a quarter by rotateX
    _caps.set(key, t);
    return t;
  }
  let _drum = null;
  function drumTexture() {
    if (_drum) return _drum;
    const c = document.createElement('canvas'); c.width = 512; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#0e0f11'; g.fillRect(0, 0, 512, 64);
    for (let i = 0; i < 48; i++) { g.fillStyle = i % 2 ? '#1c1e22' : '#08090a'; g.fillRect(i * 512 / 48, 0, 512 / 96, 64); }
    g.fillStyle = '#f2f3f5'; g.font = '800 30px Titillium Web, Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 12; i++) g.fillText(String(i + 1), (i + 0.5) * 512 / 12, 33);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return (_drum = t);
  }

  // a lit screen: unlit material, brighter than white so it glows against the dark tub
  function screenMat(disp) {
    const screen = new THREE.MeshBasicMaterial({ map: disp.t, color: new THREE.Color(1.8, 1.8, 1.8), toneMapped: true });
    screen.onBeforeCompile = sh => {
      sh.uniforms.uDispK = F1.R3S.U.uDispK;
      sh.fragmentShader = 'uniform float uDispK;\n' + sh.fragmentShader;
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', [
        '  vec4 sampledDiffuseColor = texture2D(map, vMapUv);',
        '  vec3 dS = sampledDiffuseColor.rgb;',
        '  sampledDiffuseColor.rgb = mix(dS / 12.92, pow((dS + 0.055) / 1.055, vec3(2.4)), step(0.04045, dS));',
        '  diffuseColor *= sampledDiffuseColor; diffuseColor.rgb *= uDispK;',
      ].join('\n'));
    };
    screen.customProgramCacheKey = () => 'wheelScreen2';
    return screen;
  }
  // The car model's own steering wheel (every part of it, with its materials), in the wheel's
  // frame. Its screen shows the game's live display: the middle of the display at the screen's
  // own proportions.
  function modelWheel(spin, MD, disp, mesh) {
    for (const p of MD.swParts) {
      let mat = MD.mats[p.m];
      if (p.m === MD.sw.lcd) {
        if (!p.G.boundingBox) p.G.computeBoundingBox();
        const b = p.G.boundingBox, asp = (b.max.x - b.min.x) / Math.max(1e-3, b.max.y - b.min.y), da = DISP_PX[0] / DISP_PX[1];
        const t = disp.t.clone();
        if (asp > da) { t.repeat.set(1, da / asp); t.offset.set(0, (1 - da / asp) / 2); } else { t.repeat.set(asp / da, 1); t.offset.set((1 - asp / da) / 2, 0); }
        t.needsUpdate = true;
        disp.views = (disp.views || []).concat([t]);
        mat = screenMat({ t });
        mat.userData.dispView = disp.views.length - 1; (disp.mats = disp.mats || []).push(mat);
      }
      const q = mesh(p.G, mat, !mat.transparent);
      // (the small parts: buttons, lamps, the screen, the printed face. js/render3d.js shows them
      // only on the car being driven or watched and on cars within a few metres of the camera)
      if (p.G.index && p.G.index.count / 3 < 1500) (disp.fine = disp.fine || []).push(q);
      spin.add(q);
    }
  }
  function buildWheel(spin, K, disp, mesh) {
    // body: carbon, the printed face on the front cap
    const bodyG = new THREE.ExtrudeGeometry(wheelOutline(), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 3, curveSegments: 12 });
    bodyG.translate(0, 0, -0.01);
    const faceMat = new THREE.MeshPhysicalMaterial({ map: wheelFace(), roughness: 0.38, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    spin.add(mesh(bodyG, [faceMat, K.body]));
    // the moulded rubber grips round the finger holes
    for (const sd of [1, -1]) {
      const pts = GRIP_PATH.map(([x, y]) => new THREE.Vector3(WX(sd > 0 ? x : 2020 - x), WY(y), 0));
      const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 48, 0.0175, 18, false);
      tg.scale(1, 1, 1.35);
      spin.add(mesh(tg, K.grip));
    }
    // the screen with its shift lights, set into the bezel
    const screen = screenMat(disp);
    (disp.mats = disp.mats || []).push(screen);
    const scr = mesh(new THREE.PlaneGeometry(DISP_PX[0] * WS, DISP_PX[1] * WS), screen, false);
    scr.position.set(WX(DISP_PX[2] + DISP_PX[0] / 2), WY(DISP_PX[3] + DISP_PX[1] / 2), WF + 0.0006);
    spin.add(scr);
    // shift lights: 15 lamps over the screen (set from the revs), and the six white status lamps
    disp.leds = [];
    const lampG = new THREE.CircleGeometry(13 * WS, 20);
    for (let k = 0; k < 15; k++) {
      const m = new THREE.MeshBasicMaterial({ color: LED_OFF[k < 5 ? 0 : k < 10 ? 1 : 2].clone() });
      const l = new THREE.Mesh(lampG, m); l.position.set(WX(762 + k * 36.6), WY(108), WF + 0.0012); spin.add(l); disp.leds.push(m);
    }
    const white = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 4, 4.2) });
    for (const x of [668, 1366]) for (const y of [172, 211, 249]) { const l = new THREE.Mesh(lampG, white); l.position.set(WX(x), WY(y), WF + 0.0012); spin.add(l); }
    if (!disp.shared) drawDisplay(disp, null);
    // buttons: short caps with their legends
    for (const [x, y, r, col, lab, ink] of BUTTONS) {
      const cg = new THREE.CylinderGeometry(r * WS, r * WS * 1.04, 0.0045, 28); cg.rotateX(Math.PI / 2);
      const top = new THREE.MeshStandardMaterial({ map: capTexture(col, lab, ink), roughness: 0.4 });
      const side = new THREE.MeshStandardMaterial({ color: new THREE.Color(col).multiplyScalar(0.6), roughness: 0.5 });
      const b = mesh(cg, [side, top, side], false);
      b.position.set(WX(x), WY(y), WF + 0.0022);
      spin.add(b);
    }
    // rotaries: knurled knobs with a pointer
    const knobMat = new THREE.MeshPhysicalMaterial({ color: 0x111215, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    const knob = (x, y, r, a, big) => {
      const g = new THREE.Group(); g.position.set(WX(x), WY(y), WF);
      const kg = new THREE.CylinderGeometry(r * WS * 0.8, r * WS, big ? 0.011 : 0.009, 32); kg.rotateX(Math.PI / 2); kg.translate(0, 0, big ? 0.0055 : 0.0045);
      g.add(mesh(kg, knobMat, false));
      const pg = new THREE.BoxGeometry(r * WS * 0.5, r * WS * 1.9, 0.004); pg.translate(0, r * WS * 0.15, big ? 0.012 : 0.0105);
      const p = mesh(pg, knobMat, false); g.add(p);
      g.rotation.z = -a;
      spin.add(g);
    };
    for (const R of ROTARIES) knob(R.x, R.y, R.r, R.a, false);
    knob(MULTI.x, MULTI.y, MULTI.r, MULTI.a, true);
    // thumbwheels
    const drumMat = new THREE.MeshStandardMaterial({ map: drumTexture(), roughness: 0.6 });
    for (const [x, y, ang] of DRUMS) {
      const dg = new THREE.CylinderGeometry(0.0095, 0.0095, 0.02, 28);
      const d = mesh(dg, drumMat, false);
      d.position.set(WX(x), WY(y), WF - 0.002); d.rotation.z = ang;
      spin.add(d);
    }
    // shift paddles and clutch paddles behind the grips (seen through the finger holes)
    for (const sd of [-1, 1]) {
      const pd = mesh(new THREE.BoxGeometry(0.07, 0.11, 0.004), K.M.carbon);
      pd.position.set(sd * 0.095, 0.005, -0.03); pd.rotation.y = sd * 0.12; spin.add(pd);
      const cl = mesh(new THREE.BoxGeometry(0.05, 0.05, 0.004), K.M.carbon);
      cl.position.set(sd * 0.085, -0.07, -0.026); spin.add(cl);
    }
  }

  // ---------- the driver's arms ----------
  // A scanned human arm (MakeHuman, js/assets/arm.js) from the shoulder to the fingertips,
  // fingers posed round a grip and dressed in a suit sleeve and glove, skinned onto five
  // bones: shoulder, upper arm, forearm, forearm twist, hand. Each frame the hand is placed on
  // its grip, the elbow is solved, and every bone gets a rigid transform from the rest arm to
  // the car frame. The left arm is the right one mirrored.
  const ARM_SCALE = 1.12; // the base mesh is a small adult; a driver's reach to the wheel
  let _arm;
  function armData() {
    if (_arm !== undefined) return _arm;
    const A = F1.Assets && F1.Assets.arm;
    if (!A) return (_arm = null);
    const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
    // MakeHuman faces +z with y up and the right arm toward -x; the car faces +X with +Z right
    const toCar = (v, out = new THREE.Vector3()) => out.set(v[2] * ARM_SCALE, v[1] * ARM_SCALE, -v[0] * ARM_SCALE);
    const dirCar = v => new THREE.Vector3(v[2], v[1], -v[0]).normalize();
    const pos = new Float32Array(bytes(A.p)), ix = new Uint16Array(bytes(A.ix)), w = new Uint8Array(bytes(A.w)), zone = new Uint8Array(bytes(A.zone));
    const n = pos.length / 3, car = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { toCar([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], v); car.set([v.x, v.y, v.z], i * 3); }
    const J = A.joints, H = A.hand;
    const X0 = dirCar(H.x), Y0 = dirCar(H.y); Y0.addScaledVector(X0, -Y0.dot(X0)).normalize();
    const Z0 = new THREE.Vector3().crossVectors(X0, Y0);
    const RF0 = new THREE.Matrix4().makeBasis(X0, Y0, Z0).setPosition(toCar(H.c));
    const S0 = toCar(J.shoulder), E0 = toCar(J.elbow), F0 = toCar(J.fore2), W0 = toCar(J.wrist);
    return (_arm = { car, ix, w, zone, n, S0, E0, F0, W0, RF0inv: RF0.clone().invert(), L1: S0.distanceTo(E0), L2: E0.distanceTo(W0),
      h0: new THREE.Vector3().crossVectors(E0.clone().sub(S0), W0.clone().sub(E0)).normalize() });
  }
  // geometry for one side: the left is the right mirrored across the car's centre line
  const _armGeo = {}, _armArgs = {};
  // A car's own hand pose (js/assets/handpose.js, made by tools/handgrip.py): the glove re-posed
  // on the MakeHuman finger bones (knuckle, middle and end joint of every finger, skinned with the
  // base mesh's own weights) into the rest a grasp simulation found on that car's wheel, the palm
  // settled onto the handle and every finger closed round it. Returns
  // { car: rest positions in the car frame, fing: 1 where a vertex belongs to a finger, thumb:
  // the thumb's curl, rot (columns) and off: the hand's settle in its own frame } or null.
  const _pose = {};
  function handPose(id) {
    if (id in _pose) return _pose[id];
    const HP = F1.Assets && F1.Assets.handPose, P = HP && HP.cars[id], A = armData();
    if (!P || !A) return (_pose[id] = null);
    const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
    const pos = new Float32Array(bytes(P.p)), car = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) { car[i] = pos[i + 2] * ARM_SCALE; car[i + 1] = pos[i + 1] * ARM_SCALE; car[i + 2] = -pos[i] * ARM_SCALE; }
    return (_pose[id] = { car, fing: new Uint8Array(bytes(HP.fing)), thumb: P.thumb, off: P.off, rot: P.rot || [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
  }
  // The posed thumb stands up over the wheel's face; a driver tucks it into the grip's finger
  // hole. Bend it there: points along the thumb (from its root low on the fist to
  // its tip above the fist, in the grip frame: x into the palm, y toward the wrist, z along
  // the bar) turn about an axis through the root, the turn growing from nothing at the root
  // to the full angle past the middle joint, and fading out sideways so the palm stays put.
  // With a car's own hand pose the fingers are left alone (they have bones of their own there).
  // THUMB: [axis x, y, z, angle (radians)]; G.__thumb overrides it (then rebuild the arms).
  const THUMB = [1, 0, 0, 1.0], TH_ROOT = [0.012, 0.008, 0.008], TH_TIP = [0.02, 0, 0.072];
  function thumbBend(p, sd, T0, base, fing) {
    const A = armData(), T = G.__thumb || T0 || THUMB, inv = A.RF0inv, fwd = inv.clone().invert();
    const root = new THREE.Vector3(...TH_ROOT), tip = new THREE.Vector3(...TH_TIP), ax = tip.clone().sub(root), L = ax.length();
    ax.divideScalar(L);
    const q = new THREE.Quaternion(), axis = new THREE.Vector3(T[0], T[1], T[2]).normalize(), v = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < A.n; i++) {
      if (A.w[i * 5 + 4] < 100 || (fing && fing[i])) continue;
      v.set(base[i * 3], base[i * 3 + 1], base[i * 3 + 2]).applyMatrix4(inv);
      d.subVectors(v, root);
      const t = d.dot(ax) / L, r = d.clone().addScaledVector(ax, -d.dot(ax)).length();
      const k = THREE.MathUtils.smoothstep(t, 0.12, 0.6) * (1 - THREE.MathUtils.smoothstep(r, G.__thR0 || 0.011, G.__thR1 || 0.017));
      if (k <= 0) continue;
      q.setFromAxisAngle(axis, T[3] * k);
      v.sub(root).applyQuaternion(q).add(root).applyMatrix4(fwd);
      p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = sd < 0 ? -v.z : v.z;
    }
  }
  // debug: rebuild the arms' geometry after changing G.__thumb
  function rebuildArms() {
    for (const key of Object.keys(_armGeo)) {
      const G0 = _armGeo[key], args = _armArgs[key];
      delete _armGeo[key];
      const G1 = armGeo(...args);
      G0.attributes.position.array.set(G1.attributes.position.array); G0.attributes.position.needsUpdate = true; G0.computeVertexNormals();
      _armGeo[key] = G0;
    }
  }
  // one geometry per side, thumb bend (each car's wheel has its own thumb hole) and hand pose
  function armGeo(sd, T, poseId) {
    const key = [sd].concat(T || THUMB).map(x => +x.toFixed(4)).concat(poseId || '').join(',');
    if (_armGeo[key]) return _armGeo[key];
    const A = armData(), G = new THREE.BufferGeometry(), n = A.n, HP = poseId ? handPose(poseId) : null;
    const base = HP ? HP.car : A.car, p = new Float32Array(base);
    if (sd < 0) for (let i = 0; i < n; i++) p[i * 3 + 2] = -p[i * 3 + 2];
    const ix = new Uint16Array(A.ix);
    if (sd < 0) for (let t = 0; t < ix.length; t += 3) { const k = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = k; }
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const ws = [0, 1, 2, 3, 4].map(b => [b, A.w[i * 5 + b] / 255]).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const t = ws.reduce((s, x) => s + x[1], 0) || 1;
      ws.forEach(([b, x], k) => { si[i * 4 + k] = b; sw[i * 4 + k] = x / t; });
      const z = A.zone[i]; // 0 sleeve, 1 glove, 2 gauntlet, 3 knuckle panel
      col.set(z === 0 ? [1, 0, 0] : z === 3 ? [0, 0, 1] : [0, 1, 0], i * 3);
    }
    thumbBend(p, sd, T, base, HP && HP.fing);
    G.setAttribute('position', new THREE.BufferAttribute(p, 3));
    G.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    G.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    G.setAttribute('color', new THREE.BufferAttribute(col, 3));
    G.setIndex(new THREE.BufferAttribute(ix, 1));
    G.computeVertexNormals();
    _armArgs[key] = [sd, T, poseId];
    return (_armGeo[key] = G);
  }
  // Cloth relief, 1024 px for a 5 cm tile (about 50 px per millimetre), as heights:
  // R the suit's Nomex twill, G the glove backs' fine knit, B the palms' suede nap.
  let _fab = null;
  function fabricTexture() {
    if (_fab) return _fab;
    // scanned cloth (js/assets/fabric.js, CC0) when it is there; the drawn relief below otherwise
    if (F1.Assets && F1.Assets.fabric) {
      const img = new Image(), t = new THREE.Texture(img);
      img.onload = () => { t.needsUpdate = true; };
      img.src = F1.Assets.fabric;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
      return (_fab = t);
    }
    const N = 1024, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
    const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vnoise = (x, y, p) => { // tileable value noise with period p cells
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const h = (a, b) => hash(((a % p) + p) % p, ((b % p) + p) % p);
      return (h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx) * (1 - sy) + (h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx) * sy;
    };
    const TW = 32, KC = 16, KR = 22;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      // 2/2 twill: diagonal ribs, threads alternating every half period
      const rib = 0.5 + 0.5 * Math.cos(2 * Math.PI * (x + y) / TW);
      const thr = 0.5 + 0.5 * Math.cos(2 * Math.PI * (((Math.floor((x - y) / (TW / 2)) & 1) ? x : y) / (TW / 4)));
      const tw = 0.62 * rib + 0.28 * thr + 0.1 * vnoise(x / 8, y / 8, N / 8);
      // jersey knit: columns of V-shaped loops
      const u = x / KC, v = y / KR, fu = u - Math.floor(u), fv = v - Math.floor(v);
      const lobe = Math.sin(Math.PI * fu) ** 0.7, vee = 0.5 + 0.5 * Math.cos(2 * Math.PI * (fv + Math.abs(fu - 0.5) * 0.9));
      const kn = 0.55 * lobe * (0.4 + 0.6 * vee) + 0.15 * vnoise(x / 6, y / 6, N / 6);
      // suede: soft multi-octave nap
      const su = 0.5 * vnoise(x / 64, y / 64, N / 64) + 0.3 * vnoise(x / 16, y / 16, N / 16) + 0.2 * vnoise(x / 4, y / 4, N / 4);
      const i = (y * N + x) * 4;
      d[i] = tw * 255; d[i + 1] = Math.min(1, kn + 0.15) * 255; d[i + 2] = su * 255; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
    return (_fab = t);
  }
  // Suit and glove in one material. The vertex colour picks sleeve (r), glove (g) or knuckle
  // panel (b); in the glove, faces turned toward the palm are suede. Cloth relief comes from
  // fabricTexture, projected three ways onto the arm's rest pose (the geometry before
  // skinning), so the weave stays put on the cloth as the arm bends, and is applied as bump
  // relief from its screen-space slope. The gloves are black whatever the team: black knit
  // backs, a slightly deeper black knuckle panel, dark stitching. The sleeve and the band
  // round the gauntlet cuff take the team's colours.
  function armMaterial(team, sd) {
    const A = armData(), m3 = v => (sd < 0 ? new THREE.Vector3(v.x, v.y, -v.z) : v.clone());
    const suit = new THREE.Color(team.base), acc = new THREE.Color(team.accent);
    const glove = new THREE.Color(0x26272b), panel = new THREE.Color(0x1a1b1e);
    const X0 = new THREE.Vector3().setFromMatrixColumn(A.RF0inv.clone().invert(), 0);
    // Cloth sheen is light scattered by the fibres, so it takes the fabric's own colour; an
    // untinted sheen on a dark glove turns every edge pale where the sun grazes it
    const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.84, metalness: 0, sheen: 1, sheenRoughness: 0.65, sheenColor: new THREE.Color(0xffffff) });
    const u = {
      uSuit: { value: suit.multiplyScalar(0.8) }, uGlove: { value: glove }, uPanel: { value: panel }, uBand: { value: acc }, uSuede: { value: new THREE.Color(0x2b2c30) },
      uFab: { value: fabricTexture() }, uPalm: { value: m3(X0) }, uWrist: { value: m3(A.W0) }, uUpArm: { value: m3(A.F0.clone().sub(A.W0).normalize()) },
    };
    m.userData.patchKey = 'arm';
    m.userData.patchExtra = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vRP; varying vec3 vRN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRP = position; vRN = normal;');
      sh.fragmentShader = [
        'varying vec3 vRP; varying vec3 vRN;',
        'uniform vec3 uSuit; uniform vec3 uGlove; uniform vec3 uPanel; uniform vec3 uBand; uniform vec3 uSuede; uniform sampler2D uFab;',
        'uniform vec3 uPalm; uniform vec3 uWrist; uniform vec3 uUpArm;',
        'vec4 fabTri(vec3 p, vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;',
        '  return texture2D(uFab, p.zy) * w.x + texture2D(uFab, p.xz) * w.y + texture2D(uFab, p.xy) * w.z; }',
      ].join('\n') + '\n' + sh.fragmentShader
        .replace('#include <color_fragment>', [
          '  vec3 aN = normalize(vRN);',
          '  vec4 aF = fabTri(vRP / 0.05, aN);', // 5 cm tile
          '  float aGl = vColor.g + vColor.b, aSu = aGl * smoothstep(0.25, 0.55, dot(aN, uPalm));',
          '  float aAl = dot(vRP - uWrist, uUpArm);', // metres up the forearm from the wrist
          '  vec3 aCol = uSuit * vColor.r + uGlove * vColor.g + uPanel * vColor.b;',
          '  aCol = mix(aCol, uSuede, aSu);',
          // gauntlet: a band in the team's accent colour and a dark stitched edge
          '  float aCuff = vColor.g * step(0.0, aAl);',
          '  aCol = mix(aCol, uBand, aCuff * step(0.045, aAl) * step(aAl, 0.054));',
          '  aCol = mix(aCol, vec3(0.045), aCuff * step(0.064, aAl) * step(aAl, 0.068));',
          '  float aH = mix(aF.r, mix(aF.g, aF.b, aSu), aGl);',
          // the cloth reads at a glance: weave and knit light and dark, as on a real suit
          '  aCol *= mix(0.74, 1.12, aH);',
          // palm grip: a field of small dark silicone dots printed on the suede
          '  vec2 aDp = fract(vec2(vRP.x + vRP.z, vRP.y) * 190.0) - 0.5;',
          '  aCol = mix(aCol, vec3(0.03), aSu * (1.0 - smoothstep(0.17, 0.24, length(aDp))));',
          // gauntlet: a dark hook-and-loop strap round the wrist with a stitched edge
          '  float aStrap = aCuff * smoothstep(0.004, 0.008, aAl) * (1.0 - smoothstep(0.036, 0.04, aAl));',
          '  aCol = mix(aCol, vec3(0.05) * (0.8 + 0.4 * aF.b), aStrap);',
          '  aCol = mix(aCol, vec3(0.045), aCuff * (step(0.008, aAl) * step(aAl, 0.0095) + step(0.0345, aAl) * step(aAl, 0.036)));',
          // suit sleeve: stitched panel seams round the forearm, a darker double line
          '  float aSm = fract(aAl / 0.085);',
          '  aCol *= 1.0 - 0.45 * vColor.r * step(0.07, aAl) * (step(aSm, 0.012) + step(0.03, aSm) * step(aSm, 0.04));',
          '  diffuseColor.rgb = aCol;',
        ].join('\n'))
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.sheenColor *= clamp(diffuseColor.rgb * 2.6, 0.0, 1.0);')
        .replace('#include <normal_fragment_maps>', [
          '#include <normal_fragment_maps>',
          // bump relief from the cloth height (Mikkelsen's screen-space method)
          '  {',
          '    float aHs = aH * mix(0.00055, 0.0005, aSu);',
          '    vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition);',
          '    float dHx = dFdx(aHs), dHy = dFdy(aHs);',
          '    vec3 R1 = cross(sY, normal), R2 = cross(normal, sX);',
          '    float det = dot(sX, R1) * faceDirection;',
          '    vec3 grad = sign(det) * (dHx * R1 + dHy * R2);',
          '    normal = normalize(abs(det) * normal - grad);',
          '  }',
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.95, aSu);');
    };
    return m;
  }
  function makeArm(sd, team, T, poseId) {
    if (!armData()) return null;
    const bones = [0, 1, 2, 3, 4].map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
    const skel = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    // (three uploads a skeleton's bone texture every frame it is drawn: here only when poseArm has moved it)
    skel.moved = true;
    skel.update = function () { if (!this.moved && this.boneTexture) return; this.moved = false; THREE.Skeleton.prototype.update.call(this); };
    const mesh = new THREE.SkinnedMesh(armGeo(sd, T, poseId), armMaterial(team, sd));
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(skel, new THREE.Matrix4());
    mesh.frustumCulled = false; mesh.castShadow = true;
    return { sd, mesh, bones };
  }
  // Solve a right arm: hand frame Hc (hand frame to car frame), shoulder S. Fills out[0..4]
  // with rest-to-car bone transforms.
  const _a = { W: new THREE.Vector3(), E: new THREE.Vector3(), d: new THREE.Vector3(), p: new THREE.Vector3(), u: new THREE.Vector3(), f: new THREE.Vector3(), h: new THREE.Vector3(),
    m1: new THREE.Matrix4(), m2: new THREE.Matrix4(), q: new THREE.Quaternion(), qt: new THREE.Quaternion(), F: new THREE.Vector3(), S: new THREE.Vector3() };
  function frameMap(out, a0, h0, a1, h1, from, to) {
    // rotation taking (a0, h0) to (a1, h1), pivoting point `from` onto `to`
    const b0 = _a.p.crossVectors(a0, h0), M0 = _a.m1.makeBasis(a0, h0, b0);
    const b1 = new THREE.Vector3().crossVectors(a1, h1), M1 = _a.m2.makeBasis(a1, h1, b1);
    out.multiplyMatrices(M1, M0.transpose());
    const t = from.clone().applyMatrix4(out);
    out.setPosition(to.x - t.x, to.y - t.y, to.z - t.z);
    return out;
  }
  function solveArm(Hc, S, out) {
    const A = armData(), a = _a;
    out[4].multiplyMatrices(Hc, A.RF0inv);
    const W = a.W.copy(A.W0).applyMatrix4(out[4]);
    // Reaching for a grip the wheel has turned high, a driver does not straighten the arm and
    // lift the elbow: the shoulder rolls forward toward the wheel and the elbow stays down in
    // the tub, so the forearm still comes up to the grip from below. Shift the shoulder toward
    // the wrist (up to 10 cm) so the arm keeps a bend.
    a.d.subVectors(W, S);
    const reach0 = a.d.length(), bend = 0.78 * (A.L1 + A.L2);
    S = a.S.copy(S);
    if (reach0 > bend) S.addScaledVector(a.d, Math.min(0.1, reach0 - bend) / reach0);
    a.d.subVectors(W, S);
    let d = a.d.length();
    const maxD = A.L1 + A.L2 - 0.002;
    if (d > maxD) { W.copy(S).addScaledVector(a.d, maxD / d); d = maxD; }
    a.d.normalize();
    const along = (A.L1 * A.L1 - A.L2 * A.L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, A.L1 * A.L1 - along * along));
    // elbows low and out in the tub; lifting past the rim they may swing out over the side
    a.p.set(-0.2, -1, 0.12); a.p.addScaledVector(a.d, -a.p.dot(a.d)).normalize();
    const E = a.E.copy(S).addScaledVector(a.d, along).addScaledVector(a.p, up);
    E.y = Math.max(0.36, Math.min(0.7, E.y)); // never up near the eyes
    E.z = Math.max(0.07, Math.min(E.z, 0.125 + Math.max(0, E.y - 0.64) * 0.35)); // elbows tucked in, forearms close together
    // As the grip rises toward the top of the wheel, the elbow drops under it, as onboard footage
    // shows at full lock: the forearm comes up from an elbow low by the driver's ribs. The wrist
    // limits how far: the forearm turns from where a straight wrist would put it (fN) toward
    // upright, but by no more than the wrist can bend (55 degrees), so the hand stays in line
    // with the forearm instead of kinking off the cuff. The shoulder follows to keep the upper
    // arm its length.
    const t = THREE.MathUtils.smoothstep(W.y, 0.71, 0.8);
    if (t > 0) {
      const fN = a.F.copy(A.W0).sub(A.E0).transformDirection(out[4]); // elbow to wrist, wrist straight
      // elbow to wrist at full lock: up from below and behind, leaning in from the elbow's own side
      // (about 25 degrees off upright), as onboard footage shows
      const fT = a.p.set(0.3, 1, G.__ftZ != null ? G.__ftZ : -0.5).normalize();
      const ang = fN.angleTo(fT);
      if (ang > 1e-4) {
        a.q.setFromUnitVectors(fN, fT);
        a.qt.identity().slerp(a.q, Math.min(1, 0.96 / ang));
        fN.applyQuaternion(a.qt);
      }
      E.lerp(a.p.copy(W).addScaledVector(fN, -A.L2), t);
      S.sub(E).setLength(A.L1).add(E);
    }
    // upper arm and forearm share the elbow's hinge axis
    a.u.subVectors(E, S).normalize(); a.f.subVectors(W, E).normalize();
    a.h.crossVectors(a.u, a.f);
    if (a.h.lengthSq() < 1e-6) a.h.set(0, 0, 1).cross(a.u);
    a.h.normalize();
    const u0 = A.E0.clone().sub(A.S0).normalize(), f0 = A.W0.clone().sub(A.E0).normalize();
    frameMap(out[1], u0, A.h0, a.u, a.h, A.S0, S);
    frameMap(out[2], f0, A.h0, a.f, a.h, A.E0, E);
    out[0].copy(out[1]);
    // the forearm's twist bone takes half the hand's roll about the forearm
    const r2 = a.q.setFromRotationMatrix(out[2]), rh = a.qt.setFromRotationMatrix(out[4]);
    const rel = r2.clone().invert().multiply(rh); // in the rest frame
    const proj = f0.dot(new THREE.Vector3(rel.x, rel.y, rel.z));
    const tw = new THREE.Quaternion(f0.x * proj, f0.y * proj, f0.z * proj, rel.w).normalize();
    const half = new THREE.Quaternion().slerp(tw, 0.5);
    const q3 = r2.clone().multiply(half);
    const Fp = a.F.copy(A.F0).applyMatrix4(out[2]);
    out[3].makeRotationFromQuaternion(q3);
    const t3 = A.F0.clone().applyMatrix4(out[3]);
    out[3].setPosition(Fp.x - t3.x, Fp.y - t3.y, Fp.z - t3.z);
  }
  const _mirZ = new THREE.Matrix4().makeScale(1, 1, -1);
  const _roll = new THREE.Matrix4(), _gp = new THREE.Vector3();
  const _sol = [0, 1, 2, 3, 4].map(() => new THREE.Matrix4()), _Hc = new THREE.Matrix4(), _spinR = new THREE.Matrix4();
  // place one arm for the wheel's current turn
  function poseArm(arm, ck) {
    // the right arm's case: for the left, mirror the wheel's turn and the result
    const sp = arm.sd > 0 ? ck.spin.rotation.z : -ck.spin.rotation.z;
    _spinR.makeRotationZ(sp);
    // Past about 30 degrees of lock the hand turns round the grip handle itself (the way a
    // hand twists on a throttle), so as the grip is carried toward the top the wrist swings
    // back toward the driver and the forearm can come up from below with the wrist nearly
    // straight, as in onboard footage. Turning about the handle keeps the palm wrapped on it:
    // a roll in the wheel's plane instead swings the heel of the hand into the wheel body.
    // A small part of the turn is still taken up in the wheel's plane.
    const H = handMatrix(1, ck.grip[0], ck.grip[1], ck.grip[2], ck.grip[3] || 1), kn = THREE.MathUtils.smoothstep(Math.abs(sp), 0.5, 1.6);
    if (kn > 0) {
      _gp.setFromMatrixPosition(H);
      const twist = (G.__handTip != null ? G.__handTip : -0.9) * kn * Math.sign(sp), roll = (G.__handRoll != null ? G.__handRoll : 0.2) * kn;
      H.premultiply(_roll.makeTranslation(-_gp.x, -_gp.y, -_gp.z)).premultiply(_roll.makeRotationY(twist))
        .premultiply(_roll.makeRotationZ(-sp * roll))
        // and tips forward, away from the driver (about the wheel's level axis, as seen from the seat),
        // so the palm stands off the rim instead of pressing flat into it
        .premultiply(_roll.makeRotationZ(sp)).premultiply(_roll.makeRotationX((G.__handPitch != null ? G.__handPitch : -0.35) * kn)).premultiply(_roll.makeRotationZ(-sp))
        .premultiply(_roll.makeTranslation(_gp.x, _gp.y, _gp.z));
    }
    // a car's own hand pose: the hand as it rests on that wheel's handle (after the twist, which
    // turns about the handle's axis)
    if (ck.settle) H.multiply(ck.settle);
    _Hc.multiplyMatrices(ck.pivot.matrix, _spinR).multiply(H);
    solveArm(_Hc, arm.shoulder, _sol);
    arm.mesh.skeleton.moved = true;
    arm.bones.forEach((b, k) => {
      if (arm.sd > 0) b.matrixWorld.copy(_sol[k]);
      else b.matrixWorld.multiplyMatrices(_mirZ, _sol[k]).multiply(_mirZ);
    });
  }

  function buildCockpit(team, driverIdx, MD) {
    const K = cockpitMats(team, driverIdx);
    const group = new THREE.Group();
    const mesh = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; return m; };
    // --- steering wheel, facing the driver; spins about its own axis ---
    const pivot = new THREE.Group();
    pivot.position.copy(WHEEL_C);
    // A car model's wheel stands where that car's own column puts it (meta.sw.c, from the
    // converter: 0.60 to 0.68 m up, car by car), not at the one height every car shared: there
    // it sat up to 8 cm above its own dash, and the parts of the wheel the model keeps on its
    // bodywork (the lower dials, the column's boss) hung in the air under it.
    // ...but lifted to WHEEL_Y (the models put their wheels 0.60 to 0.68 m up, low against the fixed
    // driver and the dash: a real F1 wheel's top stands just over the dashboard's).
    // A wheel the model sets lower is lifted to that, with a short column back down to where the
    // model's own column enters its dash, so it does not float.
    let colFrom = null;
    if (MD && MD.sw && MD.sw.c) {
      const y0 = MD.sw.c[1], y1 = WHEEL_Y[MD.id] || Math.max(y0, SW_MIN_Y);
      pivot.position.set(WHEEL_C.x, y1, MD.sw.c[2] || 0);
      if (y1 - y0 > 0.012) colFrom = [y1, y0];
    }
    // the face stands vertical, square to the car's axis, as an F1 wheel is mounted (no rake back
    // toward the driver); a car model's own wheel keeps the rake its column has
    const zA = new THREE.Vector3(-1, 0, 0), xA = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), zA).normalize(), yA = new THREE.Vector3().crossVectors(zA, xA);
    if (MD) { xA.fromArray(MD.sw.x); yA.fromArray(MD.sw.y); zA.fromArray(MD.sw.z); }
    pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA));
    const spin = new THREE.Group();
    pivot.add(spin);
    const disp = makeDisplay();
    if (MD) modelWheel(spin, MD, disp, mesh);
    else {
      buildWheel(spin, K, disp, mesh);
      // quick-release hub and column into the dash
      const hub = mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.04, 16), K.trim); hub.rotation.x = Math.PI / 2; hub.position.z = -0.045; spin.add(hub);
      const col = mesh(new THREE.CylinderGeometry(0.015, 0.019, 0.3, 10), K.M.carbon);
      col.rotation.x = Math.PI / 2; col.position.z = -0.2;
      pivot.add(col);
    }
    group.add(pivot);
    if (colFrom) {
      const col = mesh(new THREE.CylinderGeometry(0.02, 0.024, 1, 10), K.M.carbon, false);
      placeBone(col, new THREE.Vector3(WHEEL_C.x + 0.03, colFrom[0], 0), new THREE.Vector3(WHEEL_C.x + 0.24, colFrom[1] - 0.01, 0));
      group.add(col);
    }
    group.add(mesh(tubGeo(), K.tub, false));
    const inner = cockpitInterior(K, mesh, MD && MD.id);
    group.add(inner.grp);
    // --- driver: reclined torso (outside views only), helmet, arms reaching the grips ---
    // (eye level is EYE.y, the height of the cockpit camera: the helmet's visor sits level with it)
    const hips = new THREE.Vector3(0.48, 0.44, 0), chest = new THREE.Vector3(0.13, 0.67, 0);
    const torso = mesh(new THREE.CapsuleGeometry(0.15, 0.3, 6, 14), K.suit);
    placeBone(torso, hips, chest, 1); torso.scale.z = 1.25; torso.scale.x = 0.85;
    group.add(torso);
    // the helmet (js/r3-helmet.js), the driver's own design in the team's colours
    const helmet = [torso], dv = team.drivers[driverIdx] || team.drivers[0], H = F1.R3Helmet.make(team, driverIdx, dv);
    const shell = mesh(H.geo.hi.shell, H.shellMat), visor = mesh(H.geo.hi.visor, H.visorMat, false), hardware = mesh(H.geo.hardware, H.hardwareMat);
    for (const m of [shell, visor, hardware]) m.position.set(0.25, EYE.y, 0);
    // the head turns about the base of the neck: helmet parts live in a pivot there
    const NECK = new THREE.Vector3(0.17, EYE.y - 0.09, 0), head = new THREE.Group();
    head.position.copy(NECK); head.rotation.order = 'YZX'; group.add(head);
    for (const m of [shell, visor, hardware]) { m.position.sub(NECK); head.add(m); }
    helmet.push(shell, visor, hardware);
    helmet.hm = { shell, visor, hardware, geo: H.geo }; // the merged level draws a lighter helmet (levels)
    const collar = mesh(new THREE.TorusGeometry(0.075, 0.03, 8, 18), K.M.cockpit);
    collar.position.set(0.16, EYE.y - 0.11, 0); collar.rotation.x = Math.PI / 2; collar.rotation.y = -0.35;
    collar.position.sub(NECK); head.add(collar); helmet.push(collar); // hidden with the helmet in the cockpit view
    // In the cockpit view the helmet and the outside-view torso are hidden, but the driver's
    // head and shoulders still shade the wheel, the hands and the lap when the sun is behind.
    // Stand-ins that draw nothing (no colour, no depth) and only cast shadow keep that.
    const ghost = shadowOnly();
    const hs = mesh(new THREE.SphereGeometry(0.13, 16, 12), ghost); hs.scale.set(1.12, 1, 0.95); hs.position.copy(shell.position); head.add(hs);
    const ts = mesh(torso.geometry, ghost); ts.position.copy(torso.position); ts.quaternion.copy(torso.quaternion); ts.scale.copy(torso.scale); group.add(ts);
    // (only the shadow cameras see them: in the picture they drew nothing, but each cost a draw a car)
    if (F1.R3Shadow) for (const m of [hs, ts]) { m.layers.set(F1.R3Shadow.SHADOW_ONLY); if (F1.R3Shadow.CAR_SH) m.layers.enable(F1.R3Shadow.CAR_SH); }
    // arms: the scanned, dressed arms (makeArm), shoulders low in the tub
    const arms = [];
    for (const sd of [-1, 1]) {
      const arm = makeArm(sd, team, MD && MD.thumb, MD && handPose(MD.id) ? MD.id : null);
      if (!arm) continue;
      arm.shoulder = new THREE.Vector3(0.34, 0.54, 0.115); // the right one; the left is solved mirrored
      group.add(arm.mesh);
      arms.push(arm);
    }
    // The steering wheel's shadow in two draws instead of one per part (mergeCasters): the big parts,
    // and the small ones (buttons, lamps, the screen), whose merged caster joins disp.fine so that
    // js/render3d.js switches its layers with theirs (only near the camera, see swFine)
    if (F1.R3Shadow && !G.__noCasterMerge) {
      const fineSet = new Set(disp.fine || []), kids = spin.children.slice();
      mergeCasters(spin, kids.filter(q => !fineSet.has(q)));
      const r = mergeCasters(spin, kids.filter(q => fineSet.has(q)));
      if (r.meshes.length) disp.fine = (disp.fine || []).concat(r.meshes);
      // the outside-view torso's shadow is the stand-in's (ts, the same geometry in the same place,
      // which casts in every view): the torso casting as well drew the same shadow twice
      if (torso.material.side === ts.material.side && torso.material.shadowSide == null) { torso.castShadow = false; torso.userData.castDup = true; }
    }
    // --- T-cam pod on a short mast over the roll hoop ---
    // the camera looks out of the pod's front face, so the pod sits just behind and below the lens point
    const mast = mesh(new THREE.BoxGeometry(0.05, 0.08, 0.03), K.M.carbon); mast.position.set(-0.5, 1.13, 0);
    const bar = mesh(new THREE.BoxGeometry(0.075, 0.05, 0.2), K.pod); bar.position.set(-0.5, 1.2, 0);
    const lens = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 14), K.M.visor, false); lens.rotation.z = Math.PI / 2; lens.position.set(-0.462, 1.205, 0);
    if (!MD) group.add(mast, bar, lens); // (a car model has its own T-cam pod)
    const grip = (MD && MD.grip) || [GRIP_X, -0.019, 0];
    // a car's own hand pose rests the hand on the handle (turned and moved in the hand's frame)
    const HP = MD && handPose(MD.id), settle = HP ? new THREE.Matrix4().makeBasis(...HP.rot.map(c => new THREE.Vector3(...c))).setPosition(...HP.off) : null;
    return { group, pivot, spin, arms, grip, settle, steer: null, helmet, povOnly: inner.povOnly, disp, swFine: disp.fine || [], head, neck: NECK, hs: { y: 0, p: 0, r: 0, vy: 0, vp: 0, vr: 0, t: 0, ph: Math.random() * 6.28 } };
  }

  // orient a unit-height mesh (Y axis) from a to b
  const _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  function placeBone(m, a, b, keepScale) {
    _d.subVectors(b, a);
    const len = _d.length();
    m.position.addVectors(a, b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_up, _d.multiplyScalar(1 / len));
    if (!keepScale) m.scale.set(1, len, 1);
  }

  // Turn the wheel and solve both arms (two-bone IK, elbows out and down) so the
  // gloves stay on the grips. With the car being driven, the wheel's screen shows its data.
  function updateCockpit(root, steer, car) {
    const ck = root.userData.cockpit;
    if (!ck || !ck.group.visible || ck.inner === false) return;
    if (car && ck.disp) {
      if (ck.disp.shared) ownDisplay(ck.disp);
      const now = performance.now();
      // refresh rate from advanced graphics (each redraw re-uploads the display texture); 0 freezes it
      const hz = F1.R3 && F1.R3.GFX.dispHz != null ? F1.R3.GFX.dispHz : 12;
      if ((hz > 0 && now - ck.disp.last > 1000 / hz) || !ck.disp.drawn) { ck.disp.last = now; ck.disp.drawn = true; drawDisplay(ck.disp, car); }
    }
    let a = Math.max(-Math.PI, Math.min(Math.PI, -(steer || 0) * STEER_RATIO));
    // From the driver's seat the wheel never sits dead still: the engine and the road come up
    // the column as a small, quick rotational buzz that grows with speed and turns into
    // sharp kicks over a kerb, and the hands, gripping it, shake with it. About a tenth of a
    // degree at rest to a degree at speed, two over kerbs; frequencies kept well under half the
    // frame rate.
    if (car) {
      const t = performance.now() / 1000, sp = Math.min(1, (car.speed || 0) / 85);
      const rev = car.rpm ? Math.min(1, Math.max(0, (car.rpm - 4000) / 8000)) : 0;
      const kerb = car.onKerb ? Math.min(1, car.onKerb / 2) : 0;
      const amp = (0.0028 + 0.008 * sp + 0.0035 * rev + 0.022 * kerb) * (ck.buzzK || 1);
      a += amp * (Math.sin(t * 2 * Math.PI * 13.1) * 0.55 + Math.sin(t * 2 * Math.PI * 21.7 + 1.3) * 0.3 + Math.sin(t * 2 * Math.PI * 7.3 + 0.4) * 0.35);
    } else if (ck.steer !== null && Math.abs(a - ck.steer) < 1e-4) return;
    ck.steer = a;
    ck.spin.rotation.z = a;
    ck.pivot.updateMatrix(); ck.spin.updateMatrix();
    for (const arm of ck.arms) poseArm(arm, ck);
  }

  // The driver's head, as a real driver's moves: it turns into the corner ahead of the car's
  // own turn, tips with lateral g (the neck fights it, so it lags), drops under braking, and
  // buzzes a little with speed. A damped spring per axis gives the lag and the settle.
  // how far the helmet shakes (its size only: the road and the springs set how fast); the player's
  // setting scales it
  const HELMET_SHAKE = 1.8;
  function updateHead(root, c, dt) {
    const ck = root.userData.cockpit;
    if (!ck || !ck.head || !ck.group.visible) return;
    const h = ck.hs, ay = c.ay || 0, ax = c.ax || 0, sp = c.speed || 0, R = Math.random, D = Math.PI / 180;
    h.t += dt;
    // Gaze shifts, after the eye-head literature (Glasauer; Saeb et al.; Peters and Qureshi;
    // Badler's idle-gaze models): the head does not drift, it holds still through a fixation
    // (a second or two, never the same) and then moves in a quick discrete shift whose speed
    // follows a bell-shaped minimum-jerk profile. Duration grows with amplitude, about 0.25 s
    // plus 9 ms per degree. Large shifts are made in two steps (a primary movement a little
    // short of the target, then a small corrective one). Most targets are near straight ahead;
    // now and then there is a glance to a mirror or the pit wall, and the head comes back.
    const g = h.g || (h.g = { y0: 0, p0: 0, r0: 0, y1: 0, p1: 0, r1: 0, t0: 0, dur: 0.01, next: 1 + R() * 2, away: false, fix: null });
    const mj = u => { u = Math.max(0, Math.min(1, u)); return u * u * u * (10 - 15 * u + 6 * u * u); };
    const gy = g.y0 + (g.y1 - g.y0) * mj((h.t - g.t0) / g.dur), gp = g.p0 + (g.p1 - g.p0) * mj((h.t - g.t0) / g.dur), gr = g.r0 + (g.r1 - g.r0) * mj((h.t - g.t0) / g.dur);
    if (h.t >= g.t0 + g.dur) {
      g.y0 = g.y1; g.p0 = g.p1; g.r0 = g.r1;
      if (g.fix) { // the corrective half of a big shift
        g.y1 = g.fix[0]; g.p1 = g.fix[1]; g.r1 = g.fix[2]; g.fix = null; g.t0 = h.t + 0.08; g.dur = 0.14;
      } else if (h.t >= g.next) {
        let ty, tp;
        if (!g.away && R() < 0.22) { ty = (R() < 0.5 ? -1 : 1) * (16 + R() * 14) * D; tp = (R() * 8 - 6) * D; g.away = true; g.next = h.t + 0.5 + R() * 1.2; }
        else if (g.away) { ty = (R() * 6 - 3) * D; tp = (R() * 3 - 1) * D; g.away = false; g.next = h.t + 0.9 + R() * 2.6; }
        else { ty = (R() * 2 - 1) * 7 * D; tp = (R() * 5 - 3.5) * D; g.next = h.t + 0.7 + Math.pow(R(), 1.5) * 3.5; }
        const tr = -ty * 0.12 + (R() - 0.5) * 2 * D; // a turned head tips a little
        const amp = Math.hypot(ty - g.y0, tp - g.p0) / D;
        g.t0 = h.t; g.dur = 0.25 + 0.009 * amp;
        if (amp > 14) { g.fix = [ty, tp, tr]; const k = 0.88; g.y1 = g.y0 + (ty - g.y0) * k; g.p1 = g.p0 + (tp - g.p0) * k; g.r1 = g.r0 + (tr - g.r0) * k; }
        else { g.y1 = ty; g.p1 = tp; g.r1 = tr; }
      }
    }
    // the neck's response to the car: tips out with lateral g, drops under braking, buzzes
    const st = F1.Game && F1.Game.settings, SHAKE = HELMET_SHAKE * (st && st.helmetShake != null ? st.helmetShake : 1);
    const buzz = Math.min(1, sp / 80) * 0.004 * SHAKE;
    const rT = -Math.max(-0.03, Math.min(0.03, ay * 0.0007)) + Math.sin(h.t * 5.1 + 1) * buzz,
      pT = Math.max(-0.1, Math.min(0.05, ax * 0.0022)) + Math.sin(h.t * 9.1 + 2) * buzz * 0.7,
      yT = Math.sin(h.t * 7.3) * buzz;
    const K = 70, Dm = 13, s = Math.min(dt, 0.033);
    h.vy += ((yT - h.y) * K - h.vy * Dm) * s; h.y += h.vy * s;
    h.vr += ((rT - h.r) * K - h.vr * Dm) * s; h.r += h.vr * s;
    h.vp += ((pT - h.p) * K - h.vp * Dm) * s; h.p += h.vp * s;
    ck.head.rotation.set(h.r + gr, h.y + gy, h.p + gp);
    // The head as a mass on the neck: a spring-damper per axis (about 4 Hz, well damped: a
    // braced neck under a helmet settles in about one swing), pushed by the car's own
    // accelerations. Under braking it lurches forward, in a corner it
    // lags to the outside, over a crest or a jump it floats up as the car drops away, and a
    // landing or a kerb drives it back down into the shoulders and the head bounces on it.
    const zT = (c.zRoad || 0) + (c.zh || 0), P = h.pos || (h.pos = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, zPrev: zT, vzPrev: 0, azF: 0 });
    let az = 0;
    if (dt > 0) {
      const vz = (zT - P.zPrev) / dt; // the car's vertical speed (road height plus heave)
      az = Math.max(-35, Math.min(35, (vz - P.vzPrev) / dt)); // road height differenced twice is spiky: no more than 3.5 g gets through
      P.vzPrev = vz; P.zPrev = zT;
    }
    P.azF += (az - P.azF) * Math.min(1, dt * 14); // about 70 ms of smoothing
    const KN = 650, CN = 31, sdt = Math.min(dt, 0.02); // damping ratio about 0.6
    // the neck stiffens as it reaches its limits, so the head cannot wander off the shoulders
    const lim = (v, m) => (Math.abs(v) > m ? -(Math.abs(v) - m) * 3500 * Math.sign(v) : 0);
    P.vx += (-ax * 0.45 - KN * P.x - CN * P.vx + lim(P.x, 0.03)) * sdt; P.x += P.vx * sdt;
    P.vz += (-ay * 0.12 - KN * P.z - CN * P.vz + lim(P.z, 0.012)) * sdt; P.z += P.vz * sdt;
    P.vy += (-P.azF * 0.35 - KN * P.y - CN * P.vy + lim(P.y, 0.02)) * sdt; P.y += P.vy * sdt; // the spine and seat soak up most of it
    for (const k of ['x', 'y', 'z']) if (!isFinite(P[k])) { P[k] = 0; P['v' + k] = 0; }
    // the road comes up through the seat: the helmet shakes nose to tail and side to side with the
    // chassis, a head's height above it, and never up and down
    // (a beat behind the car, as a neck passes it on: a true delay, so it stays as sharp as the chassis)
    const Q = P.feelQ || (P.feelQ = []);
    if (dt > 0 || !Q.length) Q.push(h.t, root.userData.feelP || 0, root.userData.feelR || 0);
    while (Q.length > 3 && Q[3] <= h.t - 0.08) Q.splice(0, 3);
    ck.head.position.set(ck.neck.x + P.x + Q[1] * 0.75 * SHAKE, ck.neck.y + P.y, ck.neck.z + P.z + Q[2] * 2.6 * SHAKE);
    // (the onboard cameras stay locked to the chassis; only the visible helmet moves)
  }

  const makeCodeCar = makeCar;
  // One merged, low-detail shell of the whole car (LOD1 body plus a cylinder per wheel), for
  // the motion blur's velocity pass: one draw per car instead of every part.
  const HULLS = new Map();
  function velHull(team) {
    const MD = modelFor(team), key = MD ? MD.id : '';
    if (HULLS.has(key)) return HULLS.get(key);
    const pos = [], idx = [];
    const add = (G, mtx) => {
      const p = G.attributes.position, base = pos.length / 3, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (mtx) v.applyMatrix4(mtx); pos.push(v.x, v.y, v.z); }
      const ix = G.index ? G.index.array : null;
      if (ix) for (let i = 0; i < ix.length; i++) idx.push(base + ix[i]); else for (let i = 0; i < p.count; i++) idx.push(base + i);
    };
    if (MD) {
      const L = MD.lods[MD.lods.length - 1];
      for (const part of L.body) add(part.G, null);
      for (const W of Object.values(MD.lods[0].wheels)) {
        const c = new THREE.CylinderGeometry(W.r, W.r, W.w, 12); c.rotateX(Math.PI / 2);
        add(c, new THREE.Matrix4().makeTranslation(W.c[0], W.c[1], W.c[2]));
      }
    } else add(new THREE.BoxGeometry(5.4, 0.9, 1.9), new THREE.Matrix4().makeTranslation(0, 0.45, 0));
    const H = new THREE.BufferGeometry();
    H.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    H.setIndex(idx); H.computeBoundingSphere();
    HULLS.set(key, H);
    return H;
  }

  function makeAnyCar(team, num, comp) { return modelFor(team) ? makeModelCar(team, num, comp) : makeCodeCar(team, num, comp); }

  // debug: re-place every live cockpit's gloves after changing G.__handX / G.__handY
  function debugHands(scene) {
    scene.traverse(o => { const ck = o.userData && o.userData.cockpit; if (ck && ck.arms) { ck.steer = null; updateCockpit(o, 0); } });
  }

  F1.R3Car = { MIR, farSwap, model: team => modelFor(team), haloShadow, bodyTune, BODY_DEF, allParts, thumbFor: MD => thumbFor(MD), armData: () => armData(), rebuildArms, updateHead, debugHands, makeCar: makeAnyCar, mergeWheels, wheelParts, setCompound, setLod, updateCockpit, velHull, hasModel: team => !!modelFor(team), loft, box, beam, merge };
  // (the F7 panel's body values, loaded before this file was)
  if (F1.TyreTune && F1.TyreTune.applyBody) F1.TyreTune.applyBody();
})(typeof window !== 'undefined' ? window : globalThis);
