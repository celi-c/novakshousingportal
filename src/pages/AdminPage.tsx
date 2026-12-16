import React, { useMemo, useState } from 'react';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  inputClass,
} from '../components/ui';
import { HOUSES } from '../lib/constants';
import { cn, formatTimestamp, isCoordinator } from '../lib/format';
import { useStore } from '../lib/store';
import type { AccountRole } from '../lib/types';

export function AccountsPage() {
  const { state, access, updateAccount, generateResetLink, resetDemoData } = useStore();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('any');
  const [houseFilter, setHouseFilter] = useState('any');
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  const uncoveredHouses = useMemo(() => {
    const active = state.accounts.filter((a) => a.status === 'active');
    const covered = new Set<number>();
    for (const a of active) {
      if (a.role === 'House manager' && a.houseNumber) covered.add(a.houseNumber);
      if (a.role === 'Housing coordinator' && a.ownHouse) covered.add(a.ownHouse);
    }
    const resMap = new Map(state.residents.filter((r) => r.status === 'active').map((r) => [r.id, r.houseNumber]));
    const missing = new Set<number>();
    for (const a of active) {
      if (a.role === 'Resident' && a.residentId) {
        const h = resMap.get(a.residentId);
        if (h && !covered.has(h)) missing.add(h);
      }
    }
    return Array.from(missing).sort((a, b) => a - b);
  }, [state.accounts, state.residents]);

  if (!access || !isCoordinator(access)) {
    return <Banner tone="error">Only the housing coordinator can open Accounts.</Banner>;
  }

  const q = search.trim().toLowerCase();
  const filtered = state.accounts.filter((a) => {
    if (q && !a.name.toLowerCase().includes(q) && !a.email.toLowerCase().includes(q)) return false;
    if (roleFilter !== 'any' && a.role !== roleFilter) return false;
    if (houseFilter !== 'any') {
      const h = Number(houseFilter);
      if (a.houseNumber !== h && a.ownHouse !== h) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Housing coordinator"
        title="Accounts"
        lede="Sign-ins for staff and residents. House managers cannot open this page."
      />

      {resetMsg ? <Banner tone="ok">{resetMsg}</Banner> : null}

      {uncoveredHouses.length > 0 ? (
        <div role="status" className="rounded-md bg-warn-soft px-4 py-3 text-sm text-warn-ink">
          <p className="font-semibold">
            Visitor requests from {uncoveredHouses.map((h) => `House ${h}`).join(', ')} reach nobody right now.
          </p>
          <p className="mt-1">
            Residents there have accounts, but no house manager is set for{' '}
            {uncoveredHouses.length === 1 ? 'that house' : 'those houses'}. Add a house manager, or
            open a housing coordinator’s account below and set “Also manages house”.
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Search">
          <input className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" />
        </Field>
        <Field label="Role">
          <select className={inputClass} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="any">Any role</option>
            <option value="Housing coordinator">Housing coordinator</option>
            <option value="House manager">House manager</option>
            <option value="Resident">Resident</option>
          </select>
        </Field>
        <Field label="House">
          <select className={inputClass} value={houseFilter} onChange={(e) => setHouseFilter(e.target.value)}>
            <option value="any">Any house</option>
            {HOUSES.map((h) => (
              <option key={h.id} value={h.id}>
                House {h.id}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="space-y-3">
        {filtered.map((a) => (
          <Card key={a.id} house={a.houseNumber} className={cn('space-y-3 text-sm', a.status === 'disabled' && 'opacity-65')}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{a.name}</p>
                <p className="text-muted">{a.email}</p>
                <p className="text-xs text-muted">
                  {a.role}
                  {a.houseNumber ? ` · House ${a.houseNumber}` : a.role === 'Housing coordinator' ? ' · All houses' : ''}
                  {a.ownHouse ? ` · also manages House ${a.ownHouse}` : ''}
                  {a.lastSignInAt ? ` · last sign-in ${formatTimestamp(a.lastSignInAt)}` : ''}
                </p>
              </div>
              <span
                className={cn(
                  'rounded-md px-2 py-0.5 text-xs font-semibold',
                  a.status === 'active' ? 'bg-ok-soft text-ok-ink' : 'bg-line text-muted'
                )}
              >
                {a.status === 'active' ? 'Active' : 'Disabled'}
              </span>
            </div>

            {a.resetRequestedAt ? (
              <p className="rounded bg-warn-soft px-2.5 py-1.5 text-xs font-medium text-warn-ink">
                Password reset requested {formatTimestamp(a.resetRequestedAt)}.
              </p>
            ) : null}

            <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
              <Field label="Role">
                <select
                  className={inputClass}
                  value={a.role}
                  disabled={a.id === access.accountId}
                  onChange={(e) =>
                    updateAccount(a.id, {
                      role: e.target.value as AccountRole,
                      houseNumber: e.target.value === 'House manager' ? a.houseNumber ?? 4 : e.target.value === 'Housing coordinator' ? null : a.houseNumber,
                    })
                  }
                >
                  <option value="Housing coordinator">Housing coordinator</option>
                  <option value="House manager">House manager</option>
                  <option value="Resident">Resident</option>
                </select>
              </Field>
              {a.role === 'Housing coordinator' ? (
                <Field label="Also manages house">
                  <select
                    className={inputClass}
                    value={a.ownHouse ?? ''}
                    onChange={(e) =>
                      updateAccount(a.id, { ownHouse: e.target.value ? Number(e.target.value) : null })
                    }
                  >
                    <option value="">None</option>
                    {HOUSES.map((h) => (
                      <option key={h.id} value={h.id}>
                        House {h.id}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : a.role === 'House manager' ? (
                <Field label="House">
                  <select
                    className={inputClass}
                    value={a.houseNumber ?? 4}
                    onChange={(e) => updateAccount(a.id, { houseNumber: Number(e.target.value) })}
                  >
                    {HOUSES.map((h) => (
                      <option key={h.id} value={h.id}>
                        House {h.id}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                tone="quiet"
                size="sm"
                onClick={() => {
                  const link = generateResetLink(a.id);
                  navigator.clipboard?.writeText(link).catch(() => {});
                  setResetMsg(`Reset link copied for ${a.name}: ${link}`);
                }}
              >
                Copy reset link
              </Button>
              {a.id !== access.accountId ? (
                <Button
                  tone={a.status === 'active' ? 'danger' : 'quiet'}
                  size="sm"
                  onClick={() =>
                    updateAccount(a.id, { status: a.status === 'active' ? 'disabled' : 'active' })
                  }
                >
                  {a.status === 'active' ? 'Disable account' : 'Re-enable account'}
                </Button>
              ) : null}
            </div>
          </Card>
        ))}
      </div>

      <Card className="border-line bg-page space-y-2 text-sm">
        <p className="font-semibold">Demo data</p>
        <p className="text-muted">
          This copy stores everything locally in your browser. Reset to restore the starter sample houses and sign back out.
        </p>
        <Button tone="quiet" size="sm" onClick={resetDemoData}>
          Reset demo data
        </Button>
      </Card>
    </div>
  );
}

export function AuditLogPage() {
  const { state, access } = useStore();
  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can open the audit log.</Banner>;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="House record"
        title="Audit log"
        lede="Who moved someone out, voided a bill, or removed a meeting. This list is not deleted."
      />

      {state.auditLog.length === 0 ? (
        <Card>
          <EmptyState title="Nothing has been removed yet.">Nice and quiet.</EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {state.auditLog.map((entry) => (
            <Card key={entry.id}>
              <p className="text-xs font-semibold tracking-wide text-warn-ink uppercase">
                {entry.action}
              </p>
              <p className="mt-1 font-semibold">{entry.subject}</p>
              {entry.detail ? <p className="mt-1 text-sm text-muted">{entry.detail}</p> : null}
              <p className="mt-2 text-sm">
                {entry.actorName}
                {entry.createdAt ? ` · ${formatTimestamp(entry.createdAt)}` : ''}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
