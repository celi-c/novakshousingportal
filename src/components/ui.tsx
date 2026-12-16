import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  type LucideIcon,
} from 'lucide-react';
import {
  HOUSES,
  INVOICE_STATUS_LABEL,
  LOGO_HOUSE_4,
  LOGO_PRINT,
  LOGO_WHITE,
  ORG,
} from '../lib/constants';
import { cn, effectiveInvoiceStatus } from '../lib/format';
import type { Invoice, InvoiceStatus, Pronoun } from '../lib/types';

export function buttonClass(
  tone: 'primary' | 'quiet' | 'danger' = 'primary',
  size: 'sm' | 'md' | 'lg' = 'md',
  extra?: string
): string {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';
  const tones = {
    primary: 'bg-accent text-on-accent shadow-xs hover:bg-accent-hover',
    quiet: 'border border-field/50 bg-card text-ink hover:bg-accent-soft',
    danger: 'bg-danger-soft text-danger-ink hover:bg-danger-solid hover:text-white',
  };
  const sizes = {
    sm: 'min-h-11 px-3 text-sm',
    md: 'min-h-11 px-4 text-sm',
    lg: 'min-h-14 px-6 text-base',
  };
  return cn(base, tones[tone], sizes[size], extra);
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'primary' | 'quiet' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({ tone = 'primary', size = 'md', className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={buttonClass(tone, size, className)} {...rest} />;
}

export const inputClass =
  'w-full min-h-11 rounded-md border border-field bg-card px-3 text-base text-ink outline-none placeholder:text-muted focus:border-accent-deep focus:ring-2 focus:ring-accent/40 disabled:bg-page disabled:opacity-70';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function houseBorder(house?: number | null): string {
  return house === 4 ? 'ring-1 ring-inset ring-h4/40 border-h4/60' : '';
}

export function House4Mark({ house, className }: { house?: number | null; className?: string }) {
  if (house !== 4) return null;
  return (
    <span
      className={cn('text-xs font-semibold text-h4-ink', className)}
      aria-label="House 4"
    >
      · House 4
    </span>
  );
}

export function Card({
  className,
  house,
  children,
}: {
  className?: string;
  house?: number | null;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'rounded-lg border border-line bg-card p-4 shadow-sm sm:p-5',
        houseBorder(house),
        className
      )}
    >
      {children}
    </section>
  );
}

export function Banner({ tone, children }: { tone: 'error' | 'ok' | 'warn'; children: React.ReactNode }) {
  const styles =
    tone === 'error'
      ? 'bg-danger-soft text-danger-ink'
      : tone === 'warn'
        ? 'bg-warn-soft text-warn-ink'
        : 'bg-accent-soft text-accent-ink';
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={cn('rounded-md px-3 py-2.5 text-sm font-medium', styles)}>
      {children}
    </p>
  );
}

export function PageHeader({
  eyebrow,
  title,
  lede,
  action,
}: {
  eyebrow?: string;
  title: string;
  lede?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-3 gap-y-4">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1 text-xs font-bold tracking-wider text-accent-ink uppercase">{eyebrow}</p>
        ) : null}
        <h1 className="font-display text-3xl leading-[1.1] break-words sm:text-4xl [text-wrap:balance]">
          {title}
        </h1>
        <span aria-hidden="true" className="mt-2.5 block h-1.5 w-12 rounded-full bg-accent" />
        {lede ? <p className="mt-3 max-w-xl text-sm text-muted">{lede}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon = FileText,
  title,
  children,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center">
      <span className="mb-3 grid size-12 place-items-center rounded-full bg-accent-soft text-accent-ink">
        <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <p className="font-semibold">{title}</p>
      {children ? <p className="mt-1 max-w-sm text-sm text-muted">{children}</p> : null}
    </div>
  );
}

export function StatTile({
  label,
  value,
  note,
  tone = 'plain',
  icon: Icon,
  href,
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  tone?: 'plain' | 'good' | 'due' | 'owed';
  icon?: LucideIcon;
  href?: string;
}) {
  const inner = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</span>
        {Icon ? <Icon className="size-5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" /> : null}
      </span>
      <span
        className={cn(
          'mt-2 block font-display text-[1.65rem] leading-none tabular-nums sm:text-3xl',
          tone === 'good' && 'text-ok-deep',
          tone === 'due' && 'text-due',
          tone === 'owed' && 'text-danger'
        )}
      >
        {value}
      </span>
      {note ? <span className="mt-2 block text-xs text-muted">{note}</span> : null}
    </>
  );
  const cls = 'block min-h-28 rounded-lg border border-line bg-card p-4 shadow-sm';
  if (href) {
    return (
      <a href={href} className={cn(cls, 'transition-colors hover:border-accent-deep')}>
        {inner}
      </a>
    );
  }
  return <div className={cls}>{inner}</div>;
}

export function BrandLogo({ pink, className }: { pink?: boolean; className?: string }) {
  return (
    <img
      src={pink ? LOGO_HOUSE_4 : LOGO_WHITE}
      alt={pink ? "Novak's House, House 4. Be the Change You Seek." : "Novak's House. Be the Change You Seek."}
      className={cn('w-auto object-contain', className)}
      referrerPolicy="no-referrer"
    />
  );
}

export function PrintLogo({ className }: { className?: string }) {
  return (
    <img
      src={LOGO_PRINT}
      alt="Novak's House. Be the Change You Seek."
      className={cn('h-20 w-auto object-contain', className)}
      referrerPolicy="no-referrer"
    />
  );
}

const STATUS_STYLE: Record<InvoiceStatus, { cls: string; icon?: LucideIcon }> = {
  paid: { cls: 'bg-ok-soft text-ok-ink', icon: CheckCircle2 },
  open: { cls: 'bg-due-soft text-due-ink', icon: Clock },
  signed: { cls: 'bg-due-soft text-due-ink', icon: Clock },
  partial: { cls: 'bg-due-soft text-due-ink', icon: Clock },
  overdue: { cls: 'bg-danger-soft text-danger-ink', icon: AlertCircle },
  void: { cls: 'bg-line text-muted' },
  carried: { cls: 'border border-line bg-page text-ink' },
};

export function InvoiceStatusBadge({
  invoice,
}: {
  invoice: Pick<Invoice, 'status' | 'dueDate' | 'amountCents' | 'paidCents' | 'recordsOnly'>;
}) {
  const eff = effectiveInvoiceStatus(invoice);
  const cfg = STATUS_STYLE[eff];
  const Icon = cfg.icon;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
        cfg.cls
      )}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={2.25} aria-hidden="true" /> : null}
      {INVOICE_STATUS_LABEL[eff]}
    </span>
  );
}

export function SquarePayBlock({ amount }: { amount: string }) {
  return (
    <div className="flex items-stretch gap-3">
      <a
        href={ORG.squarePayUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex aspect-square w-32 shrink-0 flex-col items-center justify-center rounded-md bg-accent px-2 text-center text-on-accent transition-colors hover:bg-accent-hover sm:w-36"
      >
        <span className="text-xs font-bold tracking-wide uppercase">Square</span>
        <span className="mt-1 font-display text-2xl leading-none">Pay</span>
        <span className="mt-1 text-sm font-semibold tabular-nums">{amount}</span>
      </a>
      <div className="min-w-0 flex-1 rounded-md border border-line bg-page px-3 py-3 text-sm">
        <p className="font-semibold">Or send a check</p>
        <p className="mt-1">Make checks out to {ORG.legal}.</p>
        <p>
          Mail to {ORG.mailStreet}, {ORG.mailCity}.
        </p>
        <a
          href={ORG.squarePayUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex min-h-11 items-center text-xs break-all text-accent-ink underline underline-offset-2"
        >
          {ORG.squarePayUrl}
        </a>
      </div>
    </div>
  );
}

export function MeetingProgress({ logged, required }: { logged: number; required: number }) {
  const pct = required === 0 ? 0 : Math.min(100, Math.round((logged / required) * 100));
  const met = logged >= required;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-muted">
        <span className="tabular-nums">
          {logged} of {required}
        </span>
        <span>{met ? 'Met' : 'Still logging'}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-line">
        <div
          className={cn('h-full rounded-full transition-all', met ? 'bg-accent' : 'bg-warn')}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function SegmentTab({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'min-h-11 rounded-md px-2 text-sm font-semibold transition-colors cursor-pointer',
        on ? 'bg-accent text-on-accent shadow-xs' : 'text-muted hover:text-ink'
      )}
    >
      {children}
    </button>
  );
}

export function ConfirmBox({
  question,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
  children,
}: {
  question: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-md border border-danger/30 bg-danger-soft px-3 py-3 text-sm">
      <p className="font-semibold text-danger-ink">{question}</p>
      {children ? <div className="mt-2">{children}</div> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button tone="danger" size="sm" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button tone="quiet" size="sm" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function HouseSelect({
  value,
  onChange,
  locked,
}: {
  value: number;
  onChange: (n: number) => void;
  locked?: boolean;
}) {
  return (
    <select
      className={inputClass}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      disabled={locked}
      required
    >
      {HOUSES.map((h) => (
        <option key={h.id} value={h.id}>
          House {h.id} · {h.street} · {h.city.slice(-5)}
        </option>
      ))}
    </select>
  );
}

export function PronounPicker({ value, onChange }: { value: Pronoun; onChange: (p: Pronoun) => void }) {
  const opts: { id: Pronoun; label: string }[] = [
    { id: 'she', label: 'She' },
    { id: 'he', label: 'He' },
    { id: 'they', label: 'They' },
  ];
  return (
    <div>
      <p className="mb-2 text-sm font-semibold">Pronouns</p>
      <div className="grid grid-cols-3 gap-2">
        {opts.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            aria-pressed={value === o.id}
            className={cn(
              'min-h-11 rounded-md text-sm font-semibold transition-colors cursor-pointer',
              value === o.id ? 'bg-accent text-on-accent' : 'border border-line bg-card text-ink hover:bg-page'
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CheckboxRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent-deep))]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function ShareInviteCard({
  code,
  next,
  label = 'Share link with resident',
}: {
  code: string;
  next?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}${window.location.pathname}#/join/${encodeURIComponent(code)}${
    next ? `?to=${encodeURIComponent(next)}` : ''
  }`;

  function copy() {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  }

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-page px-4 py-3 text-sm">
      <div className="min-w-0">
        <p className="font-semibold">{label}</p>
        <p className="text-xs text-muted">
          Resident code: <span className="font-mono font-semibold text-ink">{code}</span>
        </p>
      </div>
      <Button tone="quiet" size="sm" onClick={copy}>
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        {copied ? 'Link copied' : 'Copy invite link'}
      </Button>
    </div>
  );
}

export function MiniStat({
  label,
  value,
  sub,
  alert,
}: {
  label: string;
  value: string;
  sub?: string;
  alert?: boolean;
}) {
  return (
    <Card className={cn('p-3 sm:p-4', alert && 'border-danger/40')}>
      <p className="text-xs text-muted">{label}</p>
      <p className={cn('font-display text-2xl leading-tight break-words tabular-nums', alert && 'text-danger-ink')}>
        {value}
      </p>
      {sub ? <p className="text-xs text-muted">{sub}</p> : null}
    </Card>
  );
}
