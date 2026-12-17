import React, { useMemo } from 'react';
import {
  Plus,
  WifiOff,
  UploadCloud,
  ArrowUpRight,
  FileSearch,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type { AuditLogEntry, FieldTest, OfficerUser, OfflineDraftTest } from '../types/trace';

interface DashboardPageProps {
  user: OfficerUser;
  tests: FieldTest[];
  auditLogs: AuditLogEntry[];
  offlineDrafts: OfflineDraftTest[];
  isOnline: boolean;
  onStartNewTest: () => void;
  onSelectTest: (testId: string) => void;
  onSyncDrafts: () => void;
  onNavigate: (view: 'history' | 'map' | 'admin' | 'samples') => void;
}

const ACTION_LABELS: Record<string, string> = {
  TEST_INITIATED: 'Test registered',
  IMAGE_CAPTURED: 'Reaction image captured',
  IMAGE_UPLOADED: 'Reaction image uploaded',
  IMAGE_ANALYSED: 'Colorimetric calibration completed',
  RESULT_GENERATED: 'Presumptive classification computed',
  RESULT_REVIEWED: 'Supervisor review recorded',
  EVIDENCE_SIGNED: 'Evidence sealed with Ed25519',
  EVIDENCE_FINALIZED: 'Evidence sealed with Ed25519',
  EVIDENCE_EXPORTED: 'Evidence packet exported',
  EVIDENCE_VERIFIED: 'Cryptographic integrity verified',
  OFFLINE_SYNCED: 'Offline draft synchronized',
  LOGIN_SUCCESS: 'Officer session started',
  SIGNING_KEY_ROTATED: 'Signing key rotated',
  SETTINGS_UPDATED: 'System policy updated',
};

function humanizeAction(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  return action
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

const ROLE_DISPLAY: Record<string, string> = {
  FIELD_OFFICER: 'Field Officer',
  SUPERVISOR: 'Supervising Officer',
  ADMIN: 'Administrator',
};

export const DashboardPage: React.FC<DashboardPageProps> = ({
  user,
  tests,
  auditLogs,
  offlineDrafts,
  isOnline,
  onStartNewTest,
  onSelectTest,
  onSyncDrafts,
  onNavigate,
}) => {
  const stats = useMemo(() => {
    const total = tests.length;
    const positive = tests.filter((t) => t.classification?.category === 'POSITIVE').length;
    const negative = tests.filter((t) => t.classification?.category === 'NEGATIVE').length;
    const inconclusive = tests.filter(
      (t) =>
        t.classification?.category === 'INCONCLUSIVE' ||
        t.classification?.category === 'INVALID_IMAGE'
    ).length;
    const pendingReviews = tests.filter(
      (t) =>
        t.reviewStatus === 'PENDING' ||
        t.reviewStatus === 'FLAGGED' ||
        t.reviewStatus === 'RETEST_REQUIRED'
    ).length;
    return { total, positive, negative, inconclusive, pendingReviews };
  }, [tests]);

  const dateDistribution = useMemo(() => {
    const counts: Record<
      string,
      { date: string; Positive: number; Negative: number; Inconclusive: number }
    > = {};
    for (const t of tests) {
      const day = t.registeredAtUtc.slice(0, 10);
      if (!counts[day]) {
        counts[day] = { date: day.slice(5), Positive: 0, Negative: 0, Inconclusive: 0 };
      }
      const cat = t.classification?.category;
      if (cat === 'POSITIVE') counts[day].Positive += 1;
      else if (cat === 'NEGATIVE') counts[day].Negative += 1;
      else counts[day].Inconclusive += 1;
    }
    return Object.entries(counts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [tests]);

  const categoryBreakdown = useMemo(() => {
    const total = Math.max(1, tests.length);
    const items = [
      {
        key: 'POSITIVE',
        label: 'Positive presumptive',
        count: stats.positive,
        color: '#E11D48',
        textClass: 'text-rose-400',
      },
      {
        key: 'NEGATIVE',
        label: 'Negative presumptive',
        count: stats.negative,
        color: '#10B981',
        textClass: 'text-emerald-400',
      },
      {
        key: 'INCONCLUSIVE',
        label: 'Inconclusive / invalid',
        count: stats.inconclusive,
        color: '#D97706',
        textClass: 'text-amber-400',
      },
    ];
    return items.map((item) => ({
      ...item,
      pct: tests.length > 0 ? Math.round((item.count / total) * 100) : 0,
    }));
  }, [tests.length, stats]);

  const recentActivity = useMemo(() => {
    if (auditLogs.length > 0) return auditLogs.slice(0, 6);
    const derived = tests
      .flatMap((t) =>
        t.custodyEvents.map((e) => ({
          id: e.id,
          timestamp: e.timestamp,
          officerId: e.officerId,
          userName: e.userName,
          action: e.eventType,
          targetId: e.testId,
          details: `${e.testId}`,
        }))
      )
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return derived.slice(0, 6);
  }, [auditLogs, tests]);

  return (
    <div className="space-y-8">
      {/* Header Row: Clean Context + Single Primary Focal CTA */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
            <span className="text-slate-200 font-medium">{user.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-300">{user.officerId}</span>
            <span aria-hidden="true">·</span>
            <span>{ROLE_DISPLAY[user.role] || user.role}</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400">Active</span>
            {user.isDemoAccount && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400/90">Demo account</span>
              </>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-white tracking-tight">
            Operational Overview
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('samples')}
            className="px-3.5 py-2.5 min-h-[42px] rounded border border-white/[0.12] hover:border-[#20C4D8]/60 text-slate-200 hover:text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            Sample Gallery
          </button>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="px-3.5 py-2.5 min-h-[42px] rounded border border-white/[0.12] hover:border-white/[0.24] text-slate-200 hover:text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            Field Map
          </button>
          <button
            type="button"
            onClick={onStartNewTest}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded bg-[#20C4D8] hover:bg-[#19B0C3] text-[#090E18] font-semibold text-xs tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>START NEW FIELD TEST</span>
          </button>
        </div>
      </div>

      {/* Offline Draft Queue Notice */}
      {offlineDrafts.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 rounded bg-amber-950/30 border border-amber-500/35">
          <div className="flex items-start gap-3">
            <WifiOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-amber-200">
                {offlineDrafts.length} offline draft{offlineDrafts.length > 1 ? 's' : ''} awaiting
                server synchronization (unsigned)
              </div>
              <p className="text-xs text-amber-200/75">
                Local drafts remain unsigned until synchronized and sealed with a server Ed25519
                key.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!isOnline}
            onClick={onSyncDrafts}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[40px] rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#090E18] font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>{isOnline ? 'Sync Drafts' : 'Waiting for Network'}</span>
          </button>
        </div>
      )}

      {/* Unified Architectural KPI Ledger Strip (Zero Floating Box Clones) */}
      <section
        aria-label="Operational metrics"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border-y border-white/[0.09] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] bg-[#0F1726]/80"
      >
        <div className="px-5 py-5 space-y-1.5">
          <div className="text-xs text-slate-400">Total Tests Conducted</div>
          <div className="text-3xl font-semibold font-mono tabular-nums text-white tracking-tight">
            {stats.total}
          </div>
          <div className="text-[11px] text-slate-500">Records in active role scope</div>
        </div>

        <div className="px-5 py-5 space-y-1.5">
          <div className="text-xs text-slate-400">Positive Presumptive</div>
          <div className="text-3xl font-semibold font-mono tabular-nums text-rose-400 tracking-tight">
            {stats.positive}
          </div>
          <div className="text-[11px] text-slate-500">Lab confirmation required</div>
        </div>

        <div className="px-5 py-5 space-y-1.5">
          <div className="text-xs text-slate-400">Negative Presumptive</div>
          <div className="text-3xl font-semibold font-mono tabular-nums text-emerald-400 tracking-tight">
            {stats.negative}
          </div>
          <div className="text-[11px] text-slate-500">Matched control band</div>
        </div>

        <div className="px-5 py-5 space-y-1.5">
          <div className="text-xs text-slate-400">Inconclusive / Invalid</div>
          <div className="text-3xl font-semibold font-mono tabular-nums text-amber-400 tracking-tight">
            {stats.inconclusive}
          </div>
          <div className="text-[11px] text-slate-500">Flagged for review or retest</div>
        </div>

        <div className="px-5 py-5 space-y-1.5 col-span-2 sm:col-span-1">
          <div className="text-xs text-slate-400">Pending Reviews</div>
          <div className="text-3xl font-semibold font-mono tabular-nums text-[#20C4D8] tracking-tight">
            {stats.pendingReviews}
          </div>
          <div className="text-[11px] text-slate-500">Awaiting supervisor sign-off</div>
        </div>
      </section>

      {/* Primary Asymmetric Workspace: Live Evidence Ledger (8 cols) + Analytical & Custody Rail (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 8 Columns: Recently Conducted Evidence Ledger */}
        <section className="lg:col-span-8 space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">Recently Conducted Tests</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Inspect calibration profiles, observed chromatic swatches, and Ed25519 verification
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-[#20C4D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>All records</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="border border-white/[0.08] rounded bg-[#0F1726]/70 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] text-slate-400 bg-[#0C1320]">
                    <th className="py-2.5 px-4 font-medium">Sample &amp; Test ID</th>
                    <th className="py-2.5 px-4 font-medium">Case &amp; Officer</th>
                    <th className="py-2.5 px-4 font-medium">Presumptive Call</th>
                    <th className="py-2.5 px-4 font-medium">Attestation</th>
                    <th className="py-2.5 px-4 font-medium text-right">UTC Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {tests.slice(0, 7).map((t) => {
                    const cat = t.classification?.category || 'PENDING';
                    const swatchHex = t.classification?.calibrationReport?.calibratedReactionHex;
                    return (
                      <tr
                        key={t.testId}
                        onClick={() => onSelectTest(t.testId)}
                        className="hover:bg-white/[0.03] transition-colors cursor-pointer group"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-8 rounded-sm overflow-hidden bg-[#090E18] border border-white/[0.1] shrink-0">
                              {t.capturedImage?.dataUrl ? (
                                <img
                                  src={t.capturedImage.dataUrl}
                                  alt={`Captured reaction for ${t.testId}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[9px] font-mono text-slate-500">
                                  IMG
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-mono font-medium text-white group-hover:text-[#20C4D8] transition-colors tabular-nums">
                                {t.testId}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                                {t.testType}
                                {t.isSimulated ? ' · DEMONSTRATION ONLY' : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-slate-200">{t.caseReference}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {t.officerName} · {t.officerId}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            {swatchHex && (
                              <span
                                className="w-3 h-3 rounded-[2px] border border-white/25 shrink-0"
                                style={{ backgroundColor: swatchHex }}
                                title={`Calibrated reaction hex ${swatchHex}`}
                              />
                            )}
                            <ResultLabel
                              category={cat}
                              confidence={t.classification?.confidence}
                            />
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {t.evidenceRecord ? (
                            <span className="text-emerald-400 font-mono text-[11px]">
                              Ed25519 · {t.evidenceRecord.signature.keyId.slice(-6)}
                            </span>
                          ) : (
                            <span className="text-amber-400 text-[11px]">Unsigned draft</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {t.registeredAtUtc.slice(0, 10)}
                        </td>
                      </tr>
                    );
                  })}
                  {tests.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-sm text-slate-400">
                        <FileSearch className="w-5 h-5 mx-auto mb-2 text-slate-500" />
                        No field tests recorded yet. Start a field test to generate a signed
                        evidence record.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Daily Screening Distribution Chart (Clean Hairline Framing) */}
          <div className="pt-2 space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-white">Screening Volume by Date (UTC)</h3>
              <div className="flex items-center gap-4 text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 bg-rose-500 inline-block" />
                  Positive
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 bg-emerald-500 inline-block" />
                  Negative
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 bg-amber-500 inline-block" />
                  Inconclusive
                </span>
              </div>
            </div>
            <div className="h-52 w-full border border-white/[0.08] rounded bg-[#0F1726]/60 p-4">
              {dateDistribution.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dateDistribution}
                    margin={{ top: 6, right: 8, left: -24, bottom: 0 }}
                    barSize={20}
                  >
                    <CartesianGrid
                      stroke="rgba(148,163,184,0.1)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                      contentStyle={{
                        backgroundColor: '#090E18',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: '4px',
                        color: '#F1F5F9',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="Positive" stackId="a" fill="#E11D48" />
                    <Bar dataKey="Negative" stackId="a" fill="#10B981" />
                    <Bar dataKey="Inconclusive" stackId="a" fill="#D97706" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  No recorded tests yet.
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right 4 Columns: Analytical Breakdown & Custody Activity Rail */}
        <aside className="lg:col-span-4 lg:border-l lg:border-white/[0.08] lg:pl-7 space-y-8">
          {/* Proportional Outcome Breakdown */}
          <div className="space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-white">Result Category Distribution</h2>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                n = {stats.total}
              </span>
            </div>

            {/* Precision Stacked Ratio Bar */}
            <div className="h-2 w-full bg-white/[0.06] overflow-hidden flex rounded-[1px]">
              {categoryBreakdown.map((item) =>
                item.count > 0 ? (
                  <div
                    key={item.key}
                    style={{
                      width: `${(item.count / Math.max(1, stats.total)) * 100}%`,
                      backgroundColor: item.color,
                    }}
                    title={`${item.label}: ${item.count}`}
                  />
                ) : null
              )}
            </div>

            <div className="divide-y divide-white/[0.06]">
              {categoryBreakdown.map((item) => (
                <div
                  key={item.key}
                  className="py-2.5 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-2 h-2 rounded-[1px] shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-slate-300">{item.label}</span>
                  </div>
                  <div className="font-mono tabular-nums flex items-center gap-3">
                    <span className="text-white font-medium">{item.count}</span>
                    <span className="text-slate-500 w-9 text-right">{item.pct}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Recent Officer & Custody Activity Feed */}
          <div className="space-y-4 pt-6 border-t border-white/[0.08]">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-white">Recent Officer Activity</h2>
              {user.role === 'ADMIN' && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="text-xs text-slate-400 hover:text-[#20C4D8] transition-colors cursor-pointer"
                >
                  Audit log →
                </button>
              )}
            </div>

            <ol className="relative border-l border-white/[0.1] ml-1.5 space-y-5 pl-4">
              {recentActivity.map((item) => (
                <li key={item.id} className="relative space-y-0.5">
                  <span className="absolute -left-[20.5px] top-1.5 w-2 h-2 rounded-full bg-[#20C4D8]/80 ring-4 ring-[#0B111C]" />
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-100">
                      {humanizeAction(item.action)}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                      {item.timestamp.slice(11, 16)} UTC
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                    {item.details}
                  </p>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {item.officerId} · {item.userName}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>

      {/* Quiet Presumptive Notice */}
      <footer className="pt-5 border-t border-white/[0.07] text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>
          Presumptive field screening documentation only; results are not confirmatory laboratory
          findings.
        </span>
        <span className="font-mono text-[11px] text-slate-500">
          Demo-labelled entries are synthetic evaluation records.
        </span>
      </footer>
    </div>
  );
};

export const ResultLabel: React.FC<{
  category: string;
  confidence?: number;
}> = ({ category, confidence }) => {
  const conf =
    typeof confidence === 'number' ? (
      <span className="font-mono tabular-nums text-slate-400 font-normal">
        {confidence.toFixed(1)}%
      </span>
    ) : null;

  if (category === 'POSITIVE') {
    return (
      <div className="inline-flex items-baseline gap-2 text-xs font-medium text-rose-400 whitespace-nowrap">
        <span>Positive</span>
        {conf}
      </div>
    );
  }
  if (category === 'NEGATIVE') {
    return (
      <div className="inline-flex items-baseline gap-2 text-xs font-medium text-emerald-400 whitespace-nowrap">
        <span>Negative</span>
        {conf}
      </div>
    );
  }
  if (category === 'INVALID_IMAGE') {
    return (
      <div className="inline-flex items-baseline gap-2 text-xs font-medium text-rose-300 whitespace-nowrap">
        <span>Invalid image</span>
      </div>
    );
  }
  if (category === 'INCONCLUSIVE') {
    return (
      <div className="inline-flex items-baseline gap-2 text-xs font-medium text-amber-400 whitespace-nowrap">
        <span>Inconclusive</span>
        {conf}
      </div>
    );
  }
  return (
    <div className="inline-flex items-baseline gap-2 text-xs font-medium text-slate-400 whitespace-nowrap">
      <span>Pending</span>
    </div>
  );
};
