// Utilitaires de dates en heure locale, sans dépendance. Les dates « ISODate » (AAAA-MM-JJ) sont des jours civils.
import type { ISODate, Weekday } from '../domain/types';

export function parseISODate(d: ISODate): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day, 12, 0, 0); // midi : insensible aux changements d'heure
}

export function toISODate(d: Date): ISODate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayISO(now: Date = new Date()): ISODate {
  return toISODate(now);
}

export function addDays(d: ISODate, n: number): ISODate {
  const date = parseISODate(d);
  date.setDate(date.getDate() + n);
  return toISODate(date);
}

/** Nombre de jours de a à b (b - a). */
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000);
}

/** 0 = lundi … 6 = dimanche. */
export function weekdayOf(d: ISODate): Weekday {
  return ((parseISODate(d).getDay() + 6) % 7) as Weekday;
}

export function mondayOf(d: ISODate): ISODate {
  return addDays(d, -weekdayOf(d));
}

export const WEEKDAY_LABELS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'] as const;
export const WEEKDAY_SHORT = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function formatDateShort(d: ISODate): string {
  const date = parseISODate(d);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatDateLong(d: ISODate): string {
  const date = parseISODate(d);
  return `${WEEKDAY_LABELS[weekdayOf(d)].toLowerCase()} ${date.getDate()} ${MONTHS_LONG[date.getMonth()]} ${date.getFullYear()}`;
}

/** Date locale (AAAA-MM-JJ) d'un instant ISO, dans le fuseau du navigateur. */
export function localDateOfInstant(iso: string): ISODate {
  return toISODate(new Date(iso));
}
