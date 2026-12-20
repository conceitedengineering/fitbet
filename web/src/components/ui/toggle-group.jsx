import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-full text-sm font-semibold transition-all duration-200 hover:bg-muted hover:text-muted-foreground disabled:pointer-events-none disabled:opacity-40 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] outline-none transition-[color,box-shadow] whitespace-nowrap",
  {
    variants: {
      variant: {
        default: 'bg-transparent',
        outline: 'glass hover:bg-accent hover:text-accent-foreground data-[state=on]:border-transparent data-[state=on]:shadow-[0_6px_18px_-8px_rgb(0_0_0/0.45)]',
      },
      size: {
        default: 'h-11 px-4 min-w-11',
        sm: 'h-9 px-3.5 min-w-9',
        lg: 'h-12 px-4 min-w-12',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

export function ToggleGroup({ className, variant, size, children, ...props }) {
  return (
    <ToggleGroupPrimitive.Root data-slot="toggle-group" data-variant={variant} data-size={size} className={cn('flex flex-wrap items-center gap-2', className)} {...props}>
      {children}
    </ToggleGroupPrimitive.Root>
  );
}

export function ToggleGroupItem({ className, variant = 'outline', size, ...props }) {
  return <ToggleGroupPrimitive.Item data-slot="toggle-group-item" className={cn(toggleVariants({ variant, size }), className)} {...props} />;
}
