import React from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B111C] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-lg bg-[#0F1726] border border-white/[0.09] rounded p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-semibold text-white">Application Recovery</h1>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              TRACE encountered a runtime error while processing the current view. Your finalized
              evidence records on the server remain intact.
            </p>
            <div className="bg-[#0B111C] border border-white/[0.09] rounded p-3 text-xs font-mono text-rose-300 break-words">
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] text-[#101827] font-semibold text-sm hover:bg-[#19B0C3] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Reload TRACE
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
