# Coach Marathon de Nantes 2027

Application web de coaching personnel pour préparer l’**Abalone Marathon de Nantes**, le **dimanche 25 avril 2027 à 9 h 15** (42,195 km).

- **Application en ligne :** https://hugo801104.github.io/marathon-nantes-2027/
- **Local-first :** toutes les données restent dans le navigateur (IndexedDB). Aucune base de données distante, aucun serveur applicatif.
- **PWA :** installable sur smartphone et ordinateur, utilisable hors ligne (programme, historique, saisie des séances).
- **Strava :** synchronisation via un petit service d’authentification sans stockage (Cloudflare Worker), ou import de l’export Strava complet, sans aucune configuration.

> Cette application est un outil d’aide à l’entraînement. Ce n’est pas un dispositif médical : elle ne remplace ni un médecin ni un entraîneur qualifié.

## Fonctionnalités

| Domaine | Contenu |
|---|---|
| Questionnaire initial | Profil, expérience, santé (contre-indication → avis médical obligatoire), niveau actuel, performances, disponibilités, objectif avec contrôle de réalisme, récapitulatif à valider. Préremplissage depuis les activités importées. |
| Moteur d’entraînement | Programme complet jusqu’au 25 avril 2027 : reprise en course-marche si besoin, endurance fondamentale, développement aérobie, spécifique marathon, affûtage. Semaines allégées, sortie longue progressive, 2 séances exigeantes jamais à moins de 48 h, respect des jours et du temps disponibles. Chaque séance est détaillée et expliquée. |
| Allures | Modèle VDOT de Daniels à partir des performances récentes. Sans performance : allures provisoires + test de terrain programmé. Zones de FC seulement si la FC max est connue. |
| Coaching adaptatif | Douleur → repos et conseil médical ; fatigue → séance reportée ou allégée ; pic de charge → semaine allégée ; semaine incomplète → pas de rattrapage ; interruption → reprise progressive / recalcul proposé ; progression → révision des allures proposée. Toute adaptation est expliquée et annulable. |
| Suivi | Tableau de bord, planning hebdomadaire (déplacement contrôlé des séances), détail et comparaison prévu/réalisé, historique filtrable, statistiques, objectif marathon (estimation + confiance), bilans hebdomadaires. |
| Données | Import ZIP/CSV/JSON/GPX/TCX/FIT avec rapport, synchronisation Strava, export/restauration JSON versionnés, instantanés automatiques, suppression complète. |

## Utilisation

1. Ouvrez l’application (idéalement installez-la : menu du navigateur → « Installer » / « Ajouter à l’écran d’accueil »).
2. *(Recommandé)* Importez d’abord vos activités : **Données → Importer des activités** (export Strava ZIP), ou connectez Strava.
3. Répondez au questionnaire, vérifiez le récapitulatif, validez : le programme est généré.
4. Après chaque sortie : synchronisez ou importez l’activité, puis **renseignez votre ressenti** (difficulté, fatigue, douleur). C’est ce qui permet au coach d’adapter le programme.
5. Exportez régulièrement une sauvegarde JSON.

### Obtenir l’export Strava complet (sans configuration)

strava.com → Paramètres → **Mon compte** → *Télécharger ou supprimer votre compte* → **Demander une archive**. Strava envoie un lien par e-mail ; importez le fichier ZIP tel quel dans **Données**. Seules les courses à pied sont retenues (vélo, marche, randonnée… sont ignorés) et les doublons sont détectés (identifiant Strava, sinon date + distance + durée).

## Connexion Strava

GitHub Pages est un hébergement statique : le **secret OAuth Strava ne doit jamais être dans le JavaScript**. Il est donc confié à un service minimal (dossier [`worker/`](worker/)) qui :

- échange le code d’autorisation contre des jetons, les renouvelle et les révoque ;
- ne stocke rien, ne journalise rien, n’accepte que les origines autorisées ;
- sert de relais en lecture seule vers l’API d’activités si le navigateur bloquait l’appel direct.

Les jetons de l’utilisateur sont conservés dans IndexedDB, sur votre appareil, et ne sont jamais exportés.

### Mise en place (une seule fois, ~15 minutes, gratuit)

1. **Créer l’application Strava** : https://www.strava.com/settings/api
   - *Application Name* : par ex. « Coach Marathon Nantes » ; *Category* : Training ; *Website* : `https://hugo801104.github.io/marathon-nantes-2027/`
   - **Authorization Callback Domain : `hugo801104.github.io`** (le domaine seul, sans `https://` ni chemin). `localhost` est autorisé d’office pour les tests.
   - Notez le **Client ID** (public) et le **Client Secret** (secret).
2. **Créer un compte Cloudflare** gratuit : https://dash.cloudflare.com/sign-up
3. **Déployer le Worker** depuis ce dépôt :
   ```bash
   npx wrangler login
   ```
   Renseignez votre Client ID dans `worker/wrangler.toml` (`STRAVA_CLIENT_ID = "12345"`), puis :
   ```bash
   npx wrangler secret put STRAVA_CLIENT_SECRET --config worker/wrangler.toml
   ```
   ```bash
   npm run worker:deploy
   ```
   Wrangler affiche l’adresse du service, par ex. `https://marathon-nantes-strava-auth.<votre-sous-domaine>.workers.dev`.
4. Dans l’application : **Données → Strava**, collez cette adresse, **Enregistrer**, puis **Connecter mon compte Strava** et acceptez l’accès aux activités (*activity:read_all*).
5. Cliquez sur **Synchroniser**. La première synchronisation récupère l’historique ; les suivantes, les nouveautés (et relisent les 14 derniers jours pour prendre en compte vos modifications).

**Variables du Worker**

| Nom | Type | Valeur |
|---|---|---|
| `STRAVA_CLIENT_ID` | variable (`wrangler.toml`) | identifiant public de l’application Strava |
| `STRAVA_CLIENT_SECRET` | **secret** (`wrangler secret put`) | secret de l’application Strava — jamais dans Git |
| `ALLOWED_ORIGINS` | variable (`wrangler.toml`) | `https://hugo801104.github.io` + adresses locales de développement |

Facultatif : la variable de build `VITE_STRAVA_AUTH_URL` (voir `.env.example`) pré-remplit l’adresse du service. Ce n’est pas un secret.

**Déconnexion :** Données → Strava → *Déconnecter* révoque l’accès chez Strava (`/oauth/deauthorize`) et supprime les jetons locaux, en conservant ou supprimant au choix les activités synchronisées.

**Quotas Strava :** 100 requêtes / 15 min et 1 000 / jour. La synchronisation récupère les détails (tours, temps au km) d’au plus 40 sorties par passage ; les suivantes sont complétées aux synchronisations suivantes. Les courbes détaillées d’une activité se chargent à la demande.

## Sauvegarde et restauration

- **Exporter** : Données → *Exporter une sauvegarde* → fichier `marathon-sauvegarde-AAAA-MM-JJ.json`.
- **Restaurer** (autre appareil ou navigateur) : Données → *Restaurer une sauvegarde*. Le fichier est validé (structure, version) avant toute écriture ; un résumé est affiché et une **confirmation** est demandée. Un instantané des données actuelles est créé juste avant : la restauration est réversible.
- **Contenu** : profil, paramètres, programme et versions précédentes, activités (y compris importées de Strava), ressentis, bilans de forme, adaptations. Les jetons Strava sont exclus : reconnectez Strava après restauration.
- **Format versionné** : champ `schemaVersion` (actuellement `1`). Une sauvegarde plus récente que l’application est refusée ; les anciennes versions seront converties par migration.
- **Instantanés automatiques** : après chaque modification importante, les 10 derniers sont conservés dans le navigateur (Données → Données locales). Ils ne remplacent pas un export.
- Les fichiers `marathon-sauvegarde-*.json` sont exclus de Git (`.gitignore`) : **ne publiez jamais vos sauvegardes**.

## Développement

```bash
npm install
```
```bash
npm run dev
```
```bash
npm test
```
```bash
npm run build && npm run preview
```
```bash
BASE_URL=http://localhost:4173/ npm run test:e2e
```

- `npm test` : 109 tests unitaires (moteur, allures, génération, progression, fatigue et adaptations, imports de tous les formats, doublons, sauvegarde/restauration, synchronisation Strava, Worker).
- `npm run test:e2e` : parcours complet avec un profil fictif sur mobile (Pixel 7) et ordinateur, vérification de l’absence de débordement horizontal, import, export, fonctionnement hors ligne. Captures dans `tests/e2e/screenshots/`.
- Les jeux de données de test sont fictifs et isolés dans `src/test-fixtures/` (jamais chargés par l’application).

Le déploiement est automatique : chaque push sur `main` lance [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) (audit, types, tests, build, tests de bout en bout, publication GitHub Pages). Si une étape échoue, rien n’est publié.

## Technologies

React 19, TypeScript, Vite 8, Tailwind CSS 4, Recharts, vite-plugin-pwa (Workbox), IndexedDB (`idb`), fflate (ZIP/GZIP), PapaParse (CSV), fast-xml-parser (GPX/TCX), Garmin FIT SDK (FIT), Vitest, Playwright, Cloudflare Workers (authentification Strava uniquement).

Voir [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) pour l’architecture et les règles du moteur.

## Limites connues

- Les données vivent dans un seul navigateur : sans export régulier, une suppression des données du site les efface. L’application demande un stockage persistant mais le navigateur peut le refuser.
- La synchronisation Strava nécessite la mise en place du Worker (étapes ci-dessus) ; sans lui, utilisez l’export ZIP.
- Les estimations (temps marathon, charge, fatigue, efficacité cardiaque) sont des modèles avec incertitude, pas des mesures.
- L’analyse des répétitions de fractionné nécessite des tours (laps) enregistrés sur la montre.
- Le programme ne connaît pas le parcours ni la météo du jour J.
