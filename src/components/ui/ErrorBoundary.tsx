import React from 'react';

/** If something unexpected breaks, show a friendly screen with a reload button instead of a blank page. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Unexpected error:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="min-h-screen grid place-items-center bg-slate-950 p-6 text-center">
        <div className="max-w-sm space-y-4">
          <div className="text-5xl">😕</div>
          <h1 className="text-xl font-extrabold text-slate-50">Something went wrong</h1>
          <p className="text-sm text-slate-400">The page ran into a problem. Your wallet and orders are safe. Reload to continue.</p>
          <button onClick={() => window.location.reload()} className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-sm">Reload page</button>
        </div>
      </div>
    );
  }
}
