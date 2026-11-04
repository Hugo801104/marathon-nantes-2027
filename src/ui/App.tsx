import { useEffect } from 'react';
import { clearNotice, useStore } from '../state/store';
import { cx, Icon } from './components';
import { useRoute } from './router';
import { ActivityPage } from './pages/ActivityPage';
import { Dashboard } from './pages/Dashboard';
import { DataPage } from './pages/DataPage';
import { Goal } from './pages/Goal';
import { Guide } from './pages/Guide';
import { History } from './pages/History';
import { Onboarding } from './pages/Onboarding';
import { Planning } from './pages/Planning';
import { ProfilePage } from './pages/ProfilePage';
import { Reviews } from './pages/Reviews';
import { SessionPage } from './pages/SessionPage';
import { Stats } from './pages/Stats';

const NAV = [
  { path: '/', label: 'Accueil', icon: 'home' },
  { path: '/planning', label: 'Planning', icon: 'calendar' },
  { path: '/historique', label: 'Historique', icon: 'list' },
  { path: '/stats', label: 'Statistiques', icon: 'chart' },
  { path: '/objectif', label: 'Objectif', icon: 'target' },
  { path: '/bilans', label: 'Bilans', icon: 'review' },
  { path: '/profil', label: 'Profil', icon: 'user' },
  { path: '/donnees', label: 'Données', icon: 'data' },
  { path: '/guide', label: 'Guide', icon: 'book' },
];
const MOBILE = ['/', '/planning', '/historique', '/stats'];

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'sombre' || (theme === 'auto' && mq.matches));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

export function App() {
  const loaded = useStore((s) => s.loaded);
  const hasPlan = useStore((s) => !!s.plan && !!s.profile?.validatedAt);
  const route = useRoute();
  useTheme();
  if (!loaded)
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted" role="status">
        Chargement…
      </div>
    );
  // Avant validation du profil : questionnaire, mais la page Données reste accessible (import préalable).
  if (!hasPlan) {
    return (
      <>
        <NoticeBar />
        {route.path === '/donnees' ? (
          <div className="mx-auto max-w-3xl px-4 py-6">
            <a className="mb-3 inline-block text-sm text-accent" href="#/">
              ← Revenir au questionnaire
            </a>
            <DataPage />
          </div>
        ) : (
          <Onboarding />
        )}
      </>
    );
  }
  const p = route.parts;
  let page;
  if (p[0] === 'planning') page = <Planning />;
  else if (p[0] === 'seance' && p[1]) page = <SessionPage id={decodeURIComponent(p[1])} key={p[1]} />;
  else if (p[0] === 'historique') page = <History />;
  else if (p[0] === 'activite' && p[1]) page = <ActivityPage id={decodeURIComponent(p[1])} />;
  else if (p[0] === 'stats') page = <Stats />;
  else if (p[0] === 'objectif') page = <Goal />;
  else if (p[0] === 'bilans') page = <Reviews />;
  else if (p[0] === 'profil') page = <ProfilePage />;
  else if (p[0] === 'donnees') page = <DataPage />;
  else if (p[0] === 'guide') page = <Guide />;
  else if (p[0] === 'plus') page = <MoreMenu />;
  else page = <Dashboard />;
  const active = (path: string) => (path === '/' ? route.path === '/' : route.path.startsWith(path));

  return (
    <div className="min-h-dvh md:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-5 md:flex">
        <a href="#/" className="mb-6 flex items-center gap-2 px-2">
          <img src="./icon.svg" alt="" className="h-8 w-8" />
          <span className="leading-tight">
            <span className="block text-sm font-bold">Coach Marathon</span>
            <span className="block text-xs text-muted">Nantes 2027</span>
          </span>
        </a>
        <nav className="space-y-1">
          {NAV.map((n) => (
            <a key={n.path} href={`#${n.path}`} className={cx('flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium', active(n.path) ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink')}>
              <Icon name={n.icon} />
              {n.label}
            </a>
          ))}
        </nav>
        <OfflineBadge />
      </aside>
      <main className="min-w-0 flex-1 px-4 pb-28 pt-5 sm:px-6 md:pb-10 lg:px-8">
        <NoticeBar />
        <div className="mx-auto max-w-6xl">{page}</div>
      </main>
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface/95 backdrop-blur md:hidden" aria-label="Navigation principale">
        {NAV.filter((n) => MOBILE.includes(n.path)).map((n) => (
          <a key={n.path} href={`#${n.path}`} className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', active(n.path) ? 'text-accent' : 'text-muted')}>
            <Icon name={n.icon} />
            {n.label === 'Statistiques' ? 'Stats' : n.label}
          </a>
        ))}
        <a href="#/plus" className={cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', !MOBILE.some((m) => active(m)) ? 'text-accent' : 'text-muted')}>
          <Icon name="menu" />
          Plus
        </a>
      </nav>
    </div>
  );
}

function MoreMenu() {
  return (
    <div className="space-y-2">
      <h1 className="mb-4 text-2xl font-bold tracking-tight">Plus</h1>
      {NAV.filter((n) => !MOBILE.includes(n.path)).map((n) => (
        <a key={n.path} href={`#${n.path}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 font-medium">
          <Icon name={n.icon} className="text-accent" />
          {n.label}
        </a>
      ))}
      <OfflineBadge />
    </div>
  );
}

function OfflineBadge() {
  return <p className="mt-auto px-3 pt-6 text-xs text-muted">Données stockées sur cet appareil · fonctionne hors ligne</p>;
}

function NoticeBar() {
  const n = useStore((s) => s.notice);
  useEffect(() => {
    if (!n || n.kind === 'erreur') return;
    const t = setTimeout(clearNotice, 6000);
    return () => clearTimeout(t);
  }, [n]);
  if (!n) return null;
  return (
    <div role="status" className={cx('mx-auto mb-4 flex max-w-6xl items-start justify-between gap-3 rounded-xl border p-3 text-sm', n.kind === 'erreur' ? 'border-danger/50 bg-danger-soft' : n.kind === 'succes' ? 'border-ok/40 bg-ok-soft' : 'border-line bg-surface-2')}>
      <span>{n.text}</span>
      <button type="button" onClick={clearNotice} aria-label="Fermer" className="text-muted">
        <Icon name="close" className="h-4 w-4" />
      </button>
    </div>
  );
}
