import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, BookOpen, ClipboardList, FileText, CalendarCheck, GraduationCap,
  CalendarRange, Sparkles, FolderOpen, HelpCircle, Layers, Bell, Search, LogOut,
  User as UserIcon, Menu, X, Megaphone, Users, Building2, BarChart3, Settings, ChevronDown,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext.js';
import { notificationsApi, searchApi } from '../../api/endpoints.js';
import { Avatar, Badge, Spinner } from '../ui.js';
import { cn, relativeTime } from '../../lib/utils.js';
import type { Role } from '../../types/index.js';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Role[];
}

const NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['student', 'instructor', 'admin'] },
  { to: '/courses', label: 'My Courses', icon: BookOpen, roles: ['student'] },
  { to: '/courses', label: 'My Courses', icon: BookOpen, roles: ['instructor'] },
  { to: '/assignments', label: 'Assignments', icon: ClipboardList, roles: ['student', 'instructor'] },
  { to: '/exams', label: 'Exams', icon: FileText, roles: ['student', 'instructor'] },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck, roles: ['student', 'instructor'] },
  { to: '/grades', label: 'Grades & CGPA', icon: GraduationCap, roles: ['student'] },
  { to: '/planner', label: 'Study Planner', icon: CalendarRange, roles: ['student'] },
  { to: '/assistant', label: 'AI Assistant', icon: Sparkles, roles: ['student', 'instructor', 'admin'] },
  { to: '/materials', label: 'Study Materials', icon: FolderOpen, roles: ['student', 'instructor'] },
  { to: '/quizzes', label: 'Quizzes', icon: HelpCircle, roles: ['student'] },
  { to: '/flashcards', label: 'Flashcards', icon: Layers, roles: ['student'] },
  { to: '/announcements', label: 'Announcements', icon: Megaphone, roles: ['student', 'instructor', 'admin'] },
  { to: '/admin/users', label: 'Users', icon: Users, roles: ['admin'] },
  { to: '/admin/courses', label: 'All Courses', icon: BookOpen, roles: ['admin'] },
  { to: '/admin/departments', label: 'Departments', icon: Building2, roles: ['admin'] },
  { to: '/admin/sessions', label: 'Sessions', icon: Settings, roles: ['admin'] },
  { to: '/admin/analytics', label: 'System Analytics', icon: BarChart3, roles: ['admin'] },
  { to: '/admin/ai', label: 'AI Diagnostics', icon: Sparkles, roles: ['admin'] },
];

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const boxRef = useRef<HTMLDivElement>(null);
  const { data, isFetching } = useQuery({
    queryKey: ['global-search', q],
    queryFn: () => searchApi.global(q),
    enabled: q.trim().length >= 2,
  });

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const go = (path: string) => {
    setOpen(false);
    setQ('');
    navigate(path);
  };

  const hasResults =
    data && (data.courses.length + data.assignments.length + data.exams.length + data.documents.length + data.announcements.length > 0);

  return (
    <div ref={boxRef} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search courses, assignments, exams, materials…"
        className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none transition focus:border-brand-400 focus:bg-white focus:ring-2 focus:ring-brand-500/15"
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute mt-1.5 max-h-96 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
          {isFetching && !data && (
            <div className="flex justify-center py-4">
              <Spinner />
            </div>
          )}
          {data && !hasResults && <p className="py-4 text-center text-xs text-slate-400">No results for “{q}”</p>}
          {data && hasResults && (
            <div className="space-y-1 text-sm">
              {data.courses.length > 0 && (
                <>
                  <p className="px-2 pt-1 text-[11px] font-semibold uppercase text-slate-400">Courses</p>
                  {data.courses.map((c) => (
                    <button key={c.id} onClick={() => go(`/courses/${c.id}`)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
                      <Badge tone="blue">{c.code}</Badge> {c.title}
                    </button>
                  ))}
                </>
              )}
              {data.assignments.length > 0 && (
                <>
                  <p className="px-2 pt-1 text-[11px] font-semibold uppercase text-slate-400">Assignments</p>
                  {data.assignments.map((a) => (
                    <button key={a.id} onClick={() => go('/assignments')} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
                      <Badge>{a.course_code}</Badge> {a.title}
                    </button>
                  ))}
                </>
              )}
              {data.exams.length > 0 && (
                <>
                  <p className="px-2 pt-1 text-[11px] font-semibold uppercase text-slate-400">Exams</p>
                  {data.exams.map((x) => (
                    <button key={x.id} onClick={() => go('/exams')} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
                      <Badge tone="rose">{x.course_code}</Badge> {x.title}
                    </button>
                  ))}
                </>
              )}
              {data.documents.length > 0 && (
                <>
                  <p className="px-2 pt-1 text-[11px] font-semibold uppercase text-slate-400">Materials</p>
                  {data.documents.map((d) => (
                    <button key={d.id} onClick={() => go('/materials')} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
                      <Badge tone="green">{d.status}</Badge> {d.title}
                    </button>
                  ))}
                </>
              )}
              {data.announcements.length > 0 && (
                <>
                  <p className="px-2 pt-1 text-[11px] font-semibold uppercase text-slate-400">Announcements</p>
                  {data.announcements.map((a) => (
                    <button key={a.id} onClick={() => go('/announcements')} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
                      <Megaphone className="h-3.5 w-3.5 text-slate-400" /> {a.title}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useQuery({
    queryKey: ['unread-count'],
    queryFn: () => notificationsApi.unreadCount(),
    refetchInterval: 30000,
  });
  const { data: list, refetch } = useQuery({
    queryKey: ['notifications', 'recent'],
    queryFn: () => notificationsApi.list(),
    enabled: open,
  });

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const unread = data?.count ?? 0;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
        aria-label="Notifications"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-1.5 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <p className="text-sm font-semibold text-slate-800">Notifications</p>
            <button
              className="text-xs text-brand-600 hover:underline"
              onClick={async () => {
                await notificationsApi.markAll();
                void refetch();
                window.dispatchEvent(new Event('aia:refresh-unread'));
              }}
            >
              Mark all read
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto scroll-thin">
            {(list?.notifications ?? []).slice(0, 8).map((n) => (
              <button
                key={n.id}
                onClick={async () => {
                  if (!n.read_at) await notificationsApi.markRead(n.id);
                  setOpen(false);
                  if (n.link) navigate(n.link);
                  window.dispatchEvent(new Event('aia:refresh-unread'));
                }}
                className={cn('block w-full border-b border-slate-50 px-4 py-2.5 text-left hover:bg-slate-50', !n.read_at && 'bg-brand-50/50')}
              >
                <p className="text-xs font-medium text-slate-800">{n.title}</p>
                {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{n.body}</p>}
                <p className="mt-0.5 text-[10px] text-slate-400">{relativeTime(n.created_at)}</p>
              </button>
            ))}
            {list && list.notifications.length === 0 && <p className="py-6 text-center text-xs text-slate-400">You're all caught up 🎉</p>}
          </div>
          <button onClick={() => { setOpen(false); navigate('/notifications'); }} className="block w-full border-t border-slate-100 py-2 text-center text-xs font-medium text-brand-600 hover:bg-slate-50">
            View all
          </button>
        </div>
      )}
    </div>
  );
}

function ProfileMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (!user) return null;
  const roleTone = user.role === 'admin' ? 'purple' : user.role === 'instructor' ? 'amber' : 'blue';

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg p-1.5 hover:bg-slate-100">
        <Avatar name={user.fullName} />
        <span className="hidden text-left md:block">
          <span className="block max-w-32 truncate text-xs font-semibold text-slate-800">{user.fullName}</span>
          <span className="block text-[10px] capitalize text-slate-400">{user.role}</span>
        </span>
        <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 md:block" />
      </button>
      {open && (
        <div className="absolute right-0 mt-1.5 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <p className="truncate text-sm font-medium text-slate-800">{user.fullName}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
            <Badge tone={roleTone} className="mt-1.5 capitalize">{user.role}</Badge>
          </div>
          <button
            onClick={() => { setOpen(false); navigate('/profile'); }}
            className="flex w-full items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <UserIcon className="h-4 w-4 text-slate-400" /> Profile
          </button>
          <button
            onClick={() => { setOpen(false); logout(); navigate('/login'); }}
            className="flex w-full items-center gap-2 px-4 py-2 text-sm text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export default function DashboardLayout() {
  const { user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const items = NAV.filter((n) => user && n.roles.includes(user.role));

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b border-slate-100 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm">
            <GraduationCap className="h-4.5 w-4.5" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900">AI University Assistant</span>
          <button className="ml-auto lg:hidden" onClick={() => setSidebarOpen(false)} aria-label="Close menu">
            <X className="h-4 w-4 text-slate-400" />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto scroll-thin px-3 py-3">
          {items.map((item) => (
            <NavLink
              key={`${item.to}-${item.label}`}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive && location.pathname === item.to
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            <p className="font-medium text-slate-700">AI-powered academics</p>
            <p className="mt-0.5">Chat with your course materials, generate quizzes and study plans.</p>
          </div>
        </div>
      </aside>

      {sidebarOpen && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setSidebarOpen(false)} />}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-6">
          <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1">
            <NotificationsBell />
            <ProfileMenu />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
