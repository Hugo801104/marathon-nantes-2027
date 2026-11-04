// Modèle de Daniels & Gilbert (1979), base des tables VDOT de Jack Daniels (« Daniels' Running Formula »).
//  - coût en oxygène d'une vitesse v (m/min) :  VO2 = -4,60 + 0,182258·v + 0,000104·v²
//  - fraction de VO2max soutenable pendant t minutes : %max = 0,8 + 0,1894393·e^(-0,012778·t) + 0,2989558·e^(-0,1932605·t)
//  - VDOT = VO2(v) / %max(t)
// Ces équations décrivent un coureur « type » : la prédiction marathon est corrigée ailleurs (prediction.ts)
// car les coureurs amateurs peu entraînés en volume ralentissent davantage que ne le prévoient les tables.

export function vo2AtVelocity(vMetersPerMin: number): number {
  return -4.6 + 0.182258 * vMetersPerMin + 0.000104 * vMetersPerMin * vMetersPerMin;
}

export function fractionSustainable(tMin: number): number {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin);
}

export function vdotFromPerformance(distanceM: number, timeSec: number): number {
  const tMin = timeSec / 60;
  const v = distanceM / tMin;
  return vo2AtVelocity(v) / fractionSustainable(tMin);
}

/** Vitesse (m/min) correspondant à une consommation d'oxygène donnée. */
export function velocityAtVo2(vo2: number): number {
  const a = 0.000104;
  const b = 0.182258;
  const c = -4.6 - vo2;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

/** Allure (s/km) à une fraction donnée du VDOT. */
export function paceAtFraction(vdot: number, fraction: number): number {
  const v = velocityAtVo2(vdot * fraction);
  return 60_000 / v;
}

/** Temps prédit (s) sur une distance pour un VDOT donné (résolution par dichotomie). */
export function predictTimeSec(vdot: number, distanceM: number): number {
  let lo = distanceM / 1000; // 1000 m/min : borne rapide impossible
  let hi = distanceM / 50; // 50 m/min : marche très lente
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const f = vo2AtVelocity(distanceM / mid) - vdot * fractionSustainable(mid);
    if (f > 0) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2) * 60;
}

/** Une performance est exploitable si elle porte sur 1 500 m à 42,2 km et donne un VDOT plausible. */
export function isUsablePerformance(distanceM: number, timeSec: number): boolean {
  if (!(distanceM >= 1500 && distanceM <= 43_000) || !(timeSec > 0)) return false;
  const v = vdotFromPerformance(distanceM, timeSec);
  return v >= 15 && v <= 85;
}
