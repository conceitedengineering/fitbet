import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';

export const AlertDialog = (props) => <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
export const AlertDialogTrigger = (props) => <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;

export function AlertDialogContent({ className, ...props }) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/30 backdrop-blur-sm" />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        className={cn(
          'glass-strong data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-5 rounded-[1.75rem] p-6 duration-200 sm:max-w-md',
          className
        )}
        {...props}
      />
    </AlertDialogPrimitive.Portal>
  );
}
export const AlertDialogHeader = ({ className, ...props }) => <div className={cn('flex flex-col gap-2 text-center sm:text-left', className)} {...props} />;
export const AlertDialogFooter = ({ className, ...props }) => <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />;
export const AlertDialogTitle = ({ className, ...props }) => <AlertDialogPrimitive.Title className={cn('font-display text-2xl font-bold', className)} {...props} />;
export const AlertDialogDescription = ({ className, ...props }) => <AlertDialogPrimitive.Description className={cn('text-muted-foreground text-sm', className)} {...props} />;
export const AlertDialogAction = ({ className, variant, ...props }) => <AlertDialogPrimitive.Action className={cn(buttonVariants({ variant }), className)} {...props} />;
export const AlertDialogCancel = ({ className, ...props }) => <AlertDialogPrimitive.Cancel className={cn(buttonVariants({ variant: 'outline' }), className)} {...props} />;
