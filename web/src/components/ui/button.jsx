import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  "sheen inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-all duration-200 ease-out disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 aria-invalid:border-destructive active:scale-[0.97]",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-[0_6px_20px_-8px_rgb(0_0_0/0.45)] hover:bg-primary/90',
        destructive: 'bg-destructive text-white shadow-xs hover:bg-destructive/90 focus-visible:ring-destructive/20',
        outline: 'glass text-foreground hover:bg-accent [&::after]:hidden',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80 [&::after]:hidden',
        ghost: 'hover:bg-accent hover:text-accent-foreground [&::after]:hidden',
        link: 'text-primary underline-offset-4 hover:underline [&::after]:hidden',
        yes: 'bg-yes text-yes-foreground shadow-[0_8px_24px_-8px_var(--yes)] hover:bg-yes/90',
        no: 'bg-no text-no-foreground shadow-[0_8px_24px_-8px_var(--no)] hover:bg-no/90',
        paid: 'bg-paid text-paid-foreground shadow-[0_8px_24px_-8px_var(--paid)] hover:bg-paid/90',
      },
      size: {
        default: 'h-11 px-5 py-2 has-[>svg]:px-4',
        sm: 'h-9 gap-1.5 px-4 has-[>svg]:px-3',
        lg: 'h-13 px-7 text-base has-[>svg]:px-5',
        icon: 'size-11',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

export function Button({ className, variant, size, asChild = false, ...props }) {
  const Comp = asChild ? Slot : 'button';
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}
