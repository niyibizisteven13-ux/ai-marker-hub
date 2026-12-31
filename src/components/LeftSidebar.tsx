import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Store,
  UserRound,
  Settings,
  Trash2,
  MessageSquare,
  GraduationCap,
  BarChart3,
  Shield,
  FolderOpen,
  Library,
  PenLine,
  ClipboardCheck, ClipboardList,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  SquarePen,
  ChevronsUpDown,
  LogOut,
  LogIn,
  Sparkles,
  Coins,
  Building2, ShieldCheck, Bot, Target, Box, BookOpen, LayoutDashboard } from 'lucide-react';
import { NavigationTab, User, ChatSession } from '../types';
import logoUrl from '../assets/bwenge-logo.svg';
import { tokens } from '../utils/designTokens';
import { creditMeter, useBillingMe } from './PlanStatus';
import AgentsPanel from './sidebar/AgentsPanel';
import { readMode, saveMode, usePins, type SidebarMode } from '../utils/sidebarPrefs';

interface LeftSidebarProps {
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  collapsed: boolean;
  setCollapsed: (val: boolean) => void;
  onOpenLoginModal: () => void;
  onOpenSettings: () => void;
  onOpenAdmin?: () => void;
  /** Opens the "My files" library of AI-generated outputs. */
  onOpenLibrary?: () => void;
  /** Opens the public library (folders and files admins share with everyone). */
  onOpenPublicLibrary?: () => void;
  /** Opens the Mark page (scripts, marking scheme, instructions → live marking in the chat). */
  onOpenMark?: () => void;
  /** Opens Assignments (set a task, share a link, see every hand-in, mark the class). */
  onOpenAssignments?: () => void;
  onOpenForms?: () => void;
  onOpenBiz?: () => void;
  onLogout: () => void;
  user: User | null;
  sessions: ChatSession[];
  onLoadSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession?: (id: string) => void;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--app-panel-2)]';

/** Label shown beside an icon-only control when the desktop sidebar is collapsed. */
const CollapsedTip: React.FC<{ show: boolean; label: string }> = ({ show, label }) =>
  show ? (
    <span
      role="tooltip"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[var(--app-sunken)] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 lg:block"
    >
      {label}
    </span>
  ) : null;

/** Groups chats by recency: Today, Yesterday, Previous 7 days, Previous 30 days, Older. */
function groupSessions(sessions: ChatSession[]): { label: string; items: ChatSession[] }[] {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  const buckets: [string, number][] = [
    ['Today', startOfToday.getTime()],
    ['Yesterday', startOfToday.getTime() - day],
    ['Previous 7 days', startOfToday.getTime() - 7 * day],
    ['Previous 30 days', startOfToday.getTime() - 30 * day],
    ['Older', -Infinity],
  ];
  const groups = new Map<string, ChatSession[]>(buckets.map(([label]) => [label, []]));
  for (const s of sessions) {
    const t = Date.parse(s.date);
    const label = Number.isNaN(t) ? 'Older' : buckets.find(([, from]) => t >= from)![0];
    groups.get(label)!.push(s);
  }
  return [...groups].filter(([, items]) => items.length).map(([label, items]) => ({ label, items }));
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

// Plan badge next to the user's name: every plan, Free included, so the user always knows where they stand.
type PlanBadge = { label: string; className: string; icon?: React.ElementType };
const PLAN_BADGE: Record<string, PlanBadge> = {
  FREE: { label: 'Free', className: 'border-white/15 bg-white/[0.06] text-[var(--app-muted)]' },
  GO: { label: 'Top-up', className: 'border-sky-400/30 bg-sky-400/10 text-sky-300', icon: Coins },
  STARTER: { label: 'Starter', className: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', icon: Sparkles },
  PRO: { label: 'Pro', className: 'border-amber-400/30 bg-amber-400/10 text-amber-300', icon: Sparkles },
  PLUS: { label: 'Pro+', className: 'border-orange-400/30 bg-orange-400/10 text-orange-300', icon: Sparkles },
  INSTITUTION: { label: 'Inst.', className: 'border-indigo-400/30 bg-indigo-400/12 text-indigo-300', icon: Building2 },
};
const LEGACY_PLAN: Record<string, keyof typeof PLAN_BADGE> = { BUSINESS: 'PRO', PRO: 'PRO', STARTER: 'STARTER', PLUS: 'PLUS', ORGANIZATION: 'INSTITUTION', GO: 'GO' };

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  activeTab,
  setActiveTab,
  collapsed,
  setCollapsed,
  onOpenLoginModal = () => {},
  onOpenSettings = () => {},
  onOpenAdmin,
  onOpenLibrary,
  onOpenPublicLibrary,
  onOpenMark,
  onOpenAssignments,
  onOpenForms,
  onOpenBiz,
  onLogout = () => {},
  user = null,
  sessions = [],
  onLoadSession,
  onNewChat,
  onDeleteSession,
  isMobileOpen = false,
  onCloseMobile = () => {},
}) => {
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [query, setQuery] = useState('');
  const [mode, setModeState] = useState<SidebarMode>(readMode); const setMode = (m: SidebarMode) => { setModeState(m); saveMode(m); };
  const pins = usePins();
  const profileRef = useRef<HTMLDivElement>(null);

  // The mobile drawer always shows the full layout; "collapsed" only applies on desktop.
  const c = collapsed;

  useEffect(() => {
    if (!showProfileMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!profileRef.current?.contains(e.target as Node)) setShowProfileMenu(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setShowProfileMenu(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showProfileMenu]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupSessions(q ? sessions.filter((s) => s.title.toLowerCase().includes(q)) : sessions);
  }, [sessions, query]);

  // Same grey icons everywhere; only the page you are on is highlighted.
  const path = typeof window !== 'undefined' ? window.location.pathname : '/';
  const goTo = (href: string) => () => { window.location.href = href; };
  type NavItem = { label: string; icon: React.ElementType; onClick: () => void; active?: boolean };
  const navGroups: { title?: string; items: NavItem[] }[] = [
    { items: [
      ...(user ? [{ label: 'Learning', icon: GraduationCap, onClick: goTo('/learn?tab=tasks'), active: /^\/learn/.test(path) && /tab=tasks|tab=classes/.test(typeof window !== 'undefined' ? window.location.search : '') }] : []),
      ...(user ? [{ label: 'Dashboard', icon: LayoutDashboard, onClick: goTo('/dashboard'), active: /^\/dashboard/.test(path) }] : []),
      ...(user ? [{ label: 'Notebooks', icon: BookOpen, onClick: goTo('/notebooks'), active: /^\/notebooks/.test(path) }] : []),
      ...(user ? [{ label: '3D Lab', icon: Box, onClick: goTo('/lab'), active: /^\/lab/.test(path) }] : []),
      ...(user ? [{ label: 'Practice', icon: Target, onClick: goTo('/learn'), active: /^\/learn/.test(path) && !/tab=/.test(typeof window !== 'undefined' ? window.location.search : '') }] : []),
    ] },
    { title: 'Teaching', items: [
      ...(user && onOpenAssignments ? [{ label: 'Tasks', icon: ClipboardList, onClick: onOpenAssignments }] : []),
      ...(user && onOpenForms ? [{ label: 'Forms', icon: ClipboardCheck, onClick: onOpenForms }] : []),
      ...(user && onOpenMark ? [{ label: 'Mark', icon: PenLine, onClick: onOpenMark }] : []),
      ...(user ? [{ label: 'Results', icon: BarChart3, onClick: goTo('/exams'), active: /^\/exams/.test(path) }] : []),
      // MySEB and Ventures are not here unless the person added them in Settings → Connections.
      ...(user && pins.myseb ? [{ label: 'MySEB', icon: ShieldCheck, onClick: goTo('/ms'), active: /^\/(lecturer|ms)/.test(path) }] : []),
      ...(user && pins.profile ? [{ label: 'Bwenge4Profile', icon: UserRound, onClick: goTo('/profile'), active: /^\/profile\/?$/.test(path) }] : []),
      ...(user && pins.ventures && onOpenBiz ? [{ label: 'Bwenge4Biz', icon: Store, onClick: onOpenBiz }] : []),
    ] },
    { title: 'Files', items: [
      ...(user && onOpenLibrary ? [{ label: 'My files', icon: FolderOpen, onClick: onOpenLibrary }] : []),
      ...(user && onOpenPublicLibrary ? [{ label: 'Public library', icon: Library, onClick: onOpenPublicLibrary }] : []),
    ] },
  ].filter((g) => g.items.length);

  const go = (fn: () => void) => () => {
    fn();
    onCloseMobile();
  };

  const rowBase = `group/row relative flex items-center gap-3 rounded-lg text-[15px] lg:text-[13.5px] transition-colors duration-150 ${FOCUS_RING}`;
  const rowSize = c ? 'h-10 w-full px-3 lg:h-9 lg:w-10 lg:justify-center lg:px-0' : 'h-10 w-full px-3 lg:h-8';
  const label = c ? 'truncate lg:hidden' : 'truncate';
  const billing = useBillingMe(Boolean(user));
  // The badge follows the server's view of the plan (subscription, GO credits), falling back to the user record.
  const plan: PlanBadge = billing
    ? PLAN_BADGE[billing.plan] ?? PLAN_BADGE.FREE
    : PLAN_BADGE[LEGACY_PLAN[user?.subscription?.planType ?? ''] ?? 'FREE'];

  return (
    <aside
      aria-label="Main navigation"
      className={`bw-glass-side fixed lg:relative inset-y-0 left-0 z-50 flex flex-col h-dvh lg:h-[calc(100dvh-1.25rem)] lg:my-2.5 lg:ml-2.5 lg:rounded-2xl transition-[width,transform] duration-300 ease-in-out motion-reduce:transition-none border-r lg:border shrink-0 select-none ${
        isMobileOpen ? 'translate-x-0 shadow-2xl shadow-black/50 lg:shadow-none' : '-translate-x-full lg:translate-x-0'
      } ${c ? 'lg:w-[68px]' : 'lg:w-[272px]'} w-[86vw] max-w-[300px]`}
      style={{ backgroundColor: tokens.bgSidebar, borderColor: tokens.border }}
    >
      <div className={`flex h-full flex-col overflow-hidden ${c ? 'lg:overflow-visible' : ''} pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]`}>
        {/* Brand + collapse */}
        <div className={`flex h-16 shrink-0 items-center justify-between px-4 lg:h-14 ${c ? 'lg:justify-center lg:px-0' : ''}`}>
          <div className={`flex min-w-0 items-center gap-2.5 ${c ? 'lg:hidden' : ''}`}>
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-[10px] ring-1 ring-white/10 shadow-md shadow-black/30">
              <img src={logoUrl} alt="" className="h-full w-full object-cover" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-display text-[17px] font-medium tracking-tight text-white">Bwenge</div>
              
            </div>
          </div>

          <div className="group relative hidden lg:block">
            <button
              type="button"
              onClick={() => setCollapsed(!c)}
              className={`grid h-9 w-9 place-items-center rounded-lg text-[var(--app-faint)] transition-colors hover:bg-white/[0.06] hover:text-white ${FOCUS_RING}`}
              aria-label={c ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!c}
            >
              {c ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <CollapsedTip show={c} label="Expand sidebar" />
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            className={`grid h-11 w-11 place-items-center rounded-lg text-[var(--app-faint)] transition-colors hover:bg-white/[0.06] hover:text-white lg:hidden ${FOCUS_RING}`}
            aria-label="Close navigation drawer"
          >
            <X size={20} />
          </button>
        </div>

        {/* New chat */}
        <div className={`shrink-0 px-3 pb-1 ${c ? 'lg:flex lg:justify-center' : ''}`}>
          <div className="group relative w-full lg:w-auto">
            <button
              type="button"
              onClick={go(onNewChat)}
              aria-label="New chat"
              className={`bw-newchat ${rowBase} ${rowSize} ${c ? '' : 'lg:w-full'} font-medium text-white`}
            >
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--brand)] text-white shadow-sm shadow-[var(--brand)]/30"><SquarePen size={13} aria-hidden="true" /></span>
              <span className={label}>New chat</span>
            </button>
            <CollapsedTip show={c} label="New chat" />
          </div>
        </div>

        {/* Chat and Agents, as in Claude */}
        <div role="tablist" aria-label="Sidebar" className={`${c ? '' : 'bw-tabs'} shrink-0 mx-3 mb-2 mt-1 ${c ? 'lg:flex lg:flex-col lg:items-center lg:gap-1' : 'grid grid-cols-2 gap-1 rounded-xl p-[3px]'}`}>
          {([['chat', 'Chat', MessageSquare], ['agents', 'Agents', Bot]] as const).map(([id, text, Icon]) => (
            <div key={id} className="group relative">
              <button type="button" role="tab" aria-selected={mode === id} aria-label={text} title={c ? text : undefined} onClick={() => setMode(id)}
                className={`flex h-9 items-center justify-center gap-2 rounded-lg text-[13px] font-medium transition-colors ${FOCUS_RING} ${c ? 'w-full lg:w-10' : 'w-full'} ${mode === id ? 'bg-white/[0.09] text-white' : 'text-[var(--app-faint)] hover:bg-white/[0.04] hover:text-white'}`}>
                <Icon size={15} aria-hidden="true" /><span className={c ? 'lg:hidden' : ''}>{text}</span>
              </button>
              <CollapsedTip show={c} label={text} />
            </div>
          ))}
        </div>

        {/* Menu and recent chats scroll together, so recent chats always have room on short screens. */}
        <div className={`sidebar-scroll min-h-0 flex-1 overflow-y-auto ${c ? 'lg:overflow-visible' : ''}`}>
        {/* Workspace navigation, in groups: work, marking, files */}
        {mode === 'agents' && !c && <AgentsPanel onGo={onCloseMobile} />}
        {(mode === 'chat' || c) && <nav aria-label="Workspace" className={`shrink-0 px-3 ${c ? 'lg:flex lg:flex-col lg:items-center' : ''}`}>
          {navGroups.map((g, gi) => (
            <div key={g.title ?? 'main'} className={gi ? 'mt-3 lg:mt-2.5' : ''}>
              {g.title && <h3 className={`px-3 pb-0.5 text-[11px] font-medium text-[var(--app-faint)] lg:text-[11.5px] ${c ? 'lg:hidden' : ''}`}>{g.title}</h3>}
              {g.title && c && <div aria-hidden="true" className="mx-auto mb-1 hidden h-px w-6 bg-white/10 lg:block" />}
              <div className="space-y-0.5">
                {g.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.label} className="group relative w-full lg:w-auto">
                      <button
                        type="button"
                        onClick={go(item.onClick)}
                        aria-current={item.active ? 'page' : undefined}
                        aria-label={item.label}
                        title={c ? item.label : undefined}
                        className={`${rowBase} ${rowSize} ${c ? '' : 'lg:w-full'} ${
                          item.active ? 'bg-white/[0.07] font-medium text-white' : 'text-[var(--app-muted)] hover:bg-white/[0.04] hover:text-white'
                        }`}
                      >
                        {item.active && <span aria-hidden="true" className={`absolute top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[var(--brand)] ${c ? 'left-0 lg:-left-3' : '-left-3'}`} />}
                        <Icon size={17} className={`shrink-0 ${item.active ? 'text-[var(--brand)]' : 'text-[var(--app-faint)] group-hover/row:text-[var(--app-muted)]'}`} aria-hidden="true" />
                        <span className={label}>{item.label}</span>
                      </button>
                      <CollapsedTip show={c} label={item.label} />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>}

        {/* Chat history */}
        {mode === 'chat' && <div className={`mt-3 flex flex-col ${c ? 'lg:hidden' : ''}`}>
          {sessions.length > 0 ? (
            <>
              <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between px-6 pb-1 pt-1" style={{ backgroundColor: tokens.bgSidebar }}>
                <span className="text-[11px] font-medium text-[var(--app-faint)] lg:text-[11.5px]">Recents</span>
              </div>
              {sessions.length > 5 && (
                <div className="shrink-0 px-3 pb-2">
                  <label className="flex h-9 items-center gap-2 rounded-lg border border-white/[0.08] bg-black/20 px-2.5 text-[var(--app-faint)] focus-within:border-[var(--brand)]/50">
                    <Search size={14} aria-hidden="true" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search"
                      aria-label="Search chats"
                      className="min-w-0 flex-1 bg-transparent text-[13px] text-white placeholder:text-[var(--app-faint)]/70 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
                    />
                    {query && (
                      <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="grid h-6 w-6 place-items-center rounded text-[var(--app-faint)] hover:bg-white/[0.06] hover:text-white">
                        <X size={13} />
                      </button>
                    )}
                  </label>
                </div>
              )}
              <div className="px-3 pb-3">
                {groups.length === 0 && <p className="px-2 py-6 text-center text-xs text-[var(--app-faint)]">No chats match “{query}”.</p>}
                {groups.map((g) => (
                  // One flat list, newest first, as in Claude (the date is in the title tooltip's order).
                  <section key={g.label} aria-label={g.label}>
                    <ul className="space-y-px">
                      {g.items.map((s) => (
                        <li key={s.id} className="group/chat relative">
                          <button
                            type="button"
                            onClick={go(() => onLoadSession(s.id))}
                            title={s.title}
                            className={`flex h-10 w-full items-center rounded-lg px-3 text-left text-[14px] text-[var(--app-muted)] transition-colors hover:bg-white/[0.04] hover:text-white lg:h-8 lg:text-[13px] ${FOCUS_RING} ${
                              onDeleteSession ? 'pr-10 lg:pr-2 lg:group-hover/chat:pr-9 lg:group-focus-within/chat:pr-9' : ''
                            }`}
                          >
                            <span className="truncate">{s.title || 'Untitled chat'}</span>
                          </button>
                          {onDeleteSession && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteSession(s.id);
                              }}
                              aria-label={`Delete chat “${s.title}”`}
                              title="Delete chat"
                              className={`absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-[var(--app-faint)] transition-opacity hover:bg-rose-500/10 hover:text-rose-400 lg:h-7 lg:w-7 lg:opacity-0 lg:group-hover/chat:opacity-100 lg:focus:opacity-100 ${FOCUS_RING}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="px-6 pb-1 text-[11px] font-medium text-[var(--app-faint)] lg:text-[11.5px]">Recents</div>
              <p className="px-6 text-xs text-[var(--app-faint)]/80">Your chats will appear here.</p>
            </>
          )}
        </div>}
        </div>

        {/* Footer: the account (settings, admin, plan and sign-out are in its menu, as in Claude) */}
        <div className={`shrink-0 border-t px-3 pb-3 pt-2 ${c ? 'lg:flex lg:flex-col lg:items-center' : ''}`} style={{ borderColor: tokens.border }}>
          <div ref={profileRef} className="group relative w-full pt-1 lg:w-auto">
            {user ? (
              <button
                type="button"
                onClick={() => setShowProfileMenu((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={showProfileMenu}
                aria-label={`Account menu for ${user.name}`}
                className={`flex items-center gap-2.5 rounded-xl text-left transition-colors hover:bg-white/[0.05] ${FOCUS_RING} ${
                  showProfileMenu ? 'bg-white/[0.05]' : ''
                } ${c ? 'w-full p-2 lg:h-10 lg:w-10 lg:justify-center lg:p-0' : 'w-full p-2'}`}
              >
                <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-[#5DCAA5] to-[#1F3D35] text-[12px] font-semibold text-white ring-1 ring-white/10">
                  {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : initials(user.name || user.email)}
                </span>
                <span className={`min-w-0 flex-1 ${c ? 'lg:hidden' : ''}`}>
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium text-white">{user.name || user.email}</span>
                    <span title={`${plan.label} plan`} className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wide ${plan.className}`}>
                      {plan.icon && <plan.icon size={9} strokeWidth={2.5} aria-hidden="true" />}{plan.label}
                    </span>
                  </span>
                  <span className="block truncate text-[11.5px] text-[var(--app-faint)]">{user.email}</span>
                </span>
                <ChevronsUpDown size={15} className={`shrink-0 text-[var(--app-faint)] ${c ? 'lg:hidden' : ''}`} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={go(onOpenLoginModal)}
                aria-label="Sign in"
                className={`flex items-center justify-center gap-2 rounded-xl border border-white/10 text-sm font-medium text-white transition-colors hover:bg-white/[0.05] ${FOCUS_RING} ${
                  c ? 'h-11 w-full lg:h-10 lg:w-10' : 'h-11 w-full lg:h-10'
                }`}
              >
                <LogIn size={16} aria-hidden="true" />
                <span className={c ? 'lg:hidden' : ''}>Sign in</span>
              </button>
            )}
            {!showProfileMenu && <CollapsedTip show={c} label={user ? user.name || user.email : 'Sign in'} />}

            {user && showProfileMenu && (
              <div
                role="menu"
                className={`absolute bottom-full z-50 mb-2 w-64 overflow-hidden rounded-xl border border-white/10 bg-[var(--app-sunken)] p-1.5 shadow-2xl shadow-black/60 animate-in fade-in slide-in-from-bottom-2 duration-150 ${
                  c ? 'left-0 right-0 w-auto lg:bottom-0 lg:left-full lg:right-auto lg:mb-0 lg:ml-3 lg:w-60' : 'left-0 right-0 w-auto'
                }`}
              >
                <div className="px-2.5 pb-2 pt-1.5">
                  <div className="truncate text-[13px] font-medium text-white">{user.name}</div>
                  <div className="truncate text-xs text-[var(--app-faint)]">{user.email}</div>
                </div>
                {billing && (
                  <a href="/upgrade" role="menuitem" className="mx-1 mb-1 block rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-2 hover:bg-white/[0.06]">
                    <span className="flex items-center justify-between gap-2 text-[12px]">
                      <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-px text-[9.5px] font-bold uppercase ${plan.className}`}>{plan.icon && <plan.icon size={9} strokeWidth={2.5} aria-hidden="true" />}{billing.planName}</span>
                      <span className="font-semibold text-[var(--brand)]">{billing.plan !== 'FREE' && billing.plan !== 'GO' ? 'Manage' : 'Upgrade'}</span>
                    </span>
                    <span className="mt-1.5 block text-[11.5px] text-[var(--app-muted)]">{creditMeter(billing.usage).label}{billing.wallet > 0 ? ` · ${billing.wallet.toLocaleString('en-US')} top-up` : ''}</span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/[0.07]"><span className="block h-full rounded-full bg-[#5DCAA5]" style={{ width: `${(() => { const m = creditMeter(billing.usage); return m.limit ? Math.max(0, 100 - (m.used / m.limit) * 100) : 0; })()}%` }} /></span>
                  </a>
                )}
                <div className="my-1 border-t" style={{ borderColor: tokens.border }} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowProfileMenu(false);
                    onOpenSettings();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-[var(--app-muted)] transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  <Settings size={15} aria-hidden="true" /> Settings
                </button>
                {user.role === 'ADMIN' && onOpenAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowProfileMenu(false);
                      onOpenAdmin();
                      onCloseMobile();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-emerald-300 transition-colors hover:bg-emerald-400/[0.08]"
                  >
                    <Shield size={15} aria-hidden="true" /> Admin dashboard
                  </button>
                )}
                <div className="my-1 border-t" style={{ borderColor: tokens.border }} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowProfileMenu(false);
                    onLogout();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-rose-400 transition-colors hover:bg-rose-500/10"
                >
                  <LogOut size={15} aria-hidden="true" /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
