// Comparaison séance prévue / séance réalisée, avec interprétation des écarts.
import type { Activity, Feedback, PaceSet, Session } from '../domain/types';

export interface CompareRow {
  label: string;
  planned: string;
  actual: string;
  verdict: 'ok' | 'attention' | 'info';
}

export interface Comparison {
  rows: CompareRow[];
  notes: string[];
}

const fmtPace = (s: number) => `${Math.floor(s / 60)}'${String(Math.round(s % 60)).padStart(2, '0')}"`;
const EASY = new Set(['endurance', 'recuperation', 'sortie_longue', 'course_marche']);

export function compareSession(s: Session, a: Activity, fb: Feedback | undefined, p: PaceSet): Comparison {
  const rows: CompareRow[] = [];
  const notes: string[] = [];
  const kmDone = a.distanceM / 1000;
  const ratio = s.distanceKm > 0 ? kmDone / s.distanceKm : 1;
  rows.push({ label: 'Distance', planned: `${s.distanceKm.toFixed(1)} km`, actual: `${kmDone.toFixed(1)} km`, verdict: ratio > 1.15 || ratio < 0.85 ? 'attention' : 'ok' });
  if (ratio > 1.15) notes.push(`Séance ${Math.round((ratio - 1) * 100)} % plus longue que prévu. Allonger les séances au-delà du programme n’accélère pas la progression et ajoute de la fatigue.`);
  if (ratio < 0.85) notes.push(`Séance écourtée (${Math.round(ratio * 100)} % de la distance prévue). Ce n’est pas grave ponctuellement : ne cherchez pas à compenser lors des séances suivantes.`);
  const minDone = a.movingTimeSec / 60;
  rows.push({ label: 'Durée', planned: `${s.durationMin} min`, actual: `${Math.round(minDone)} min`, verdict: Math.abs(minDone - s.durationMin) > Math.max(10, s.durationMin * 0.2) ? 'attention' : 'ok' });

  const avgPace = a.movingTimeSec / kmDone;
  if (EASY.has(s.type)) {
    const z = p.zones.endurance;
    const verdict = avgPace < z.min - 10 ? 'attention' : 'ok';
    rows.push({ label: 'Allure moyenne', planned: `${fmtPace(z.min)} – ${fmtPace(s.type === 'recuperation' ? p.zones.recuperation.max : z.max)}`, actual: fmtPace(avgPace), verdict });
    if (verdict === 'attention') notes.push('Allure trop rapide pour une séance facile. Les footings doivent rester faciles pour récupérer et laisser de l’énergie aux séances clés : ralentissez, même si cela paraît « trop lent ».');
    else if (avgPace > z.max + 40) notes.push('Allure nettement plus lente que la zone d’endurance : normal en cas de relief, de chaleur ou de fatigue. Si cela se répète sur terrain plat, signalez-le dans vos ressentis.');
  } else if (s.type === 'sortie_longue_am' || s.type === 'allure_marathon' || s.type === 'seuil' || s.type.startsWith('fractionne') || s.type === 'fartlek') {
    const main = s.blocks.find((b) => b.kind === 'corps' && b.zone);
    const z = main?.zone ? p.zones[main.zone] : null;
    const target = main?.distanceM ?? (main?.durationSec && main.zone ? (main.durationSec / ((p.zones[main.zone].min + p.zones[main.zone].max) / 2)) * 1000 : undefined);
    const reps = a.laps?.filter((l) => target && Math.abs(l.distanceM - target) / target < 0.2) ?? [];
    if (z && reps.length >= 1) {
      const lapPaces = reps.map((l) => l.timeSec / (l.distanceM / 1000));
      const meanP = lapPaces.reduce((x, y) => x + y, 0) / lapPaces.length;
      const tooFast = meanP < z.min - 5;
      const tooSlow = meanP > z.max + 8;
      rows.push({ label: `Allure des répétitions (${reps.length} tour${reps.length > 1 ? 's' : ''})`, planned: `${fmtPace(z.min)} – ${fmtPace(z.max)}`, actual: fmtPace(meanP), verdict: tooFast || tooSlow ? 'attention' : 'ok' });
      if (tooFast) notes.push('Répétitions plus rapides que la cible. Courir plus vite que prévu change l’effet de la séance (plus de fatigue, moins de spécificité) : respectez les allures.');
      if (tooSlow) notes.push('Répétitions plus lentes que la cible : fatigue, conditions ou allures trop ambitieuses. Si cela se répète, le coach vous proposera de réviser vos allures.');
      const spread = Math.max(...lapPaces) - Math.min(...lapPaces);
      if (reps.length >= 3 && spread > 12) notes.push(`Écart de ${Math.round(spread)} s/km entre la répétition la plus rapide et la plus lente : visez une meilleure régularité.`);
    } else {
      notes.push('Pas de tours (laps) exploitables : déclenchez un tour manuel au début et à la fin de chaque répétition pour une analyse précise. L’allure moyenne globale, qui inclut échauffement et récupérations, n’est pas comparable à l’allure cible.');
    }
  }
  const hrZone = EASY.has(s.type) ? p.hr?.endurance : undefined;
  if (a.avgHr) {
    rows.push({ label: 'FC moyenne', planned: hrZone ? `${hrZone.min} – ${hrZone.max} bpm` : '—', actual: `${a.avgHr} bpm`, verdict: hrZone && a.avgHr > hrZone.max + 5 ? 'attention' : 'info' });
    if (hrZone && a.avgHr > hrZone.max + 5) notes.push('Fréquence cardiaque au-dessus de la zone d’endurance : chaleur, fatigue, stress ou allure trop rapide.');
  }
  if (fb) {
    const [lo, hi] = s.expectedRpe;
    const verdict = fb.rpe > hi + 1 ? 'attention' : fb.rpe < lo - 2 ? 'info' : 'ok';
    rows.push({ label: 'Difficulté ressentie', planned: `${lo}-${hi} / 10`, actual: `${fb.rpe} / 10`, verdict });
    if (fb.rpe > hi + 1) notes.push('Séance ressentie plus difficile que prévu. Une fois, ce n’est qu’une information ; si cela se répète, le coach allège les séances suivantes.');
    if (fb.pain >= 4) notes.push('Douleur signalée : ne reprenez pas l’entraînement tant qu’elle n’a pas disparu, et consultez si elle persiste.');
  }
  if (!notes.length) notes.push('Séance réalisée conformément au programme.');
  return { rows, notes };
}
