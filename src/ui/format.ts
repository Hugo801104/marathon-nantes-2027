// Formatage des nombres, durées et allures pour l'affichage (français).
export const km = (v: number, digits = 1) => `${v.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: digits })} km`;

export function duration(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

export function hms(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export function marathonTime(sec: number): string {
  const s = Math.round(sec / 60) * 60;
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

export function pace(secPerKm: number | null | undefined): string {
  if (!secPerKm || !Number.isFinite(secPerKm)) return '—';
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}'${String(s % 60).padStart(2, '0')}"`;
}

export function paceRange(r: { min: number; max: number } | undefined): string {
  if (!r || !r.min) return '—';
  return `${pace(r.min)} – ${pace(r.max)} /km`;
}

export function activityPace(distanceM: number, sec: number): number | null {
  return distanceM > 0 ? sec / (distanceM / 1000) : null;
}

/** « 1:23:45 » ou « 45:10 » ou « 3 h 15 » → secondes. */
export function parseTime(input: string): number | null {
  const s = input.trim().replace(/\s/g, '').replace(/h/i, ':').replace(/min|'/gi, ':').replace(/s|"/gi, '');
  if (!s) return null;
  const parts = s.split(':').filter((x) => x !== '').map(Number);
  if (!parts.length || parts.some((x) => !Number.isFinite(x) || x < 0)) return null;
  if (parts.length === 1) return parts[0] * 60;
  if (parts.length === 2) return input.toLowerCase().includes('h') ? parts[0] * 3600 + parts[1] * 60 : parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

/** « 5'30 » ou « 5:30 » → secondes par km. */
export function parsePace(input: string): number | null {
  const m = input.trim().match(/^(\d{1,2})\s*[:'’,.]\s*(\d{1,2})/);
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 150 && v <= 900 ? v : null;
}
