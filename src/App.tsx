import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Plus,
  History,
  ClipboardCheck,
  MapPin,
  Settings,
  LogOut,
  WifiOff,
  AlertTriangle,
  X,
  RefreshCw,
  Images,
} from 'lucide-react';
import type {
  AppSettings,
  AuditLogEntry,
  ClassificationProfile,
  DemonstrationSample,
  FieldTest,
  OfficerUser,
  OfflineDraftTest,
  ReferenceCardConfig,
  TestKitConfig,
} from './types/trace';
import {
  loadOfflineDrafts,
  removeOfflineDraft,
  saveOfflineDraft,
  traceApi,
} from './lib/api';
import { signOutFirebase } from './lib/firebase';
import { useOnlineStatus } from './hooks/usePWA';
import { TraceMark } from './components/TraceMark';
import { PWAInstallButton } from './components/PWAInstallButton';
import { LoginPage } from './components/LoginPage';
import { DashboardPage } from './components/DashboardPage';
import { FieldTestWorkflow } from './components/FieldTestWorkflow';
import { TestHistoryPage } from './components/TestHistoryPage';
import { EvidenceDetailPage } from './components/EvidenceDetailPage';
import { LocationMapPage } from './components/LocationMapPage';
import { AdminPanelPage } from './components/AdminPanelPage';
import { SampleGalleryPage } from './components/SampleGalleryPage';

type ActiveView =
  | 'dashboard'
  | 'new-test'
  | 'samples'
  | 'history'
  | 'reviews'
  | 'map'
  | 'admin'
  | 'detail';

const DEFAULT_SETTINGS: AppSettings = {
  agencyName: 'National Forensic Narcotics Field Unit (Demo)',
  divisionName: 'Field Colorimetric Evidence Division',
  requireGpsOrExplicitManualReason: true,
  autoFlagInconclusiveForSupervisor: true,
  minBlurThreshold: 45,
  minConfidenceThreshold: 70,
  demonstrationModeEnabled: true,
};

const ROLE_DISPLAY: Record<string, string> = {
  FIELD_OFFICER: 'Field Officer',
  SUPERVISOR: 'Supervisor',
  ADMIN: 'Administrator',
};

export default function App() {
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<OfficerUser | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('dashboard');
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [selectedSampleForWorkflow, setSelectedSampleForWorkflow] =
    useState<DemonstrationSample | null>(null);

  const [testKits, setTestKits] = useState<TestKitConfig[]>([]);
  const [profiles, setProfiles] = useState<ClassificationProfile[]>([]);
  const [referenceCards, setReferenceCards] = useState<ReferenceCardConfig[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [tests, setTests] = useState<FieldTest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraftTest[]>(() =>
    loadOfflineDrafts()
  );

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [syncingDrafts, setSyncingDrafts] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Listen for Google Maps Demo Key quota-exceeded signals
  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const loadWorkspaceData = useCallback(async (authenticatedUser: OfficerUser) => {
    setLoadingWorkspace(true);
    try {
      const [catalogRes, testsRes] = await Promise.all([
        traceApi.getCatalog(),
        traceApi.listTests(),
      ]);
      setTestKits(catalogRes.testKits);
      setProfiles(catalogRes.classificationProfiles);
      setReferenceCards(catalogRes.referenceCards);
      setSettings(catalogRes.settings);
      setTests(testsRes.tests);

      if (authenticatedUser.role === 'ADMIN') {
        try {
          const auditRes = await traceApi.adminGetAuditLogs();
          setAuditLogs(auditRes.auditLogs);
        } catch {
          setAuditLogs([]);
        }
      } else {
        setAuditLogs([]);
      }
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'Unable to refresh workspace records.'
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  const handleAuthenticated = async (authenticatedUser: OfficerUser) => {
    setUser(authenticatedUser);
    setActiveView('dashboard');
    setSelectedTestId(null);
    await loadWorkspaceData(authenticatedUser);
  };

  const handleSignOut = async () => {
    try {
      await traceApi.logout();
    } catch {
      // Ignore network signout failure
    }
    try {
      await signOutFirebase();
    } catch {
      // Ignore Firebase signout error when signed in via demo account
    }
    setUser(null);
    setTests([]);
    setAuditLogs([]);
    setSelectedTestId(null);
    setActiveView('dashboard');
  };

  const handleRefreshCatalog = async () => {
    if (!user) return;
    await loadWorkspaceData(user);
  };

  const handleSelectTest = async (testId: string) => {
    setSelectedTestId(testId);
    setActiveView('detail');
    try {
      const res = await traceApi.getTest(testId);
      setTests((prev) => {
        const exists = prev.some((t) => t.testId === testId);
        return exists
          ? prev.map((t) => (t.testId === testId ? res.test : t))
          : [res.test, ...prev];
      });
    } catch {
      // Fall back to already-loaded record in state
    }
  };

  const handleTestUpdated = (updated: FieldTest) => {
    setTests((prev) => {
      const exists = prev.some((t) => t.testId === updated.testId);
      return exists
        ? prev.map((t) => (t.testId === updated.testId ? updated : t))
        : [updated, ...prev];
    });
  };

  const handleWorkflowComplete = (finalizedTest: FieldTest) => {
    handleTestUpdated(finalizedTest);
    setSelectedTestId(finalizedTest.testId);
    setActiveView('detail');
    setStatusNotice(
      `Evidence record ${finalizedTest.testId} finalized and sealed with Ed25519 signature.`
    );
    if (user?.role === 'ADMIN') {
      void traceApi
        .adminGetAuditLogs()
        .then((res) => setAuditLogs(res.auditLogs))
        .catch(() => {});
    }
  };

  const handleSaveOfflineDraft = (draft: OfflineDraftTest) => {
    const updated = saveOfflineDraft(draft);
    setOfflineDrafts(updated);
    setActiveView('dashboard');
    setStatusNotice(
      `Saved unsigned local draft ${draft.draftId}. Synchronize when online to calibrate and sign.`
    );
  };

  const handleSyncDrafts = async () => {
    if (!isOnline || !user || offlineDrafts.length === 0 || syncingDrafts) return;
    setSyncingDrafts(true);
    let syncedCount = 0;
    try {
      for (const draft of offlineDrafts) {
        const created = await traceApi.registerTest({
          ...draft.registration,
          deviceTimestamp: draft.savedAt,
          deviceInfo: navigator.userAgent.slice(0, 120),
          isSimulated: Boolean(draft.isSimulated),
          syncedFromOffline: true,
        });
        if (draft.imageDataUrl) {
          await traceApi.uploadTestImage(created.test.testId, {
            dataUrl: draft.imageDataUrl,
            mimeType: draft.imageMimeType || 'image/jpeg',
            width: draft.imageWidth || 1024,
            height: draft.imageHeight || 768,
            captureMethod: draft.isSimulated ? 'DEMO' : 'UPLOAD',
            isSimulated: Boolean(draft.isSimulated),
            demoScenario: draft.demoScenario,
          });
        }
        const remaining = removeOfflineDraft(draft.draftId);
        setOfflineDrafts(remaining);
        syncedCount += 1;
      }
      await loadWorkspaceData(user);
      setStatusNotice(
        `Synced ${syncedCount} offline draft${syncedCount === 1 ? '' : 's'} to server. Open each record to complete calibration and signing.`
      );
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'Failed to sync one or more offline drafts.'
      );
    } finally {
      setSyncingDrafts(false);
    }
  };

  const selectedTest = useMemo(
    () => tests.find((t) => t.testId === selectedTestId) || null,
    [tests, selectedTestId]
  );

  const pendingReviewCount = useMemo(
    () =>
      tests.filter(
        (t) =>
          t.reviewStatus === 'PENDING' ||
          t.reviewStatus === 'FLAGGED' ||
          t.reviewStatus === 'RETEST_REQUIRED'
      ).length,
    [tests]
  );

  if (!user) {
    return (
      <>
        {gmpQuotaExceeded && (
          <div className="sticky top-0 z-50 bg-amber-950/95 border-b border-amber-500/40 px-4 py-2.5 text-xs text-amber-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>Google Maps free quota reached.</strong> Switch to your own Google Cloud
                project API key to continue loading interactive maps.{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-amber-300 hover:text-white"
                >
                  Learn how to upgrade
                </a>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGmpQuotaExceeded(false)}
              className="p-1 text-amber-300 hover:text-white cursor-pointer"
              aria-label="Dismiss quota banner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <LoginPage onAuthenticated={(u) => void handleAuthenticated(u)} />
      </>
    );
  }

  const canReview = user.role === 'SUPERVISOR' || user.role === 'ADMIN';
  const isAdmin = user.role === 'ADMIN';

  const navItems: {
    id: ActiveView;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'dashboard', label: 'Overview', shortLabel: 'Overview', icon: LayoutDashboard },
    { id: 'new-test', label: 'New Field Test', shortLabel: 'New Test', icon: Plus },
    { id: 'samples', label: 'Sample Gallery', shortLabel: 'Samples', icon: Images },
    { id: 'history', label: 'Evidence Ledger', shortLabel: 'Records', icon: History },
    ...(canReview
      ? [
          {
            id: 'reviews' as ActiveView,
            label: 'Supervisor Queue',
            shortLabel: 'Reviews',
            icon: ClipboardCheck,
            badge: pendingReviewCount,
          },
        ]
      : []),
    { id: 'map', label: 'Field Map', shortLabel: 'Map', icon: MapPin },
    ...(isAdmin
      ? [{ id: 'admin' as ActiveView, label: 'Administration', shortLabel: 'Admin', icon: Settings }]
      : []),
  ];

  const mobileNavItems = navItems.slice(0, 5);

  const breadcrumbTrail = (() => {
    switch (activeView) {
      case 'dashboard':
        return ['TRACE', 'Overview'];
      case 'new-test':
        return ['TRACE', 'Field Test Protocol'];
      case 'samples':
        return ['TRACE', 'Sample Gallery'];
      case 'history':
        return ['TRACE', 'Evidence Ledger'];
      case 'reviews':
        return ['TRACE', 'Supervisor Queue'];
      case 'map':
        return ['TRACE', 'Geospatial Map'];
      case 'admin':
        return ['TRACE', 'Administration'];
      case 'detail':
        return ['TRACE', 'Evidence Ledger', selectedTest?.testId || 'Dossier'];
    }
  })();

  return (
    <div className="min-h-screen bg-[#0B111C] text-slate-100 flex flex-col">
      {/* Google Maps Demo Key Quota Exceeded Sticky Banner */}
      {gmpQuotaExceeded && (
        <div className="sticky top-0 z-50 bg-amber-950/95 border-b border-amber-500/40 px-4 py-2.5 text-xs text-amber-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Google Maps free quota reached.</strong> Switch to your own Google Cloud
              project billing-enabled API key to restore interactive maps.{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-amber-300 hover:text-white"
              >
                Quota documentation
              </a>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="p-1 text-amber-300 hover:text-white cursor-pointer"
            aria-label="Dismiss quota notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Offline Connectivity Banner */}
      {!isOnline && (
        <div className="bg-amber-950/60 border-b border-amber-500/35 px-4 py-2 text-xs text-amber-200 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            Offline mode — new entries are stored locally as unsigned drafts until reconnected for
            server signing.
          </span>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Desktop Left Rail: Razor-Sharp Institutional Sidebar */}
        <aside className="hidden lg:flex w-56 shrink-0 flex-col bg-[#090E18] border-r border-white/[0.08] sticky top-0 h-screen">
          {/* Brand Masthead */}
          <div className="h-14 px-5 border-b border-white/[0.08] flex items-center gap-2.5">
            <TraceMark className="w-5 h-5 text-white shrink-0" />
            <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap">
              TRACE
            </span>
          </div>

          {/* Primary Navigation Links */}
          <nav className="flex-1 py-4 space-y-0.5 overflow-y-auto" aria-label="Primary navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                activeView === item.id ||
                (activeView === 'detail' && item.id === 'history');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedTestId(null);
                    if (item.id === 'new-test') setSelectedSampleForWorkflow(null);
                    setActiveView(item.id);
                  }}
                  className={`relative w-full flex items-center justify-between gap-2.5 px-5 py-2.5 min-h-[40px] text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'text-white bg-white/[0.05]'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.02]'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-[#20C4D8]"
                    />
                  )}
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#20C4D8]' : 'text-slate-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="font-mono text-[11px] text-amber-400 tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Unboxed Officer Identity & Actions Footer */}
          <div className="px-5 py-4 border-t border-white/[0.08] space-y-3.5">
            <PWAInstallButton />

            <div className="space-y-0.5">
              <div className="text-xs font-medium text-white truncate">{user.name}</div>
              <div className="text-[11px] font-mono text-slate-400 truncate">
                {user.officerId} · {ROLE_DISPLAY[user.role] || user.role}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{user.unit}</div>
            </div>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full inline-flex items-center gap-2 py-1.5 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Desktop Contextual Breadcrumb Bar */}
          <header className="hidden lg:flex h-14 sticky top-0 z-30 bg-[#0B111C]/90 backdrop-blur-md border-b border-white/[0.08] px-8 items-center justify-between gap-8">
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs">
              {breadcrumbTrail.map((crumb, idx) => (
                <React.Fragment key={crumb}>
                  {idx > 0 && (
                    <span className="text-slate-600" aria-hidden="true">
                      /
                    </span>
                  )}
                  <span
                    className={
                      idx === breadcrumbTrail.length - 1
                        ? 'text-slate-100 font-medium font-mono'
                        : 'text-slate-400'
                    }
                  >
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </nav>

            <div className="flex items-center gap-5 shrink-0">
              <span className="text-xs text-slate-400 truncate max-w-[260px]">
                {settings.divisionName}
              </span>
              {activeView !== 'dashboard' && activeView !== 'new-test' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSampleForWorkflow(null);
                    setActiveView('new-test');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded bg-[#F1F5F9] hover:bg-white text-[#090E18] font-semibold text-xs whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>New Field Test</span>
                </button>
              )}
            </div>
          </header>

          {/* Mobile Compact Header */}
          <header className="lg:hidden sticky top-0 z-30 h-13 bg-[#090E18]/95 backdrop-blur border-b border-white/[0.08] px-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <TraceMark className="w-5 h-5 text-white shrink-0" />
              <div className="min-w-0 flex items-baseline gap-2">
                <span className="text-sm font-bold text-white">TRACE</span>
                <span className="text-[11px] font-mono text-slate-400 truncate">
                  {user.officerId}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="p-2 min-w-[40px] min-h-[40px] text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Dismissible Action Notice */}
          {statusNotice && (
            <div className="mx-4 lg:mx-8 mt-4 rounded bg-[#121D2F] border border-[#20C4D8]/35 px-4 py-2.5 text-xs text-slate-200 flex items-center justify-between gap-3">
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice('')}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Routed View Viewport */}
          <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-7 pb-24 lg:pb-12">
            {loadingWorkspace && tests.length === 0 ? (
              <div className="flex items-center justify-center py-24 text-slate-400 gap-3 text-sm">
                <RefreshCw className="w-4 h-4 animate-spin text-[#20C4D8]" />
                Loading evidence ledger...
              </div>
            ) : (
              <>
                {activeView === 'dashboard' && (
                  <DashboardPage
                    user={user}
                    tests={tests}
                    auditLogs={auditLogs}
                    offlineDrafts={offlineDrafts}
                    isOnline={isOnline}
                    onStartNewTest={() => {
                      setSelectedSampleForWorkflow(null);
                      setActiveView('new-test');
                    }}
                    onSelectTest={(id) => void handleSelectTest(id)}
                    onSyncDrafts={() => void handleSyncDrafts()}
                    onNavigate={(view) => setActiveView(view)}
                  />
                )}

                {activeView === 'new-test' && (
                  <FieldTestWorkflow
                    user={user}
                    testKits={testKits}
                    profiles={profiles}
                    referenceCards={referenceCards}
                    isOnline={isOnline}
                    initialSample={selectedSampleForWorkflow}
                    onOpenSampleGallery={() => setActiveView('samples')}
                    onComplete={(finalized) => {
                      setSelectedSampleForWorkflow(null);
                      handleWorkflowComplete(finalized);
                    }}
                    onSaveOfflineDraft={handleSaveOfflineDraft}
                    onCancel={() => {
                      setSelectedSampleForWorkflow(null);
                      setActiveView('dashboard');
                    }}
                  />
                )}

                {activeView === 'samples' && (
                  <SampleGalleryPage
                    profiles={profiles}
                    referenceCards={referenceCards}
                    onSelectForWorkflow={(sample) => {
                      setSelectedSampleForWorkflow(sample);
                      setActiveView('new-test');
                    }}
                  />
                )}

                {activeView === 'history' && (
                  <TestHistoryPage
                    key="history-all"
                    tests={tests}
                    agencyName={settings.agencyName}
                    initialReviewFilter="ALL"
                    onSelectTest={(id) => void handleSelectTest(id)}
                    onTestUpdated={handleTestUpdated}
                  />
                )}

                {activeView === 'reviews' && canReview && (
                  <TestHistoryPage
                    key="history-pending"
                    tests={tests}
                    agencyName={settings.agencyName}
                    initialReviewFilter="PENDING"
                    onSelectTest={(id) => void handleSelectTest(id)}
                    onTestUpdated={handleTestUpdated}
                  />
                )}

                {activeView === 'map' && (
                  <LocationMapPage
                    tests={tests}
                    onSelectTest={(id) => void handleSelectTest(id)}
                  />
                )}

                {activeView === 'admin' && isAdmin && (
                  <AdminPanelPage
                    profiles={profiles}
                    referenceCards={referenceCards}
                    settings={settings}
                    onCatalogUpdated={handleRefreshCatalog}
                  />
                )}

                {activeView === 'detail' && selectedTest && (
                  <EvidenceDetailPage
                    test={selectedTest}
                    user={user}
                    agencyName={settings.agencyName}
                    onBack={() => setActiveView('history')}
                    onTestUpdated={handleTestUpdated}
                  />
                )}
              </>
            )}
          </main>
        </div>
      </div>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (compact <= 15% height) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#090E18]/95 backdrop-blur border-t border-white/[0.08] px-1 py-1"
        aria-label="Mobile navigation"
      >
        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: `repeat(${mobileNavItems.length}, minmax(0, 1fr))` }}
        >
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeView === item.id ||
              (activeView === 'detail' && item.id === 'history');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedTestId(null);
                  if (item.id === 'new-test') setSelectedSampleForWorkflow(null);
                  setActiveView(item.id);
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 min-h-[46px] text-[11px] font-medium transition-colors cursor-pointer ${
                  isActive ? 'text-[#20C4D8]' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full px-0.5">{item.shortLabel}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute top-1 right-2 font-mono text-[9px] font-bold text-amber-400 tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
