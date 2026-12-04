import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ActivityLog } from '../types';

interface LogsViewProps {
  token: string;
  logs: ActivityLog[];
  onLogsCleared: () => void;
  onUnauthorized: () => void;
}

export const LogsView: React.FC<LogsViewProps> = ({
  token,
  logs,
  onLogsCleared,
  onUnauthorized,
}) => {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const filtered = logs.filter((entry) => {
    const matchesLevel = levelFilter === 'all' || entry.level === levelFilter;
    const matchesCat = categoryFilter === 'all' || entry.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      entry.message.toLowerCase().includes(q) ||
      (entry.details || '').toLowerCase().includes(q);
    return matchesLevel && matchesCat && matchesQuery;
  });

  const handleClear = async () => {
    setClearing(true);
    try {
      await apiRequest('/api/logs', {
        method: 'DELETE',
        token,
        onUnauthorized,
      });
      setConfirmClear(false);
      onLogsCleared();
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Controls */}
      <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 sm:gap-4">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search logs and error details..."
              className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#0D0E11] border border-zinc-200/60 dark:border-white/[0.05] overflow-x-auto max-w-full">
            {['all', 'info', 'success', 'warn', 'error'].map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  levelFilter === lvl
                    ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="w-full sm:w-auto min-h-[44px] px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
          >
            <option value="all">All Categories</option>
            <option value="bot">Bot Lifecycle</option>
            <option value="command">Commands</option>
            <option value="ai">AI Requests</option>
            <option value="auth">Authentication</option>
            <option value="system">System</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setConfirmClear(true)}
          className="min-h-[44px] w-full xl:w-auto px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
          <span>Clear Logs</span>
        </button>
      </div>

      {/* Logs List (Mobile Cards + Tablet/Desktop Table) */}
      <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl overflow-hidden">
        {/* Mobile Stacked Log Cards */}
        <div className="md:hidden divide-y divide-zinc-100 dark:divide-white/[0.05]">
          {filtered.map((entry) => {
            const hasDetails = Boolean(entry.details && entry.details.trim());
            const expanded = expandedId === entry.id;
            return (
              <div key={entry.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium capitalize">
                    <span
                      className={
                        entry.level === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : entry.level === 'warn'
                            ? 'text-amber-600 dark:text-amber-400'
                            : entry.level === 'success'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[#5865F2] dark:text-[#7C88FF]'
                      }
                    >
                      {entry.level}
                    </span>
                    <span className="text-zinc-400" aria-hidden="true">·</span>
                    <span className="text-zinc-600 dark:text-zinc-300">{entry.category}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-zinc-400 shrink-0">
                    {entry.created_at}
                  </span>
                </div>

                <p className="text-zinc-800 dark:text-zinc-200 break-words leading-relaxed">
                  {entry.message}
                </p>

                {hasDetails && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : entry.id)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {expanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      <span>{expanded ? 'Hide details' : 'Show details'}</span>
                    </button>
                    {expanded && (
                      <pre className="mt-2 p-3 rounded-xl bg-zinc-50 dark:bg-[#0B0C0F] border border-zinc-200/70 dark:border-white/[0.06] font-mono text-[11px] text-zinc-600 dark:text-zinc-300 overflow-x-auto whitespace-pre-wrap break-words">
                        {entry.details}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Tablet & Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200/80 dark:border-white/[0.06] text-xs text-zinc-500 dark:text-zinc-400">
                <th className="py-3 px-5 font-medium w-44">Timestamp</th>
                <th className="py-3 px-4 font-medium w-24">Level</th>
                <th className="py-3 px-4 font-medium w-28">Category</th>
                <th className="py-3 px-5 font-medium">Event Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-xs">
              {filtered.map((entry) => {
                const hasDetails = Boolean(entry.details && entry.details.trim());
                const expanded = expandedId === entry.id;
                return (
                  <React.Fragment key={entry.id}>
                    <tr
                      onClick={() => hasDetails && setExpandedId(expanded ? null : entry.id)}
                      className={`hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors ${
                        hasDetails ? 'cursor-pointer' : ''
                      }`}
                    >
                      <td className="py-3 px-5 font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                        {entry.created_at}
                      </td>
                      <td className="py-3 px-4 capitalize font-medium whitespace-nowrap">
                        <span
                          className={
                            entry.level === 'error'
                              ? 'text-red-600 dark:text-red-400'
                              : entry.level === 'warn'
                                ? 'text-amber-600 dark:text-amber-400'
                                : entry.level === 'success'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-[#5865F2] dark:text-[#7C88FF]'
                          }
                        >
                          {entry.level}
                        </span>
                      </td>
                      <td className="py-3 px-4 capitalize text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                        {entry.category}
                      </td>
                      <td className="py-3 px-5 text-zinc-800 dark:text-zinc-200">
                        <div className="flex items-start gap-2">
                          {hasDetails && (
                            <span className="mt-0.5 text-zinc-400 shrink-0">
                              {expanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </span>
                          )}
                          <span className="break-words">{entry.message}</span>
                        </div>
                      </td>
                    </tr>
                    {expanded && hasDetails && (
                      <tr className="bg-zinc-50 dark:bg-[#0B0C0F]">
                        <td colSpan={4} className="px-5 py-3">
                          <pre className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300 overflow-x-auto whitespace-pre-wrap">
                            {entry.details}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {filtered.length === 0 && (
          <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No matching activity logs found.
          </div>
        )}
      </div>

      {/* Clear Confirmation Modal */}
      {confirmClear && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-base">Clear all activity logs?</h3>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              This removes all historical startup, command execution, and error entries from SQLite. This action cannot be undone.
            </p>
            <div className="grid grid-cols-2 min-[420px]:flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={handleClear}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium cursor-pointer"
              >
                {clearing ? 'Clearing...' : 'Confirm Clear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
