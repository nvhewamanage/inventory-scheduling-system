import './index.css'; // has to load before the component stylesheets
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell, NotFound } from './components/Layout';
import { Loading, ToastProvider } from './components/ui';
import { AuthProvider, useAuth } from './lib/auth';
import Approvals from './pages/Approvals';
import Assignments from './pages/Assignments';
import Audit from './pages/Audit';
import CounterApp from './pages/counter/CounterApp';
import Counters from './pages/Counters';
import Dashboard from './pages/dashboards/Dashboard';
import Discrepancies from './pages/Discrepancies';
import Documents from './pages/Documents';
import Inventory from './pages/Inventory';
import Locations from './pages/Locations';
import Notifications from './pages/Notifications';
import Security from './pages/Security';
import Login from './pages/Login';
import { ChangePasswordModal } from './pages/Profile';
import Reports from './pages/Reports';
import Roles from './pages/Roles';
import ReviewQueue from './pages/ReviewQueue';
import SessionDetail from './pages/SessionDetail';
import Sessions from './pages/Sessions';
import Settings from './pages/Settings';
import UsersPage from './pages/Users';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: (n, e: any) => n < 2 && !(e?.status >= 400 && e?.status < 500), refetchOnWindowFocus: true } },
});

function Protected({ children, counter }: { children: ReactNode; counter?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  const isCounter = user.role.code === 'COUNTER';
  if (counter && !isCounter) return <Navigate to="/" replace />;
  if (!counter && isCounter) return <Navigate to="/count" replace />;
  return (
    <>
      {children}
      {user.mustChangePassword && !user.isTemporary && <ChangePasswordModal open forced onClose={() => {}} />}
    </>
  );
}

function Gate({ perm, children }: { perm: string[]; children: ReactNode }) {
  const { can } = useAuth();
  return can(...perm) ? <>{children}</> : <NotFound />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/count/*" element={<Protected counter><CounterApp /></Protected>} />
              <Route element={<Protected><AppShell /></Protected>}>
                <Route index element={<Dashboard />} />
                <Route path="sessions" element={<Gate perm={['session.view']}><Sessions /></Gate>} />
                <Route path="sessions/:id" element={<Gate perm={['session.view']}><SessionDetail /></Gate>} />
                <Route path="assignments" element={<Gate perm={['assignment.manage']}><Assignments /></Gate>} />
                <Route path="review" element={<Gate perm={['count.review']}><ReviewQueue /></Gate>} />
                <Route path="discrepancies" element={<Gate perm={['discrepancy.view']}><Discrepancies /></Gate>} />
                <Route path="approvals" element={<Gate perm={['adjustment.approve']}><Approvals /></Gate>} />
                <Route path="inventory" element={<Gate perm={['material.view']}><Inventory /></Gate>} />
                <Route path="documents" element={<Gate perm={['document.generate']}><Documents /></Gate>} />
                <Route path="counters" element={<Gate perm={['counter.issue', 'counter.reset.request', 'counter.reset.authorize']}><Counters /></Gate>} />
                <Route path="users" element={<Gate perm={['user.manage']}><UsersPage /></Gate>} />
                <Route path="reports" element={<Gate perm={['report.view']}><Reports /></Gate>} />
                <Route path="audit" element={<Gate perm={['audit.view']}><Audit /></Gate>} />
                <Route path="locations" element={<Gate perm={['location.manage']}><Locations /></Gate>} />
                <Route path="security" element={<Gate perm={['user.manage']}><Security /></Gate>} />
                <Route path="roles" element={<Gate perm={['role.manage', 'user.manage']}><Roles /></Gate>} />
                <Route path="notifications" element={<Notifications />} />
                <Route path="settings" element={<Gate perm={['config.manage']}><Settings /></Gate>} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
