import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDateLong } from '../../engine/calendar';
import { useDerived } from '../../state/derived';
import { loadActivityStreams } from '../../state/strava-actions';
import { deleteActivity, notify, updateActivity, useStore } from '../../state/store';
import { Badge, Button, Card, Empty, Notice, Stat, Toggle } from '../components';
import { duration, hms, km, pace } from '../format';

export function ActivityPage({ id }: { id: string }) {
  const a = useStore((s) => s.activities.find((x) => x.id === id));
  const plan = useStore((s) => s.plan);
  const strava = useStore((s) => s.strava);
  const { matches } = useDerived();
  const [busy, setBusy] = useState(false);
  if (!a) return <Empty title="Activité introuvable" />;
  const sid = [...matches.entries()].find(([, x]) => x.id === a.id)?.[0];
  const session = plan?.sessions.find((s) => s.id === sid);
  const chart = a.streams && a.streams.t.length > 10 ? buildChart(a.streams) : null;

  return (
    <div className="space-y-4">
      <div>
        <a href="#/historique" className="text-sm text-accent">
          ← Historique
        </a>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">{a.name}</h1>
        <p className="text-sm text-muted">
          {formatDateLong(a.localDate)} · source : {SOURCE[a.source]}
          {a.sportInferred && ' · type déduit de la vitesse'}
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          {a.sport === 'trail' && <Badge>Trail</Badge>}
          {a.sport === 'virtual_run' && <Badge>Tapis / virtuel</Badge>}
          {a.isRace && <Badge tone="accent">Compétition</Badge>}
        </div>
      </div>
      <Card>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Distance" value={km(a.distanceM / 1000, 2)} />
          <Stat label="Temps en mouvement" value={hms(a.movingTimeSec)} sub={`écoulé ${hms(a.elapsedTimeSec)}`} />
          <Stat label="Allure moyenne" value={`${pace(a.movingTimeSec / (a.distanceM / 1000))}/km`} />
          <Stat label="FC moyenne / max" value={a.avgHr ? `${a.avgHr} / ${a.maxHr ?? '—'}` : '—'} sub="bpm" />
          <Stat label="Dénivelé positif" value={a.elevationGainM !== undefined ? `${a.elevationGainM} m` : '—'} />
          <Stat label="Cadence" value={a.avgCadenceSpm ? `${a.avgCadenceSpm}` : '—'} sub="pas/min" />
        </div>
        {session ? (
          <p className="mt-4 text-sm">
            Séance du programme : <a className="font-medium text-accent underline" href={`#/seance/${encodeURIComponent(session.id)}`}>{session.title}</a>
          </p>
        ) : (
          <p className="mt-4 text-sm text-muted">Sortie hors programme.</p>
        )}
      </Card>

      {chart ? (
        <>
          <Card title="Allure (min/km)">
            <div className="h-56">
              <ResponsiveContainer>
                <LineChart data={chart} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                  <XAxis dataKey="km" tick={{ fontSize: 11, fill: 'var(--color-muted)' }} unit=" km" />
                  <YAxis reversed domain={['dataMin - 10', 'dataMax + 10']} tickFormatter={(v) => pace(v)} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} width={48} />
                  <Tooltip formatter={(v) => [`${pace(Number(v))}/km`, 'Allure']} labelFormatter={(l) => `${l} km`} contentStyle={TOOLTIP} />
                  <Line type="monotone" dataKey="pace" name="Allure" stroke="var(--color-series-1)" dot={false} strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
          {a.streams?.hr && (
            <Card title="Fréquence cardiaque (bpm)">
              <div className="h-48">
                <ResponsiveContainer>
                  <LineChart data={chart} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                    <XAxis dataKey="km" tick={{ fontSize: 11, fill: 'var(--color-muted)' }} unit=" km" />
                    <YAxis domain={['dataMin - 5', 'dataMax + 5']} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} width={40} />
                    <Tooltip formatter={(v) => [`${v} bpm`, 'FC']} labelFormatter={(l) => `${l} km`} contentStyle={TOOLTIP} />
                    <Line type="monotone" dataKey="hr" name="FC" stroke="var(--color-series-2)" dot={false} strokeWidth={2} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
        </>
      ) : (
        a.stravaId && strava && (
          <Card title="Données détaillées">
            <p className="mb-3 text-sm text-muted">Les courbes d’allure et de fréquence cardiaque peuvent être récupérées depuis Strava (une requête).</p>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await loadActivityStreams(a.id);
                } catch (e) {
                  notify('erreur', (e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Chargement…' : 'Charger depuis Strava'}
            </Button>
          </Card>
        )
      )}

      {a.splitsKm && a.splitsKm.length > 0 && (
        <Card title="Temps au kilomètre">
          <div className="overflow-x-auto">
            <table className="tabular w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="pb-1">Km</th>
                  <th className="pb-1">Allure</th>
                  <th className="pb-1">FC</th>
                  <th className="pb-1">Dénivelé</th>
                </tr>
              </thead>
              <tbody>
                {a.splitsKm.map((s) => (
                  <tr key={s.index} className="border-t border-line">
                    <td className="py-1">{s.index}</td>
                    <td className="py-1">{pace(s.timeSec / (s.distanceM / 1000))}</td>
                    <td className="py-1">{s.avgHr ?? '—'}</td>
                    <td className="py-1">{s.elevDiffM !== undefined ? `${s.elevDiffM > 0 ? '+' : ''}${s.elevDiffM} m` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {a.laps && a.laps.length > 1 && (
        <Card title="Tours (laps)">
          <div className="overflow-x-auto">
            <table className="tabular w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="pb-1">Tour</th>
                  <th className="pb-1">Distance</th>
                  <th className="pb-1">Temps</th>
                  <th className="pb-1">Allure</th>
                  <th className="pb-1">FC</th>
                </tr>
              </thead>
              <tbody>
                {a.laps.map((l, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="py-1">{i + 1}</td>
                    <td className="py-1">{km(l.distanceM / 1000, 2)}</td>
                    <td className="py-1">{hms(l.timeSec)}</td>
                    <td className="py-1">{pace(l.timeSec / (l.distanceM / 1000))}</td>
                    <td className="py-1">{l.avgHr ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title="Réglages de l’activité">
        <div className="space-y-4">
          <Toggle checked={!!a.isRace} onChange={(v) => updateActivity({ ...a, isRace: v })} label="C’était une compétition (effort maximal)" hint="Les compétitions servent de référence pour calculer vos allures et estimer votre temps marathon." />
          {a.isRace && <Notice tone="accent">Cette performance ({km(a.distanceM / 1000, 2)} en {hms(a.movingTimeSec)}) est prise en compte dans les estimations. Le coach vous proposera de réviser vos allures si elle change votre niveau.</Notice>}
          <Button
            variant="danger"
            small
            onClick={async () => {
              if (!window.confirm('Supprimer définitivement cette activité de l’application ? (Elle n’est pas supprimée de Strava.)')) return;
              await deleteActivity(a.id);
              window.location.hash = '#/historique';
            }}
          >
            Supprimer cette activité
          </Button>
          <p className="text-xs text-muted">Durée enregistrée : {duration(a.movingTimeSec / 60)}.</p>
        </div>
      </Card>
    </div>
  );
}

export const TOOLTIP = { background: 'var(--color-surface)', border: '1px solid var(--color-line)', borderRadius: 12, color: 'var(--color-ink)' };

const SOURCE: Record<string, string> = { strava_api: 'Strava (synchronisation)', strava_export: 'export Strava', gpx: 'fichier GPX', tcx: 'fichier TCX', fit: 'fichier FIT', csv: 'fichier CSV', json: 'fichier JSON', manuel: 'saisie manuelle' };

function buildChart(s: NonNullable<import('../../domain/types').Activity['streams']>) {
  const out: { km: number; pace: number; hr?: number }[] = [];
  const win = 6;
  for (let i = win; i < s.t.length; i += 2) {
    const dd = s.d[i] - s.d[i - win];
    const dt = s.t[i] - s.t[i - win];
    if (dd <= 5 || dt <= 0) continue;
    const p = dt / (dd / 1000);
    if (p < 120 || p > 1200) continue;
    out.push({ km: Math.round(s.d[i] / 100) / 10, pace: Math.round(p), hr: s.hr?.[i] || undefined });
  }
  return out;
}
