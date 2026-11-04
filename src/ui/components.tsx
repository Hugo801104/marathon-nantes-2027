import type { ReactNode } from 'react';
import { useEffect, useId } from 'react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

export function Card({ children, className, title, action }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cx('rounded-2xl border border-line bg-surface p-4 sm:p-5', className)}>
      {(title || action) && (
        <header className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ children, onClick, variant = 'secondary', type = 'button', disabled, className, small }: { children: ReactNode; onClick?: () => void; variant?: BtnVariant; type?: 'button' | 'submit'; disabled?: boolean; className?: string; small?: boolean }) {
  const styles: Record<BtnVariant, string> = {
    primary: 'bg-accent text-white dark:text-slate-950 hover:opacity-90',
    secondary: 'bg-surface-2 text-ink hover:bg-line',
    ghost: 'text-accent hover:bg-surface-2',
    danger: 'bg-danger text-white hover:opacity-90',
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-medium transition disabled:cursor-not-allowed disabled:opacity-50', small ? 'px-3 py-1.5 text-sm' : 'px-4 py-2.5 text-[15px]', styles[variant], className)}>
      {children}
    </button>
  );
}

export function LinkButton({ href, children, variant = 'secondary', small }: { href: string; children: ReactNode; variant?: BtnVariant; small?: boolean }) {
  const styles: Record<BtnVariant, string> = {
    primary: 'bg-accent text-white dark:text-slate-950',
    secondary: 'bg-surface-2 text-ink',
    ghost: 'text-accent',
    danger: 'bg-danger text-white',
  };
  return (
    <a href={href} className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-medium transition hover:opacity-90', small ? 'px-3 py-1.5 text-sm' : 'px-4 py-2.5 text-[15px]', styles[variant])}>
      {children}
    </a>
  );
}

export type Tone = 'neutral' | 'accent' | 'warn' | 'danger' | 'ok';
const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted',
  accent: 'bg-accent-soft text-accent',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  ok: 'bg-ok-soft text-ok',
};
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', TONES[tone])}>{children}</span>;
}

export function Notice({ tone = 'neutral', title, children }: { tone?: Tone; title?: ReactNode; children: ReactNode }) {
  const border: Record<Tone, string> = { neutral: 'border-line', accent: 'border-accent/40', warn: 'border-warn/40', danger: 'border-danger/50', ok: 'border-ok/40' };
  return (
    <div className={cx('rounded-xl border p-3 text-sm', border[tone], TONES[tone].split(' ')[0])}>
      {title && <p className={cx('mb-1 font-semibold', TONES[tone].split(' ')[1])}>{title}</p>}
      <div className="text-ink/90 space-y-1">{children}</div>
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted">{label}</p>
      <p className={cx('tabular truncate text-xl font-semibold tracking-tight', tone === 'warn' && 'text-warn', tone === 'danger' && 'text-danger', tone === 'ok' && 'text-ok', tone === 'accent' && 'text-accent')}>{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  );
}

export function ProgressBar({ value, max, tone = 'accent' }: { value: number; max: number; tone?: 'accent' | 'warn' | 'ok' }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx('h-full rounded-full', tone === 'accent' ? 'bg-accent' : tone === 'warn' ? 'bg-warn' : 'bg-ok')} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Champ libellé. `group` : pour un groupe de boutons (rendu en fieldset, pas en label). */
export function Field({ label, hint, children, error, group }: { label: ReactNode; hint?: ReactNode; children: ReactNode; error?: string; group?: boolean }) {
  const inner = (
    <>
      {group ? <legend className="mb-1 block text-sm font-medium">{label}</legend> : <span className="mb-1 block text-sm font-medium">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
    </>
  );
  return group ? <fieldset className="block min-w-0">{inner}</fieldset> : <label className="block">{inner}</label>;
}

const inputCls = 'w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20';
export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, props.className)} />;
}
export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(inputCls, 'min-h-20', props.className)} />;
}
export function Select({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'>) {
  return (
    <select {...rest} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function NumberInput({ value, onChange, min, max, step = 1, suffix, placeholder, id }: { value: number | undefined; onChange: (v: number | undefined) => void; min?: number; max?: number; step?: number; suffix?: string; placeholder?: string; id?: string }) {
  return (
    <div className="flex items-center gap-2">
      <input id={id} type="number" inputMode="decimal" className={inputCls} value={value ?? ''} min={min} max={max} step={step} placeholder={placeholder} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
      {suffix && <span className="shrink-0 text-sm text-muted">{suffix}</span>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <button id={id} role="switch" aria-checked={checked} type="button" onClick={() => onChange(!checked)} className={cx('relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-accent' : 'bg-line')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
      <label htmlFor={id} className="cursor-pointer">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </label>
    </div>
  );
}

export function Choice<T extends string | number>({ value, onChange, options, columns = 2 }: { value: T | undefined; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[]; columns?: 1 | 2 | 3 | 4 }) {
  const cols = { 1: 'grid-cols-1', 2: 'grid-cols-1 sm:grid-cols-2', 3: 'grid-cols-1 sm:grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-4' }[columns];
  return (
    <div className={cx('grid gap-2', cols)} role="radiogroup">
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} className={cx('rounded-xl border px-3 py-2.5 text-left transition', value === o.value ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-muted')}>
          <span className="block text-sm font-medium">{o.label}</span>
          {o.hint && <span className="block text-xs text-muted">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/** Échelle 1-N sous forme de boutons (ressentis). */
export function Scale({ value, onChange, min = 1, max = 10, labels }: { value: number; onChange: (v: number) => void; min?: number; max?: number; labels?: Record<number, string> }) {
  const items = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div>
      <div className="flex gap-1">
        {items.map((n) => (
          <button key={n} type="button" aria-pressed={value === n} onClick={() => onChange(n)} className={cx('tabular h-10 min-w-0 flex-1 rounded-lg border text-sm font-medium transition', value === n ? 'border-accent bg-accent text-white dark:text-slate-950' : 'border-line bg-surface hover:border-muted')}>
            {n}
          </button>
        ))}
      </div>
      {labels?.[value] && <p className="mt-1 text-xs text-muted">{labels[value]}</p>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className={cx('max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-surface p-4 shadow-xl sm:rounded-2xl sm:p-6 safe-bottom', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1 text-muted hover:bg-surface-2">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line p-6 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const PATHS: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  calendar: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0-3a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0',
  data: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 0v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zm0 0v16M8 7h7',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5L20 7',
  chevronLeft: 'M15 18l-6-6 6-6',
  chevronRight: 'M9 18l6-6-6-6',
  alert: 'M12 9v4m0 4h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  review: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  upload: 'M12 16V4m0 0l-4 4m4-4l4 4M4 20h16',
  download: 'M12 4v12m0 0l-4-4m4 4l4-4M4 20h16',
  sync: 'M4 4v6h6M20 20v-6h-6M5.6 15a7 7 0 0 0 12.3 1.8M18.4 9A7 7 0 0 0 6.1 7.2',
  move: 'M8 7l-4 5 4 5M16 7l4 5-4 5',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
};
export function Icon({ name, className }: { name: keyof typeof PATHS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={cx('h-5 w-5 shrink-0', className)} aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.list} />
    </svg>
  );
}

export function Disclaimer() {
  return (
    <p className="text-xs text-muted">
      Cette application est un outil d’aide à l’entraînement. Elle n’est pas un dispositif médical et ne remplace ni un médecin ni un entraîneur qualifié. En cas de douleur, de malaise ou de doute sur votre santé, arrêtez-vous et consultez.
    </p>
  );
}
