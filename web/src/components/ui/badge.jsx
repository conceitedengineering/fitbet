import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-xs font-semibold w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] transition-[color,box-shadow] overflow-hidden',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'text-foreground',
        owed: 'border-transparent bg-owed/25 text-owed-ink',
        submitted: 'border-transparent bg-yes/12 text-yes-ink',
        verified: 'border-transparent bg-paid/15 text-paid-ink',
        rejected: 'border-transparent bg-no/12 text-no-ink',
        yes: 'border-transparent bg-yes/12 text-yes-ink',
        no: 'border-transparent bg-no/12 text-no-ink',
      },
    },
    defaultVariants: { variant: 'default' },
  }
);

export function Badge({ className, variant, asChild = false, ...props }) {
  const Comp = asChild ? Slot : 'span';
  return <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}
