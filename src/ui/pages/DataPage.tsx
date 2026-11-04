import { useEffect, useRef, useState } from 'react';
import type { ImportReport } from '../../import/importer';
import type { ValidationResult } from '../../storage/backup';
import { parseBackupText } from '../../storage/backup';
import { listSnapshots } from '../../storage/db';
import { disconnectStrava, runStravaSync, startStravaConnect } from '../../state/strava-actions';
import { deleteActivitiesWhere, downloadBackup, getState, importUserFiles, notify, restoreFromBackup, restoreSnapshot, updateSettings, useStore, wipeEverything } from '../../state/store';
import type { SyncReport } from '../../strava/sync';
import { Badge, Button, Card, Field, Icon, Modal, Notice, PageHeader, TextInput } from '../components';

export function DataPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Données" subtitle="Strava, import de fichiers, sauvegarde et restauration. Vos données restent sur cet appareil." />
      <StravaCard />
      <ImportCard />
      <BackupCard />
      <LocalDataCard />
    </div>
  );
}

function StravaCard() {
  const strava = useStore((s) => s.strava);
  const settings = useStore((s) => s.settings);
  const [url, setUrl] = useState(settings.stravaAuthUrl);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [report, setReport] = useState<SyncReport | null>(null);
  const [discOpen, setDiscOpen] = useState(false);
  const online = typeof navigator === 'undefined' || navigator.onLine;
  const configured = !!settings.stravaAuthUrl;

  const sync = async () => {
    setBusy(true);
    setReport(null);
    try {
      const r = await runStravaSync(setProgress);
      setReport(r);
      notify('succes', `Synchronisation terminée : ${r.imported} nouvelle(s) course(s).`);
    } catch (e) {
      notify('erreur', `Synchronisation impossible : ${(e as Error).message}`);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <Card title="Strava" action={strava ? <Badge tone="ok">Connecté</Badge> : <Badge>Non connecté</Badge>}>
      <div className="space-y-4">
        {!online && <Notice tone="warn">Vous êtes hors ligne : la connexion et la synchronisation Strava nécessitent Internet.</Notice>}
        {strava ? (
          <>
            <p className="text-sm">
              Compte : <strong>{strava.athleteName}</strong> · dernière synchronisation : {strava.lastSyncAt ? new Date(strava.lastSyncAt).toLocaleString('fr-FR') : 'jamais'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={sync} disabled={busy || !online}>
                <Icon name="sync" /> {busy ? 'Synchronisation…' : 'Synchroniser'}
              </Button>
              <Button onClick={() => setDiscOpen(true)} disabled={busy}>
                Déconnecter Strava
              </Button>
            </div>
            {progress && <p className="text-sm text-muted">{progress}</p>}
            {report && (
              <Notice tone={report.errors ? 'warn' : 'ok'} title="Rapport de synchronisation">
                <p>
                  {report.fetched} activité(s) lue(s) · {report.imported} course(s) importée(s) · {report.updated} mise(s) à jour · {report.duplicates} déjà connue(s) · {report.ignored} ignorée(s) (vélo, marche…) · {report.errors} erreur(s)
                </p>
                <p>{report.detailsFetched} sortie(s) détaillée(s) (tours, temps au km){report.detailsPending ? ` ; ${report.detailsPending} restante(s), récupérées lors des prochaines synchronisations (quota Strava)` : ''}.</p>
                {report.stoppedByRateLimit && <p className="font-medium">Limite de requêtes Strava atteinte : relancez dans 15 minutes pour terminer.</p>}
                {report.errorDetails.slice(0, 5).map((e) => (
                  <p key={e.name}>
                    {e.name} : {e.reason}
                  </p>
                ))}
              </Notice>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-muted">
              La connexion Strava passe par un petit service d’authentification (Cloudflare Worker) qui protège le secret de l’application Strava. Il doit être configuré une fois — voir la procédure dans le{' '}
              <a className="text-accent underline" href="https://github.com/Hugo801104/marathon-nantes-2027#connexion-strava" target="_blank" rel="noreferrer">
                README
              </a>
              . En attendant, l’import de l’export Strava (ci-dessous) fonctionne sans aucune configuration.
            </p>
            <Field label="Adresse du service d’authentification" hint="Exemple : https://marathon-nantes-strava-auth.<votre-compte>.workers.dev — ce n’est pas un secret.">
              <TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…workers.dev" inputMode="url" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={async () => {
                  const clean = url.trim().replace(/\/+$/, '');
                  if (clean && !/^https:\/\//.test(clean) && !/^http:\/\/localhost/.test(clean)) return notify('erreur', 'L’adresse doit commencer par https://');
                  await updateSettings({ stravaAuthUrl: clean });
                  notify('succes', 'Adresse enregistrée.');
                }}
                disabled={url.trim() === settings.stravaAuthUrl}
              >
                Enregistrer l’adresse
              </Button>
              <Button
                variant="primary"
                disabled={!configured || !online || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await startStravaConnect();
                  } catch (e) {
                    notify('erreur', (e as Error).message);
                    setBusy(false);
                  }
                }}
              >
                Connecter mon compte Strava
              </Button>
            </div>
          </>
        )}
      </div>
      <DisconnectModal open={discOpen} onClose={() => setDiscOpen(false)} />
    </Card>
  );
}

function DisconnectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (deleteData: boolean) => {
    setBusy(true);
    const { revoked } = await disconnectStrava();
    let n = 0;
    if (deleteData) n = await deleteActivitiesWhere((a) => a.source === 'strava_api');
    setBusy(false);
    onClose();
    notify(revoked ? 'succes' : 'erreur', `${revoked ? 'Accès révoqué chez Strava' : 'Jetons supprimés de cet appareil, mais la révocation chez Strava a échoué : révoquez l’accès depuis strava.com > Paramètres > Mes applications'}.${deleteData ? ` ${n} activité(s) synchronisée(s) supprimée(s).` : ''}`);
  };
  return (
    <Modal open={open} onClose={onClose} title="Déconnecter Strava">
      <p className="mb-4 text-sm">L’accès de l’application à votre compte Strava sera révoqué et les jetons supprimés de cet appareil. Que faire des activités déjà synchronisées ?</p>
      <div className="flex flex-col gap-2">
        <Button variant="primary" disabled={busy} onClick={() => run(false)}>
          Déconnecter et conserver mes activités
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => run(true)}>
          Déconnecter et supprimer les activités synchronisées
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </Modal>
  );
}

function ImportCard() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const handle = async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    setBusy(true);
    setReport(null);
    try {
      const r = await importUserFiles([...files]);
      setReport(r);
    } catch (e) {
      notify('erreur', `Import impossible : ${(e as Error).message}`);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <Card title="Importer des activités">
      <p className="mb-3 text-sm text-muted">
        Formats acceptés : export complet Strava (<strong>.zip</strong>, obtenu sur strava.com &gt; Paramètres &gt; Mon compte &gt; Télécharger ou supprimer votre compte &gt; Demander une archive), <strong>CSV</strong> (activities.csv ou fichier simple date/distance/durée), <strong>JSON</strong> (format API Strava), <strong>GPX</strong>, <strong>TCX</strong>, <strong>FIT</strong> (éventuellement compressés en .gz). Seules les courses à pied sont conservées ; les doublons sont détectés.
      </p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void handle(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center ${drag ? 'border-accent bg-accent-soft' : 'border-line'}`}
      >
        <Icon name="upload" className="h-8 w-8 text-muted" />
        <p className="text-sm">Glissez vos fichiers ici, ou</p>
        <Button variant="primary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Analyse en cours…' : 'Choisir des fichiers'}
        </Button>
        <input ref={input} type="file" multiple hidden accept=".zip,.csv,.json,.gpx,.tcx,.fit,.gz" onChange={(e) => handle(e.target.files)} />
      </div>
      {report && (
        <div className="mt-4">
          <Notice tone={report.errors ? 'warn' : 'ok'} title="Rapport d’importation">
            <ul className="tabular grid grid-cols-2 gap-1 sm:grid-cols-5">
              <li>
                <strong>{report.imported}</strong> importée(s)
              </li>
              <li>
                <strong>{report.duplicates}</strong> doublon(s)
                {report.updated ? ` dont ${report.updated} complétée(s)` : ''}
              </li>
              <li>
                <strong>{report.ignored}</strong> ignorée(s)
              </li>
              <li>
                <strong>{report.errors}</strong> erreur(s)
              </li>
              <li>
                <strong>{report.filesRead}</strong> fichier(s)
              </li>
            </ul>
            {report.errorDetails.length > 0 && (
              <details className="pt-2">
                <summary className="cursor-pointer font-medium">Motifs des erreurs</summary>
                <ul className="list-disc pl-5">
                  {report.errorDetails.slice(0, 50).map((e, i) => (
                    <li key={i}>
                      {e.name} : {e.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {report.ignoredDetails.length > 0 && (
              <details className="pt-1">
                <summary className="cursor-pointer font-medium">Activités ignorées</summary>
                <ul className="list-disc pl-5">
                  {report.ignoredDetails.slice(0, 50).map((e, i) => (
                    <li key={i}>
                      {e.name} : {e.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Notice>
        </div>
      )}
    </Card>
  );
}

function BackupCard() {
  const settings = useStore((s) => s.settings);
  const [val, setVal] = useState<ValidationResult | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Card title="Sauvegarde et restauration">
      <div className="space-y-4">
        <p className="text-sm text-muted">
          La sauvegarde JSON contient tout : profil, programme et versions précédentes, activités, ressentis, bilans de forme, adaptations et paramètres. Elle ne contient pas vos jetons Strava (il suffira de reconnecter Strava). Utilisez-la pour changer d’appareil ou de navigateur. Dernier export : {settings.lastExportAt ? new Date(settings.lastExportAt).toLocaleString('fr-FR') : 'jamais'}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={downloadBackup}>
            <Icon name="download" /> Exporter une sauvegarde
          </Button>
          <Button onClick={() => input.current?.click()}>
            <Icon name="upload" /> Restaurer une sauvegarde
          </Button>
          <input
            ref={input}
            type="file"
            hidden
            accept=".json,application/json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setVal(parseBackupText(await f.text()));
              setConfirm(true);
              e.target.value = '';
            }}
          />
        </div>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Restaurer une sauvegarde">
        {val && !val.ok && (
          <Notice tone="danger" title="Fichier refusé">
            {val.errors.map((e) => (
              <p key={e}>{e}</p>
            ))}
            <p>Aucune donnée n’a été modifiée.</p>
          </Notice>
        )}
        {val?.ok && val.summary && (
          <div className="space-y-3 text-sm">
            <p>
              Sauvegarde du {val.summary.exportedAt ? new Date(val.summary.exportedAt).toLocaleString('fr-FR') : '?'} : {val.summary.hasProfile ? 'profil, ' : ''}
              {val.summary.hasPlan ? `programme de ${val.summary.weeks} semaines, ` : ''}
              {val.summary.activities} activité(s), {val.summary.feedback} ressenti(s).
            </p>
            {val.warnings.map((w) => (
              <p key={w} className="text-muted">
                {w}
              </p>
            ))}
            <Notice tone="warn" title="Vos données actuelles seront remplacées">
              <p>Un instantané de vos données actuelles est créé automatiquement juste avant : vous pourrez revenir en arrière depuis « Instantanés automatiques ».</p>
            </Notice>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirm(false)}>Annuler</Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await restoreFromBackup(val.backup!);
                    notify('succes', 'Sauvegarde restaurée.');
                    setConfirm(false);
                    window.location.hash = '#/';
                  } catch (e) {
                    notify('erreur', (e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Remplacer mes données
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function LocalDataCard() {
  const counts = { a: useStore((s) => s.activities.length), f: useStore((s) => s.feedback.length), c: useStore((s) => s.checkins.length), ad: useStore((s) => s.adaptations.length) };
  const [snaps, setSnaps] = useState<{ id: string; reason: string; json: string }[]>([]);
  const [usage, setUsage] = useState<string>('');
  const [wipe, setWipe] = useState(false);
  const [word, setWord] = useState('');
  useEffect(() => {
    listSnapshots().then(setSnaps).catch(() => undefined);
    navigator.storage?.estimate?.().then((e) => setUsage(`${((e.usage ?? 0) / 1024 / 1024).toFixed(1)} Mo utilisés`)).catch(() => undefined);
  }, [counts.a, counts.f]);
  return (
    <Card title="Données locales">
      <p className="tabular text-sm">
        {counts.a} activité(s) · {counts.f} ressenti(s) · {counts.c} bilan(s) de forme · {counts.ad} adaptation(s) {usage && `· ${usage}`}
      </p>
      <div className="mt-4">
        <p className="mb-2 text-sm font-medium">Instantanés automatiques</p>
        <p className="mb-2 text-xs text-muted">Créés après chaque modification importante (génération du programme, import, ressenti, restauration). Les 10 derniers sont conservés dans ce navigateur ; ils ne remplacent pas un export JSON.</p>
        {snaps.length === 0 ? (
          <p className="text-sm text-muted">Aucun instantané.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line text-sm">
            {snaps.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 p-2">
                <span>
                  {new Date(s.id).toLocaleString('fr-FR')} · {s.reason}
                </span>
                <Button
                  small
                  onClick={async () => {
                    if (!window.confirm('Restaurer cet instantané ? Vos données actuelles seront remplacées (un nouvel instantané est créé avant).')) return;
                    try {
                      await restoreSnapshot(s.json);
                      notify('succes', 'Instantané restauré.');
                    } catch (e) {
                      notify('erreur', (e as Error).message);
                    }
                  }}
                >
                  Restaurer
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-6 border-t border-line pt-4">
        <Button variant="danger" small onClick={() => setWipe(true)}>
          Supprimer toutes mes données
        </Button>
      </div>
      <Modal open={wipe} onClose={() => setWipe(false)} title="Supprimer toutes les données">
        <p className="mb-3 text-sm">Profil, programme, activités, ressentis, instantanés et jetons Strava seront effacés de ce navigateur. Cette action est irréversible. Exportez une sauvegarde avant si nécessaire.</p>
        <Field label="Tapez SUPPRIMER pour confirmer">
          <TextInput value={word} onChange={(e) => setWord(e.target.value)} />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setWipe(false)}>Annuler</Button>
          <Button
            variant="danger"
            disabled={word !== 'SUPPRIMER'}
            onClick={async () => {
              
              if (getState().strava) await disconnectStrava();
              await wipeEverything();
              setWipe(false);
              window.location.hash = '#/';
            }}
          >
            Tout supprimer
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
