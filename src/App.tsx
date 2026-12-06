import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  ChevronRight,
  Cpu,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
  Terminal,
  UserCog,
  UserPlus,
  X,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { apiRequest } from './lib/api';
import type {
  ActivityLog,
  AIProviderConfig,
  BotStatus,
  CommandSummary,
  NavSection,
} from './types';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { MessengerView } from './components/MessengerView';
import { CommandsView } from './components/CommandsView';
import { AIConfigView } from './components/AIConfigView';
import { BotSettingsView } from './components/BotSettingsView';
import { ModerationView } from './components/ModerationView';
import { CommunityHubView } from './components/CommunityHubView';
import { LogsView } from './components/LogsView';
import { AccountSettingsView } from './components/AccountSettingsView';
import { DocumentationView } from './components/DocumentationView';

interface NavGroup {
  label: string | null;
  items: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: 'welcome';
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [{ id: 'dashboard', label: 'Overview', icon: LayoutDashboard }],
  },
  {
    label: 'Management',
    items: [
      { id: 'settings', label: 'Bot Settings', icon: Bot, badge: 'welcome' },
      { id: 'moderation', label: 'Moderation & Rules', icon: ShieldAlert },
      { id: 'community', label: 'Community & Shield', icon: Sparkles },
      { id: 'logs', label: 'Activity Logs', icon: Activity },
    ],
  },
  {
    label: 'Tools',
    items: [
      { id: 'messenger', label: 'Messenger', icon: MessageCircle },
      { id: 'commands', label: 'Commands', icon: Terminal },
      { id: 'ai', label: 'AI Config', icon: Cpu },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'account', label: 'Account', icon: UserCog },
      { id: 'docs', label: 'Documentation', icon: BookOpen },
    ],
  },
];

const FLAT_NAV = NAV_GROUPS.flatMap((g) => g.items);

const TOKEN_STORAGE_KEY = 'sacred_auth_token';
const THEME_STORAGE_KEY = 'sacred_theme';
const NAV_STORAGE_KEY = 'sacred_active_nav';

function safeGetStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

export default function App() {
  const [dark, setDark] = useState(() => {
    const saved = safeGetStorage(THEME_STORAGE_KEY);
    return saved === null ? true : saved === 'dark';
  });
  const [token, setToken] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<{
    checked: boolean;
    setupRequired: boolean;
    envManaged: boolean;
  }>({ checked: false, setupRequired: false, envManaged: false });

  const [activeNav, setActiveNav] = useState<NavSection>(() => {
    const saved = safeGetStorage(NAV_STORAGE_KEY) as NavSection | null;
    return saved && FLAT_NAV.some((item) => item.id === saved) ? saved : 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const [botStatus, setBotStatus] = useState<BotStatus | null>(null);
  const [commands, setCommands] = useState<CommandSummary[]>([]);
  const [providers, setProviders] = useState<AIProviderConfig[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState('');

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    safeSetStorage(THEME_STORAGE_KEY, dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    safeSetStorage(NAV_STORAGE_KEY, activeNav);
  }, [activeNav]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setSearchFocused(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    const savedToken = safeGetStorage(TOKEN_STORAGE_KEY);
    apiRequest<{ setupRequired: boolean; envManaged: boolean; authenticated: boolean }>('/api/auth/status', {
      token: savedToken || undefined,
    })
      .then((res) => {
        if (savedToken && res.authenticated) {
          setToken(savedToken);
        } else if (savedToken && !res.authenticated) {
          safeSetStorage(TOKEN_STORAGE_KEY, null);
          setToken(null);
        }
        setAuthInfo({
          checked: true,
          setupRequired: res.setupRequired,
          envManaged: res.envManaged,
        });
      })
      .catch(() => {
        setAuthInfo({ checked: true, setupRequired: false, envManaged: false });
      });
  }, []);

  const handleUnauthorized = () => {
    safeSetStorage(TOKEN_STORAGE_KEY, null);
    setToken(null);
    setSocket((prev) => {
      prev?.disconnect();
      return null;
    });
  };

  const fetchInitialData = async (authToken: string) => {
    try {
      const [statusRes, cmdsRes, providersRes, logsRes] = await Promise.all([
        apiRequest<BotStatus>('/api/bot/status', { token: authToken, onUnauthorized: handleUnauthorized }),
        apiRequest<{ commands: CommandSummary[] }>('/api/commands', {
          token: authToken,
          onUnauthorized: handleUnauthorized,
        }),
        apiRequest<{ providers: AIProviderConfig[] }>('/api/ai/providers', {
          token: authToken,
          onUnauthorized: handleUnauthorized,
        }),
        apiRequest<{ logs: ActivityLog[] }>('/api/logs?limit=150', {
          token: authToken,
          onUnauthorized: handleUnauthorized,
        }),
      ]);
      setBotStatus(statusRes);
      setCommands(cmdsRes.commands);
      setProviders(providersRes.providers);
      setLogs(logsRes.logs);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to load workspace data.');
    }
  };

  useEffect(() => {
    if (!token) return;
    fetchInitialData(token);

    const s = io({
      path: '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    s.on('bot:status', (status: BotStatus) => {
      setBotStatus(status);
    });

    s.on('log:new', (entry: ActivityLog) => {
      setLogs((prev) => {
        if (prev.some((item) => item.id === entry.id)) return prev;
        return [entry, ...prev].slice(0, 250);
      });
    });

    setSocket(s);

    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [token]);

  const handleBotAction = async (action: 'connect' | 'disconnect' | 'restart') => {
    if (!token) return;
    setBusyAction(action);
    setGlobalError('');
    try {
      const updated = await apiRequest<BotStatus>(`/api/bot/${action}`, {
        method: 'POST',
        token,
        onUnauthorized: handleUnauthorized,
      });
      setBotStatus(updated);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : `Bot ${action} failed.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await apiRequest('/api/auth/logout', { method: 'POST', token }).catch(() => {});
    }
    handleUnauthorized();
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { pages: [], cmds: [] };
    const pages = FLAT_NAV.filter((p) => p.label.toLowerCase().includes(q)).slice(0, 4);
    const cmds = commands
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q)
      )
      .slice(0, 5);
    return { pages, cmds };
  }, [searchQuery, commands]);

  if (!authInfo.checked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F6F8] dark:bg-[#0D0E11] text-sm text-zinc-500">
        Loading Sacred AI Platform...
      </div>
    );
  }

  if (!token) {
    return (
      <AuthScreen
        setupRequired={authInfo.setupRequired}
        envManaged={authInfo.envManaged}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        onAuthenticated={(newToken) => {
          safeSetStorage(TOKEN_STORAGE_KEY, newToken);
          setAuthInfo((prev) => ({ ...prev, setupRequired: false }));
          setToken(newToken);
        }}
      />
    );
  }

  const activeTitle = FLAT_NAV.find((n) => n.id === activeNav)?.label || 'Overview';
  const botDisplayName = botStatus?.config.bot_name || 'Sacred AI';
  const isOnline = botStatus?.status === 'online';
  const isConnecting = botStatus?.status === 'connecting' || botStatus?.status === 'reconnecting';
  const isError = botStatus?.status === 'error';

  return (
    <div className="min-h-screen w-full flex bg-[#F5F6F8] dark:bg-[#0D0E11] text-zinc-900 dark:text-zinc-100 overflow-x-clip">
      {/* Mobile / Tablet Slide-out Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[1px] lg:hidden"
        />
      )}

      {/* Obsidian Sidebar Navigation */}
      <aside
        aria-label="Primary Navigation"
        className={`fixed lg:sticky top-0 left-0 z-50 h-dvh w-[264px] lg:w-[244px] bg-white dark:bg-[#111317] border-r border-zinc-200/80 dark:border-white/[0.06] flex flex-col shrink-0 transition-transform duration-200 ease-out ${
          mobileMenuOpen ? 'translate-x-0 shadow-2xl lg:shadow-none' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Top */}
        <div className="h-14 px-4 border-b border-zinc-200/80 dark:border-white/[0.06] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/src/assets/images/sacred_bot_avatar_1796389500584.jpg"
              alt={botDisplayName}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-white/10"
            />
            <span className="font-display font-bold text-sm tracking-tight truncate">
              {botDisplayName}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Workspace / Bot Summary Pill-Free Card */}
        <div className="px-3 pt-3 pb-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveNav('settings');
              setMobileMenuOpen(false);
            }}
            className="w-full px-3 py-2.5 rounded-xl bg-zinc-100/80 dark:bg-white/[0.04] hover:bg-zinc-200/70 dark:hover:bg-white/[0.07] border border-zinc-200/60 dark:border-white/[0.05] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isOnline
                    ? 'bg-emerald-500'
                    : isConnecting
                      ? 'bg-amber-500'
                      : isError
                        ? 'bg-red-500'
                        : 'bg-zinc-400'
                }`}
              />
              <span className="text-xs font-medium truncate">
                {botStatus?.botTag || botDisplayName}
              </span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 px-3 py-2 space-y-4 overflow-y-auto">
          {NAV_GROUPS.map((group, gIdx) => (
            <div key={group.label || `group-${gIdx}`} className="space-y-0.5">
              {group.label && (
                <p className="px-2.5 pb-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-500">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[40px] flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-zinc-200/80 text-zinc-950 dark:bg-white/[0.08] dark:text-white'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.04] hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#5865F2] dark:text-[#7C88FF]' : ''}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge === 'welcome' && (
                      <span
                        title={botStatus?.config.welcome_enabled ? 'Auto-Welcome Enabled' : 'Auto-Welcome Off'}
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          botStatus?.config.welcome_enabled ? 'bg-emerald-500' : 'bg-zinc-400/50'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Welcome Quick Card + Owner Footer */}
        <div className="p-3 space-y-2.5 border-t border-zinc-200/80 dark:border-white/[0.06] shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveNav('settings');
              setMobileMenuOpen(false);
            }}
            className="w-full p-2.5 rounded-xl bg-gradient-to-br from-[#5865F2]/12 via-[#5865F2]/5 to-transparent border border-[#5865F2]/20 hover:border-[#5865F2]/40 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <UserPlus className="w-3.5 h-3.5 text-[#5865F2] dark:text-[#7C88FF]" />
                <span>Welcome Greeter</span>
              </span>
              <span
                className={`text-[11px] font-medium ${
                  botStatus?.config.welcome_enabled
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {botStatus?.config.welcome_enabled ? 'On' : 'Off'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 truncate">
              Configure auto-join welcome cards
            </p>
          </button>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveNav('account');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <img
                src="/src/assets/images/owner_admin_avatar_1796389501191.jpg"
                alt="Bot Owner"
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover shrink-0 border border-zinc-200 dark:border-white/10"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">Owner</p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate capitalize">
                  {botStatus?.status || 'offline'}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 px-3 sm:px-6 bg-white/90 dark:bg-[#0D0E11]/90 backdrop-blur-md border-b border-zinc-200/80 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
          {/* Left: Hamburger + Breadcrumb */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[40px] min-w-[40px] -ml-1 flex items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                {botDisplayName}
              </span>
              <span className="hidden sm:inline text-zinc-400 dark:text-zinc-600" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-sm sm:text-[15px] tracking-tight truncate">
                {activeTitle}
              </h1>
            </div>
          </div>

          {/* Center: Working Quick-Jump Search */}
          <div ref={searchBoxRef} className="relative hidden md:block w-full max-w-xs lg:max-w-sm">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Search commands or pages..."
              aria-label="Search commands or pages"
              className="w-full h-9 pl-8 pr-12 rounded-lg bg-zinc-100 dark:bg-[#14161A] border border-zinc-200/70 dark:border-white/[0.06] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#5865F2]"
            />
            <span className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono text-zinc-400 dark:text-zinc-500 bg-white dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.06] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
              ⌘K
            </span>

            {searchFocused && searchQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-11 z-50 rounded-xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] shadow-xl p-2 space-y-1">
                {searchResults.pages.length === 0 && searchResults.cmds.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">
                    No matching commands or pages.
                  </p>
                ) : (
                  <>
                    {searchResults.pages.map((p) => {
                      const Icon = p.icon;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setActiveNav(p.id);
                            setSearchQuery('');
                            setSearchFocused(false);
                          }}
                          className="w-full px-2.5 py-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-white/[0.05] flex items-center justify-between text-xs text-left cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-medium">
                            <Icon className="w-3.5 h-3.5 text-[#5865F2]" />
                            <span>{p.label}</span>
                          </span>
                          <span className="text-[11px] text-zinc-400">Page</span>
                        </button>
                      );
                    })}
                    {searchResults.cmds.map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => {
                          setActiveNav('commands');
                          setSearchQuery('');
                          setSearchFocused(false);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-white/[0.05] flex items-center justify-between gap-2 text-xs text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Terminal className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <code className="font-mono font-semibold">/{c.name}</code>
                          <span className="text-zinc-500 dark:text-zinc-400 truncate">{c.description}</span>
                        </span>
                        <span className="text-[11px] text-zinc-400 shrink-0">Command</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Right: Live Status & Theme */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveNav('settings')}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.07] inline-flex items-center gap-2 text-xs whitespace-nowrap cursor-pointer hover:border-zinc-300 dark:hover:border-white/[0.14] transition-colors"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isOnline
                    ? 'bg-emerald-500'
                    : isConnecting
                      ? 'bg-amber-500'
                      : isError
                        ? 'bg-red-500'
                        : 'bg-zinc-400'
                }`}
              />
              <span className="font-medium capitalize text-zinc-800 dark:text-zinc-200">
                {isOnline ? 'Bot Online' : botStatus?.status || 'Offline'}
              </span>
              {isOnline && botStatus && botStatus.ping >= 0 && (
                <span className="hidden sm:inline font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  · {botStatus.ping}ms
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label="Toggle theme"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-zinc-100 dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.07] hover:bg-zinc-200/70 dark:hover:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-[1440px] w-full mx-auto min-w-0">
          {globalError && (
            <div className="mb-4 sm:mb-5 px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
              <span className="min-w-0 break-words">{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError('')}
                aria-label="Dismiss error"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-red-500 hover:text-red-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeNav === 'dashboard' && (
            <DashboardView
              botStatus={botStatus}
              commands={commands}
              logs={logs}
              busyAction={busyAction}
              onBotAction={handleBotAction}
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'messenger' && (
            <MessengerView
              token={token}
              socket={socket}
              providers={providers}
              defaultProvider={
                botStatus?.config.ai_provider && botStatus.config.ai_provider !== 'gemini'
                  ? botStatus.config.ai_provider
                  : providers[0]?.provider_key || 'chatgpt_mcp'
              }
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'commands' && (
            <CommandsView
              token={token}
              prefix={botStatus?.config.prefix ?? '!'}
              commands={commands}
              providers={providers}
              onCommandsUpdated={setCommands}
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'ai' && (
            <AIConfigView
              token={token}
              providers={providers}
              onProvidersUpdated={setProviders}
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'settings' && (
            <BotSettingsView
              token={token}
              botStatus={botStatus}
              providers={providers}
              busyAction={busyAction}
              onBotStatusChange={setBotStatus}
              onBotAction={handleBotAction}
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'moderation' && (
            <ModerationView
              token={token}
              socket={socket}
              botStatus={botStatus}
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'community' && (
            <CommunityHubView
              token={token}
              botStatus={botStatus}
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'logs' && (
            <LogsView
              token={token}
              logs={logs}
              onLogsCleared={() => {
                apiRequest<{ logs: ActivityLog[] }>('/api/logs?limit=150', {
                  token,
                  onUnauthorized: handleUnauthorized,
                }).then((d) => setLogs(d.logs));
              }}
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'account' && (
            <AccountSettingsView
              token={token}
              envManaged={authInfo.envManaged}
              dark={dark}
              onToggleTheme={() => setDark((d) => !d)}
              onLogout={handleLogout}
              onDatabaseReset={() => {
                apiRequest<{ logs: ActivityLog[] }>('/api/logs?limit=150', {
                  token,
                  onUnauthorized: handleUnauthorized,
                }).then((d) => setLogs(d.logs));
                apiRequest<{ commands: CommandSummary[] }>('/api/commands', {
                  token,
                  onUnauthorized: handleUnauthorized,
                }).then((d) => setCommands(d.commands));
              }}
              onUnauthorized={handleUnauthorized}
            />
          )}

          {activeNav === 'docs' && <DocumentationView />}
        </main>
      </div>
    </div>
  );
}
