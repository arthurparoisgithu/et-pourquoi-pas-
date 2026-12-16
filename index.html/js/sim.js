// Modèle pédagogique « un avion contre une tour » — Dossier 11·09
// Trois étapes enchaînées. Les formules sont de la physique générale et des règles de calcul normalisées (Eurocodes) ;
// les dimensions sont celles publiées pour les tours. Aucun paramètre n'est ajusté pour retrouver un résultat connu.
// Code libre : relisez-le, refaites le calcul, changez les hypothèses.
export const G = 9.81;                      // m/s², pesanteur
const RHO = 7850, SIGMA_SB = 5.67e-8;       // acier kg/m³ ; constante de Stefan-Boltzmann W/m²K⁴

// EN 1993-1-2, tableau 3.1 : facteur de réduction k_y,θ de la limite d'élasticité de l'acier au carbone.
const KY = [[20, 1], [400, 1], [500, 0.78], [600, 0.47], [700, 0.23], [800, 0.11], [900, 0.06], [1000, 0.04], [1100, 0.02], [1200, 0]];
export function steelStrength(T) {
  if (T <= 20) return 1;
  for (let i = 1; i < KY.length; i++) if (T <= KY[i][0]) { const [a, ka] = KY[i - 1], [b, kb] = KY[i]; return ka + ((T - a) / (b - a)) * (kb - ka); }
  return 0;
}
// EN 1993-1-2, § 3.4.1.2 : chaleur massique de l'acier c_a (J/kg·K) selon sa température.
export function steelCp(T) {
  if (T < 600) return 425 + 0.773 * T - 1.69e-3 * T * T + 2.22e-6 * T ** 3;
  if (T < 735) return 666 + 13002 / (738 - T);
  if (T < 900) return 545 + 17820 / (T - 731);
  return 650;
}
// EN 1993-1-2, § 4.2.5.1 : échauffement d'un profilé nu pendant dt (s). Convection + rayonnement.
function heatBare(Ts, Tg, AmV, dt, alphaC, eps) {
  const hnet = alphaC * (Tg - Ts) + eps * SIGMA_SB * ((Tg + 273) ** 4 - (Ts + 273) ** 4);
  return Ts + ((AmV / (steelCp(Ts) * RHO)) * hnet) * dt;
}
// EN 1993-1-2, § 4.2.5.2 : échauffement d'un profilé protégé (température des gaz constante).
function heatProt(Ts, Tg, ApV, dt, lam, dp, cp, rhop) {
  const ca = steelCp(Ts), phi = (cp * rhop * dp * ApV) / (ca * RHO);
  return Ts + ((lam * ApV * (Tg - Ts)) / (dp * ca * RHO * (1 + phi / 3))) * dt;
}

export function simulate(p) {
  const out = {};
  const blockFloors = p.floors - p.hitFloor, mAbove = blockFloors * p.floorMass;
  // ───── 1. IMPACT ─────
  const v = p.speed / 3.6, E = 0.5 * p.planeMass * v * v;                    // énergie cinétique, J
  const eP = p.sigma * 1e6 * p.dyn * p.aPerim * p.wPerim;                     // travail pour sectionner une colonne de façade
  const eC = p.sigma * 1e6 * p.dyn * p.aCore * p.wCore;                       // idem, colonne du noyau
  const inPath = Math.min(p.nPerim / 4, Math.round(p.span / p.spacing)) * p.hitRatio;
  const cutP = Math.min(inPath, E / eP), eLeft = Math.max(0, E - cutP * eP);
  const coreInPath = Math.min(p.nCore, Math.round(p.nCore * Math.min(1, p.bodyWidth / p.coreWidth)));
  const cutC = Math.min(coreInPath, (eLeft * p.eta) / eC);
  Object.assign(out, { E, cutP, cutC, eP, eC, inPath, coreInPath, TNT: E / 4.184e9, fuelEnergy: p.fuel * 43e6 });
  const fP = cutP / p.nPerim, fC = cutC / p.nCore;
  // Réserve = capacité / charge. kC, kP : résistance résiduelle moyenne des colonnes chauffées (noyau, façade).
  const reserve = (kC, kP, phi) => p.shareCore * p.sfCore * (1 - fC) * (1 - phi + phi * kC) + (1 - p.shareCore) * p.sfPerim * (1 - fP) * (1 - phi + phi * kP);
  out.reserve0 = p.shareCore * p.sfCore + (1 - p.shareCore) * p.sfPerim;
  out.reserveImpact = reserve(1, 1, 0);
  // ───── 2. INCENDIE ─────
  const curve = []; let tFail = null; const dt = 5;
  let T = { pb: 20, pp: 20, cb: 20, cp: 20 };   // façade nue / protégée, noyau nu / protégé
  for (let t = 0; t <= p.fireDur * 60 + 0.1; t += dt) {
    if (t % 30 === 0) {
      const kP = p.stripped * steelStrength(T.pb) + (1 - p.stripped) * steelStrength(T.pp);
      const kC = p.stripped * steelStrength(T.cb) + (1 - p.stripped) * steelStrength(T.cp);
      const r = reserve(kC, kP, p.fireShare);
      curve.push([t / 60, r, T.pb, T.pp, T.cb, T.cp]);
      if (tFail === null && r < 1) tFail = t / 60;
    }
    const Tg = p.gasTemp;
    T.pb = Math.min(Tg, heatBare(T.pb, Tg, p.sfPerimSection, dt, p.alphaC, p.eps)); T.cb = Math.min(Tg, heatBare(T.cb, Tg, p.sfCoreSection, dt, p.alphaC, p.eps));
    T.pp = heatProt(T.pp, Tg, p.sfPerimSection, dt, p.insK, p.insThick, p.insCp, p.insRho); T.cp = heatProt(T.cp, Tg, p.sfCoreSection, dt, p.insK, p.insThick, p.insCp, p.insRho);
  }
  const last = curve[curve.length - 1];
  Object.assign(out, { curve, tFail: out.reserveImpact < 1 ? 0 : tFail, reserveEnd: last[1], TbEnd: last[2], TpEnd: last[3], TcbEnd: last[4], TcpEnd: last[5] });
  // ───── 3. CHUTE ─────
  // Le bloc supérieur tombe d'un étage, heurte le plancher suivant (choc mou : quantité de mouvement conservée)
  // et dépense à chaque étage un travail d'écrasement Wp = lambda × capacité des colonnes × hauteur d'étage.
  out.collapse = null;
  if (out.tFail !== null || p.force) {
    let m = mAbove, vel = 0, t = 0, arrested = false, y = 0, floorsCrushed = 0; const trace = [[0, 0]];
    for (let i = p.hitFloor; i >= 1; i--) {
      const staticAbove = (p.floors - i) * p.floorMass * G;
      const Wp = (i === p.hitFloor ? 0 : p.lambda) * out.reserve0 * staticAbove * p.storyH;   // 1er étage : déjà rompu
      const v2 = vel * vel + 2 * G * p.storyH - (2 * Wp) / m;
      if (v2 <= 0) { arrested = true; break; }
      const vEnd = Math.sqrt(v2);
      t += (2 * p.storyH) / (vel + vEnd); y += p.storyH; floorsCrushed++;
      const add = p.floorMass * (1 - p.ejected);
      vel = (vEnd * m) / (m + add); m += add; trace.push([t, y]);
    }
    const hFall = p.hitFloor * p.storyH;
    out.collapse = { arrested, time: t, floorsCrushed, trace, freeFall: Math.sqrt((2 * hFall) / G), hFall, vEnd: vel, massEnd: m };
  }
  out.blockFloors = blockFloors; out.mAbove = mAbove;
  return out;
}

export const BUILDINGS = {
  wtc1: { label: 'Tour jumelle du World Trade Center (110 étages)', floors: 110, storyH: 3.79, side: 63.1, floorMass: 1.8e6, nPerim: 236, nCore: 47, spacing: 1.016, coreWidth: 41.8, coreDepth: 26.5,
    aPerim: 0.009, wPerim: 0.356, aCore: 0.06, wCore: 0.6, shareCore: 0.64, sfCore: 1.67, sfPerim: 5, sfPerimSection: 157, sfCoreSection: 40, insThick: 0.019 },
  tower50: { label: 'Tour de bureaux de 50 étages, ossature acier classique (fictive)', floors: 50, storyH: 3.9, side: 45, floorMass: 1.6e6, nPerim: 60, nCore: 30, spacing: 3, coreWidth: 25, coreDepth: 18,
    aPerim: 0.05, wPerim: 0.5, aCore: 0.07, wCore: 0.55, shareCore: 0.5, sfCore: 1.7, sfPerim: 1.7, sfPerimSection: 60, sfCoreSection: 45, insThick: 0.025 },
  tower20: { label: 'Immeuble de 20 étages, ossature acier (fictif)', floors: 20, storyH: 3.6, side: 32, floorMass: 0.9e6, nPerim: 40, nCore: 16, spacing: 3.2, coreWidth: 15, coreDepth: 10,
    aPerim: 0.025, wPerim: 0.4, aCore: 0.035, wCore: 0.45, shareCore: 0.45, sfCore: 1.7, sfPerim: 1.7, sfPerimSection: 110, sfCoreSection: 80, insThick: 0.025 },
};
export const PLANES = {
  b767: { label: 'Gros-porteur biréacteur (Boeing 767-200ER)', short: 'Gros-porteur', planeMass: 125000, speed: 713, fuel: 30000, span: 47.6, bodyWidth: 16 },
  b747: { label: 'Très gros-porteur (Boeing 747-400)', short: 'Très gros-porteur', planeMass: 300000, speed: 850, fuel: 90000, span: 64.4, bodyWidth: 26 },
  a320: { label: 'Monocouloir (Airbus A320)', short: 'Monocouloir', planeMass: 65000, speed: 750, fuel: 12000, span: 34.1, bodyWidth: 12 },
  b25: { label: 'Bombardier à hélices de 1945 (B-25)', short: 'Bombardier 1945', planeMass: 10000, speed: 320, fuel: 2500, span: 20.6, bodyWidth: 7 },
  light: { label: 'Avion léger (Cessna 172)', short: 'Avion léger', planeMass: 1100, speed: 220, fuel: 150, span: 11, bodyWidth: 2 },
};
export const DEFAULTS = { hitFloor: 96, sigma: 345, dyn: 1.5, hitRatio: 0.8, eta: 0.2, gasTemp: 1000, fireDur: 100, fireShare: 0.5, stripped: 0.5, alphaC: 25, eps: 0.7, insK: 0.12, insCp: 1200, insRho: 300, lambda: 0.2, ejected: 0.2 };

// Tableau des paramètres affiché sur la page : valeur, origine, niveau de confiance.
// S = mesuré et sourcé ; O = ordre de grandeur ; H = hypothèse libre (à régler soi-même).
export const PARAMS = [
 ['Hauteur de la tour', '417 m, 110 étages', 'FEMA 403, chap. 2 (1 368 pieds)', 'S'],
 ['Côté d\'un étage', '63,1 m', 'FEMA 403, chap. 2 (207 pieds 2 pouces)', 'S'],
 ['Noyau central', '26,5 × 41,8 m', 'FEMA 403, chap. 2 (87 × 137 pieds)', 'S'],
 ['Colonnes de façade', '236, soit 59 par face, tous les 1,02 m', 'FEMA 403, chap. 2', 'S'],
 ['Section d\'une colonne de façade (étages hauts)', 'caisson de 356 mm, tôles de 6,4 mm', 'FEMA 403, chap. 2 (14 pouces, tôles de 1/4 de pouce)', 'S'],
 ['Colonnes du noyau', '47', 'NIST NCSTAR 1', 'S'],
 ['Section d\'une colonne du noyau (étages hauts)', '≈ 0,06 m²', 'estimation : les sections varient d\'une colonne à l\'autre', 'O'],
 ['Charge des colonnes de façade', 'moins de 20 % de leur capacité, soit une marge ≈ 5', 'FEMA 403, chap. 2 (80e étage de la tour sud)', 'S'],
 ['Charge des colonnes du noyau', '≈ 60 % de leur capacité, soit une marge ≈ 1,67', 'FEMA 403, chap. 2 (80e étage de la tour sud)', 'S'],
 ['Part du poids portée par le noyau', '64 %', 'calcul géométrique : surface du noyau + moitié de la surface des planchers', 'O'],
 ['Masse d\'un étage', '≈ 1 800 t', 'déduite de l\'énergie potentielle donnée par la FEMA (4 × 10¹¹ J) ; d\'autres auteurs donnent 2 600 à 3 900 t', 'O'],
 ['Limite d\'élasticité de l\'acier', '345 MPa', 'FEMA 403 : douze nuances de 290 à 690 MPa', 'O'],
 ['Avion', 'Boeing 767-200ER, envergure 47,6 m', 'FEMA 403, chap. 2 ; données constructeur', 'S'],
 ['Vitesse à l\'impact', '713 km/h (tour nord), 872 km/h (tour sud)', 'NIST NCSTAR 1-2 : 443 ± 30 et 542 ± 24 mph', 'S'],
 ['Masse de l\'avion à l\'impact', '≈ 125 t', 'ordre de grandeur ; masse maximale au décollage : 179 t (FEMA 403)', 'O'],
 ['Kérosène à bord', '≈ 30 t', 'FEMA 403 : environ 10 000 gallons', 'S'],
 ['Température des gaz', '≈ 1 000 °C', 'FEMA 403 et NIST : 1 000 °C ± 100 sous plafond', 'S'],
 ['Résistance de l\'acier à chaud', '100 % à 400 °C, 47 % à 600 °C, 11 % à 800 °C, 4 % à 1 000 °C', 'norme EN 1993-1-2, tableau 3.1', 'S'],
 ['Échauffement de l\'acier', 'convection 25 W/m²K, émissivité 0,7', 'normes EN 1991-1-2 et EN 1993-1-2, § 4.2.5', 'S'],
 ['Isolant projeté', '19 mm ; conductivité 0,12 W/m·K', 'épaisseur : FEMA 403 (3/4 de pouce en moyenne) ; conductivité : valeur type d\'un flocage minéral', 'O'],
 ['Part de l\'étage en feu', '50 %', 'aucune mesure simple : à régler', 'H'],
 ['Acier ayant perdu son isolant', '50 %', 'aucune mesure directe : à régler', 'H'],
 ['Part de l\'énergie de l\'avion qui atteint le noyau', '20 %', 'aucune mesure : à régler', 'H'],
 ['Énergie absorbée par les colonnes écrasées', '20 % de leur capacité × la hauteur d\'étage', 'c\'est le point débattu entre ingénieurs : à régler', 'H'],
 ['Masse projetée hors de la tour', '20 % par étage', 'aucune mesure : à régler', 'H'],
];

// ───── 4. BASCULE OU DESCENTE ? ─────
// Le bloc supérieur est traité comme un solide rigide. Une part `a` de l'étage cède d'abord, d'un seul côté ;
// le bloc pivote autour du centre de la partie restée intacte. On compare la rotation à la descente.
export function tilt(p, a) {
  const b = p.side, hb = (p.floors - p.hitFloor) * p.storyH, h = p.storyH;
  const R0 = p.shareCore * p.sfCore + (1 - p.shareCore) * p.sfPerim;
  const e = (a * b) / 2;                                   // bras de levier : écart entre le centre du bloc et l'appui restant
  const k2 = (b * b) / 12 + (hb * hb) / 3 + e * e;         // moment d'inertie / masse, autour du pivot (théorème de Huygens)
  const alpha = (G * e) / k2;                              // accélération angulaire, rad/s² : couple m·g·e divisé par l'inertie
  const overload = 1 / Math.max(1e-6, (1 - a) * R0);       // poids du bloc / capacité des colonnes restantes
  const thetaC = Math.atan(h / (e + b / 2));               // angle pour lequel le côté qui cède est descendu d'un étage
  const tDrop = Math.sqrt((2 * h) / G);                    // chute libre d'un étage
  let tOnset, theta;
  if (a >= 0.999) { tOnset = 0; theta = 0; }               // tout cède en même temps : aucune rotation
  else if (overload >= 1) { tOnset = tDrop; theta = Math.min(thetaC, 0.5 * alpha * tDrop * tDrop); }  // l'appui restant s'écrase aussitôt
  else { tOnset = Math.sqrt((2 * thetaC) / alpha); theta = thetaC; }                                    // l'appui tient : rotation jusqu'au contact
  // angle à atteindre pour que le centre de gravité sorte de l'emprise de la tour, côté qui cède
  let thetaOut = null; const reach = Math.hypot(e, hb / 2), need = b / 2 + e;
  if (reach > need) { for (let t = 0; t < Math.PI / 2; t += 0.002) if (e * Math.cos(t) + (hb / 2) * Math.sin(t) >= need) { thetaOut = t; break; } }
  return { a, b, hb, e, alpha, overload, thetaC, theta, tOnset, tDrop, thetaOut, omega: alpha * tOnset, deg: (x) => (x * 180) / Math.PI };
}
