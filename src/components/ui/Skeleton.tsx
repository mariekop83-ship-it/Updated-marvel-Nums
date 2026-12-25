import React from 'react';

/** Grey shimmering placeholder shown while data loads, so the page never looks empty or frozen. */
export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`skeleton rounded-xl ${className}`} aria-hidden="true" />
);

const Card: React.FC<{ children?: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`rounded-2xl border border-slate-800 bg-slate-900 p-5 ${className}`}>{children}</div>
);

export const PageSkeleton: React.FC<{ variant?: 'dashboard' | 'list' | 'form' }> = ({ variant = 'list' }) => (
  <div className="space-y-5" role="status" aria-label="Loading">
    {variant === 'dashboard' && (
      <>
        <Card className="space-y-3"><Skeleton className="h-4 w-28" /><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-full max-w-md" /></Card>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map(i => (
            <Card key={i} className="space-y-3"><Skeleton className="h-3 w-20" /><Skeleton className="h-7 w-24" /><Skeleton className="h-9 w-full" /></Card>
          ))}
        </div>
        <Card className="space-y-3">
          {[0, 1, 2].map(i => <Skeleton key={i} className="h-12 w-full" />)}
        </Card>
      </>
    )}
    {variant === 'list' && (
      <>
        <div className="space-y-2"><Skeleton className="h-7 w-48" /><Skeleton className="h-4 w-72 max-w-full" /></div>
        {[0, 1, 2, 3].map(i => (
          <Card key={i} className="flex items-center justify-between gap-4">
            <div className="space-y-2 flex-1"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-5 w-1/2" /><Skeleton className="h-3 w-2/3" /></div>
            <Skeleton className="h-9 w-20" />
          </Card>
        ))}
      </>
    )}
    {variant === 'form' && (
      <>
        <div className="space-y-2"><Skeleton className="h-7 w-48" /><Skeleton className="h-4 w-64 max-w-full" /></div>
        <Card className="space-y-4">
          <Skeleton className="h-11 w-full" /><Skeleton className="h-11 w-full" /><Skeleton className="h-11 w-full" /><Skeleton className="h-12 w-40" />
        </Card>
      </>
    )}
    <span className="sr-only">Loading...</span>
  </div>
);
