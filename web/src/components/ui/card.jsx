import { cn } from '@/lib/utils';

export function Card({ className, ...props }) {
  return <div data-slot="card" className={cn('bg-card text-card-foreground flex flex-col gap-5 rounded-xl border py-5 shadow-xs', className)} {...props} />;
}
export function CardHeader({ className, ...props }) {
  return (
    <div
      data-slot="card-header"
      className={cn('@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-5 has-data-[slot=card-action]:grid-cols-[1fr_auto]', className)}
      {...props}
    />
  );
}
export function CardTitle({ className, ...props }) {
  return <div data-slot="card-title" className={cn('font-display text-xl leading-tight font-bold', className)} {...props} />;
}
export function CardDescription({ className, ...props }) {
  return <div data-slot="card-description" className={cn('text-muted-foreground text-sm', className)} {...props} />;
}
export function CardAction({ className, ...props }) {
  return <div data-slot="card-action" className={cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)} {...props} />;
}
export function CardContent({ className, ...props }) {
  return <div data-slot="card-content" className={cn('px-5', className)} {...props} />;
}
export function CardFooter({ className, ...props }) {
  return <div data-slot="card-footer" className={cn('flex items-center px-5', className)} {...props} />;
}
