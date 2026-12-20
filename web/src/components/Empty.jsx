import { Card, CardContent } from '@/components/ui/card';

export function Empty({ title, children, action }) {
  return (
    <Card className="items-center py-10 text-center">
      <CardContent className="flex max-w-sm flex-col items-center gap-3">
        <h2 className="font-display text-2xl font-bold">{title}</h2>
        {children && <p className="text-muted-foreground">{children}</p>}
        {action}
      </CardContent>
    </Card>
  );
}

export function Loading() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      <div className="bg-muted h-10 w-44 animate-pulse rounded-full" />
      <div className="glass h-36 animate-pulse rounded-[1.75rem]" />
      <div className="glass h-36 animate-pulse rounded-[1.75rem]" />
    </div>
  );
}

export function LoadError({ error, onRetry }) {
  return (
    <Card className="items-center py-10 text-center">
      <CardContent className="flex flex-col items-center gap-3">
        <h2 className="font-display text-2xl font-bold">{error?.status === 404 ? 'This doesn’t exist' : 'This didn’t load'}</h2>
        <p className="text-muted-foreground">{error?.message}</p>
        {onRetry && (
          <button className="font-semibold underline underline-offset-4" onClick={onRetry}>
            Try again
          </button>
        )}
      </CardContent>
    </Card>
  );
}
