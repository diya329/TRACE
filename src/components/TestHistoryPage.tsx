import React, { useMemo, useState } from 'react';
import { Search, FileDown, RotateCcw } from 'lucide-react';
import type { FieldTest } from '../types/trace';
import { traceApi } from '../lib/api';
import { exportEvidencePdf } from '../lib/pdfExport';
import { ResultLabel } from './DashboardPage';

interface TestHistoryPageProps {
  tests: FieldTest[];
  agencyName: string;
  initialReviewFilter?: string;
  onSelectTest: (testId: string) => void;
  onTestUpdated: (updated: FieldTest) => void;
}

const REVIEW_DISPLAY: Record<string, string> = {
  PENDING: 'Pending review',
  ACCEPTED: 'Accepted',
  FLAGGED: 'Flagged',
  RETEST_REQUIRED: 'Retest required',
  SUPERVISOR_VERIFIED: 'Supervisor verified',
};

export const TestHistoryPage: React.FC<TestHistoryPageProps> = ({
  tests,
  agencyName,
  initialReviewFilter = 'ALL',
  onSelectTest,
  onTestUpdated,
}) => {
  const [testIdQuery, setTestIdQuery] = useState('');
  const [officerQuery, setOfficerQuery] = useState('');
  const [caseQuery, setCaseQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const [resultFilter, setResultFilter] = useState('ALL');
  const [reviewFilter, setReviewFilter] = useState(initialReviewFilter);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exportingId, setExportingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return tests.filter((t) => {
      if (testIdQuery && !t.testId.toLowerCase().includes(testIdQuery.toLowerCase())) return false;
      if (
        officerQuery &&
        !t.officerId.toLowerCase().includes(officerQuery.toLowerCase()) &&
        !t.officerName.toLowerCase().includes(officerQuery.toLowerCase())
      ) {
        return false;
      }
      if (caseQuery && !t.caseReference.toLowerCase().includes(caseQuery.toLowerCase())) {
        return false;
      }
      if (locationQuery && !t.locationLabel.toLowerCase().includes(locationQuery.toLowerCase())) {
        return false;
      }
      if (resultFilter !== 'ALL' && (t.classification?.category || 'PENDING') !== resultFilter) {
        return false;
      }
      if (reviewFilter !== 'ALL' && t.reviewStatus !== reviewFilter) {
        return false;
      }
      if (dateFrom && t.registeredAtUtc.slice(0, 10) < dateFrom) return false;
      if (dateTo && t.registeredAtUtc.slice(0, 10) > dateTo) return false;
      return true;
    });
  }, [
    tests,
    testIdQuery,
    officerQuery,
    caseQuery,
    locationQuery,
    resultFilter,
    reviewFilter,
    dateFrom,
    dateTo,
  ]);

  const handleQuickExport = async (e: React.MouseEvent, testId: string) => {
    e.stopPropagation();
    setExportingId(testId);
    try {
      const packet = await traceApi.exportEvidencePacket(testId);
      await exportEvidencePdf({
        test: packet.test,
        agencyName: packet.agencyName || agencyName,
        exportedAtUtc: packet.exportedAtUtc,
      });
      onTestUpdated(packet.test);
    } finally {
      setExportingId(null);
    }
  };

  const hasActiveFilters =
    Boolean(testIdQuery || officerQuery || caseQuery || locationQuery || dateFrom || dateTo) ||
    resultFilter !== 'ALL' ||
    reviewFilter !== 'ALL';

  const resetFilters = () => {
    setTestIdQuery('');
    setOfficerQuery('');
    setCaseQuery('');
    setLocationQuery('');
    setResultFilter('ALL');
    setReviewFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            {initialReviewFilter === 'PENDING' ? 'Supervisor Review Queue' : 'Evidence Ledger'}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Search field screening records across test ID, officer, case reference, date window,
            presumptive call, and location.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="font-mono text-slate-400 tabular-nums">
            {filtered.length} / {tests.length} records
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-[#20C4D8] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Hairline Filter Strip (No Heavy Nested Card Wrapper) */}
      <div className="py-4 border-y border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
          <input
            type="text"
            value={testIdQuery}
            onChange={(e) => setTestIdQuery(e.target.value)}
            placeholder="Test ID (TR-2026...)"
            className="w-full pl-8 pr-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-white placeholder-slate-500 text-xs font-mono focus:border-[#20C4D8]"
          />
        </div>
        <input
          type="text"
          value={officerQuery}
          onChange={(e) => setOfficerQuery(e.target.value)}
          placeholder="Officer ID or name"
          className="w-full px-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-white placeholder-slate-500 text-xs focus:border-[#20C4D8]"
        />
        <input
          type="text"
          value={caseQuery}
          onChange={(e) => setCaseQuery(e.target.value)}
          placeholder="Case / FIR reference"
          className="w-full px-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-white placeholder-slate-500 text-xs font-mono focus:border-[#20C4D8]"
        />
        <input
          type="text"
          value={locationQuery}
          onChange={(e) => setLocationQuery(e.target.value)}
          placeholder="Location description"
          className="w-full px-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-white placeholder-slate-500 text-xs focus:border-[#20C4D8]"
        />
        <select
          value={resultFilter}
          onChange={(e) => setResultFilter(e.target.value)}
          className="w-full px-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-slate-200 text-xs"
        >
          <option value="ALL">All presumptive outcomes</option>
          <option value="POSITIVE">Positive presumptive</option>
          <option value="NEGATIVE">Negative presumptive</option>
          <option value="INCONCLUSIVE">Inconclusive</option>
          <option value="INVALID_IMAGE">Invalid image</option>
        </select>
        <select
          value={reviewFilter}
          onChange={(e) => setReviewFilter(e.target.value)}
          className="w-full px-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-slate-200 text-xs"
        >
          <option value="ALL">All review states</option>
          <option value="PENDING">Pending review</option>
          <option value="FLAGGED">Flagged</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="SUPERVISOR_VERIFIED">Supervisor verified</option>
          <option value="RETEST_REQUIRED">Retest required</option>
        </select>
        <input
          type="date"
          aria-label="Date from"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="w-full px-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-slate-200 text-xs font-mono"
        />
        <input
          type="date"
          aria-label="Date to"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="w-full px-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-slate-200 text-xs font-mono"
        />
      </div>

      {/* High-Density Evidence Table */}
      <div className="border border-white/[0.08] rounded bg-[#0F1726]/70 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] text-slate-400 bg-[#0C1320]">
                <th className="py-2.5 px-4 font-medium">Sample &amp; Test ID</th>
                <th className="py-2.5 px-4 font-medium">Timestamp (UTC)</th>
                <th className="py-2.5 px-4 font-medium">Officer</th>
                <th className="py-2.5 px-4 font-medium">Case Reference</th>
                <th className="py-2.5 px-4 font-medium">Presumptive Call</th>
                <th className="py-2.5 px-4 font-medium">Review</th>
                <th className="py-2.5 px-4 font-medium">Signature</th>
                <th className="py-2.5 px-4 font-medium text-right">Export</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {filtered.map((t) => {
                const swatchHex = t.classification?.calibrationReport?.calibratedReactionHex;
                return (
                  <tr
                    key={t.testId}
                    onClick={() => onSelectTest(t.testId)}
                    className="hover:bg-white/[0.03] transition-colors cursor-pointer group"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-7 rounded-sm overflow-hidden bg-[#090E18] border border-white/[0.1] shrink-0">
                          {t.capturedImage?.dataUrl ? (
                            <img
                              src={t.capturedImage.dataUrl}
                              alt={`Exhibit ${t.testId}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div>
                          <span className="font-mono text-white font-medium group-hover:text-[#20C4D8] transition-colors">
                            {t.testId}
                          </span>
                          {t.isSimulated && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 font-mono text-[10px] font-semibold text-amber-300">
                              DEMONSTRATION ONLY
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {t.registeredAtUtc.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-slate-200">{t.officerName}</div>
                      <div className="font-mono text-slate-500 text-[11px]">{t.officerId}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-200 whitespace-nowrap">
                      {t.caseReference}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {swatchHex && (
                          <span
                            className="w-2.5 h-2.5 rounded-[2px] border border-white/25 shrink-0"
                            style={{ backgroundColor: swatchHex }}
                          />
                        )}
                        <ResultLabel
                          category={t.classification?.category || 'PENDING'}
                          confidence={t.classification?.confidence}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {REVIEW_DISPLAY[t.reviewStatus] || t.reviewStatus}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px]">
                      {t.evidenceRecord ? (
                        <span className="text-emerald-400">
                          {t.evidenceRecord.signature.keyId.slice(-7)}
                        </span>
                      ) : (
                        <span className="text-amber-400">Unsigned</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {t.evidenceRecord ? (
                        <button
                          type="button"
                          disabled={exportingId === t.testId}
                          onClick={(e) => void handleQuickExport(e, t.testId)}
                          className="inline-flex items-center gap-1.5 text-slate-400 hover:text-white cursor-pointer"
                          title="Export Evidence PDF"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          <span>{exportingId === t.testId ? '...' : 'PDF'}</span>
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    No test records match your current filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
