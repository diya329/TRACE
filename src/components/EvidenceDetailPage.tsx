import React, { useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  FileDown,
  Copy,
  Check,
  FileText,
} from 'lucide-react';
import type {
  EvidenceVerificationReport,
  FieldTest,
  OfficerUser,
  PresumptiveCategory,
  ReviewRecord,
} from '../types/trace';
import { traceApi } from '../lib/api';
import { exportEvidencePdf } from '../lib/pdfExport';
import { ResultLabel } from './DashboardPage';

interface EvidenceDetailPageProps {
  test: FieldTest;
  user: OfficerUser;
  agencyName: string;
  onBack: () => void;
  onTestUpdated: (updated: FieldTest) => void;
}

const EVENT_DISPLAY: Record<string, string> = {
  TEST_INITIATED: 'Test registered',
  IMAGE_CAPTURED: 'Reaction photograph captured',
  IMAGE_UPLOADED: 'Reaction photograph uploaded',
  IMAGE_ANALYSED: 'Colorimetric calibration completed',
  RESULT_GENERATED: 'Presumptive classification computed',
  RESULT_REVIEWED: 'Supervisor review recorded',
  EVIDENCE_SIGNED: 'Evidence sealed (Ed25519)',
  EVIDENCE_EXPORTED: 'Evidence packet exported',
  EVIDENCE_VERIFIED: 'Cryptographic integrity verified',
  OFFLINE_SYNCED: 'Offline draft synchronized',
};

const REVIEW_DISPLAY: Record<string, string> = {
  PENDING: 'Pending review',
  ACCEPTED: 'Accepted',
  FLAGGED: 'Flagged for supervisor',
  RETEST_REQUIRED: 'Retest required',
  SUPERVISOR_VERIFIED: 'Supervisor verified',
};

export const EvidenceDetailPage: React.FC<EvidenceDetailPageProps> = ({
  test,
  user,
  agencyName,
  onBack,
  onTestUpdated,
}) => {
  const [verification, setVerification] = useState<EvidenceVerificationReport | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const [reviewAction, setReviewAction] = useState<ReviewRecord['action']>('SUPERVISOR_VERIFIED');
  const [reviewedInterp, setReviewedInterp] = useState<PresumptiveCategory>(
    test.reviewedInterpretation || test.classification?.category || 'INCONCLUSIVE'
  );
  const [reviewNotes, setReviewNotes] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiErr, setGeminiErr] = useState('');

  const ev = test.evidenceRecord;
  const cls = test.classification;
  const cal = cls?.calibrationReport;
  const canReview = user.role === 'SUPERVISOR' || user.role === 'ADMIN';

  const handleVerify = async (simulateTamper = false) => {
    setError('');
    setVerifying(true);
    try {
      const res = await traceApi.verifyEvidence(test.testId, simulateTamper);
      setVerification(res.verification);
      const refreshed = await traceApi.getTest(test.testId);
      onTestUpdated(refreshed.test);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evidence verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleExportPdf = async () => {
    setError('');
    setExporting(true);
    try {
      const packet = await traceApi.exportEvidencePacket(test.testId);
      await exportEvidencePdf({
        test: packet.test,
        agencyName: packet.agencyName || agencyName,
        exportedAtUtc: packet.exportedAtUtc,
        verification,
      });
      onTestUpdated(packet.test);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmittingReview(true);
    try {
      const res = await traceApi.submitReview(test.testId, {
        action: reviewAction,
        reviewedInterpretation: reviewedInterp,
        notes: reviewNotes,
      });
      setReviewNotes('');
      onTestUpdated(res.test);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleGeminiNote = async () => {
    setGeminiErr('');
    setGeminiLoading(true);
    try {
      await traceApi.generateExplanation(test.testId);
      const refreshed = await traceApi.getTest(test.testId);
      onTestUpdated(refreshed.test);
    } catch (err) {
      setGeminiErr(err instanceof Error ? err.message : 'Explanation request failed.');
    } finally {
      setGeminiLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Institutional Dossier Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to ledger</span>
          </button>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-2xl sm:text-3xl font-semibold font-mono text-white tracking-tight">
              {test.testId}
            </h1>
            <span className="text-sm font-mono text-slate-400">{test.caseReference}</span>
            {test.isSimulated && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 font-mono text-[11px] font-semibold text-amber-300">
                DEMONSTRATION ONLY
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
            <span>{test.testType}</span>
            <span aria-hidden="true">·</span>
            <span>
              Officer {test.officerName} ({test.officerId})
            </span>
            <span aria-hidden="true">·</span>
            <span>{REVIEW_DISPLAY[test.reviewStatus] || test.reviewStatus}</span>
          </div>
        </div>

        {ev && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={verifying}
              onClick={() => void handleVerify(false)}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-[#090E18] font-semibold text-xs whitespace-nowrap cursor-pointer transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{verifying ? 'Verifying...' : 'Verify Evidence'}</span>
            </button>
            <button
              type="button"
              disabled={verifying}
              onClick={() => void handleVerify(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded border border-rose-500/35 hover:border-rose-400/60 bg-rose-950/20 text-rose-300 font-medium text-xs whitespace-nowrap cursor-pointer transition-colors"
              title="Flips a single byte during digest recomputation to demonstrate tamper detection"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Simulate Tamper</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded bg-[#F1F5F9] hover:bg-white disabled:opacity-50 text-[#090E18] font-semibold text-xs whitespace-nowrap cursor-pointer transition-colors"
            >
              <FileDown className="w-4 h-4" />
              <span>{exporting ? 'Generating...' : 'Export PDF'}</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs">
          {error}
        </div>
      )}

      {/* Live Cryptographic Verification Report */}
      {verification && (
        <section
          className={`border rounded overflow-hidden ${
            verification.recordIntegrity === 'VERIFIED'
              ? 'border-emerald-500/40 bg-emerald-950/15'
              : 'border-rose-500/45 bg-rose-950/20'
          }`}
        >
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              {verification.recordIntegrity === 'VERIFIED'
                ? 'Cryptographic verification passed'
                : 'Integrity failure detected — digest or signature mismatch'}
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {verification.verificationTimestamp}
            </span>
          </div>

          <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] border-b border-white/[0.08] text-xs">
            <div className="px-5 py-3.5">
              <dt className="text-slate-400">Image SHA-256</dt>
              <dd
                className={`font-mono font-semibold mt-1 ${
                  verification.imageIntegrity === 'VERIFIED' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {verification.imageIntegrity}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-400">Ed25519 Signature</dt>
              <dd
                className={`font-mono font-semibold mt-1 ${
                  verification.digitalSignature === 'VALID' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {verification.digitalSignature}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-400">Record Integrity</dt>
              <dd
                className={`font-mono font-semibold mt-1 ${
                  verification.recordIntegrity === 'VERIFIED' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {verification.recordIntegrity}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-400">Signing Key</dt>
              <dd className="font-mono text-slate-200 mt-1">{verification.signingKeyId}</dd>
            </div>
          </dl>

          <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <div className="font-medium text-slate-100">Cryptographic integrity</div>
              <p className="text-slate-400 mt-0.5 leading-relaxed">
                {verification.trustBoundaries.cryptographicIntegrity}
              </p>
            </div>
            <div>
              <div className="font-medium text-slate-100">Officer attestation</div>
              <p className="text-slate-400 mt-0.5 leading-relaxed">
                {verification.trustBoundaries.officerAttestation}
              </p>
            </div>
            <div>
              <div className="font-medium text-amber-300">
                GPS metadata (device-reported, not authenticated)
              </div>
              <p className="text-slate-400 mt-0.5 leading-relaxed">
                {verification.trustBoundaries.gpsMetadata}
              </p>
            </div>
            <div>
              <div className="font-medium text-amber-300">
                Device timestamp vs. server UTC receipt
              </div>
              <p className="text-slate-400 mt-0.5 leading-relaxed">
                {verification.trustBoundaries.deviceTimestamp}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Primary Two-Column Dossier Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 6 Columns: Photographic Exhibit + Colorimetric Analysis */}
        <div className="lg:col-span-6 space-y-8">
          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-white">Captured Colorimetric Exhibit</h2>
              <span className="text-xs font-mono text-slate-400">
                Kit {test.kitId} · Sample {test.sampleRef}
              </span>
            </div>

            <div className="border border-white/[0.08] rounded bg-[#090E18] overflow-hidden">
              {test.capturedImage?.dataUrl ? (
                <img
                  src={test.capturedImage.dataUrl}
                  alt={`Evidence photograph for ${test.testId}`}
                  referrerPolicy="no-referrer"
                  className="w-full object-contain max-h-[340px]"
                />
              ) : (
                <div className="h-52 flex items-center justify-center text-xs text-slate-500">
                  No photograph attached
                </div>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-4 pt-2 text-xs">
              <div>
                <dt className="text-slate-500">Kit manufacturer</dt>
                <dd className="text-slate-200 mt-0.5">{test.kitManufacturer}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Location &amp; source</dt>
                <dd className="text-slate-200 mt-0.5">
                  {test.locationLabel}{' '}
                  <span className="text-slate-500">
                    ({test.locationSource === 'GPS' ? 'Device GPS' : 'Manual fallback'})
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          {cls && cal && (
            <section className="pt-6 border-t border-white/[0.08] space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-sm font-semibold text-white">
                  Calibration &amp; Presumptive Classification
                </h2>
                <ResultLabel category={cls.category} confidence={cls.confidence} />
              </div>

              <dl className="grid grid-cols-2 gap-y-4 gap-x-6 py-4 border-y border-white/[0.08] text-xs">
                <div>
                  <dt className="text-slate-500">Automated presumptive call</dt>
                  <dd className="font-medium text-white mt-0.5">
                    {cls.category} ({cls.confidence.toFixed(1)}%)
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Supervisor interpretation</dt>
                  <dd className="font-medium text-[#20C4D8] mt-0.5">
                    {test.reviewedInterpretation || 'No override recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Calibration profile</dt>
                  <dd className="text-slate-200 mt-0.5">
                    {cls.profileName} · <span className="font-mono">{cls.profileVersion}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Calibrated CIELAB D65</dt>
                  <dd className="flex items-center gap-2 mt-0.5">
                    <span
                      className="w-3.5 h-3.5 rounded-[2px] border border-white/25 shrink-0"
                      style={{ backgroundColor: cal.calibratedReactionHex }}
                    />
                    <span className="font-mono text-slate-200 tabular-nums">
                      {cal.calibratedReactionHex} ({cal.calibratedReactionLab.join(', ')})
                    </span>
                  </dd>
                </div>
              </dl>

              <p className="text-xs text-slate-300 leading-relaxed">{cls.rationale}</p>

              {/* Optional Read-Only Scientific Documentation Note */}
              <div className="pt-4 border-t border-white/[0.07] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-300">
                    Scientific methodology note
                  </span>
                  {!cls.geminiAdvisory && (
                    <button
                      type="button"
                      disabled={geminiLoading}
                      onClick={() => void handleGeminiNote()}
                      className="inline-flex items-center gap-1.5 text-xs text-[#20C4D8] hover:text-white transition-colors cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{geminiLoading ? 'Drafting note...' : 'Draft methodology note'}</span>
                    </button>
                  )}
                </div>
                {geminiErr && <p className="text-xs text-rose-400">{geminiErr}</p>}
                {cls.geminiAdvisory && (
                  <p className="text-xs text-slate-300 leading-relaxed bg-[#0F1726] border border-white/[0.08] rounded p-3.5">
                    {cls.geminiAdvisory}
                  </p>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Right 6 Columns: Cryptographic Digests + Supervisor Review */}
        <div className="lg:col-span-6 lg:border-l lg:border-white/[0.08] lg:pl-8 space-y-8">
          <section className="space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-white">Cryptographic Evidence Seal</h2>
              <span
                className={`text-xs font-mono ${ev ? 'text-emerald-400' : 'text-amber-400'}`}
              >
                {ev ? 'Server signed' : 'Unsigned draft'}
              </span>
            </div>

            {ev ? (
              <div className="space-y-4">
                <div className="divide-y divide-white/[0.07] border-y border-white/[0.08]">
                  <DigestRow label="Original image SHA-256" value={ev.originalImageSha256} />
                  <DigestRow label="Calibrated digest SHA-256" value={ev.calibratedImageSha256} />
                  <DigestRow
                    label="Canonical payload SHA-256"
                    value={ev.signature.canonicalPayloadHash}
                  />
                  <DigestRow
                    label={`Ed25519 signature (${ev.signature.keyId})`}
                    value={ev.signature.signatureHex}
                  />
                </div>

                <dl className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <dt className="text-slate-500">Server signed UTC</dt>
                    <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
                      {ev.signature.signedAt}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Coordinates (device-reported)</dt>
                    <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
                      {ev.gpsLatitude !== null && ev.gpsLongitude !== null
                        ? `${ev.gpsLatitude.toFixed(5)}, ${ev.gpsLongitude.toFixed(5)}${
                            ev.gpsAccuracyMeters ? ` (±${ev.gpsAccuracyMeters}m)` : ''
                          }`
                        : 'Not recorded'}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                This test has not yet been finalized and signed on the server.
              </p>
            )}
          </section>

          {/* Supervisor Review Form */}
          {canReview && (
            <form
              onSubmit={handleSubmitReview}
              className="pt-6 border-t border-white/[0.08] space-y-4"
            >
              <div>
                <h2 className="text-sm font-semibold text-white">Supervisor Review</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Appends an auditable review entry while preserving the original automated call (
                  {cls?.category || 'PENDING'}).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs text-slate-400">Disposition</label>
                  <select
                    value={reviewAction}
                    onChange={(e) => setReviewAction(e.target.value as ReviewRecord['action'])}
                    className="w-full px-3 py-2 min-h-[40px] rounded bg-[#0F1726] border border-white/[0.12] text-white text-xs"
                  >
                    <option value="SUPERVISOR_VERIFIED">Supervisor verified</option>
                    <option value="ACCEPTED">Accepted</option>
                    <option value="FLAGGED">Flagged for further review</option>
                    <option value="RETEST_REQUIRED">Retest required</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs text-slate-400">Reviewed interpretation</label>
                  <select
                    value={reviewedInterp}
                    onChange={(e) => setReviewedInterp(e.target.value as PresumptiveCategory)}
                    className="w-full px-3 py-2 min-h-[40px] rounded bg-[#0F1726] border border-white/[0.12] text-white text-xs"
                  >
                    <option value="POSITIVE">Positive (presumptive)</option>
                    <option value="NEGATIVE">Negative (presumptive)</option>
                    <option value="INCONCLUSIVE">Inconclusive</option>
                    <option value="INVALID_IMAGE">Invalid image</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-slate-400">Review notes</label>
                <textarea
                  rows={2}
                  required
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Document visual check, calibration inspection, and laboratory referral..."
                  className="w-full px-3 py-2 rounded bg-[#0F1726] border border-white/[0.12] text-white placeholder-slate-500 text-xs focus:border-[#20C4D8]"
                />
              </div>

              <button
                type="submit"
                disabled={submittingReview}
                className="px-4 py-2 min-h-[40px] rounded bg-[#20C4D8] hover:bg-[#19B0C3] disabled:opacity-50 text-[#090E18] font-semibold text-xs cursor-pointer transition-colors"
              >
                {submittingReview ? 'Saving review...' : 'Record review'}
              </button>
            </form>
          )}

          {/* Review History */}
          {test.reviews.length > 0 && (
            <section className="pt-6 border-t border-white/[0.08] space-y-3">
              <h3 className="text-sm font-semibold text-white">Recorded Reviews</h3>
              <div className="divide-y divide-white/[0.07]">
                {test.reviews.map((rev) => (
                  <div key={rev.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-white">
                        {rev.reviewerName} ·{' '}
                        <span className="font-mono text-slate-400">{rev.reviewerOfficerId}</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {rev.createdAt.slice(0, 19).replace('T', ' ')}Z
                      </span>
                    </div>
                    <div className="text-slate-300">
                      {REVIEW_DISPLAY[rev.action] || rev.action} · Automated{' '}
                      <span className="font-mono">{rev.originalAutomatedResult}</span> · Reviewed{' '}
                      <span className="font-mono text-[#20C4D8]">{rev.reviewedInterpretation}</span>
                    </div>
                    <p className="text-slate-400">{rev.notes}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {test.fieldNotes && (
            <section className="pt-6 border-t border-white/[0.08] space-y-1.5">
              <h3 className="text-xs font-medium text-slate-400">Officer field notes</h3>
              <p className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                {test.fieldNotes}
              </p>
            </section>
          )}
        </div>
      </div>

      {/* Append-Only Chain of Custody Ledger */}
      <section className="pt-6 border-t border-white/[0.08] space-y-4">
        <div className="flex items-baseline justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Chain of Custody Timeline</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Append-only chronological audit trail; original evidence bytes are never overwritten.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {test.custodyEvents.length} events
          </span>
        </div>

        <div className="border border-white/[0.08] rounded bg-[#0F1726]/60 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-[11px] text-slate-400 bg-[#0C1320]">
                  <th className="py-2.5 px-4 font-medium">Event ID</th>
                  <th className="py-2.5 px-4 font-medium">Timestamp (UTC)</th>
                  <th className="py-2.5 px-4 font-medium">Event</th>
                  <th className="py-2.5 px-4 font-medium">Officer</th>
                  <th className="py-2.5 px-4 font-medium">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {test.custodyEvents.map((evt) => (
                  <tr key={evt.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {evt.id}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {evt.timestamp.slice(0, 19).replace('T', ' ')}Z
                    </td>
                    <td className="py-2.5 px-4 font-medium text-white whitespace-nowrap">
                      {EVENT_DISPLAY[evt.eventType] || evt.eventType}
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                      {evt.userName} ({evt.officerId})
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400 break-all">
                      {Object.entries(evt.metadata)
                        .map(([k, v]) => `${k}=${String(v)}`)
                        .join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <footer className="pt-4 border-t border-white/[0.07] text-xs text-slate-500">
        Presumptive field screening record only; does not replace accredited confirmatory laboratory
        testing.
      </footer>
    </div>
  );
};

const DigestRow: React.FC<{ label: string; value: string }> = ({ label, value }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="py-3 flex items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <div className="text-[11px] text-slate-400">{label}</div>
        <div className="font-mono text-[11px] text-slate-200 break-all select-all leading-relaxed">
          {value}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="p-1.5 text-slate-500 hover:text-white shrink-0 cursor-pointer transition-colors"
        aria-label={`Copy ${label}`}
        title="Copy value"
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
    </div>
  );
};
