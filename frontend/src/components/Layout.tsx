import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Bell, BookOpenCheck, Building2, ChevronRight, ClipboardCheck, ClipboardList, FileSpreadsheet, FileText, KeyRound, LayoutGrid, LogOut,
  Menu, MoreHorizontal, Package, PanelLeft, PanelLeftOpen, Scale, ScrollText, Search, Settings, ShieldCheck, SlidersHorizontal, Stamp, UserCog, Users, X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { initials, relTime } from '../lib/format';
import { ChangePasswordModal } from '../pages/Profile';
import './Layout.css';

interface NavItem { to: string; label: string; icon: ReactNode; perms: string[]; badge?: (k: any, unread: number) => number; hint?: string }
interface NavSection { section?: string; items: NavItem[]; collapsible?: boolean }
const ic = 'nav-icon';

/**
 * Menu for the System Administrator (Head), grouped by task. Pages they rarely need
 * are tucked under "More" rather than removed.
 */
const ADMIN_NAV: NavSection[] = [
  {
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutGrid className={ic} />, perms: ['dashboard.view'], hint: 'Key figures, charts and what needs your attention' },
    ],
  },
  {
    section: 'People & access',
    items: [
      { to: '/users', label: 'Staff accounts', icon: <Users className={ic} />, perms: ['user.manage'], hint: 'Add staff, change roles, branch access and passwords' },
      { to: '/roles', label: 'Roles & permissions', icon: <SlidersHorizontal className={ic} />, perms: ['role.manage', 'user.manage'], hint: 'Choose what each role is allowed to do' },
      { to: '/counters', label: 'Counter logins', icon: <KeyRound className={ic} />, perms: ['counter.issue', 'counter.reset.authorize'], badge: (k) => k.pendingResets, hint: 'Temporary logins for people who count stock' },
      { to: '/security', label: 'Security', icon: <ShieldCheck className={ic} />, perms: ['user.manage'], hint: 'Password resets, failed sign-ins and expiring logins' },
    ],
  },
  {
    section: 'Organisation',
    items: [
      { to: '/locations', label: 'Branches & stores', icon: <Building2 className={ic} />, perms: ['location.manage'], hint: 'Plants, branches, depots and their stores' },
      { to: '/inventory', label: 'Material list', icon: <Package className={ic} />, perms: ['material.view'], hint: 'Every branch and store, opened as a spreadsheet' },
    ],
  },
  {
    section: 'Stock counting',
    items: [
      { to: '/sessions', label: 'Stock counts', icon: <ClipboardList className={ic} />, perms: ['session.view'], hint: 'Plan and follow stock counts' },
      { to: '/discrepancies', label: 'Discrepancies', icon: <Scale className={ic} />, perms: ['discrepancy.view'], badge: (k) => k.openDiscrepancies, hint: 'Where the counted quantity differs from the book balance' },
    ],
  },
  {
    section: 'Records',
    items: [
      { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={ic} />, perms: ['report.view'], hint: 'Download reports as Excel or PDF' },
      { to: '/audit', label: 'Activity log', icon: <ScrollText className={ic} />, perms: ['audit.view'], hint: 'Who did what, and when' },
    ],
  },
  {
    section: 'More',
    collapsible: true,
    items: [
      { to: '/assignments', label: 'Counter assignments', icon: <ClipboardCheck className={ic} />, perms: ['assignment.manage'], badge: (k) => k.overdueAssignments, hint: 'Who is counting what, and deadlines' },
      { to: '/review', label: 'Check counts', icon: <BookOpenCheck className={ic} />, perms: ['count.review'], hint: 'Confirm submitted counts' },
      { to: '/approvals', label: 'Adjustment approvals', icon: <Stamp className={ic} />, perms: ['adjustment.approve'], badge: (k) => k.pendingApprovals, hint: 'Approve official stock changes' },
      { to: '/documents', label: 'Item documents', icon: <FileText className={ic} />, perms: ['document.generate'], hint: 'PDF or Excel lists of selected materials' },
      { to: '/notifications', label: 'Notifications', icon: <Bell className={ic} />, perms: ['dashboard.view'], badge: (_k, unread) => unread, hint: 'All your messages' },
    ],
  },
];

/**
 * Menu for the Finance Manager. Same style as the System Administrator's, but the
 * stock-count pages come first because counting is their main job.
 */
const FINANCE_NAV: NavSection[] = [
  {
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutGrid className={ic} />, perms: ['dashboard.view'], hint: 'Key figures, charts and what needs your attention' },
    ],
  },
  {
    section: 'Stock counting',
    items: [
      { to: '/sessions', label: 'Stock counts', icon: <ClipboardList className={ic} />, perms: ['session.view'], hint: 'Plan and follow stock counts' },
      { to: '/assignments', label: 'Assignments', icon: <ClipboardCheck className={ic} />, perms: ['assignment.manage'], badge: (k) => k.overdueAssignments, hint: 'Who is counting what, and deadlines' },
      { to: '/review', label: 'Check counts', icon: <BookOpenCheck className={ic} />, perms: ['count.review'], badge: (k) => k.awaitingVerification, hint: 'Confirm submitted counts and ask for recounts' },
      { to: '/discrepancies', label: 'Discrepancies', icon: <Scale className={ic} />, perms: ['discrepancy.view'], badge: (k) => k.openDiscrepancies, hint: 'Where the counted quantity differs from the book balance' },
    ],
  },
  {
    section: 'People & materials',
    items: [
      { to: '/counters', label: 'Counter logins', icon: <KeyRound className={ic} />, perms: ['counter.issue', 'counter.reset.authorize'], badge: (k) => k.pendingResets, hint: 'Temporary logins for people who count stock' },
      { to: '/inventory', label: 'Material list', icon: <Package className={ic} />, perms: ['material.view'], hint: 'Every branch and store, opened as a spreadsheet' },
    ],
  },
  {
    section: 'Records',
    items: [
      { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={ic} />, perms: ['report.view'], hint: 'Download reports as Excel or PDF' },
      { to: '/audit', label: 'Activity log', icon: <ScrollText className={ic} />, perms: ['audit.view'], hint: 'Who did what, and when' },
    ],
  },
  {
    section: 'More',
    collapsible: true,
    items: [
      { to: '/documents', label: 'Item documents', icon: <FileText className={ic} />, perms: ['document.generate'], hint: 'PDF or Excel lists of selected materials' },
      { to: '/notifications', label: 'Notifications', icon: <Bell className={ic} />, perms: ['dashboard.view'], badge: (_k, unread) => unread, hint: 'All your messages' },
    ],
  },
];

/** Menu for Accountants: their daily work first, in the order they do it. The rest is under "More". */
const ACCOUNTANT_NAV: NavSection[] = [
  {
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutGrid className={ic} />, perms: ['dashboard.view'], hint: 'Your next steps and how your counts are going' },
    ],
  },
  {
    section: 'My work',
    items: [
      { to: '/sessions', label: 'My stock counts', icon: <ClipboardList className={ic} />, perms: ['session.view'], hint: 'Lists sent to you — divide them among Counters' },
      { to: '/assignments', label: 'Counters at work', icon: <ClipboardCheck className={ic} />, perms: ['assignment.manage'], badge: (k) => k.overdueAssignments, hint: 'Who is counting what, and deadlines' },
      { to: '/review', label: 'Check counts', icon: <BookOpenCheck className={ic} />, perms: ['count.review'], badge: (k) => k.awaitingVerification, hint: 'Confirm submitted counts and ask for recounts' },
      { to: '/discrepancies', label: 'Discrepancies', icon: <Scale className={ic} />, perms: ['discrepancy.view'], badge: (k) => k.openDiscrepancies, hint: 'Counted quantity differs from the book balance' },
    ],
  },
  {
    section: 'Counters & materials',
    items: [
      { to: '/counters', label: 'Counter logins', icon: <KeyRound className={ic} />, perms: ['counter.issue', 'counter.reset.request'], hint: 'Give a Counter a temporary login' },
      { to: '/inventory', label: 'Material list', icon: <Package className={ic} />, perms: ['material.view'], hint: "Your branches' stores, opened as a spreadsheet" },
    ],
  },
  {
    section: 'More',
    collapsible: true,
    items: [
      { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={ic} />, perms: ['report.view'], hint: 'Download reports as Excel or PDF' },
      { to: '/documents', label: 'Item documents', icon: <FileText className={ic} />, perms: ['document.generate'], hint: 'PDF or Excel lists of selected materials' },
      { to: '/notifications', label: 'Notifications', icon: <Bell className={ic} />, perms: ['dashboard.view'], badge: (_k, unread) => unread, hint: 'All your messages' },
    ],
  },
];

const NAV: NavSection[] = [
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
      { to: '/review', label: 'Check counts', icon: <BookOpenCheck className={ic} />, perms: ['count.review'], badge: (k) => k.awaitingVerification },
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
      { to: '/counters', label: 'Counter logins', icon: <KeyRound className={ic} />, perms: ['counter.issue', 'counter.reset.request', 'counter.reset.authorize'], badge: (k) => k.pendingResets },
      { to: '/security', label: 'Security', icon: <ShieldCheck className={ic} />, perms: ['user.manage'] },
    ],
  },
  {
    section: 'Insights',
    items: [
      { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className={ic} />, perms: ['report.view'] },
      { to: '/audit', label: 'Activity log', icon: <ScrollText className={ic} />, perms: ['audit.view'] },
    ],
  },
];

/** The menu for a role. The sidebar, the drawer and the phone bar all read it from here. */
function menuFor(roleCode: string): NavSection[] {
  return ({ HEAD: ADMIN_NAV, FINANCE_MANAGER: FINANCE_NAV, ACCOUNTANT: ACCOUNTANT_NAV } as Record<string, NavSection[]>)[roleCode] ?? NAV;
}

/** Short names for the phone bar, where there's room for one word under each icon. */
const SHORT: Record<string, string> = {
  '/': 'Home', '/sessions': 'Counts', '/assignments': 'Assigned', '/review': 'Check', '/discrepancies': 'Differences',
  '/approvals': 'Approvals', '/inventory': 'Materials', '/documents': 'Documents', '/users': 'Staff', '/roles': 'Roles',
  '/counters': 'Counters', '/security': 'Security', '/locations': 'Branches', '/reports': 'Reports', '/audit': 'Activity',
  '/notifications': 'Alerts',
};

/**
 * Phones only: a bar along the bottom with the first four pages of the user's menu and a "More"
 * button that opens the full menu. Tablets and desktops keep the sidebar.
 */
function MobileNav({ k, onMore }: { k: any; onMore: () => void }) {
  const { user, can } = useAuth();
  const loc = useLocation();
  const unread = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ rows: any[]; unread: number }>('/notifications'), refetchInterval: 30_000 }).data?.unread ?? 0;
  const sections = menuFor(user!.role.code);
  const allowed = (s: NavSection) => s.items.filter((i) => can(...i.perms));
  const main = sections.filter((s) => !s.collapsible).flatMap(allowed).slice(0, 4);
  const rest = sections.flatMap(allowed).filter((i) => !main.includes(i));
  const restBadge = rest.reduce((s, i) => s + (i.badge?.(k, unread) ?? 0), 0);
  const onMain = main.some((i) => (i.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.to)));
  const count = (n: number) => (n > 99 ? '99+' : n);
  return (
    <nav className="mobile-nav" aria-label="Main menu">
      {main.map((i) => {
        const n = i.badge?.(k, unread) ?? 0;
        return (
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className="mobile-nav-link" aria-label={i.label}>
            <span className="mobile-nav-icon">{i.icon}</span>
            <span className="mobile-nav-label">{SHORT[i.to] ?? i.label}</span>
            {n > 0 && <span className="mobile-nav-badge">{count(n)}</span>}
          </NavLink>
        );
      })}
      <button type="button" className={clsx('mobile-nav-link', !onMain && 'active')} onClick={onMore} aria-label="More pages and settings">
        <span className="mobile-nav-icon"><Menu className={ic} /></span>
        <span className="mobile-nav-label">More</span>
        {restBadge > 0 && <span className="mobile-nav-badge">{count(restBadge)}</span>}
      </button>
    </nav>
  );
}

export function AppShell() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  // Desktop: the sidebar can be folded to a strip of icons; the choice is remembered on this computer.
  const [folded, setFolded] = useState(() => localStorage.getItem('cpstl.nav.folded') === '1');
  const fold = (f: boolean) => { setFolded(f); localStorage.setItem('cpstl.nav.folded', f ? '1' : '0'); };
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
    <div className="shell">
      <div className="shell-frame">
        <aside className={clsx('shell-aside', folded && 'is-folded')}><Sidebar k={k} folded={folded} onToggle={() => fold(!folded)} /></aside>
        {open && (
          <div className="shell-drawer">
            <div className="shell-drawer-backdrop" onClick={() => setOpen(false)} />
            <div className="shell-drawer-panel animate-in"><Sidebar k={k} folded={false} onToggle={() => setOpen(false)} inDrawer /></div>
            <button className="icon-btn shell-drawer-close" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-4" /></button>
          </div>
        )}
        <div ref={scroller} className="shell-content scroll-thin">
          <TopBar onMenu={() => setOpen(true)} />
          <main className="shell-main">
            <Outlet />
          </main>
        </div>
      </div>
      <MobileNav k={k} onMore={() => setOpen(true)} />
    </div>
  );
}

function Sidebar({ k, folded, onToggle, inDrawer }: { k: any; folded: boolean; onToggle: () => void; inDrawer?: boolean }) {
  const unread = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ rows: any[]; unread: number }>('/notifications'), refetchInterval: 30_000 }).data?.unread ?? 0;
  const { user, can, logout } = useAuth();
  const isAdmin = user!.role.code === 'HEAD';
  const nav = useNavigate();
  const loc = useLocation();
  const [menu, setMenu] = useState(false);
  const [pw, setPw] = useState(false);
  const sections = menuFor(user!.role.code);
  const [moreOpen, setMoreOpen] = useState(() => localStorage.getItem('cpstl.nav.more') === '1');
  const toggleMore = (open: boolean) => { setMoreOpen(open); localStorage.setItem('cpstl.nav.more', open ? '1' : '0'); };
  return (
    <div className={clsx('sidebar', folded && 'is-folded')}>
      <div className="sidebar-head">
        <span className="sidebar-logo"><Logo className="size-9" /></span>
        <div className="sidebar-title">CPSTL Inventory</div>
        <button type="button" className="sidebar-toggle" onClick={onToggle}
          aria-label={inDrawer ? 'Close menu' : folded ? 'Show the full menu' : 'Fold the menu to icons'} title={inDrawer ? 'Close menu' : folded ? 'Show the full menu' : 'Fold the menu'}>
          {folded ? <PanelLeftOpen className="size-4" /> : <PanelLeft className="size-4" />}
        </button>
      </div>

      <nav className="sidebar-nav scroll-thin">
        {sections.map((sec, si) => {
          const items = sec.items.filter((i) => can(...i.perms));
          if (!items.length) return null;
          // folded to icons: every item shows, without section names
          // the drawer (phones and tablets) always shows every section
          const collapsed = !folded && !inDrawer && sec.collapsible && !moreOpen && !items.some((i) => loc.pathname.startsWith(i.to));
          const hidden = items.reduce((s, i) => s + (i.badge?.(k, unread) ?? 0), 0);
          return (
            <div key={si}>
              {folded ? (si > 0 && <div className="nav-rule" />) : sec.collapsible && !inDrawer ? (
                <button onClick={() => toggleMore(!moreOpen)} className="nav-section-label nav-section-toggle" aria-expanded={!collapsed}>
                  <ChevronRight className={clsx('nav-section-chevron', !collapsed && 'is-open')} />
                  {sec.section}
                  {collapsed && hidden > 0 && <span className="nav-badge">{hidden}</span>}
                </button>
              ) : sec.section && <div className="nav-section-label">{sec.section}</div>}
              {!collapsed && <div className="nav-items">
                {items.map((i) => {
                  const n = i.badge?.(k, unread) ?? 0;
                  return (
                    <NavLink key={i.to} to={i.to} end={i.to === '/'} title={folded ? i.label : i.hint} aria-label={folded ? i.label : undefined} className="nav-link">
                      {i.icon}
                      <span className="nav-label">{i.label}</span>
                      {n > 0 && <span className="nav-badge">{n > 99 ? '99+' : n}</span>}
                    </NavLink>
                  );
                })}
              </div>}
            </div>
          );
        })}
        <div className="nav-footer">
          {can('config.manage') && (
            <NavLink to="/settings" className="nav-link" title={folded ? 'Settings' : undefined}><Settings className={ic} /> <span className="nav-label">Settings</span></NavLink>
          )}
          <button onClick={() => { logout(); nav('/login'); }} className="nav-link" title={folded ? 'Logout' : undefined}>
            <LogOut className={ic} /> <span className="nav-label">Logout</span>
          </button>
        </div>
      </nav>
      <div className="sidebar-user">
        <button onClick={() => setMenu((m) => !m)} className="user-card" title={folded ? (isAdmin ? 'System Administrator' : `${user!.fullName} · ${user!.role.name}`) : undefined}>
          {isAdmin
            ? <ProfileIcon className="user-card-icon" />
            : <span className="user-card-initials">{initials(user!.fullName)}</span>}
          <div className="user-card-text">
            {/* The System Administrator account is shared, so it shows no personal name. */}
            <div className="user-card-name">{isAdmin ? 'System Administrator' : user!.fullName}</div>
            {!isAdmin && <div className="user-card-role">{user!.role.name}</div>}
          </div>
          <MoreHorizontal className="user-card-more" />
        </button>
        {menu && (
          <>
            <div className="click-away" onClick={() => setMenu(false)} />
            <div className="user-menu animate-in">
              <button onClick={() => { setMenu(false); setPw(true); }} className="user-menu-item"><UserCog className="size-4" /> Change password</button>
              <button onClick={() => { logout(); nav('/login'); }} className="user-menu-item danger"><LogOut className="size-4" /> Sign out</button>
            </div>
          </>
        )}
      </div>
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}

/** Plain profile picture: a person inside a ring. */
export function ProfileIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <circle cx="24" cy="24" r="21.5" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="24" cy="17.5" r="7.5" fill="currentColor" />
      <path d="M10.2 37.6C12.4 31 17.6 27.5 24 27.5s11.6 3.5 13.8 10.1A19 19 0 0 1 24 43a19 19 0 0 1-13.8-5.4z" fill="currentColor" />
    </svg>
  );
}

/** Initials in a circle. Pass a Tailwind size class to make it bigger or smaller. */
export function Avatar({ name, size = 'size-8', dark, light }: { name: string; size?: string; dark?: boolean; light?: boolean }) {
  return <span className={clsx('avatar', size, dark && 'dark', light && 'light')}>{initials(name)}</span>;
}

/** The CPSTL logo. */
export function Logo({ className = 'size-10' }: { className?: string }) {
  return <img src="/cpstl-logo.png" alt="CPSTL" className={clsx('logo', className)} draggable={false} />;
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
    <header className="topbar">
      <button className="icon-btn topbar-menu" onClick={onMenu} aria-label="Open menu"><Menu className="size-4" /></button>
      <div className="topbar-greeting">
        <div className="topbar-hello">Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}{user!.role.code === 'HEAD' ? '' : `, ${user!.fullName.split(' ')[0]}`}</div>
        <div className="topbar-role">{user!.role.name}{user!.role.code === 'ACCOUNTANT' && user!.branchIds.length
          ? ` · ${user!.branchIds.length} ${user!.branchIds.length === 1 ? 'branch' : 'branches'}`
          : user!.locationIds === null ? ' · All locations' : ''}</div>
      </div>
      <div className="topbar-spacer" />
      <NotificationBell />
      {can('material.view', 'session.view') && (
        <form onSubmit={search} className="topbar-search">
          <Search className="topbar-search-icon" />
          <input value={q} onChange={(e) => setQ(e.target.value)} className="topbar-search-input" placeholder={can('material.view') ? 'Search materials, Mat Codes…' : 'Search stock counts…'} />
        </form>
      )}
    </header>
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
    <div className="bell">
      <button onClick={() => setOpen((o) => !o)} className={dark ? 'bell-plain' : 'icon-btn'} aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}>
        <Bell className="size-4" />
        {unread > 0 && <span className="bell-count">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="click-away" onClick={() => setOpen(false)} />
          <div className="bell-panel animate-in">
            <div className="bell-panel-head">
              <span className="bell-panel-title">Notifications</span>
              {unread > 0 && <button onClick={() => readAll.mutate()} className="bell-read-all">Mark all as read</button>}
            </div>
            <div className="bell-list scroll-thin">
              {!data?.rows.length && <div className="bell-empty">You're all caught up.</div>}
              {data?.rows.map((n) => (
                <button
                  key={n.id}
                  onClick={() => { if (!n.readAt) readOne.mutate(n.id); if (n.link) nav(n.link); setOpen(false); }}
                  className={clsx('bell-item', !n.readAt && 'unread')}
                >
                  <span className="bell-dot" />
                  <span className="bell-body">
                    <span className="bell-title">{n.title}</span>
                    <span className="bell-message">{n.message}</span>
                    <span className="bell-time">{relTime(n.createdAt)}</span>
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
    <div className="not-found">
      <div className="not-found-code">404</div>
      <p className="not-found-text">This page doesn't exist or you don't have access to it.</p>
      <Link to="/" className="not-found-link">Back to dashboard</Link>
    </div>
  );
}
