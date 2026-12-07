import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Bell, BookOpenCheck, Building2, ClipboardCheck, ClipboardList, FileSpreadsheet, FileText, KeyRound, LayoutGrid, LogOut,
  Menu, MoreHorizontal, Package, PanelLeft, Scale, ScrollText, Search, Settings, ShieldCheck, Stamp, UserCog, Users, X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { initials, relTime } from '../lib/format';
import { ChangePasswordModal } from '../pages/Profile';

interface NavItem { to: string; label: string; icon: ReactNode; perms: string[]; badge?: (k: any, unread: number) => number }
const ic = 'size-[18px]';
const NAV: { section?: string; items: NavItem[] }[] = [
  {
    section: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutGrid className={ic} />, perms: ['dashboard.view'] },
      { to: '/notifications', label: 'Notifications', icon: <Bell className={ic} />, perms: ['dashboard.view'], badge: (_k, unread) => unread },
    ],
  },
  {
    section: 'Operations',
    items: [
      { to: '/sessions', label: 'Stock counts', icon: <ClipboardList className={ic} />, perms: ['session.view'] },
      { to: '/assignments', label: 'Assignments', icon: <ClipboardCheck className={ic} />, perms: ['assignment.manage'], badge: (k) => k.overdueAssignments },
      { to: '/review', label: 'Review queue', icon: <BookOpenCheck className={ic} />, perms: ['count.review'], badge: (k) => k.awaitingVerification },
      { to: '/discrepancies', label: 'Discrepancies', icon: <Scale className={ic} />, perms: ['discrepancy.view'], badge: (k) => k.openDiscrepancies },
      { to: '/approvals', label: 'Approvals', icon: <Stamp className={ic} />, perms: ['adjustment.approve'], badge: (k) => k.pendingApprovals },
    ],
  },
  {
    section: 'Inventory',
    items: [
      { to: '/inventory', label: 'Material list', icon: <Package className={ic} />, perms: ['material.view'] },
      { to: '/documents', label: 'Documents', icon: <FileText className={ic} />, perms: ['document.generate'] },
    ],
  },
  {
    section: 'Administration',
    items: [
      { to: '/locations', label: 'Organization', icon: <Building2 className={ic} />, perms: ['location.manage'] },
      { to: '/users', label: 'Users & roles', icon: <Users className={ic} />, perms: ['user.manage'] },
      { to: '/counters', label: 'Counters', icon: <KeyRound className={ic} />, perms: ['counter.issue', 'counter.reset.request', 'counter.reset.authorize'], badge: (k) => k.pendingResets },
      { to: '/security', label: 'Security', icon: <ShieldCheck className={ic} />, perms: ['user.manage'] },
    ],
  },
  {
    section: 'Insights',
    items: [
      { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={ic} />, perms: ['report.view'] },
      { to: '/audit', label: 'Audit trail', icon: <ScrollText className={ic} />, perms: ['audit.view'] },
    ],
  },
];

export function AppShell() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setOpen(false);
    scroller.current?.scrollTo({ top: 0 }); // new page starts at the top
  }, [loc.pathname]);
  const { data } = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<any>('/dashboard/summary'), enabled: can('dashboard.view'), refetchInterval: 30_000 });
  const k = data?.kpis ?? {};

  // The frame is exactly one screen tall: the sidebar stays put and only the content column scrolls.
  return (
    <div className="h-dvh p-0 lg:p-3">
      <div className="flex h-full overflow-hidden bg-canvas lg:rounded-[22px] lg:shadow-[0_1px_3px_rgba(0,0,0,0.06),0_8px_32px_rgba(0,0,0,0.05)]">
        <aside className="hidden h-full w-[252px] shrink-0 border-r border-line bg-panel lg:block"><Sidebar k={k} /></aside>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-zinc-950/30" onClick={() => setOpen(false)} />
            <div className="animate-in absolute inset-y-0 left-0 w-[268px] shadow-xl"><Sidebar k={k} /></div>
            <button className="icon-btn absolute top-4 left-[280px]" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-4" /></button>
          </div>
        )}
        <div ref={scroller} className="flex min-w-0 flex-1 flex-col overflow-y-auto scroll-thin">
          <TopBar onMenu={() => setOpen(true)} />
          <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 pt-2 pb-10 sm:px-6 lg:px-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}

function Sidebar({ k }: { k: any }) {
  const unread = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ rows: any[]; unread: number }>('/notifications'), refetchInterval: 30_000 }).data?.unread ?? 0;
  const { user, can, logout } = useAuth();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const [pw, setPw] = useState(false);
  return (
    <div className="flex h-full flex-col bg-panel">
      <div className="flex items-center gap-2.5 px-5 pt-5 pb-5">
        <Logo />
        <div className="flex-1 leading-tight">
          <div className="text-[15px] font-semibold tracking-tight text-zinc-900">CPSTL Inventory</div>
        </div>
        <PanelLeft className="size-4 text-zinc-400" />
      </div>
      <nav className="flex-1 space-y-3 overflow-y-auto px-3 pb-3 scroll-thin">
        {NAV.map((sec, si) => {
          const items = sec.items.filter((i) => can(...i.perms));
          if (!items.length) return null;
          return (
            <div key={si}>
              {sec.section && <div className="px-3 pb-1 text-[11.5px] font-medium text-zinc-400">{sec.section}</div>}
              <div className="space-y-0.5">
                {items.map((i) => {
                  const n = i.badge?.(k, unread) ?? 0;
                  return (
                    <NavLink
                      key={i.to}
                      to={i.to}
                      end={i.to === '/'}
                      className={({ isActive }) =>
                        clsx(
                          'flex items-center gap-3 rounded-lg px-3 py-[7px] text-[14px] transition',
                          isActive ? 'bg-white font-medium text-zinc-900 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_rgba(0,0,0,0.03)]' : 'text-zinc-600 hover:bg-white/60 hover:text-zinc-900',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span className={isActive ? 'text-zinc-900' : 'text-zinc-500'}>{i.icon}</span>
                          <span className="flex-1">{i.label}</span>
                          {n > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[11px] leading-[18px] font-semibold text-white tabular-nums">{n > 99 ? '99+' : n}</span>}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div className="space-y-0.5 border-t border-line pt-3">
          {can('config.manage') && (
            <NavLink to="/settings" className={({ isActive }) => clsx('flex items-center gap-3 rounded-lg px-3 py-[7px] text-[14px]', isActive ? 'bg-white font-medium text-zinc-900 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_rgba(0,0,0,0.03)]' : 'text-zinc-600 hover:bg-white/60 hover:text-zinc-900')}>
              <Settings className={clsx(ic, 'text-zinc-500')} /> Settings
            </NavLink>
          )}
          <button onClick={() => { logout(); nav('/login'); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-[7px] text-[14px] text-zinc-600 hover:bg-white/60 hover:text-zinc-900">
            <LogOut className={clsx(ic, 'text-zinc-500')} /> Logout
          </button>
        </div>
      </nav>
      <div className="relative border-t border-line p-3">
        <button onClick={() => setMenu((m) => !m)} className="flex w-full items-center gap-3 rounded-xl bg-white px-3 py-2.5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_rgba(0,0,0,0.03)]">
          <Avatar name={user!.fullName} />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[14px] font-medium text-zinc-900">{user!.fullName}</div>
            <div className="truncate text-[11.5px] text-zinc-500">{user!.role.name}</div>
          </div>
          <MoreHorizontal className="size-4 text-zinc-400" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
            <div className="animate-in absolute right-3 bottom-[72px] left-3 z-40 rounded-xl border border-line bg-white p-1.5 shadow-xl">
              <button onClick={() => { setMenu(false); setPw(true); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50"><UserCog className="size-4" /> Change password</button>
              <button onClick={() => { logout(); nav('/login'); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50"><LogOut className="size-4" /> Sign out</button>
            </div>
          </>
        )}
      </div>
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}

export function Avatar({ name, size = 'size-8', dark }: { name: string; size?: string; dark?: boolean }) {
  return <span className={clsx('grid shrink-0 place-items-center rounded-full text-[12px] font-semibold', size, dark ? 'bg-white/15 text-white' : 'bg-gradient-to-br from-brand-300 to-brand-500 text-white')}>{initials(name)}</span>;
}

/** Official CPSTL emblem. */
export function Logo({ className = 'size-10' }: { className?: string }) {
  return <img src="/cpstl-logo.png" alt="CPSTL" className={clsx('shrink-0 object-contain', className)} draggable={false} />;
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { user, can } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const hour = new Date().getHours();
  const search = (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    nav(can('material.view') ? `/inventory?q=${encodeURIComponent(q.trim())}` : `/sessions?q=${encodeURIComponent(q.trim())}`);
    setQ('');
  };
  return (
    <header className="sticky top-0 z-20 flex h-[72px] shrink-0 items-center gap-3 bg-canvas px-4 sm:px-6 lg:px-8">
      <button className="icon-btn lg:hidden" onClick={onMenu} aria-label="Open menu"><Menu className="size-4" /></button>
      <div className="hidden min-w-0 leading-tight md:block">
        <div className="text-[17px] font-semibold tracking-tight text-zinc-900">Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, {user!.fullName.split(' ')[0]}</div>
        <div className="text-[13px] text-zinc-500">{user!.role.name}{user!.locationIds === null ? ' · All locations' : ''}</div>
      </div>
      <div className="flex-1" />
      <NotificationBell />
      {can('material.view', 'session.view') && (
        <form onSubmit={search} className="relative hidden w-[320px] sm:block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} className="h-10 w-full rounded-xl border border-line bg-panel pr-3 pl-9 text-sm outline-none placeholder:text-zinc-400 focus:border-zinc-300 focus:bg-white" placeholder={can('material.view') ? 'Search materials, Mat Codes…' : 'Search stock counts…'} />
        </form>
      )}
      <AccountMenu />
    </header>
  );
}

function AccountMenu() {
  const { logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  return (
    <div className="relative">
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label="Account menu"><MoreHorizontal className="size-4" /></button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="animate-in absolute right-0 z-40 mt-2 w-52 rounded-xl border border-line bg-white p-1.5 shadow-xl">
            <button onClick={() => { setOpen(false); setPw(true); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50"><UserCog className="size-4" /> Change password</button>
            <button onClick={() => { logout(); nav('/login'); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50"><LogOut className="size-4" /> Sign out</button>
          </div>
        </>
      )}
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}

export function NotificationBell({ dark }: { dark?: boolean }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ rows: any[]; unread: number }>('/notifications'), refetchInterval: 30_000 });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const readOne = useMutation({ mutationFn: (id: number) => api.post(`/notifications/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const unread = data?.unread ?? 0;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className={dark ? 'relative rounded-lg p-2 text-zinc-600 hover:bg-zinc-100' : 'icon-btn'} aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}>
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute -top-1.5 -right-1.5 grid min-w-[18px] place-items-center rounded-full bg-red-500 px-1 text-[10px] leading-[18px] font-bold text-white ring-2 ring-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="animate-in absolute right-0 z-40 mt-2 w-[380px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-line bg-white text-zinc-900 shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-sm font-semibold">Notifications</span>
              {unread > 0 && <button onClick={() => readAll.mutate()} className="text-xs font-medium text-brand-600 hover:underline">Mark all as read</button>}
            </div>
            <div className="max-h-[420px] overflow-y-auto border-t border-line scroll-thin">
              {!data?.rows.length && <div className="px-4 py-10 text-center text-sm text-zinc-500">You're all caught up.</div>}
              {data?.rows.map((n) => (
                <button
                  key={n.id}
                  onClick={() => { if (!n.readAt) readOne.mutate(n.id); if (n.link) nav(n.link); setOpen(false); }}
                  className={clsx('flex w-full gap-3 border-b border-zinc-100 px-4 py-3 text-left hover:bg-zinc-50', !n.readAt && 'bg-brand-50/40')}
                >
                  <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand-500')} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium">{n.title}</span>
                    <span className="mt-0.5 block text-[12.5px] text-zinc-600">{n.message}</span>
                    <span className="mt-1 block text-[11px] text-zinc-400">{relTime(n.createdAt)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function NotFound() {
  return (
    <div className="py-24 text-center">
      <div className="text-5xl font-semibold text-zinc-300">404</div>
      <p className="mt-2 text-zinc-500">This page doesn't exist or you don't have access to it.</p>
      <Link to="/" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">Back to dashboard</Link>
    </div>
  );
}

