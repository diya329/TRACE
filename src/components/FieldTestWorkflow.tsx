import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Upload,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  ShieldCheck,
  FileText,
  FlaskConical,
  Save,
  ArrowLeft,
  ArrowRight,
  Crosshair,
  Images,
} from 'lucide-react';
import type {
  ClassificationProfile,
  DemonstrationSample,
  FieldTest,
  LocationSource,
  OfficerUser,
  OfflineDraftTest,
  ReferenceCardConfig,
  TestKitConfig,
} from '../types/trace';
import { traceApi } from '../lib/api';
import {
  analyzeImageCanvas,
  DEMO_SAMPLE_PRESETS,
  imageUrlToDataUrl,
  type DemoSamplePreset,
  type ExtractedImageTelemetry,
} from '../lib/colorimetry';
import { persistTestSummaryToFirestore } from '../lib/firebase';
import { ResultLabel } from './DashboardPage';

interface FieldTestWorkflowProps {
  user: OfficerUser;
  testKits: TestKitConfig[];
  profiles: ClassificationProfile[];
  referenceCards: ReferenceCardConfig[];
  isOnline: boolean;
  initialSample?: DemonstrationSample | null;
  onOpenSampleGallery?: () => void;
  onComplete: (finalizedTest: FieldTest) => void;
  onSaveOfflineDraft: (draft: OfflineDraftTest) => void;
  onCancel: () => void;
}

const STEP_LABELS = [
  '1. Registration',
  '2. Image Capture',
  '3. Calibration',
  '4. Classification',
  '5. Review & Sign',
];

export const FieldTestWorkflow: React.FC<FieldTestWorkflowProps> = ({
  user,
  testKits,
  profiles,
  referenceCards,
  isOnline,
  initialSample,
  onOpenSampleGallery,
  onComplete,
  onSaveOfflineDraft,
  onCancel,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Step 1: Test Registration State
  const defaultProfile = profiles[0];
  const [caseReference, setCaseReference] = useState(`FIR-2026-DEL-${Math.floor(1000 + Math.random() * 8999)}`);
  const [selectedProfileId, setSelectedProfileId] = useState(defaultProfile?.id || '');
  const [kitId, setKitId] = useState(`FC-MQ26-${Math.floor(10000 + Math.random() * 89999)}`);
  const [kitManufacturer, setKitManufacturer] = useState(defaultProfile?.kitManufacturer || 'ForenCheck India');
  const [testType, setTestType] = useState(defaultProfile?.testType || 'Marquis Presumptive Screening');
  const [sampleRef, setSampleRef] = useState(`EXH-${Math.floor(100 + Math.random() * 899)}-A`);
  const [fieldNotes, setFieldNotes] = useState('');

  // GPS vs Manual Fallback
  const [locationSource, setLocationSource] = useState<LocationSource>('GPS');
  const [gpsLat, setGpsLat] = useState<number | null>(null);
  const [gpsLng, setGpsLng] = useState<number | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [locationLabel, setLocationLabel] = useState('');
  const [gpsStatusText, setGpsStatusText] = useState('Not yet acquired');
  const [manualLatInput, setManualLatInput] = useState('28.6139');
  const [manualLngInput, setManualLngInput] = useState('77.2090');

  // Server Test Record created at end of Step 1
  const [activeTest, setActiveTest] = useState<FieldTest | null>(null);

  // Step 2: Capture / Upload / Demo State
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [captureMethod, setCaptureMethod] = useState<'CAMERA' | 'UPLOAD' | 'DEMO'>('DEMO');
  const [selectedDemoPreset, setSelectedDemoPreset] = useState<DemoSamplePreset | null>(null);
  const [reactionRoi, setReactionRoi] = useState({ x: 0.25, y: 0.5, w: 0.16, h: 0.14 });
  const [liveTelemetry, setLiveTelemetry] = useState<ExtractedImageTelemetry | null>(null);

  // Step 4 & 5: Gemini Advisory & Finalization
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiError, setGeminiError] = useState('');
  const [geminiNote, setGeminiNote] = useState('');
  const [reviewAction, setReviewAction] = useState<'ACCEPTED' | 'FLAGGED' | 'RETEST_REQUIRED'>('ACCEPTED');
  const [finalNotes, setFinalNotes] = useState('');

  const activeProfile =
    profiles.find((p) => p.id === selectedProfileId) || profiles[0];
  const activeRefCard =
    referenceCards.find((r) => r.id === activeProfile?.referenceCardId) || referenceCards[0];

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  useEffect(() => {
    if (!initialSample) return;
    const preset: DemoSamplePreset = {
      id: initialSample.sampleId,
      sampleId: initialSample.sampleId,
      label: `${initialSample.sampleId} — ${initialSample.categoryLabel}`,
      scenario: initialSample.expectedOutput,
      recommendedProfileId: initialSample.recommendedProfileId,
      imageUrl: initialSample.imageUrl,
      description: initialSample.description,
      defaultReactionRoi: initialSample.defaultReactionRoi,
      isReferenceCardOnly: initialSample.isReferenceCardOnly,
    };
    setStep(1);
    setActiveTest(null);
    setCaptureMethod('DEMO');
    setSelectedDemoPreset(preset);
    setReactionRoi(initialSample.defaultReactionRoi);
    setPreviewSrc(initialSample.imageUrl);
    setCaseReference(`DEMO-2026-${initialSample.sampleId}`);
    setSampleRef(initialSample.sampleId);
    setFieldNotes(
      `[DEMONSTRATION ONLY] Synthetic test sample ${initialSample.sampleId} (${initialSample.categoryLabel}). Non-evidentiary UI & colorimetry sample.`
    );

    const prof =
      profiles.find((p) => p.id === initialSample.recommendedProfileId) || profiles[0];
    if (prof) {
      setSelectedProfileId(prof.id);
      setKitManufacturer(prof.kitManufacturer);
      setTestType(prof.testType);
      const matchingKit = testKits.find((k) => k.classificationProfileId === prof.id);
      if (matchingKit) {
        setKitId(`${matchingKit.lotPrefix}-${Math.floor(10000 + Math.random() * 89999)}`);
      }
      const card = referenceCards.find((r) => r.id === prof.referenceCardId) || referenceCards[0];
      if (card) {
        void analyzeImageCanvas({
          imageSrc: initialSample.imageUrl,
          referenceCard: card,
          reactionRoi: initialSample.defaultReactionRoi,
          demoScenario: initialSample.expectedOutput,
        })
          .then((telemetry) => setLiveTelemetry(telemetry))
          .catch(() => {});
      }
    }
  }, [initialSample, profiles, testKits, referenceCards]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const handleProfileChange = (profileId: string) => {
    setSelectedProfileId(profileId);
    const prof = profiles.find((p) => p.id === profileId);
    if (prof) {
      setKitManufacturer(prof.kitManufacturer);
      setTestType(prof.testType);
      const matchingKit = testKits.find((k) => k.classificationProfileId === profileId);
      if (matchingKit) {
        setKitId(`${matchingKit.lotPrefix}-${Math.floor(10000 + Math.random() * 89999)}`);
      }
    }
  };

  const acquireGps = () => {
    if (!navigator.geolocation) {
      setGpsStatusText('Device GPS unavailable — switch to Manual Fallback');
      setLocationSource('MANUAL_FALLBACK');
      return;
    }
    setGpsStatusText('Acquiring device GPS fix...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLat(Number(pos.coords.latitude.toFixed(6)));
        setGpsLng(Number(pos.coords.longitude.toFixed(6)));
        setGpsAccuracy(Number(pos.coords.accuracy.toFixed(1)));
        setLocationSource('GPS');
        setLocationLabel((prev) => prev || 'Device GPS Field Site');
        setGpsStatusText(`GPS acquired (±${pos.coords.accuracy.toFixed(1)} m)`);
      },
      () => {
        setGpsStatusText('GPS permission denied or unavailable — use Manual Fallback');
        setLocationSource('MANUAL_FALLBACK');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const resolvedLat =
    locationSource === 'GPS'
      ? gpsLat
      : Number.isFinite(Number(manualLatInput))
        ? Number(manualLatInput)
        : null;
  const resolvedLng =
    locationSource === 'GPS'
      ? gpsLng
      : Number.isFinite(Number(manualLngInput))
        ? Number(manualLngInput)
        : null;

  const handleSaveOffline = () => {
    const draft: OfflineDraftTest = {
      draftId: `LOCAL-${Date.now().toString().slice(-6)}`,
      savedAt: new Date().toISOString(),
      syncState: 'LOCAL_DRAFT_UNSIGNED',
      registration: {
        caseReference,
        kitId,
        kitManufacturer,
        testType,
        classificationProfileId: selectedProfileId,
        sampleRef,
        gpsLatitude: resolvedLat,
        gpsLongitude: resolvedLng,
        gpsAccuracyMeters: locationSource === 'GPS' ? gpsAccuracy : null,
        locationSource,
        locationLabel: locationLabel || 'Offline Field Location',
        fieldNotes,
      },
      imageDataUrl: previewSrc || undefined,
      imageMimeType: 'image/jpeg',
      isSimulated: captureMethod === 'DEMO' || Boolean(activeProfile?.isDemoProfile),
      demoScenario: selectedDemoPreset?.scenario,
    };
    onSaveOfflineDraft(draft);
  };

  const handleRegisterAndContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isOnline) {
      handleSaveOffline();
      return;
    }
    setBusy(true);
    try {
      const res = await traceApi.registerTest({
        caseReference,
        kitId,
        kitManufacturer,
        testType,
        classificationProfileId: selectedProfileId,
        sampleRef,
        deviceTimestamp: new Date().toISOString(),
        gpsLatitude: resolvedLat,
        gpsLongitude: resolvedLng,
        gpsAccuracyMeters: locationSource === 'GPS' ? gpsAccuracy : null,
        locationSource,
        locationLabel:
          locationLabel ||
          (locationSource === 'GPS' ? 'GPS Field Site' : 'Manual Fallback Location'),
        fieldNotes,
        deviceInfo: navigator.userAgent.slice(0, 140),
        isSimulated:
          captureMethod === 'DEMO' ||
          Boolean(selectedDemoPreset) ||
          Boolean(activeProfile?.isDemoProfile),
      });
      setActiveTest(res.test);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register test.');
    } finally {
      setBusy(false);
    }
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setError(
        'Camera access was denied or unavailable on this device. You can upload an image or load a Demonstration Sample below.'
      );
    }
  };

  const captureFromCamera = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    setCaptureMethod('CAMERA');
    setSelectedDemoPreset(null);
    setPreviewSrc(dataUrl);
    await runPrecheck(dataUrl, { x: 0.25, y: 0.5, w: 0.16, h: 0.14 });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    stopCamera();
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result);
      setCaptureMethod('UPLOAD');
      setSelectedDemoPreset(null);
      setPreviewSrc(dataUrl);
      await runPrecheck(dataUrl, { x: 0.25, y: 0.5, w: 0.16, h: 0.14 });
    };
    reader.readAsDataURL(file);
  };

  const handleSelectDemoPreset = async (preset: DemoSamplePreset) => {
    setError('');
    stopCamera();
    setCaptureMethod('DEMO');
    setSelectedDemoPreset(preset);
    setReactionRoi(preset.defaultReactionRoi);
    if (preset.recommendedProfileId && profiles.some((p) => p.id === preset.recommendedProfileId)) {
      handleProfileChange(preset.recommendedProfileId);
    }
    setPreviewSrc(preset.imageUrl);
    await runPrecheck(preset.imageUrl, preset.defaultReactionRoi, preset.scenario);
  };

  const runPrecheck = async (
    src: string,
    roi: { x: number; y: number; w: number; h: number },
    demoScenario?: 'POSITIVE' | 'NEGATIVE' | 'INCONCLUSIVE' | 'INVALID_IMAGE'
  ) => {
    if (!activeRefCard) return;
    setBusy(true);
    try {
      const telemetry = await analyzeImageCanvas({
        imageSrc: src,
        referenceCard: activeRefCard,
        reactionRoi: roi,
        demoScenario,
      });
      setLiveTelemetry(telemetry);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to inspect image quality.');
    } finally {
      setBusy(false);
    }
  };

  const handleRoiClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!previewSrc) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = (e.clientX - rect.left) / rect.width;
    const cy = (e.clientY - rect.top) / rect.height;
    const nextRoi = {
      x: Math.max(0.02, Math.min(0.84, cx - reactionRoi.w / 2)),
      y: Math.max(0.02, Math.min(0.84, cy - reactionRoi.h / 2)),
      w: reactionRoi.w,
      h: reactionRoi.h,
    };
    setReactionRoi(nextRoi);
    await runPrecheck(previewSrc, nextRoi, selectedDemoPreset?.scenario);
  };

  const handleConfirmImageAndAnalyse = async () => {
    if (!activeTest || !previewSrc || !liveTelemetry) return;
    setError('');
    setBusy(true);
    try {
      const encoded =
        captureMethod === 'DEMO'
          ? { dataUrl: previewSrc, mimeType: 'image/jpeg' }
          : await imageUrlToDataUrl(previewSrc);

      await traceApi.uploadTestImage(activeTest.testId, {
        dataUrl: encoded.dataUrl,
        mimeType: encoded.mimeType,
        width: liveTelemetry.width,
        height: liveTelemetry.height,
        captureMethod,
        isSimulated: captureMethod === 'DEMO',
        demoScenario: selectedDemoPreset?.scenario,
      });

      const analysis = await traceApi.analyseTest(activeTest.testId, {
        telemetry: liveTelemetry,
        classificationProfileId: selectedProfileId,
        isReferenceCardOnly: Boolean(selectedDemoPreset?.isReferenceCardOnly),
      });

      setActiveTest(analysis.test);
      setReviewAction(
        analysis.classification.category === 'INCONCLUSIVE' ||
          analysis.classification.category === 'INVALID_IMAGE'
          ? 'FLAGGED'
          : 'ACCEPTED'
      );
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis pipeline failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestGeminiNote = async () => {
    if (!activeTest) return;
    setGeminiError('');
    setGeminiLoading(true);
    try {
      const res = await traceApi.generateExplanation(activeTest.testId);
      setGeminiNote(res.explanation);
    } catch (err) {
      setGeminiError(err instanceof Error ? err.message : 'Unable to generate explanation.');
    } finally {
      setGeminiLoading(false);
    }
  };

  const handleFinalizeAndSign = async () => {
    if (!activeTest) return;
    setError('');
    setBusy(true);
    try {
      const res = await traceApi.finalizeTest(activeTest.testId, {
        reviewAction,
        notes: finalNotes,
      });

      // Mirror finalized summary to Firestore if signed in with Google Auth
      if (user.authProvider === 'FIREBASE_GOOGLE') {
        void persistTestSummaryToFirestore({
          testId: res.test.testId,
          officerId: res.test.officerId,
          officerName: res.test.officerName,
          caseReference: res.test.caseReference,
          kitId: res.test.kitId,
          testType: res.test.testType,
          sampleRef: res.test.sampleRef,
          status: 'FINALIZED',
          presumptiveResult: res.test.classification?.category || 'PENDING',
          confidence: res.test.classification?.confidence || 0,
          reviewStatus: res.test.reviewStatus,
          imageSha256: res.evidenceRecord.originalImageSha256,
          signatureHex: res.evidenceRecord.signature.signatureHex,
          signingKeyId: res.evidenceRecord.signature.keyId,
          latitude: res.test.gpsLatitude ?? undefined,
          longitude: res.test.gpsLongitude ?? undefined,
          locationSource: res.test.locationSource,
          isSimulated: res.test.isSimulated,
        }).catch(() => {});
      }

      onComplete(res.test);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Finalization failed.');
    } finally {
      setBusy(false);
    }
  };

  const cls = activeTest?.classification;
  const cal = cls?.calibrationReport;
  const qual = cls?.qualityReport;

  return (
    <div className="space-y-6">
      {/* Header & Precision Stepper */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <div className="text-xs text-slate-400 font-mono">
            {activeTest ? `Test ID ${activeTest.testId}` : 'New colorimetric screening protocol'}
          </div>
          <h1 className="text-2xl font-semibold text-white mt-0.5">Field Test Protocol</h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleSaveOffline}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded border border-white/[0.12] hover:border-amber-400/50 text-slate-200 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
          >
            <Save className="w-3.5 h-3.5 text-amber-400" />
            <span>Save offline draft</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onCancel();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded border border-white/[0.1] text-slate-400 hover:text-white text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* Hairline Architectural Stepper */}
      <div className="grid grid-cols-5 border-b border-white/[0.08]">
        {STEP_LABELS.map((label, idx) => {
          const num = (idx + 1) as 1 | 2 | 3 | 4 | 5;
          const isCurrent = step === num;
          const isDone = step > num;
          const cleanTitle = label.replace(/^\d+\.\s*/, '');
          return (
            <div
              key={label}
              className={`relative pb-3 pr-2 text-xs transition-colors truncate ${
                isCurrent
                  ? 'text-white font-semibold'
                  : isDone
                    ? 'text-emerald-400'
                    : 'text-slate-500'
              }`}
            >
              <span className="font-mono text-[11px] mr-1.5 opacity-75">0{num}</span>
              <span className="hidden sm:inline">{cleanTitle}</span>
              {isCurrent && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-[#20C4D8]"
                />
              )}
              {isDone && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-emerald-500/60"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Clearly Visible DEMO DATA / DEMONSTRATION ONLY Banner when synthetic data is active */}
      {(selectedDemoPreset || activeTest?.isSimulated) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded bg-amber-950/40 border border-amber-500/45 text-xs text-amber-200">
          <div className="flex items-center gap-2.5">
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-300 font-mono text-[10px] font-bold">
              DEMO DATA
            </span>
            <span>
              <strong>DEMONSTRATION ONLY:</strong>{' '}
              {selectedDemoPreset
                ? `Loaded synthetic sample ${selectedDemoPreset.sampleId || selectedDemoPreset.id}.`
                : 'Generated digital evidence record will be marked DEMONSTRATION ONLY.'}{' '}
              Synthetic samples are not authentic forensic evidence and do not identify substances.
            </span>
          </div>
          {selectedDemoPreset && (
            <span className="font-mono text-[11px] text-amber-300">
              Expected: {selectedDemoPreset.scenario}
            </span>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-md bg-rose-950/50 border border-rose-700/60 text-rose-200 text-sm"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 1: TEST REGISTRATION                                           */}
      {/* =================================================================== */}
      {step === 1 && (
        <form
          onSubmit={handleRegisterAndContinue}
          className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-6 space-y-6"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-white">Step 1: Test Registration</h2>
            <p className="text-xs text-slate-400">
              Record case metadata, colorimetric kit profile, and location before capturing the
              reaction photograph.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">Officer Identity</label>
              <input
                type="text"
                readOnly
                value={`${user.name} (${user.officerId})`}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-slate-300 text-sm font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="case-ref" className="block text-xs font-medium text-slate-300">
                Case / FIR Reference Number *
              </label>
              <input
                id="case-ref"
                type="text"
                required
                value={caseReference}
                onChange={(e) => setCaseReference(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm font-mono focus:outline-none focus:border-[#20C4D8]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="sample-ref" className="block text-xs font-medium text-slate-300">
                Sample / Exhibit Reference *
              </label>
              <input
                id="sample-ref"
                type="text"
                required
                value={sampleRef}
                onChange={(e) => setSampleRef(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm font-mono focus:outline-none focus:border-[#20C4D8]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="profile-select" className="block text-xs font-medium text-slate-300">
                Kit Interpretation Profile *
              </label>
              <select
                id="profile-select"
                value={selectedProfileId}
                onChange={(e) => handleProfileChange(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm focus:outline-none focus:border-[#20C4D8]"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.version})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kit-id" className="block text-xs font-medium text-slate-300">
                Testing Kit Serial / Lot ID *
              </label>
              <input
                id="kit-id"
                type="text"
                required
                value={kitId}
                onChange={(e) => setKitId(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm font-mono focus:outline-none focus:border-[#20C4D8]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kit-mfg" className="block text-xs font-medium text-slate-300">
                Kit Manufacturer (Optional)
              </label>
              <input
                id="kit-mfg"
                type="text"
                value={kitManufacturer}
                onChange={(e) => setKitManufacturer(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm focus:outline-none focus:border-[#20C4D8]"
              />
            </div>
          </div>

          {/* Location Acquisition Panel (GPS vs Explicit Manual Fallback) */}
          <div className="p-4 rounded-lg bg-[#0B111C] border border-white/[0.09] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Location &amp; Coordinates</h3>
                <p className="text-xs text-slate-400">
                  GPS coordinates are recorded with device-reported accuracy. Manual entry is
                  explicitly labelled as an unverified fallback.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-md bg-[#0F1726] border border-white/[0.09] shrink-0">
                <button
                  type="button"
                  onClick={() => setLocationSource('GPS')}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    locationSource === 'GPS'
                      ? 'bg-[#20C4D8] text-[#101827]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Device GPS
                </button>
                <button
                  type="button"
                  onClick={() => setLocationSource('MANUAL_FALLBACK')}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    locationSource === 'MANUAL_FALLBACK'
                      ? 'bg-amber-400 text-[#101827]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Manual Fallback
                </button>
              </div>
            </div>

            {locationSource === 'GPS' ? (
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <button
                  type="button"
                  onClick={acquireGps}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md bg-[#0F1726] hover:bg-[#1D3554] border border-[#20C4D8]/50 text-[#20C4D8] text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <MapPin className="w-4 h-4" />
                  <span>Acquire Device GPS</span>
                </button>
                <div className="text-xs font-mono text-slate-300 tabular-nums">
                  {gpsLat !== null && gpsLng !== null
                    ? `${gpsLat.toFixed(6)}, ${gpsLng.toFixed(6)} · Accuracy ±${gpsAccuracy ?? '?'} m (Device GPS)`
                    : gpsStatusText}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs text-amber-300">
                    Manual Latitude (Unverified Fallback)
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={manualLatInput}
                    onChange={(e) => setManualLatInput(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] rounded-md bg-[#0F1726] border border-amber-500/40 text-white text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs text-amber-300">
                    Manual Longitude (Unverified Fallback)
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={manualLngInput}
                    onChange={(e) => setManualLngInput(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] rounded-md bg-[#0F1726] border border-amber-500/40 text-white text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs text-slate-300">Location Description</label>
                  <input
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    placeholder="Checkpoint / Parcel Bay / Sector"
                    className="w-full px-3 py-2 min-h-[44px] rounded-md bg-[#0F1726] border border-white/[0.09] text-white text-xs"
                  />
                </div>
              </div>
            )}

            {locationSource === 'GPS' && (
              <div className="space-y-1">
                <label className="block text-xs text-slate-300">Location Description (Optional)</label>
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="e.g., North Highway Inspection Post"
                  className="w-full px-3.5 py-2 min-h-[44px] rounded-md bg-[#0F1726] border border-white/[0.09] text-white text-xs focus:outline-none focus:border-[#20C4D8]"
                />
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="field-notes" className="block text-xs font-medium text-slate-300">
              Field Observations &amp; Notes (Optional)
            </label>
            <textarea
              id="field-notes"
              rows={3}
              value={fieldNotes}
              onChange={(e) => setFieldNotes(e.target.value)}
              placeholder="Document ambient lighting conditions, reaction timing, seal condition..."
              className="w-full px-3.5 py-2.5 rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm focus:outline-none focus:border-[#20C4D8]"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.09]">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-5 py-3 min-h-[46px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] disabled:opacity-50 text-[#101827] font-semibold text-sm whitespace-nowrap cursor-pointer"
            >
              <span>
                {busy
                  ? 'Registering Test...'
                  : isOnline
                    ? 'Register & Proceed to Capture'
                    : 'Save Unsigned Offline Draft'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* =================================================================== */}
      {/* STEP 2: GUIDED IMAGE CAPTURE & QUALITY CHECKS                       */}
      {/* =================================================================== */}
      {step === 2 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-[#0F1726] border border-white/[0.09] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Step 2: Guided Colorimetric Capture
                </h2>
                <p className="text-xs text-slate-400">
                  Frame both the test reaction pouch (left) and the laminated reference card
                  (right) under even lighting.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-md bg-[#20C4D8] text-[#101827] font-semibold text-xs whitespace-nowrap cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Open Camera</span>
                </button>
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] hover:border-[#20C4D8]/60 text-slate-200 font-medium text-xs whitespace-nowrap cursor-pointer">
                  <Upload className="w-4 h-4 text-[#20C4D8]" />
                  <span>Upload Image</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleFileUpload(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {/* Live Camera Viewfinder OR Captured Image Preview with ROI Overlay */}
            <div className="relative rounded-lg overflow-hidden bg-[#0B1220] border border-white/[0.09] aspect-[4/3]">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {/* Guided Alignment Overlay */}
                  <div className="absolute inset-0 pointer-events-none grid grid-cols-2 gap-4 p-6">
                    <div className="border-2 border-dashed border-[#20C4D8] rounded-md flex items-end justify-center pb-2 bg-[#20C4D8]/5">
                      <span className="text-xs font-mono bg-[#0B111C]/85 px-2 py-1 rounded text-[#20C4D8]">
                        Test Reaction Pouch Zone
                      </span>
                    </div>
                    <div className="border-2 border-dashed border-amber-400 rounded-md flex items-end justify-center pb-2 bg-amber-400/5">
                      <span className="text-xs font-mono bg-[#0B111C]/85 px-2 py-1 rounded text-amber-300">
                        Reference Colour Card Zone
                      </span>
                    </div>
                  </div>
                  <div className="absolute bottom-4 inset-x-0 flex justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => void captureFromCamera()}
                      className="px-6 py-3 min-h-[48px] rounded-md bg-[#20C4D8] text-[#101827] font-bold text-sm shadow-lg cursor-pointer"
                    >
                      Capture Photograph
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="px-4 py-3 min-h-[48px] rounded-md bg-[#0B111C]/90 border border-white/[0.09] text-white text-xs font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : previewSrc ? (
                <div
                  onClick={(e) => void handleRoiClick(e)}
                  className="relative w-full h-full cursor-crosshair select-none"
                  title="Click on the colorimetric test reaction liquid to fine-tune the sampling region"
                >
                  <img
                    src={previewSrc}
                    alt="Captured colorimetric field test and reference card"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain bg-[#0B1220]"
                  />
                  {/* Interactive Test Reaction ROI Reticle */}
                  <div
                    className="absolute border-2 border-[#20C4D8] bg-[#20C4D8]/15 pointer-events-none"
                    style={{
                      left: `${reactionRoi.x * 100}%`,
                      top: `${reactionRoi.y * 100}%`,
                      width: `${reactionRoi.w * 100}%`,
                      height: `${reactionRoi.h * 100}%`,
                    }}
                  >
                    <span className="absolute -top-5 left-0 text-[10px] font-mono bg-[#0B111C]/90 text-[#20C4D8] px-1.5 py-0.5 rounded whitespace-nowrap">
                      Reaction ROI
                    </span>
                  </div>
                  <div className="absolute bottom-2 left-2 bg-[#0B111C]/85 px-2.5 py-1 rounded text-[11px] text-slate-200 flex items-center gap-1.5">
                    <Crosshair className="w-3.5 h-3.5 text-[#20C4D8]" />
                    <span>Tap anywhere on the pouch to adjust Reaction ROI</span>
                  </div>
                </div>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
                  <FlaskConical className="w-10 h-10 text-[#20C4D8]" />
                  <div className="text-sm font-medium text-white">
                    No Test Photograph Captured Yet
                  </div>
                  <p className="text-xs text-slate-400 max-w-md">
                    Open your device camera, upload an existing photograph, or select a clearly
                    labelled synthetic demonstration sample below to test positive, negative,
                    inconclusive, and invalid workflows.
                  </p>
                </div>
              )}
            </div>

            {/* Synthetic Demonstration Mode Selector */}
            <div className="pt-2 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-300">
                  DEMO DATA — Synthetic Test Samples (No Physical Kit Needed)
                </span>
                {onOpenSampleGallery ? (
                  <button
                    type="button"
                    onClick={onOpenSampleGallery}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#20C4D8] hover:text-white cursor-pointer"
                  >
                    <Images className="w-3.5 h-3.5" />
                    <span>Browse all 35 Sample Gallery images</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">Clearly labelled simulated data</span>
                )}
              </div>

              {selectedDemoPreset &&
                !DEMO_SAMPLE_PRESETS.some((p) => p.id === selectedDemoPreset.id) && (
                  <div className="p-3 rounded-md bg-[#20C4D8]/12 border border-[#20C4D8] text-xs text-white flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px]">
                          DEMO DATA
                        </span>
                        <span>{selectedDemoPreset.label}</span>
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5">
                        {selectedDemoPreset.description}
                      </div>
                    </div>
                  </div>
                )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {DEMO_SAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => void handleSelectDemoPreset(preset)}
                    className={`text-left p-3 rounded-md border transition-colors cursor-pointer ${
                      selectedDemoPreset?.id === preset.id
                        ? 'bg-[#20C4D8]/15 border-[#20C4D8] text-white'
                        : 'bg-[#0B111C] border-white/[0.09] hover:border-[#20C4D8]/50 text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                      {preset.description}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Live Image Quality Pre-Checks */}
          <div className="lg:col-span-4 bg-[#0F1726] border border-white/[0.09] rounded-lg p-5 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-white">Image Quality Verification</h3>
                <p className="text-xs text-slate-400">
                  Real-time pixel telemetry checks before CIELAB calibration
                </p>
              </div>

              {liveTelemetry ? (
                <div className="space-y-2.5 text-xs">
                  <QualityRow
                    label="Focus / Blur Check"
                    pass={liveTelemetry.blurScore >= 45}
                    metric={`Score ${liveTelemetry.blurScore}`}
                  />
                  <QualityRow
                    label="Lighting Balance"
                    pass={liveTelemetry.meanLuminance >= 48 && liveTelemetry.meanLuminance <= 228}
                    metric={`Lum ${liveTelemetry.meanLuminance}/255`}
                  />
                  <QualityRow
                    label="Overexposure Check"
                    pass={liveTelemetry.overexposedRatio <= 0.18}
                    metric={`${(liveTelemetry.overexposedRatio * 100).toFixed(1)}% clipped`}
                  />
                  <QualityRow
                    label="Underexposure Check"
                    pass={liveTelemetry.underexposedRatio <= 0.45}
                    metric={`${(liveTelemetry.underexposedRatio * 100).toFixed(1)}% dark`}
                  />
                  <QualityRow
                    label="Reference Card Visibility"
                    pass={liveTelemetry.referenceCardVisible && liveTelemetry.referenceCardConfidence >= 60}
                    metric={`${liveTelemetry.referenceCardConfidence}% conf.`}
                  />
                  <QualityRow
                    label="Test Area Visibility"
                    pass={liveTelemetry.testAreaVisible}
                    metric={`RGB(${liveTelemetry.rawReactionRgb.join(',')})`}
                  />

                  {(!liveTelemetry.referenceCardVisible || liveTelemetry.blurScore < 45) && (
                    <div className="p-3 rounded-md bg-rose-950/50 border border-rose-700/60 text-rose-200 leading-relaxed">
                      Image quality or reference-card visibility failed. Recapture is recommended
                      (or proceed to verify that TRACE stops classification with INVALID IMAGE).
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-md bg-[#0B111C] border border-white/[0.09] text-xs text-slate-400">
                  Capture, upload, or pick a demonstration sample to run automated blur, lighting,
                  exposure, and reference-card visibility checks.
                </div>
              )}
            </div>

            <div className="space-y-2 pt-3 border-t border-white/[0.09]">
              {previewSrc && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewSrc(null);
                    setLiveTelemetry(null);
                    setSelectedDemoPreset(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 min-h-[44px] rounded-md border border-white/[0.09] bg-[#0B111C] hover:bg-[#0C1320] text-slate-200 text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Retake / Clear Image</span>
                </button>
              )}
              <button
                type="button"
                disabled={!previewSrc || !liveTelemetry || busy}
                onClick={() => void handleConfirmImageAndAnalyse()}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 min-h-[46px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] disabled:opacity-50 text-[#101827] font-semibold text-sm cursor-pointer"
              >
                <span>{busy ? 'Running Calibration & CIELAB...' : 'Confirm & Calibrate Image'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 3: REFERENCE COLOUR CALIBRATION                                */}
      {/* =================================================================== */}
      {step === 3 && cal && qual && (
        <div className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Step 3: Reference-Card Colour Calibration (CIELAB D65)
              </h2>
              <p className="text-xs text-slate-400">
                Reference Card: {cal.referenceCardId} ({cal.referenceCardVersion}) · Estimated
                Illuminant: {cal.lightingEstimateKelvin}K
              </p>
            </div>
            <div
              className={`text-xs font-semibold font-mono ${
                cal.status === 'CALIBRATED' ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {cal.status === 'CALIBRATED'
                ? '● CALIBRATION PASSED'
                : '✖ CALIBRATION FAILED — RECAPTURE REQUIRED'}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4">
              <div className="text-xs text-slate-400">White-Balance Gains (R/G/B)</div>
              <div className="text-base font-mono tabular-nums font-semibold text-white mt-1">
                {cal.whiteBalanceGains.r} / {cal.whiteBalanceGains.g} / {cal.whiteBalanceGains.b}
              </div>
            </div>
            <div className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4">
              <div className="text-xs text-slate-400">Mean Reference ΔE2000</div>
              <div className="text-base font-mono tabular-nums font-semibold text-[#20C4D8] mt-1">
                {cal.meanDeltaEBefore} → {cal.meanDeltaEAfter}
              </div>
            </div>
            <div className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4">
              <div className="text-xs text-slate-400">Calibrated Reaction Swatch</div>
              <div className="flex items-center gap-2.5 mt-1">
                <span
                  className="w-6 h-6 rounded border border-white/25 shrink-0"
                  style={{ backgroundColor: cal.calibratedReactionHex }}
                />
                <span className="text-sm font-mono font-semibold text-white">
                  {cal.calibratedReactionHex}
                </span>
              </div>
            </div>
            <div className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4">
              <div className="text-xs text-slate-400">Calibrated CIELAB (L*, a*, b*)</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-white mt-1">
                {cal.calibratedReactionLab.join(', ')}
              </div>
            </div>
          </div>

          {/* Reference Patch Comparison Grid */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.09] text-slate-400 bg-[#0C1320]">
                  <th className="py-2.5 px-3 font-medium">Reference Patch</th>
                  <th className="py-2.5 px-3 font-medium">Target RGB</th>
                  <th className="py-2.5 px-3 font-medium">Observed RGB</th>
                  <th className="py-2.5 px-3 font-medium">Corrected RGB</th>
                  <th className="py-2.5 px-3 font-medium text-right">ΔE Before → After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                {cal.patchObservations.map((p) => (
                  <tr key={p.patchId}>
                    <td className="py-2.5 px-3 font-sans text-slate-200">{p.patchName}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className="inline-block w-3.5 h-3.5 rounded-sm align-middle mr-2 border border-white/20"
                        style={{ backgroundColor: `rgb(${p.expectedRgb.join(',')})` }}
                      />
                      {p.expectedRgb.join(', ')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className="inline-block w-3.5 h-3.5 rounded-sm align-middle mr-2 border border-white/20"
                        style={{ backgroundColor: `rgb(${p.observedRgb.join(',')})` }}
                      />
                      {p.observedRgb.join(', ')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className="inline-block w-3.5 h-3.5 rounded-sm align-middle mr-2 border border-white/20"
                        style={{ backgroundColor: `rgb(${p.correctedRgb.join(',')})` }}
                      />
                      {p.correctedRgb.join(', ')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-300">
                      {p.deltaEBefore} → <span className="text-[#20C4D8]">{p.deltaEAfter}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap justify-between gap-3 pt-3 border-t border-white/[0.09]">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md border border-white/[0.09] bg-[#0B111C] text-slate-200 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Recapture Photograph</span>
            </button>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] text-[#101827] font-semibold text-sm cursor-pointer"
            >
              <span>Inspect Kit-Specific Classification</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 4: AI-ASSISTED PRESUMPTIVE RESULT CLASSIFICATION               */}
      {/* =================================================================== */}
      {step === 4 && cls && cal && (
        <div className="space-y-5">
          {/* Mandatory Scientific Disclaimer Banner */}
          <div className="p-4 rounded-lg bg-amber-950/40 border border-amber-600/60 text-xs text-amber-200 leading-relaxed">
            <strong>Presumptive Screening Notice:</strong> TRACE provides AI-assisted presumptive
            field-test interpretation. Results are not confirmatory laboratory findings.
            {cls.isDemoProfile && (
              <span>
                {' '}
                Active interpretation profile ({cls.profileName}) is a{' '}
                <strong>Demonstration Profile</strong>.
              </span>
            )}
          </div>

          <div className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-6 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/[0.09]">
              <div className="space-y-1">
                <div className="text-xs text-slate-400">
                  Deterministic CIELAB ΔE2000 Classification · {cls.profileName} ({cls.profileVersion})
                </div>
                <div className="flex items-center gap-4 pt-1">
                  <ResultLabel category={cls.category} confidence={cls.confidence} />
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xs text-slate-400">Classification Confidence</div>
                <div className="text-2xl font-bold text-white">{cls.confidence.toFixed(1)}%</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4 space-y-2">
                <div className="text-xs text-slate-400">Observed Calibrated Reaction</div>
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-7 h-7 rounded border border-white/25 shrink-0"
                    style={{ backgroundColor: cal.calibratedReactionHex }}
                  />
                  <div className="text-xs text-slate-200">{cls.observedColorDescription}</div>
                </div>
              </div>

              <div className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4 space-y-2">
                <div className="text-xs text-slate-400">Nearest Configured Positive Band</div>
                {cls.nearestPositiveBand ? (
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-7 h-7 rounded border border-white/25 shrink-0"
                      style={{ backgroundColor: cls.nearestPositiveBand.swatchHex }}
                    />
                    <div className="text-xs">
                      <div className="text-slate-100 font-medium">
                        {cls.nearestPositiveBand.label}
                      </div>
                      <div className="font-mono text-slate-400">
                        ΔE2000 = {cls.nearestPositiveBand.deltaE}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-400">Not evaluated (invalid capture)</div>
                )}
              </div>

              <div className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4 space-y-2">
                <div className="text-xs text-slate-400">Nearest Negative Control Band</div>
                {cls.nearestNegativeBand ? (
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-7 h-7 rounded border border-white/25 shrink-0"
                      style={{ backgroundColor: cls.nearestNegativeBand.swatchHex }}
                    />
                    <div className="text-xs">
                      <div className="text-slate-100 font-medium">
                        {cls.nearestNegativeBand.label}
                      </div>
                      <div className="font-mono text-slate-400">
                        ΔE2000 = {cls.nearestNegativeBand.deltaE}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-400">Not evaluated (invalid capture)</div>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-300">
                Deterministic Classification Rationale
              </div>
              <p className="text-sm text-slate-200 leading-relaxed bg-[#0B111C] border border-white/[0.09] rounded-md p-4">
                {cls.rationale}
              </p>
            </div>

            {/* Optional Gemini AI Scientific Documentation Advisory (Never Alters Result) */}
            <div className="p-4 rounded-md bg-[#0B111C] border border-white/[0.09] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white">
                    AI Documentation Note (Read-Only Scientific Explanation)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Explains calibration and ΔE2000 metrics without altering the deterministic
                    classification.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={geminiLoading}
                  onClick={() => void handleRequestGeminiNote()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-md border border-[#20C4D8]/50 bg-[#20C4D8]/10 hover:bg-[#20C4D8]/20 text-[#20C4D8] text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{geminiLoading ? 'Drafting note...' : 'Draft methodology note'}</span>
                </button>
              </div>
              {geminiError && <p className="text-xs text-rose-300">{geminiError}</p>}
              {geminiNote && (
                <p className="text-xs text-slate-200 leading-relaxed border-t border-white/[0.09] pt-3">
                  {geminiNote}
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-between gap-3 pt-2 border-t border-white/[0.09]">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md border border-white/[0.09] bg-[#0B111C] text-slate-200 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retake Image</span>
              </button>
              <button
                type="button"
                onClick={() => setStep(5)}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] text-[#101827] font-semibold text-sm cursor-pointer"
              >
                <span>Proceed to Final Review &amp; Signing</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 5: RESULT REVIEW & ED25519 DIGITAL EVIDENCE SIGNING            */}
      {/* =================================================================== */}
      {step === 5 && activeTest && cls && cal && qual && (
        <div className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-6 space-y-6">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-white">
              Step 5: Result Review &amp; Cryptographic Finalization
            </h2>
            <p className="text-xs text-slate-400">
              Confirm officer disposition to generate an immutable SHA-256 &amp; Ed25519
              tamper-evident digital evidence record.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              {previewSrc && (
                <img
                  src={previewSrc}
                  alt="Final evidence photograph"
                  referrerPolicy="no-referrer"
                  className="w-full rounded-md border border-white/[0.09] object-cover aspect-[4/3]"
                />
              )}
              <div className="text-xs text-slate-400 font-mono break-all bg-[#0B111C] border border-white/[0.09] rounded p-3">
                <div className="text-slate-300 font-sans font-semibold mb-1">
                  Original Image SHA-256
                </div>
                {activeTest.capturedImage?.sha256}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs bg-[#0B111C] border border-white/[0.09] rounded-md p-4">
                <div>
                  <div className="text-slate-400">Test ID</div>
                  <div className="font-mono font-semibold text-white mt-0.5">
                    {activeTest.testId}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Presumptive Result</div>
                  <div className="mt-0.5">
                    <ResultLabel category={cls.category} confidence={cls.confidence} />
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Calibration Status</div>
                  <div className="text-slate-200 mt-0.5">{cal.status}</div>
                </div>
                <div>
                  <div className="text-slate-400">Image Quality</div>
                  <div className="text-slate-200 mt-0.5">
                    {qual.overallPass ? 'PASSED' : 'QUALITY WARNING'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Recording Officer</div>
                  <div className="text-slate-200 mt-0.5">
                    {activeTest.officerName} ({activeTest.officerId})
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Location ({activeTest.locationSource})</div>
                  <div className="font-mono text-slate-200 mt-0.5">
                    {activeTest.gpsLatitude !== null && activeTest.gpsLongitude !== null
                      ? `${activeTest.gpsLatitude.toFixed(5)}, ${activeTest.gpsLongitude.toFixed(5)}`
                      : 'Not recorded'}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-200">Officer Disposition</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'ACCEPTED', label: 'Accept Result' },
                      { id: 'FLAGGED', label: 'Flag for Supervisor' },
                      { id: 'RETEST_REQUIRED', label: 'Mark Retest Required' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setReviewAction(opt.id)}
                      className={`py-2.5 px-3 min-h-[44px] rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                        reviewAction === opt.id
                          ? 'bg-[#20C4D8]/15 border-[#20C4D8] text-white'
                          : 'bg-[#0B111C] border-white/[0.09] text-slate-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Finalization Attestation Note (Optional)
                </label>
                <textarea
                  rows={2}
                  value={finalNotes}
                  onChange={(e) => setFinalNotes(e.target.value)}
                  placeholder="Optional officer remarks recorded into custody log..."
                  className="w-full px-3 py-2 rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs focus:outline-none focus:border-[#20C4D8]"
                />
              </div>

              <div className="flex flex-wrap justify-between gap-3 pt-2 border-t border-white/[0.09]">
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md border border-white/[0.09] text-slate-300 text-xs font-medium cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFinalizeAndSign()}
                  className="inline-flex items-center gap-2 px-6 py-3 min-h-[46px] rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-[#101827] font-bold text-sm cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {busy
                      ? 'Signing with Server Ed25519 Key...'
                      : 'Finalize & Sign Evidence Record'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const QualityRow: React.FC<{ label: string; pass: boolean; metric: string }> = ({
  label,
  pass,
  metric,
}) => (
  <div className="flex items-center justify-between gap-2 py-2 border-b border-white/[0.07]">
    <div className="flex items-center gap-2">
      {pass ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
      ) : (
        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
      )}
      <span className="text-slate-200">{label}</span>
    </div>
    <span className={`font-mono tabular-nums ${pass ? 'text-emerald-300' : 'text-rose-300'}`}>
      {metric}
    </span>
  </div>
);
