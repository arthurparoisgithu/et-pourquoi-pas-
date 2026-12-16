// Scène 3D du simulateur : illustration pilotée par le calcul de sim.js (ce n'est pas une simulation 3D).
import { THREE, stage, label, put, polyline, groundGrid, C } from './scenes.js';
import { G, steelStrength } from './sim.js';

const heatColor = (T) => { const c = new THREE.Color(0x8d8a96), hot = new THREE.Color(T > 800 ? 0xffe2a0 : 0xf0882e); return c.lerp(hot, Math.max(0, Math.min(1, (T - 150) / 750))); };

export function create(el, hooks = {}) {
  const st = stage(el, { pos: [520, 300, 680], target: [0, 190, 0], fov: 34, near: 1, far: 9000 });
  const { scene } = st; st.controls.autoRotateSpeed = 0.25; st.controls.minDistance = 200; st.controls.maxDistance = 2600;
  scene.add(groundGrid(2400, 48));
  const cap = document.createElement('div'); cap.className = 'sim3d-cap'; el.appendChild(cap);
  const clock = document.createElement('div'); clock.className = 'sim3d-clock'; el.appendChild(clock);
  let world = null, p = null, R = null, t0 = 0, playing = false, phase = 'idle';

  function build() {
    if (world) { scene.remove(world); world.traverse((o) => { o.geometry?.dispose?.(); o.element?.remove?.(); }); }
    world = new THREE.Group(); scene.add(world);
    const N = p.floors, h = p.storyH, S = p.side, H = N * h, hitY = p.hitFloor * h;
    // planchers
    const slabs = new THREE.InstancedMesh(new THREE.BoxGeometry(S, h * 0.22, S), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), N);
    const M = new THREE.Matrix4(); for (let i = 0; i < N; i++) { M.makeTranslation(0, (i + 1) * h, 0); slabs.setMatrixAt(i, M); slabs.setColorAt(i, new THREE.Color(0x8d8a96)); }
    world.add(slabs);
    const glass = (hh) => { const m = new THREE.Mesh(new THREE.BoxGeometry(S * 0.995, 1, S * 0.995), new THREE.MeshStandardMaterial({ color: 0x5f6f86, transparent: true, opacity: 0.32, roughness: 0.3, metalness: 0.4, depthWrite: false })); m.scale.y = hh; return m; };
    const low = glass(hitY), up = glass(H - hitY); put(low, world, 0, hitY / 2, 0); put(up, world, 0, hitY + (H - hitY) / 2, 0);
    const core = new THREE.Mesh(new THREE.BoxGeometry(p.coreWidth, 1, p.coreDepth), new THREE.MeshStandardMaterial({ color: 0x3d3a48, roughness: 0.9 })); core.scale.y = H; put(core, world, 0, H / 2, 0);
    // étage touché : colonnes de façade visibles
    const colG = new THREE.Group(); world.add(colG);
    const nSide = Math.min(59, Math.max(8, Math.round(p.nPerim / 4))), cut = Math.round((R.cutP / (p.nPerim / 4)) * nSide);
    const cm = new THREE.MeshStandardMaterial({ color: 0xc9c2b4 }), cg = new THREE.BoxGeometry(S / nSide * 0.42, h * 3, S / nSide * 0.42);
    const facade = [];
    for (let f = 0; f < 4; f++) for (let i = 0; i < nSide; i++) {
      const u = (i + 0.5) / nSide - 0.5, x = f === 0 ? -S / 2 : f === 2 ? S / 2 : u * S, z = f === 1 ? -S / 2 : f === 3 ? S / 2 : u * S;
      const isCut = f === 0 && Math.abs(i - (nSide - 1) / 2) < cut / 2;
      const c = new THREE.Mesh(cg, cm.clone()); put(c, colG, x, hitY, z); facade.push({ c, isCut, f, z });
    }
    // avion
    const plane = new THREE.Group(), pm = new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.5 }), sp = p.span;
    const fus = new THREE.Mesh(new THREE.CylinderGeometry(sp * 0.052, sp * 0.052, sp, 16), pm); fus.rotation.z = Math.PI / 2; plane.add(fus);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(sp * 0.052, 16, 10), pm); nose.position.x = sp / 2; nose.scale.x = 1.8; plane.add(nose);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(sp * 0.16, sp * 0.012, sp), pm); wing.position.x = sp * 0.02; plane.add(wing);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(sp * 0.09, sp * 0.01, sp * 0.36), pm); tail.position.x = -sp * 0.44; plane.add(tail);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(sp * 0.12, sp * 0.2, sp * 0.012), pm); fin.position.set(-sp * 0.43, sp * 0.1, 0); plane.add(fin);
    world.add(plane);
    // boule de feu, fumée, poussière, gravats, bille en chute libre
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0 })); put(ball, world, -S / 2, hitY, 0);
    const smoke = []; for (let i = 0; i < 16; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0x2b2830, transparent: true, opacity: 0, depthWrite: false })); world.add(s); smoke.push(s); }
    const dust = []; for (let i = 0; i < 22; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xb8b0a2, transparent: true, opacity: 0, depthWrite: false })); world.add(s); dust.push(s); }
    const rubble = new THREE.Mesh(new THREE.CylinderGeometry(S * 0.95, S * 1.5, 1, 20), new THREE.MeshStandardMaterial({ color: 0x6b6672, roughness: 1 })); rubble.visible = false; world.add(rubble);
    const free = new THREE.Mesh(new THREE.SphereGeometry(S * 0.07, 16, 12), new THREE.MeshBasicMaterial({ color: 0x4a80b5 })); put(free, world, 0, hitY, S * 0.95);
    world.add(polyline([new THREE.Vector3(0, hitY, S * 0.95), new THREE.Vector3(0, 0, S * 0.95)], 0x4a80b5, 0.35));
    const lf = label('<span>chute libre</span>', 'is-place'); free.add(lf); lf.position.set(0, S * 0.22, 0);
    const lh = label(`<b>étage ${p.hitFloor}</b><span>${Math.round(hitY)} m</span>`, 'is-key'); put(lh, world, S * 0.75, hitY, -S * 0.5);
    world.userData = { N, h, S, H, hitY, slabs, low, up, core, facade, plane, ball, smoke, dust, rubble, free, lh, upper0: hitY + (H - hitY) / 2 };
    // caméra adaptée à la hauteur
    const k = H / 417; st.controls.target.set(0, H * 0.47, 0); st.setBase(new THREE.Vector3(470 * k, 200 * k, 640 * k));
    still();
  }
  const M = new THREE.Matrix4(), col = new THREE.Color();
  function setFire(Tb, on) { // couleur des planchers et colonnes autour de l'étage touché
    const w = world.userData;
    for (let i = 0; i < w.N; i++) { const d = Math.abs(i + 1 - p.hitFloor); w.slabs.setColorAt(i, on && d <= 2 ? heatColor(Tb * (1 - d * 0.22) * (0.4 + 0.6 * p.fireShare)) : col.set(0x8d8a96)); }
    w.slabs.instanceColor.needsUpdate = true;
    for (const f of w.facade) { const hot = on && !f.isCut && (f.f === 0 || (f.z + w.S / 2) / w.S < p.fireShare || f.f === 1 && p.fireShare > 0.5); f.c.visible = !f.isCut || !on && phase === 'idle'; f.c.material.color.copy(hot ? heatColor(Tb) : col.set(0xc9c2b4)); f.c.material.emissive.copy(hot ? heatColor(Tb).multiplyScalar(Math.min(0.9, Tb / 1100)) : col.set(0)); }
  }
  function setDrop(drop, tFall) {
    const w = world.userData, c = R.collapse, lowTop = w.hitY - drop;
    w.up.position.y = w.upper0 - drop; w.low.scale.y = Math.max(0.01, lowTop); w.low.position.y = lowTop / 2;
    for (let i = 0; i < w.N; i++) { const y = (i + 1) * w.h; if (i + 1 > p.hitFloor) M.makeTranslation(0, y - drop, 0); else if (y > lowTop) M.makeScale(0, 0, 0); else M.makeTranslation(0, y, 0); w.slabs.setMatrixAt(i, M); }
    w.slabs.instanceMatrix.needsUpdate = true;
    for (const f of w.facade) f.c.position.y = w.hitY - drop;
    w.core.scale.y = Math.max(0.01, w.H - drop); w.core.position.y = (w.H - drop) / 2; if (drop > 0) { w.core.scale.y = Math.max(0.01, lowTop); w.core.position.y = lowTop / 2; }
    w.lh.position.y = w.hitY - drop;
    w.dust.forEach((s, i) => { const a = (i / w.dust.length) * 6.283, r = w.S * (0.55 + Math.min(1.6, drop / 120) * (0.5 + (i % 5) * 0.12)); s.visible = drop > 0; s.position.set(Math.cos(a) * r, Math.max(6, lowTop - (i % 3) * 8), Math.sin(a) * r); s.scale.setScalar(w.S * (0.12 + Math.min(0.3, drop / 400))); s.material.opacity = drop > 0 ? 0.16 : 0; });
    const done = c && !c.arrested && drop >= c.trace[c.trace.length - 1][1] - 0.01 && tFall > 0;
    w.rubble.visible = !!done; if (done) { const hh = Math.min(40, w.H * 0.07); w.rubble.scale.y = hh; w.rubble.position.y = hh / 2; w.up.visible = false; w.core.visible = false; } else { w.up.visible = true; w.core.visible = true; }
    w.free.position.y = Math.max(w.S * 0.07, w.hitY - 0.5 * G * tFall * tFall);
  }
  function posAt(t) { const tr = R.collapse.trace; let i = 0; while (i < tr.length - 1 && tr[i + 1][0] <= t) i++; if (i >= tr.length - 1) return tr[tr.length - 1][1]; return tr[i][1] + ((t - tr[i][0]) / (tr[i + 1][0] - tr[i][0])) * (tr[i + 1][1] - tr[i][1]); }
  function still() { const w = world.userData; phase = 'idle'; playing = false; w.plane.visible = true; w.plane.position.set(-w.S / 2 - p.span * 3.2, w.hitY, 0); w.ball.material.opacity = 0; w.smoke.forEach((s) => (s.material.opacity = 0)); setFire(20, false); setDrop(0, 0); cap.innerHTML = ''; clock.textContent = ''; el.classList.remove('is-playing'); }
  const fr = (x, d = 0) => x.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });
  const say = (html, cls = '') => { cap.className = 'sim3d-cap ' + cls; cap.innerHTML = html; };

  st.onFrame(() => {
    if (!playing || !world) return;
    const w = world.userData, t = (performance.now() - t0) / 1000, c = R.collapse;
    const A = 2.4, B = 3.2, F = 7.5, tEnd = R.tFail === null ? p.fireDur : Math.max(R.tFail, 0.01);
    if (t < A) { phase = 'approach'; const u = t / A; w.plane.position.x = -w.S / 2 - p.span * 3.2 * (1 - u) - p.span * 0.5 * (1 - u); w.plane.visible = true; say(`Un avion de <b>${fr(p.planeMass / 1000)} t</b> arrive à <b>${fr(p.speed)} km/h</b>.`); clock.textContent = 'impact'; }
    else if (t < A + B) { phase = 'impact'; const u = (t - A) / B; w.plane.visible = false; w.ball.scale.setScalar(p.span * (0.25 + 1.1 * Math.min(1, u * 2.2))); w.ball.material.opacity = Math.max(0, 0.85 * (1 - u * 1.3)); setFire(300, true);
      say(`<b>${fr(R.cutP)}</b> colonnes de façade et <b>${fr(R.cutC)}</b> du noyau sectionnées. ` + (R.reserveImpact >= 1 ? `Les colonnes restantes portent encore <b>${fr(R.reserveImpact, 1)} fois</b> le poids : la tour tient.` : `<b>Il n'en reste pas assez : l'étage cède.</b>`), R.reserveImpact >= 1 ? '' : 'is-ko'); clock.textContent = 'impact'; hooks.onFire?.(0); }
    else if (t < A + B + F && R.reserveImpact >= 1) { phase = 'fire'; w.plane.visible = false; const u = (t - A - B) / F, tm = u * tEnd, row = R.curve[Math.min(R.curve.length - 1, Math.round(tm * 2))];
      w.ball.material.opacity = 0; setFire(row[2], true);
      w.smoke.forEach((s, i) => { const k = (u * 6 + i / w.smoke.length) % 1; s.position.set(-w.S * 0.3 + (i % 4) * w.S * 0.22 + k * w.S * 0.6, w.hitY + k * w.H * 0.35, ((i % 3) - 1) * w.S * 0.3); s.scale.setScalar(w.S * (0.18 + k * 0.45)); s.material.opacity = 0.5 * (1 - k) * Math.min(1, p.fireShare + 0.3); });
      clock.textContent = fr(tm) + ' min'; say(`L'incendie dure. Acier sans isolant : <b>${fr(row[2])} °C</b>, il ne porte plus que <b>${fr(steelStrength(row[2]) * 100)} %</b> de sa charge. Réserve de l'étage : <b>${fr(Math.max(0, row[1]), 2)}</b> (limite : 1).`); hooks.onFire?.(tm); }
    else { const tf = t - (A + B + (R.reserveImpact >= 1 ? F : 0)); w.smoke.forEach((s) => (s.material.opacity *= 0.9));
      if (!c) { phase = 'end'; w.plane.visible = false; say(`Après <b>${fr(p.fireDur)} minutes</b> d'incendie, la réserve reste à <b>${fr(R.reserveEnd, 2)}</b>. <b>Avec ces hypothèses, la tour tient.</b>`, 'is-ok'); clock.textContent = fr(p.fireDur) + ' min'; if (tf > 1) { playing = false; el.classList.remove('is-playing'); hooks.onEnd?.(); } return; }
      phase = 'fall'; w.plane.visible = false; const tt = Math.max(0, tf - 1.2), drop = posAt(Math.min(tt, c.time)); setDrop(drop, tt); clock.textContent = fr(Math.min(tt, c.time), 1) + ' s'; hooks.onFall?.(tt);
      if (tt <= 0) say(R.tFail === null ? `On suppose que l'étage cède. <b>Tout ce qui est au-dessus tombe.</b>` : `Réserve sous la limite après <b>${fr(R.tFail)} min</b> : <b>l'étage cède.</b>`, 'is-ko');
      else if (tt < c.time) say(`Le bloc de <b>${p.floors - p.hitFloor} étages</b> écrase les étages du dessous. La bille bleue montre la chute libre.`, 'is-ko');
      else { say(c.arrested ? `<b>La chute s'arrête après ${c.floorsCrushed} étage${c.floorsCrushed > 1 ? 's' : ''}</b> : les colonnes ont absorbé l'énergie.` : `<b>Effondrement total en ${fr(c.time, 1)} s.</b> En chute libre : ${fr(c.freeFall, 1)} s.`, c.arrested ? 'is-ok' : 'is-ko'); if (tt > Math.max(c.time, c.freeFall) + 1.5) { playing = false; el.classList.remove('is-playing'); hooks.onEnd?.(); } } }
  });
  return {
    set(pp, RR) { p = pp; R = RR; build(); },
    play() { if (!world) return; still(); t0 = performance.now(); playing = true; el.classList.add('is-playing'); },
    still, seek(sec) { t0 = performance.now() - sec * 1000; playing = true; }, stage: st,
  };
}
