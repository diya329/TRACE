import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight } from 'lucide-react';
import type { OfficerUser, UserRole } from '../types/trace';
import { traceApi, type DemoAccountInfo } from '../lib/api';
import { signInWithGooglePopup, syncFirebaseOfficerProfile } from '../lib/firebase';
import { TraceMark } from './TraceMark';

const WORKBENCH_HERO_IMG = '/src/assets/images/trace_login_workbench_1797404962278.jpg';

const DEMO_PASSWORDS: Record<string, string> = {
  'OFF-4012': 'TraceField@2026',
  'OFF-4019': 'TraceField@2026',
  'SUP-2041': 'TraceSuper@2026',
  'ADM-1001': 'TraceAdmin@2026',
};

const ROLE_LABELS: Record<UserRole, string> = {
  FIELD_OFFICER: 'Field Officer',
  SUPERVISOR: 'Supervisor',
  ADMIN: 'Administrator',
};

interface LoginPageProps {
  onAuthenticated: (user: OfficerUser) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onAuthenticated }) => {
  const [identifier, setIdentifier] = useState('OFF-4012');
  const [password, setPassword] = useState('TraceField@2026');
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    void traceApi
      .getDemoAccounts()
      .then((res) => setDemoAccounts(res.accounts))
      .catch(() => {});
  }, []);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await traceApi.login(identifier, password);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemoLogin = async (acct: DemoAccountInfo) => {
    setError('');
    setIdentifier(acct.officerId);
    const pw = DEMO_PASSWORDS[acct.officerId] || 'TraceField@2026';
    setPassword(pw);
    setLoading(true);
    try {
      const res = await traceApi.login(acct.officerId, pw);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      const fbUser = await signInWithGooglePopup();
      const profile = await syncFirebaseOfficerProfile(fbUser);
      const res = await traceApi.exchangeFirebaseSession({
        uid: fbUser.uid,
        email: fbUser.email || '',
        displayName: fbUser.displayName || fbUser.email || 'Officer',
        emailVerified: fbUser.emailVerified,
        role: profile.role,
        officerId: profile.officerId,
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or could not be completed.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090E18] text-slate-100 grid lg:grid-cols-12">
      {/* Left 7 Columns: Full-Bleed Editorial Forensic Photography with Precision Scrim */}
      <div className="lg:col-span-7 relative min-h-[380px] lg:min-h-screen flex flex-col justify-between overflow-hidden border-b lg:border-b-0 lg:border-r border-white/[0.08]">
        {!imgFailed ? (
          <img
            src={WORKBENCH_HERO_IMG}
            alt="Forensic colorimetric calibration reference card and sealed field evidence workbench"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-[#101827]" />
        )}

        {/* Measured multi-stop dark obsidian scrim for guaranteed 7:1+ contrast */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(9,14,24,0.88) 0%, rgba(11,17,28,0.52) 44%, rgba(9,14,24,0.96) 100%)',
          }}
        />

        {/* Subtle corner optical crop guides */}
        <div className="pointer-events-none absolute inset-6 hidden lg:block">
          <span className="absolute top-0 left-0 w-4 h-4 border-t border-l border-white/25" />
          <span className="absolute top-0 right-0 w-4 h-4 border-t border-r border-white/25" />
          <span className="absolute bottom-0 left-0 w-4 h-4 border-b border-l border-white/25" />
          <span className="absolute bottom-0 right-0 w-4 h-4 border-b border-r border-white/25" />
        </div>

        {/* Masthead */}
        <div className="relative z-10 px-8 lg:px-14 pt-8 lg:pt-12 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <TraceMark className="w-7 h-7 text-white" />
            <div className="flex items-baseline gap-3">
              <span className="text-lg font-bold tracking-tight text-white">TRACE</span>
              <span className="hidden sm:inline text-xs text-slate-400">
                Test Recording, Analysis &amp; Chain of Evidence
              </span>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            Field Screening Workbench
          </span>
        </div>

        {/* Editorial Headline & Technical Specification Ledger */}
        <div className="relative z-10 px-8 lg:px-14 pb-10 lg:pb-14 pt-20 space-y-8 max-w-2xl">
          <div className="space-y-4">
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold text-white leading-[1.12] tracking-tight">
              Calibrated colorimetric field evidence, sealed at capture.
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              Standardizes colorimetric reagent readings against physical reference patches,
              computes deterministic CIEDE2000 colour distances, and signs every record on the
              server with Ed25519 keys.
            </p>
          </div>

          {/* Unboxed hairline specification strip */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4 pt-6 border-t border-white/[0.14]">
            <div>
              <dt className="text-[11px] text-slate-400">Colour Space</dt>
              <dd className="text-sm font-mono text-white mt-0.5 tabular-nums">CIELAB D65</dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-400">Classification</dt>
              <dd className="text-sm font-mono text-white mt-0.5 tabular-nums">ΔE2000 Match</dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-400">Image Digest</dt>
              <dd className="text-sm font-mono text-white mt-0.5 tabular-nums">SHA-256</dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-400">Attestation</dt>
              <dd className="text-sm font-mono text-white mt-0.5 tabular-nums">Ed25519</dd>
            </div>
          </dl>

          <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
            Presumptive field screening documentation only. Outputs support evidentiary logging
            and do not replace confirmatory laboratory analysis.
          </p>
        </div>
      </div>

      {/* Right 5 Columns: Crisp Institutional Sign-In Terminal */}
      <div className="lg:col-span-5 flex items-center justify-center px-6 py-10 lg:px-14 bg-[#0B111C]">
        <div className="w-full max-w-sm space-y-7">
          <div className="space-y-1.5">
            <h2 className="text-xl font-semibold text-white">Officer Authentication</h2>
            <p className="text-sm text-slate-400">
              Sign in with your department credentials or agency Google account.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded bg-rose-950/40 border border-rose-500/35 text-rose-200 text-xs leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="officer-id" className="block text-xs font-medium text-slate-300">
                Officer ID or Email
              </label>
              <input
                id="officer-id"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                autoComplete="username"
                placeholder="OFF-4012"
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded bg-[#111927] border border-white/[0.12] text-white placeholder-slate-500 text-sm font-mono focus:border-[#20C4D8] focus:bg-[#131E30] transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="officer-pw" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <input
                id="officer-pw"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded bg-[#111927] border border-white/[0.12] text-white placeholder-slate-500 text-sm focus:border-[#20C4D8] focus:bg-[#131E30] transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 min-h-[44px] rounded bg-[#F1F5F9] hover:bg-white disabled:opacity-50 text-[#090E18] font-semibold text-sm transition-colors cursor-pointer"
            >
              <span>{loading ? 'Verifying credentials...' : 'Sign in'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="relative flex items-center">
            <div className="flex-1 border-t border-white/[0.08]" />
            <span className="px-3 text-[11px] text-slate-500">or</span>
            <div className="flex-1 border-t border-white/[0.08]" />
          </div>

          <button
            type="button"
            disabled={googleLoading}
            onClick={() => void handleGoogleSignIn()}
            className="w-full inline-flex items-center justify-center gap-2.5 py-2.5 px-4 min-h-[44px] rounded bg-transparent hover:bg-white/[0.04] border border-white/[0.14] text-slate-200 text-sm font-medium transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.46-1.71 4.28-5.27 4.28-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.03 3.2 2.88 7.36 2.88 12.5s4.15 9.3 9.29 9.3c5.36 0 8.91-3.77 8.91-9.08 0-.61-.07-1.08-.15-1.62z"
              />
            </svg>
            <span>
              {googleLoading ? 'Connecting Google account...' : 'Continue with Google'}
            </span>
          </button>

          {/* Compact Evaluation Access List (Clean Hairline Rows, Zero Card Clutter) */}
          <div className="pt-5 border-t border-white/[0.08] space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                Seeded Demonstration Accounts
              </span>
              <span className="text-[11px] font-mono text-amber-400/90">Demo Mode</span>
            </div>

            <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
              {demoAccounts.map((acct) => (
                <button
                  key={acct.officerId}
                  type="button"
                  disabled={loading}
                  onClick={() => void handleQuickDemoLogin(acct)}
                  className="w-full py-2.5 px-1.5 text-left hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-3 group cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 group-hover:text-white truncate">
                      {acct.name}
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                      <span className="font-mono text-slate-300">{acct.officerId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ROLE_LABELS[acct.role]}</span>
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400 group-hover:text-[#20C4D8] transition-colors whitespace-nowrap shrink-0">
                    Sign in →
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
