import React, { useEffect } from 'react';
import { AppShell } from './components/AppShell';
import { LoginView, ResetPasswordView } from './components/AuthView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { safeNextPath } from './lib/format';
import { matchRoute, navigate, useHashLocation } from './lib/router';
import { StoreProvider, useStore } from './lib/store';
import { AccountsPage, AuditLogPage } from './pages/AdminPage';
import { BedsPage } from './pages/BedsPage';
import { ContractDetailPage, ContractsListPage, NewContractPage } from './pages/ContractsPage';
import { HomePage } from './pages/HomePage';
import {
  BackRentDetailPage,
  BackRentListPage,
  InvoiceDetailPage,
  InvoicesListPage,
  MasterInvoicePage,
  NewInvoicePage,
} from './pages/InvoicesPage';
import { LedgerPage, LedgerReviewPage } from './pages/LedgerPage';
import { LetterDetailPage, LettersListPage } from './pages/LettersPage';
import { MeetingDetailPage, MeetingsListPage, NewMeetingListPage } from './pages/MeetingsPage';
import { MinutesDetailPage, MinutesListPage } from './pages/MinutesPage';
import {
  FormerResidentDetailPage,
  FormerResidentsListPage,
  ResidentDetailPage,
  ResidentsListPage,
} from './pages/ResidentsPage';
import { ScholarshipDetailPage, ScholarshipsPage } from './pages/ScholarshipsPage';
import { SheetsSyncPage } from './pages/SheetsSyncPage';
import { VisitorsPage } from './pages/VisitorsPage';

function JoinRedirect({ code, to }: { code: string; to: string }) {
  const { setPendingInvite } = useStore();
  useEffect(() => {
    setPendingInvite(code, safeNextPath(to));
    navigate(safeNextPath(to) || '/', { replace: true });
  }, [code, to, setPendingInvite]);
  return <p className="px-4 py-10 text-sm text-muted">Opening your invite…</p>;
}

function NotFoundPage() {
  return (
    <div>
      <h1 className="font-display text-3xl leading-tight">Page not found</h1>
      <p className="mt-2 text-sm text-muted">That page is not part of the house manager.</p>
    </div>
  );
}

function AuthedRoutes({ path, search }: { path: string; search: URLSearchParams }) {
  if (path === '/' || path === '/login') return <HomePage />;
  if (path === '/invoices') return <InvoicesListPage />;
  if (path === '/invoices/new') {
    return <NewInvoicePage initialResidentId={Number(search.get('resident')) || undefined} />;
  }
  if (path === '/invoices/back-rent') return <BackRentListPage />;
  let m = matchRoute('/invoices/back-rent/:backRentId', path);
  if (m) return <BackRentDetailPage key={m.backRentId} id={Number(m.backRentId)} />;
  m = matchRoute('/invoices/:invoiceId', path);
  if (m) return <InvoiceDetailPage key={m.invoiceId} id={Number(m.invoiceId)} />;

  if (path === '/meetings') return <MeetingsListPage />;
  if (path === '/meetings/new') return <NewMeetingListPage />;
  m = matchRoute('/meetings/:listId', path);
  if (m) return <MeetingDetailPage key={m.listId} id={Number(m.listId)} />;

  if (path === '/contracts') return <ContractsListPage />;
  if (path === '/contracts/new') return <NewContractPage />;
  m = matchRoute('/contracts/:contractId', path);
  if (m) return <ContractDetailPage key={m.contractId} id={Number(m.contractId)} />;

  if (path === '/minutes') return <MinutesListPage />;
  m = matchRoute('/minutes/:meetingId', path);
  if (m) return <MinutesDetailPage key={m.meetingId} id={Number(m.meetingId)} />;

  if (path === '/letters') {
    return <LettersListPage initialResidentId={Number(search.get('resident')) || 0} />;
  }
  m = matchRoute('/letters/:letterId', path);
  if (m) return <LetterDetailPage key={m.letterId} id={Number(m.letterId)} />;

  if (path === '/residents') return <ResidentsListPage />;
  if (path === '/residents/former') return <FormerResidentsListPage />;
  m = matchRoute('/residents/former/:entryId', path);
  if (m) return <FormerResidentDetailPage key={m.entryId} id={Number(m.entryId)} />;
  m = matchRoute('/residents/:residentId/master-invoice', path);
  if (m) return <MasterInvoicePage key={m.residentId} residentId={Number(m.residentId)} />;
  m = matchRoute('/residents/:residentId', path);
  if (m) return <ResidentDetailPage key={m.residentId} id={Number(m.residentId)} />;

  if (path === '/accounts') return <AccountsPage />;
  if (path === '/audit') return <AuditLogPage />;
  if (path === '/ledger') return <LedgerPage requestedMonth={search.get('month')} />;
  if (path === '/ledger/review') return <LedgerReviewPage />;
  if (path === '/sheets') return <SheetsSyncPage />;
  if (path === '/visitors') return <VisitorsPage />;
  if (path === '/beds') return <BedsPage />;
  if (path === '/scholarships') {
    return <ScholarshipsPage tab={search.get('tab') === 'directory' ? 'directory' : 'applications'} />;
  }
  m = matchRoute('/scholarships/:applicationId', path);
  if (m) return <ScholarshipDetailPage key={m.applicationId} idParam={m.applicationId} />;

  return <NotFoundPage />;
}

function RouterRoot() {
  const { path, search } = useHashLocation();
  const { currentUser, access } = useStore();

  if (path === '/reset-password') {
    return <ResetPasswordView token={search.get('token') ?? ''} />;
  }
  const joinMatch = matchRoute('/join/:code', path);
  if (joinMatch) {
    return <JoinRedirect code={joinMatch.code} to={search.get('to') ?? ''} />;
  }
  if (!currentUser || !access) {
    return <LoginView />;
  }
  return (
    <AppShell>
      <AuthedRoutes path={path} search={search} />
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <RouterRoot />
      </StoreProvider>
    </ErrorBoundary>
  );
}
