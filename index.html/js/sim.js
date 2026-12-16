// Simulateur d'ordres de grandeur — Dossier 11·09
// Trois étapes enchaînées, écrites à partir des lois de conservation (énergie, quantité de mouvement)
// et de propriétés générales de l'acier. Aucun paramètre n'est ajusté pour retrouver un résultat connu.
export const G = 9.81;

// Résistance résiduelle de l'acier de construction selon sa température (°C) : donnée de matériau générale.
export function steelStrength(T) {
  const P = [[20, 1], [400, 1], [500, 0.78], [600, 0.47], [700, 0.23], [800, 0.11], [900, 0.06], [1000, 0.04], [1200, 0]];
  if (T <= 20) return 1;
  for (let i = 1; i < P.length; i++) if (T <= P[i][0]) { const [a, ka] = P[i - 1], [b, kb] = P[i]; return ka + ((T - a) / (b - a)) * (kb - ka); }
  return 0;
}

export function simulate(p) {
  const out = {};
  const blockFloors = p.floors - p.hitFloor;            // étages au-dessus de l'impact
  const mAbove = blockFloors * p.floorMass;             // kg
  // ───── 1. IMPACT ─────
  const v = p.speed / 3.6;
  const E = 0.5 * p.planeMass * v * v;                  // J
  const eP = p.sigma * 1e6 * p.dyn * p.aPerim * p.wPerim;   // travail pour sectionner une colonne de façade
  const eC = p.sigma * 1e6 * p.dyn * p.aCore * p.wCore;     // idem pour une colonne du noyau
  const inPath = Math.min(p.nPerim / 4, Math.round(p.span / p.spacing)) * p.hitRatio; // colonnes de façade dans l'emprise
  const cutP = Math.min(inPath, E / eP);
  const eLeft = Math.max(0, E - cutP * eP);
  const coreInPath = Math.min(p.nCore, Math.round(p.nCore * Math.min(1, p.bodyWidth / p.coreWidth)));
  const cutC = Math.min(coreInPath, (eLeft * p.eta) / eC);
  out.E = E; out.cutP = cutP; out.cutC = cutC; out.eP = eP; out.eC = eC; out.inPath = inPath; out.coreInPath = coreInPath;
  const fP = cutP / p.nPerim, fC = cutC / p.nCore;
  // Réserve de résistance : capacité / charge. 1 = limite.
  const reserve = (kHot, phi) => p.shareCore * p.sfCore * (1 - fC) * (1 - phi + phi * kHot) + (1 - p.shareCore) * p.sfPerim * (1 - fP) * (1 - phi + phi * kHot);
  out.reserve0 = p.shareCore * p.sfCore + (1 - p.shareCore) * p.sfPerim;
  out.reserveImpact = reserve(1, 0);
  out.fuelEnergy = p.fuel * 43e6;
  out.TNT = E / 4.184e9;
  // ───── 2. INCENDIE ─────
  // Acier = masse thermique qui tend vers la température des gaz : dTs/dt = (Tg - Ts)/tau
  const tauBare = (7850 * 600) / (p.sectionFactor * p.hEff);                 // s, acier nu
  const tauProt = (7850 * 600 * p.insThick) / (p.sectionFactor * p.insK);    // s, acier protégé
  const curve = []; let tFail = null; const dt = 30;
  let Tb = 20, Tp = 20;
  for (let t = 0; t <= p.fireDur * 60; t += dt) {
    const Tg = p.gasTemp;
    Tb += ((Tg - Tb) / tauBare) * dt; Tp += ((Tg - Tp) / tauProt) * dt;
    const k = p.stripped * steelStrength(Tb) + (1 - p.stripped) * steelStrength(Tp);
    const r = reserve(k, p.fireShare);
    curve.push([t / 60, r, Tb, Tp]);
    if (tFail === null && r < 1) tFail = t / 60;
  }
  out.curve = curve; out.tFail = out.reserveImpact < 1 ? 0 : tFail; out.tauBare = tauBare / 60; out.tauProt = tauProt / 60;
  out.TbEnd = Tb; out.TpEnd = Tp; out.reserveEnd = curve[curve.length - 1][1];
  // ───── 3. EFFONDREMENT ─────
  // Le bloc supérieur tombe d'un étage, heurte le plancher suivant (choc mou : quantité de mouvement conservée),
  // et doit dépenser à chaque étage le travail d'écrasement des colonnes : Wp = lambda × capacité × hauteur d'étage.
  out.collapse = null;
  if (out.tFail !== null || p.force) {
    let m = mAbove, vel = 0, t = 0, arrested = false; const trace = [[0, 0]]; let y = 0, floorsCrushed = 0;
    for (let i = p.hitFloor; i >= 1; i--) {
      const staticAbove = (p.floors - i) * p.floorMass * G;                  // charge de service de cet étage
      const first = i === p.hitFloor;
      const Wp = (first ? 0 : p.lambda) * out.reserve0 * staticAbove * p.storyH; // 1er étage : déjà rompu par le feu
      const v2 = vel * vel + 2 * G * p.storyH - (2 * Wp) / m;
      if (v2 <= 0) { arrested = true; break; }
      const vEnd = Math.sqrt(v2);
      t += (2 * p.storyH) / (vel + vEnd); y += p.storyH; floorsCrushed++;
      const add = p.floorMass * (1 - p.ejected);
      vel = (vEnd * m) / (m + add); m += add;
      trace.push([t, y]);
    }
    const hFall = p.hitFloor * p.storyH;
    out.collapse = { arrested, time: t, floorsCrushed, trace, freeFall: Math.sqrt((2 * hFall) / G), hFall, vEnd: vel, massEnd: m };
  }
  out.blockFloors = blockFloors; out.mAbove = mAbove;
  return out;
}

export const BUILDINGS = {
  wtc1: { label: 'Tour de 110 étages à noyau et façade porteuse (type WTC)', floors: 110, storyH: 3.78, floorMass: 4.2e6, nPerim: 236, nCore: 47, spacing: 1.02, coreWidth: 41, aPerim: 0.014, wPerim: 0.36, aCore: 0.09, wCore: 0.6, shareCore: 0.6, sfCore: 1.8, sfPerim: 4, sectionFactor: 90 },
  tower50: { label: 'Tour de bureaux de 50 étages à ossature acier classique', floors: 50, storyH: 3.9, floorMass: 2.2e6, nPerim: 60, nCore: 30, spacing: 9, coreWidth: 25, aPerim: 0.06, wPerim: 0.5, aCore: 0.08, wCore: 0.55, shareCore: 0.5, sfCore: 1.8, sfPerim: 1.8, sectionFactor: 80 },
  tower20: { label: 'Immeuble de 20 étages à ossature acier', floors: 20, storyH: 3.6, floorMass: 1.2e6, nPerim: 40, nCore: 16, spacing: 7.5, coreWidth: 15, aPerim: 0.03, wPerim: 0.4, aCore: 0.04, wCore: 0.45, shareCore: 0.45, sfCore: 1.8, sfPerim: 1.8, sectionFactor: 110 },
};
export const PLANES = {
  b767: { label: 'Gros-porteur biréacteur (type Boeing 767)', planeMass: 125000, speed: 750, fuel: 30000, span: 47.6, bodyWidth: 16 },
  b757: { label: 'Moyen-courrier (type Boeing 757)', planeMass: 100000, speed: 800, fuel: 20000, span: 38, bodyWidth: 14 },
  b747: { label: 'Très gros-porteur (type Boeing 747)', planeMass: 300000, speed: 800, fuel: 90000, span: 64, bodyWidth: 26 },
  a320: { label: 'Monocouloir (type Airbus A320)', planeMass: 65000, speed: 750, fuel: 12000, span: 34, bodyWidth: 12 },
  b25: { label: 'Bombardier à hélices de 1945 (type B-25)', planeMass: 10000, speed: 320, fuel: 2500, span: 20.6, bodyWidth: 7 },
  light: { label: 'Avion léger (type Cessna)', planeMass: 1100, speed: 220, fuel: 150, span: 11, bodyWidth: 2 },
};
export const DEFAULTS = { hitFloor: 96, sigma: 300, dyn: 1.5, hitRatio: 0.8, eta: 0.2, gasTemp: 900, fireDur: 100, fireShare: 0.5, stripped: 0.5, hEff: 45, insThick: 0.02, insK: 0.12, lambda: 0.2, ejected: 0.2 };
