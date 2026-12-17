import React from 'react';
import { APP_VARIANT, recordDevDiagnostic } from '../config/appVariant';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'Terjadi kesalahan aplikasi.' };
  }

  override componentDidCatch(error: Error): void {
    recordDevDiagnostic('error', 'ErrorBoundary', error.message || 'Unhandled UI error');
    if (APP_VARIANT.enableDebugLogs) {
      console.error('App ErrorBoundary caught:', error.message);
    }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <div className="glass-surface max-w-lg w-full rounded-2xl p-6 space-y-4">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Terjadi Gangguan Sistem
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors"
            >
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
