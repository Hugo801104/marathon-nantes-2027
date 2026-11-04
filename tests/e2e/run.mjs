// Tests de bout en bout et responsive (Playwright, Chromium).
// Usage : BASE_URL=http://localhost:4173/ node tests/e2e/run.mjs
// Parcourt le questionnaire avec un profil FICTIF, vérifie chaque page sur mobile et ordinateur
// (pas de débordement horizontal, pas d'erreur console), l'import d'un fichier, l'export JSON et le hors-ligne.
import { chromium, devices } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173/';
const OUT = new URL('./screenshots/', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
mkdirSync(OUT, { recursive: true });
const failures = [];
const check = (cond, msg) => {
  if (!cond) failures.push(msg);
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
};

function gpx() {
  const t0 = Date.parse('2026-11-02T08:00:00Z');
  let pts = '';
  for (let i = 0; i <= 600; i++) pts += `<trkpt lat="${(47.2 + (i * 5 * 2.9) / 111195).toFixed(6)}" lon="-1.55"><ele>10</ele><time>${new Date(t0 + i * 5000).toISOString()}</time></trkpt>`;
  return `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Footing fictif</name><type>running</type><trkseg>${pts}</trkseg></trk></gpx>`;
}

async function run(name, contextOpts) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...contextOpts, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const overflow = async (label) => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(o <= 1, `[${name}] ${label} : pas de défilement horizontal (${o}px)`);
  };

  await page.goto(BASE);
  await page.getByRole('button', { name: 'Commencer' }).click();
  // Vous
  await page.getByLabel('Âge').fill('34');
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Expérience
  await page.getByRole('radio', { name: '1 à 3 ans' }).click();
  await page.getByRole('button', { name: /^10 km$/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Niveau
  await page.getByLabel('Sorties par semaine').fill('3');
  await page.getByLabel(/Kilomètres par semaine/).fill('25');
  await page.getByLabel(/Plus longue sortie récente/).fill('12');
  await page.getByPlaceholder("6'15").fill("6'00");
  await overflow('questionnaire');
  await page.screenshot({ path: join(OUT, `${name}-questionnaire.png`), fullPage: true });
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Performances : 10 km en 55:00
  await page.getByPlaceholder('52:30').fill('55:00');
  await page.locator('input[type=date]').last().fill('2026-10-12');
  await page.getByRole('button', { name: 'Ajouter la performance' }).click();
  check(await page.getByText('55:00').count() > 0, `[${name}] performance ajoutée`);
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Disponibilités : mardi, jeudi, dimanche (+ samedi)
  for (const d of ['Mar', 'Jeu', 'Sam', 'Dim']) await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('radio', { name: '4 séances' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Objectif irréaliste → alerte
  await page.getByRole('radio', { name: /Viser un temps précis/ }).click();
  await page.getByPlaceholder('4:00').fill('3:00');
  check(await page.getByText(/irréaliste/i).count() > 0, `[${name}] alerte objectif irréaliste`);
  await page.getByPlaceholder('4:00').fill('4:45');
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Récapitulatif
  check(await page.getByText('Aperçu du programme').count() > 0, `[${name}] récapitulatif avec aperçu`);
  await page.screenshot({ path: join(OUT, `${name}-recapitulatif.png`), fullPage: true });
  await page.getByRole('button', { name: /Valider et générer/ }).click();
  await page.waitForSelector('text=Jours restants', { timeout: 15000 });
  check(true, `[${name}] programme généré, tableau de bord affiché`);
  await overflow('tableau de bord');
  await page.screenshot({ path: join(OUT, `${name}-tableau-de-bord.png`), fullPage: true });

  for (const [hash, label] of [['#/planning', 'planning'], ['#/historique', 'historique'], ['#/stats', 'statistiques'], ['#/objectif', 'objectif'], ['#/bilans', 'bilans'], ['#/profil', 'profil'], ['#/donnees', 'données'], ['#/guide', 'guide']]) {
    await page.goto(BASE + hash);
    await page.waitForTimeout(400);
    await overflow(label);
    await page.screenshot({ path: join(OUT, `${name}-${label}.png`), fullPage: true });
  }

  // Détail d'une séance + saisie manuelle du ressenti.
  await page.goto(BASE + '#/planning?s=0');
  await page.locator('a[href^="#/seance/"]').first().click();
  await page.waitForSelector('text=Pourquoi cette séance ?');
  check(await page.getByText('Échauffement').count() + (await page.getByText('Corps de séance').count()) > 0, `[${name}] séance détaillée (déroulé)`);
  await overflow('détail de séance');
  await page.screenshot({ path: join(OUT, `${name}-seance.png`), fullPage: true });

  // Import d'un GPX fictif.
  const file = join(tmpdir(), `footing-fictif-${name}.gpx`);
  writeFileSync(file, gpx());
  await page.goto(BASE + '#/donnees');
  await page.locator('input[type=file][multiple]').setInputFiles(file);
  await page.waitForSelector('text=Rapport d’importation');
  check(await page.getByText(/1\s*importée/).count() > 0, `[${name}] import GPX : 1 activité importée`);
  await page.locator('input[type=file][multiple]').setInputFiles(file);
  await page.waitForTimeout(500);
  check(await page.getByText(/1\s*doublon/).count() > 0, `[${name}] second import : doublon détecté`);

  // Export JSON.
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Exporter une sauvegarde/ }).click()]);
  const path = await dl.path();
  const json = JSON.parse(await (await import('node:fs/promises')).readFile(path, 'utf8'));
  check(json.app === 'marathon-nantes-2027' && json.schemaVersion === 1 && json.data.activities.length === 1 && json.data.plan.sessions.length > 50, `[${name}] export JSON complet`);

  // Hors ligne (après installation du service worker, build de production uniquement).
  if (process.env.OFFLINE !== '0') {
    await page.goto(BASE);
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 }).catch(() => undefined);
    const hasSw = await page.evaluate(() => !!navigator.serviceWorker?.controller);
    if (hasSw) {
      await ctx.setOffline(true);
      await page.reload();
      await page.waitForSelector('text=Jours restants', { timeout: 10000 }).catch(() => undefined);
      check(await page.getByText('Jours restants').count() > 0, `[${name}] fonctionne hors ligne (rechargement sans réseau)`);
      await page.goto(BASE + '#/planning');
      check(await page.getByText(/Semaine \d+ \/ \d+/).count() > 0, `[${name}] planning consultable hors ligne`);
      await ctx.setOffline(false);
    } else console.log(`- [${name}] service worker non actif (serveur de développement) : test hors ligne ignoré`);
  }

  const relevant = errors.filter((e) => !/favicon|DevTools|workbox|Failed to load resource/i.test(e));
  check(relevant.length === 0, `[${name}] aucune erreur console${relevant.length ? ' : ' + relevant.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
}

await run('mobile', { ...devices['Pixel 7'] });
await run('ordinateur', { viewport: { width: 1366, height: 900 } });
console.log(failures.length ? `\n${failures.length} échec(s)` : '\nTous les tests de bout en bout sont passés.');
process.exit(failures.length ? 1 : 0);
