# Architecture technique

## Vue d’ensemble

```
Navigateur (PWA, GitHub Pages)                       Cloudflare Worker (optionnel)        Strava
┌──────────────────────────────────────────────┐     ┌──────────────────────────┐     ┌────────────┐
│ ui/        pages React, composants, routage  │     │ /config  /token          │     │ OAuth      │
│ state/     état, actions, données dérivées   │────▶│ /refresh /deauthorize    │────▶│ /oauth/... │
│ engine/    moteur sportif (pur, testé)       │     │ /proxy (lecture seule)   │     │            │
│ import/    GPX, TCX, FIT, CSV, JSON, ZIP     │     │ secret en variable chiffrée│    │ API v3     │
│ strava/    client OAuth, synchronisation     │──────────────────────────────────────▶│ /athlete/… │
│ storage/   IndexedDB, sauvegarde JSON        │     │ aucun stockage, aucun log│     └────────────┘
└──────────────────────────────────────────────┘     └──────────────────────────┘
```

Séparation stricte, comme exigé :

| Couche | Dossier | Dépend de | Rôle |
|---|---|---|---|
| Modèle de données | `src/domain/types.ts` | — | Types partagés (profil, programme, séances, activités, ressentis, adaptations) |
| Calcul sportif | `src/engine/vdot.ts`, `paces.ts`, `prediction-model.ts` | domain | Physiologie de l’effort : VDOT, zones d’allure/FC, prédiction |
| Règles de programmation | `src/engine/planner.ts`, `scheduler.ts`, `workouts.ts`, `level.ts` | calcul | Génération du programme |
| Coaching adaptatif | `src/engine/adaptation.ts`, `load.ts`, `matching.ts`, `compare.ts`, `review.ts`, `prediction.ts`, `moves.ts`, `stats.ts` | règles | Analyse et adaptation |
| Historique / profil | `src/storage/`, `src/state/store.ts` | engine | Persistance et orchestration |
| Interface | `src/ui/` | state | Affichage uniquement |

Le moteur (`src/engine`) est **pur et déterministe** : aucune dépendance au navigateur, à la date système ou au hasard (la date du jour est un paramètre). Mêmes entrées → même programme. Aucune IA n’intervient.

## Moteur d’entraînement

### Allures (`paces.ts`, `vdot.ts`)
- Modèle de Daniels & Gilbert : coût en O₂ de la vitesse et fraction de VO₂max soutenable selon la durée → **VDOT** d’une performance.
- Référence : meilleure performance (course ou test) des 18 derniers mois, dévaluée de 0,15 point de VDOT par mois au-delà de 4 mois.
- Zones : récupération 57-62 %, endurance 62-72 %, seuil 86-89 %, fractionné 96-100 % du VDOT ; vitesse = allure prédite sur 1 500 m.
- Allure marathon = prédiction corrigée (ci-dessous), ou l’objectif chronométrique s’il est au plus 3 % plus rapide.
- Sans performance : VDOT de travail déduit de l’allure de footing déclarée (≈ 66 % VO₂max), marqué **provisoire**, jamais présenté comme une mesure ; test de terrain programmé (30 min pour un débutant, 5 km sinon).
- FC : zones de Karvonen si FC repos + FC max mesurée, sinon % FC max ; jamais de formule « 220 − âge ».

### Prédiction marathon (`prediction-model.ts`, `prediction.ts`)
Temps d’équivalence de Daniels + correction prudente : volume hebdomadaire réel (+1 % à +11 %), premier marathon (+2 %), plus longue sortie < 25 km (+2 %). Confiance selon la distance de référence, son ancienneté, l’historique réel. Objectif : réaliste (≤ 1 %), ambitieux (≤ 4 %), très ambitieux (≤ 8 %), irréaliste (> 8 %).

### Génération (`planner.ts`)
1. **Niveau** (`level.ts`) : score expérience / volume / sortie longue / fréquence / courses ; « ne court pas 30 min » ou < 15 km/sem. → débutant.
2. **Phases** : reprise course-marche (4-7 sem. si nécessaire), fondamental, aérobie (~30 %), spécifique (~40 %, 3-8 sem.), affûtage (3 sem., 2 si < 14 sem.).
3. **Volume** : départ = volume réel récent (ou déclaré). Progression individualisée : 10 %/sem. (débutant, min 2 km), 8 % sinon ; −1 point après 50 ans, −2 points en cas de blessure ; plafond absolu +15 %/sem. ; pic selon niveau (42/55/70 km) et plafonné par les disponibilités.
4. **Semaines allégées** : toutes les 3 semaines (débutant, ≥ 50 ans, blessures) ou 4 ; −28 % ; séances de qualité réduites d’un tiers.
5. **Sortie longue** : +1,5 à 2 km par semaine de charge, ≤ 50-60 % du volume (débutant) à 42 %, ≤ 3 h (3 h 15 confirmé), pic 28-32 km ; en phase spécifique, alternance sortie maximale / sortie plus courte avec allure marathon.
6. **Affûtage** : volume 75 % → 60 % → 35 %, sortie longue 70 % → 50 %, un rappel d’allure marathon.
7. **Répartition dans la semaine** (`scheduler.ts`) : sortie longue au jour préféré ; jours de course choisis pour minimiser les jours consécutifs ; séances de qualité jamais la veille ou le lendemain d’une autre séance exigeante (distance circulaire, dimanche-lundi compris). Footing de récupération le lendemain de la sortie longue.
8. **Séances** (`workouts.ts`) : familles progressives par niveau (seuil, fractionné long/court, côtes, fartlek, allure marathon, course-marche, tests, renforcement). Volume d’intensité plafonné (seuil ≤ 10 %, VMA ≤ 8 %, allure marathon ≤ 25 % du volume), durée ajustée au temps disponible du jour (échauffement raccourci, répétitions réduites). Chaque séance porte objectif, consignes, raison et difficulté attendue.
9. **Garde-fou de volume** : une semaine ne dépasse jamais son volume cible de plus de 10 % (+1 km).

### Adaptation (`adaptation.ts`)
Évaluée après chaque saisie, import ou synchronisation, et à l’ouverture. Chaque règle a une clé unique (pas de double application) ; chaque modification conserve l’état « avant » (annulation possible).

| Règle | Déclencheur | Action | Mode |
|---|---|---|---|
| Douleur | douleur ≥ 4/10, ou persistante ≥ 2 ; ≥ 3 signalements au même endroit en 14 j | repos 3 j (5 j si ≥ 7/10), intensité supprimée ; conseil médical | automatique |
| Fatigue | fatigue ≥ 4/5, footing ressenti ≥ 7/10, bilans dégradés 2 jours | prochaine séance exigeante reportée (échange intra-semaine respectant 48 h) ou transformée en footing ; repos si fatigue 5/5 | automatique |
| Charge | ratio aigu/chronique > 1,5 (≥ 21 j d’historique) | 7 jours allégés | automatique |
| Semaine incomplète | ≥ 2 séances manquées ou < 60 % du volume | semaine suivante réduite (70-100 %), **aucun rattrapage** | automatique |
| Interruption | ≥ 10 jours sans course | semaine de reprise en endurance ; recalcul proposé si ≥ 21 jours | auto / proposé |
| Séance trop dure | consignes non tenues ou difficulté ≥ attendu + 2 | prochaine séance du même type allégée | automatique |
| Allures | nouveau VDOT ±1 (ou premier test) | mise à jour des allures futures | **proposé** |

Invariants testés : aucune règle n’augmente une distance ; aucune séance n’est ajoutée ; tout est réversible.

Les règles automatiques deviennent de simples propositions si « Adaptations automatiques » est désactivé (Profil).

### Charge (`load.ts`)
Session-RPE (Foster) : durée × difficulté ressentie. Sans ressenti : difficulté estimée par la FC (% FC max), sinon par la séance prévue, marquée « estimée ».

## Données

### IndexedDB (`storage/db.ts`)
Base `coach-marathon-nantes` v1 : `kv` (profil, programme, paramètres, connexion Strava, archives de programmes, brouillon du questionnaire), `activities`, `feedback`, `checkins`, `adaptations`, `snapshots` (10 derniers instantanés).

### Sauvegarde JSON (`storage/backup.ts`)
`{ app, format: 'sauvegarde', schemaVersion: 1, exportedAt, appVersion, data }`. Validation stricte avant toute restauration ; migrations via `MIGRATIONS[n]` ; jetons Strava exclus.

### Activités
Identifiant `strava:<id>` quand l’identifiant Strava est connu (API, CSV d’export, JSON), sinon `<format>:<début>:<distance>`. Doublon = même identifiant Strava, ou départ à ±3 min + distance à ±3 % (150 m) + durée à ±6 %. La fusion conserve l’identifiant existant et complète les détails ; l’API Strava (plus récente) met à jour les champs de synthèse.

## Sécurité
- Secret Strava uniquement dans le Worker (`wrangler secret`). Le Worker filtre les origines, valide les paramètres, ne renvoie que les champs nécessaires, ne journalise rien (`observability` désactivée).
- Paramètre `state` aléatoire vérifié au retour OAuth ; l’adresse est nettoyée (le code n’y reste pas).
- Aucune donnée envoyée à un tiers sans action de l’utilisateur ; aucun service d’IA.
- Dépendances livrées auditées en CI (`npm audit --omit=dev`) ; actions GitHub épinglées par empreinte.

## Hors ligne
vite-plugin-pwa (Workbox `generateSW`) précache l’application ; routage par ancre (`#/...`), donc aucune configuration serveur. Les appels Strava ne sont jamais mis en cache.
