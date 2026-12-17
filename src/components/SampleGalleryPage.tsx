import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowRight,
  Eye,
  X,
  FlaskConical,
  Sliders,
} from 'lucide-react';
import type {
  ClassificationProfile,
  ClassificationResult,
  DemonstrationSample,
  ReferenceCardConfig,
  SampleDatasetCategory,
} from '../types/trace';
import {
  analyzeImageCanvas,
  DEMONSTRATION_DATASET,
  DEMONSTRATION_SAMPLES,
  type ExtractedImageTelemetry,
} from '../lib/colorimetry';
import { runDeterministicClassification } from '../../server/colorimetry';
import { ResultLabel } from './DashboardPage';

interface SampleGalleryPageProps {
  profiles: ClassificationProfile[];
  referenceCards: ReferenceCardConfig[];
  onSelectForWorkflow: (sample: DemonstrationSample) => void;
}

const CATEGORY_TABS: Array<{ id: 'ALL' | SampleDatasetCategory; label: string }> = [
  { id: 'ALL', label: 'All Samples' },
  { id: 'POSITIVE_REACTION', label: 'Positive Reactions' },
  { id: 'NEGATIVE_REACTION', label: 'Negative Reactions' },
  { id: 'INCONCLUSIVE_REACTION', label: 'Inconclusive Reactions' },
  { id: 'POOR_LIGHTING_SHADOWS', label: 'Poor Lighting & Shadows' },
  { id: 'REFERENCE_COLOR_CARDS', label: 'Reference Colour Cards' },
  { id: 'CAMERA_ANGLES_QUALITY', label: 'Camera Angles & Quality' },
];

export const SampleGalleryPage: React.FC<SampleGalleryPageProps> = ({
  profiles,
  referenceCards,
  onSelectForWorkflow,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SampleDatasetCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewSample, setPreviewSample] = useState<DemonstrationSample | null>(null);
  const [showRoiOverlay, setShowRoiOverlay] = useState(true);

  // Instant calibration & classification check inside the preview inspector
  const [analyzingPreview, setAnalyzingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewTelemetry, setPreviewTelemetry] = useState<ExtractedImageTelemetry | null>(null);
  const [previewResult, setPreviewResult] = useState<ClassificationResult | null>(null);

  const countsByCategory = useMemo(() => {
    const counts: Record<string, number> = { ALL: DEMONSTRATION_SAMPLES.length };
    for (const s of DEMONSTRATION_SAMPLES) {
      counts[s.category] = (counts[s.category] || 0) + 1;
    }
    return counts;
  }, []);

  const filteredSamples = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DEMONSTRATION_SAMPLES.filter((s) => {
      if (categoryFilter !== 'ALL' && s.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        s.sampleId.toLowerCase().includes(q) ||
        s.filename.toLowerCase().includes(q) ||
        s.categoryLabel.toLowerCase().includes(q) ||
        s.lightingCondition.toLowerCase().includes(q) ||
        s.expectedOutputLabel.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, searchQuery]);

  // Automatically run real pixel telemetry + deterministic CIELAB check when inspecting a sample
  useEffect(() => {
    if (!previewSample) {
      setPreviewTelemetry(null);
      setPreviewResult(null);
      setPreviewError('');
      return;
    }

    let cancelled = false;
    const runPreviewAnalysis = async () => {
      setAnalyzingPreview(true);
      setPreviewError('');
      try {
        const profile =
          profiles.find((p) => p.id === previewSample.recommendedProfileId) || profiles[0];
        const refCard =
          referenceCards.find((r) => r.id === profile?.referenceCardId) || referenceCards[0];
        if (!profile || !refCard) {
          throw new Error('Calibration profile metadata unavailable.');
        }

        const telemetry = await analyzeImageCanvas({
          imageSrc: previewSample.imageUrl,
          referenceCard: refCard,
          reactionRoi: previewSample.defaultReactionRoi,
          demoScenario: previewSample.expectedOutput,
        });

        const classification = runDeterministicClassification({
          testId: previewSample.sampleId,
          telemetry,
          profile,
          referenceCard: refCard,
          minBlurThreshold: 45,
          isReferenceCardOnly: previewSample.isReferenceCardOnly,
        });

        if (!cancelled) {
          setPreviewTelemetry(telemetry);
          setPreviewResult(classification);
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(
            err instanceof Error ? err.message : 'Unable to run preview colorimetric analysis.'
          );
        }
      } finally {
        if (!cancelled) {
          setAnalyzingPreview(false);
        }
      }
    };

    void runPreviewAnalysis();
    return () => {
      cancelled = true;
    };
  }, [previewSample, profiles, referenceCards]);

  return (
    <div className="space-y-6">
      {/* Header & Mandatory Synthetic Demo Disclaimer */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold text-white">
              Synthetic Demonstration Sample Gallery
            </h1>
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-[11px] font-semibold tracking-wide">
              DEMO DATA
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
            {DEMONSTRATION_DATASET.totalCount} synthetic UI and image-processing demonstration samples
            covering reaction colour shifts, reference colour cards, adverse lighting, and camera
            degradation. Synthetic samples are <strong>not authentic forensic evidence</strong> and
            never establish controlled substance identities.
          </p>
        </div>

        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter ID, lighting, quality..."
            className="w-full pl-8 pr-3 py-2 min-h-[38px] rounded bg-[#0F1726] border border-white/[0.1] text-white placeholder-slate-500 text-xs focus:outline-none focus:border-[#20C4D8]"
          />
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] pb-4">
        {CATEGORY_TABS.map((tab) => {
          const active = categoryFilter === tab.id;
          const count = countsByCategory[tab.id] ?? 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`inline-flex items-center gap-2 px-3 py-2 min-h-[36px] rounded text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#20C4D8]/15 border border-[#20C4D8] text-white'
                  : 'bg-[#0F1726] border border-white/[0.08] text-slate-400 hover:text-white hover:border-white/20'
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-400">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Gallery Grid */}
      {filteredSamples.length === 0 ? (
        <div className="py-16 text-center border border-white/[0.08] rounded bg-[#0F1726]/40 text-xs text-slate-400">
          No demonstration samples match your current category or search query.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredSamples.map((sample) => (
            <article
              key={sample.sampleId}
              className="bg-[#0F1726] border border-white/[0.09] hover:border-[#20C4D8]/50 rounded-md overflow-hidden flex flex-col transition-colors group"
            >
              {/* Thumbnail */}
              <button
                type="button"
                onClick={() => setPreviewSample(sample)}
                className="relative aspect-[4/3] w-full bg-[#090E18] overflow-hidden text-left cursor-pointer"
                aria-label={`Preview synthetic sample ${sample.sampleId}`}
              >
                <img
                  src={sample.imageUrl}
                  alt={`${sample.sampleId} — ${sample.categoryLabel}`}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
                <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-[#090E18]/90 border border-amber-500/40 text-amber-300 font-mono text-[10px] font-semibold">
                  DEMO DATA
                </div>
                <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#090E18]/90 border border-white/15 text-slate-200 font-mono text-[10px]">
                  {sample.sampleId}
                </div>
              </button>

              {/* Metadata Body */}
              <div className="p-3.5 flex-1 flex flex-col justify-between space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#20C4D8] truncate">
                      {sample.categoryLabel}
                    </span>
                    <ExpectedOutputText expected={sample.expectedOutput} label={sample.expectedOutputLabel} />
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                    {sample.description}
                  </p>
                </div>

                <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                  <div className="text-[11px] text-slate-400 space-y-0.5">
                    <div className="truncate">
                      <span className="text-slate-500">Lighting:</span> {sample.lightingCondition}
                    </div>
                    <div className="truncate">
                      <span className="text-slate-500">Ref Card:</span>{' '}
                      {sample.referenceCardAvailable ? 'Present in frame' : 'Absent / occluded'}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPreviewSample(sample)}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[36px] rounded bg-[#0B111C] border border-white/[0.1] hover:border-white/25 text-slate-200 text-[11px] font-medium cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectForWorkflow(sample)}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[36px] rounded bg-[#20C4D8]/15 hover:bg-[#20C4D8] border border-[#20C4D8]/50 text-[#20C4D8] hover:text-[#090E18] text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <span>Test Flow</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Interactive Preview & Pixel-Analysis Modal */}
      {previewSample && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sample-preview-title"
        >
          <div className="w-full max-w-5xl bg-[#0B111C] border border-white/[0.12] rounded-lg overflow-hidden shadow-2xl my-auto max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="px-5 py-4 bg-[#090E18] border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-[11px] font-semibold">
                  DEMO DATA · SYNTHETIC
                </span>
                <h2
                  id="sample-preview-title"
                  className="text-base font-semibold font-mono text-white truncate"
                >
                  {previewSample.sampleId} — {previewSample.filename}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSample(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close sample preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Image + Metadata */}
              <div className="lg:col-span-6 space-y-4">
                <div className="relative aspect-[4/3] rounded border border-white/[0.1] bg-[#090E18] overflow-hidden">
                  <img
                    src={previewSample.imageUrl}
                    alt={`${previewSample.sampleId} preview`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                  {showRoiOverlay && !previewSample.isReferenceCardOnly && (
                    <div
                      className="absolute border-2 border-[#20C4D8] bg-[#20C4D8]/15 pointer-events-none"
                      style={{
                        left: `${previewSample.defaultReactionRoi.x * 100}%`,
                        top: `${previewSample.defaultReactionRoi.y * 100}%`,
                        width: `${previewSample.defaultReactionRoi.w * 100}%`,
                        height: `${previewSample.defaultReactionRoi.h * 100}%`,
                      }}
                    >
                      <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-[#090E18]/90 text-[#20C4D8] font-mono text-[10px]">
                        Sampling ROI
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowRoiOverlay((v) => !v)}
                    className="absolute bottom-2 right-2 px-2.5 py-1 rounded bg-[#090E18]/85 border border-white/15 text-[11px] text-slate-200 hover:text-white cursor-pointer"
                  >
                    {showRoiOverlay ? 'Hide ROI Box' : 'Show ROI Box'}
                  </button>
                </div>

                {/* Structured Metadata Table */}
                <div className="border border-white/[0.08] rounded bg-[#0F1726]/70 divide-y divide-white/[0.06] text-xs">
                  <MetaRow label="Sample ID" value={previewSample.sampleId} mono />
                  <MetaRow label="Data Designation" value="SYNTHETIC DEMO DATA (Non-Evidentiary)" />
                  <MetaRow label="Category" value={previewSample.categoryLabel} />
                  <MetaRow label="Lighting Condition" value={previewSample.lightingCondition} />
                  <MetaRow label="Image Quality" value={previewSample.imageQuality} />
                  <MetaRow
                    label="Reference Card"
                    value={
                      previewSample.referenceCardAvailable
                        ? 'Available in frame'
                        : 'Missing / occluded in frame'
                    }
                  />
                  <MetaRow
                    label="Expected Demo Output"
                    value={previewSample.expectedOutputLabel}
                    mono
                  />
                </div>

                <p className="text-xs text-slate-300 leading-relaxed bg-[#0F1726]/60 border border-white/[0.08] rounded p-3">
                  {previewSample.description}
                </p>
              </div>

              {/* Right Column: Live Image-Analysis Workflow Preview */}
              <div className="lg:col-span-6 space-y-4">
                <div className="p-3 rounded bg-amber-950/35 border border-amber-500/40 text-xs text-amber-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>DEMONSTRATION ONLY:</strong> Pixel-level telemetry, reference-card
                    detection, and CIELAB ΔE2000 output below evaluate UI and image-processing
                    behavior only. Synthetic samples do not establish controlled substance identity.
                  </span>
                </div>

                <div className="border border-white/[0.08] rounded bg-[#0F1726]/70 p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      <Sliders className="w-4 h-4 text-[#20C4D8]" />
                      <span>Automated Image-Analysis Preview</span>
                    </div>
                    {analyzingPreview && (
                      <span className="text-[11px] font-mono text-[#20C4D8]">
                        Extracting pixels...
                      </span>
                    )}
                  </div>

                  {previewError && (
                    <div className="p-3 rounded bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
                      {previewError}
                    </div>
                  )}

                  {previewTelemetry && previewResult && (
                    <div className="space-y-4">
                      {/* Quality & Card Detection Checkpoints */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <CheckCell
                          label="Reference Card"
                          pass={
                            previewTelemetry.referenceCardVisible &&
                            previewTelemetry.referenceCardConfidence >= 60
                          }
                          detail={
                            previewTelemetry.referenceCardVisible
                              ? `Detected (${previewTelemetry.referenceCardConfidence}%)`
                              : `Not detected (${previewTelemetry.referenceCardConfidence}%)`
                          }
                        />
                        <CheckCell
                          label="Sharpness (Blur)"
                          pass={previewResult.qualityReport.blurPass}
                          detail={`Score ${previewTelemetry.blurScore}`}
                        />
                        <CheckCell
                          label="Luminance"
                          pass={previewResult.qualityReport.lightingPass}
                          detail={`${previewTelemetry.meanLuminance}/255`}
                        />
                        <CheckCell
                          label="Clipping / Shadow"
                          pass={
                            previewResult.qualityReport.overexposurePass &&
                            previewResult.qualityReport.underexposurePass
                          }
                          detail={`Over ${(previewTelemetry.overexposedRatio * 100).toFixed(0)}% · Dark ${(previewTelemetry.underexposedRatio * 100).toFixed(0)}%`}
                        />
                      </div>

                      {/* Colour Extraction & Lighting Consistency */}
                      <div className="p-3 rounded bg-[#0B111C] border border-white/[0.08] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-slate-400">
                            Illuminant Est.:{' '}
                            <strong className="font-mono text-white">
                              {previewResult.calibrationReport.lightingEstimateKelvin}K
                            </strong>
                          </span>
                          <span className="text-slate-400">
                            Mean Patch ΔE2000:{' '}
                            <strong className="font-mono text-[#20C4D8]">
                              {previewResult.calibrationReport.meanDeltaEBefore} →{' '}
                              {previewResult.calibrationReport.meanDeltaEAfter}
                            </strong>
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {previewResult.calibrationReport.patchObservations.map((p) => (
                            <div
                              key={p.patchId}
                              className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#0F1726] border border-white/[0.08] text-[10px] font-mono text-slate-300"
                              title={`${p.patchName}: Observed (${p.observedRgb.join(',')}) → Corrected (${p.correctedRgb.join(',')})`}
                            >
                              <span
                                className="w-3 h-3 rounded-sm border border-white/20"
                                style={{ backgroundColor: `rgb(${p.observedRgb.join(',')})` }}
                              />
                              <span>{p.patchId}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Resulting Output & Explanation */}
                      <div className="p-3.5 rounded bg-[#0B111C] border border-white/[0.09] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-400">
                            Computed Output ({previewResult.profileName})
                          </span>
                          <ResultLabel
                            category={previewResult.category}
                            confidence={previewResult.confidence}
                          />
                        </div>
                        <p className="text-xs text-slate-200 leading-relaxed">
                          {previewResult.rationale}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Launch Full Workflow CTA */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewSample(null)}
                    className="px-4 py-2.5 min-h-[42px] rounded border border-white/[0.1] text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Back to Gallery
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = previewSample;
                      setPreviewSample(null);
                      onSelectForWorkflow(chosen);
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded bg-[#20C4D8] hover:bg-[#19B0C3] text-[#090E18] font-semibold text-xs cursor-pointer"
                  >
                    <FlaskConical className="w-4 h-4" />
                    <span>Load into Evidence Workflow (SHA-256 + Ed25519)</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const ExpectedOutputText: React.FC<{
  expected: DemonstrationSample['expectedOutput'];
  label: string;
}> = ({ expected, label }) => {
  const color =
    expected === 'POSITIVE'
      ? 'text-rose-400'
      : expected === 'NEGATIVE'
        ? 'text-emerald-400'
        : expected === 'INCONCLUSIVE'
          ? 'text-amber-400'
          : 'text-slate-400';
  return <span className={`font-mono text-[10px] font-semibold ${color}`}>{label}</span>;
};

const MetaRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="px-3 py-2 flex items-center justify-between gap-3">
    <span className="text-slate-400 shrink-0">{label}</span>
    <span className={`text-slate-100 text-right ${mono ? 'font-mono' : ''}`}>{value}</span>
  </div>
);

const CheckCell: React.FC<{ label: string; pass: boolean; detail: string }> = ({
  label,
  pass,
  detail,
}) => (
  <div className="p-2.5 rounded bg-[#0B111C] border border-white/[0.08] flex items-start gap-2">
    {pass ? (
      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
    ) : (
      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
    )}
    <div className="min-w-0">
      <div className="text-[11px] text-slate-300 font-medium">{label}</div>
      <div className={`text-[10px] font-mono ${pass ? 'text-emerald-300' : 'text-rose-300'}`}>
        {detail}
      </div>
    </div>
  </div>
);
