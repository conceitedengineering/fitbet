import { Toaster as Sonner } from 'sonner';

export function Toaster(props) {
  return (
    <Sonner
      theme="light"
      position="top-center"
      className="toaster group"
      toastOptions={{ classNames: { toast: 'font-sans !rounded-2xl !backdrop-blur-xl', title: '!font-semibold' } }}
      style={{ '--normal-bg': 'var(--primary)', '--normal-text': 'var(--primary-foreground)', '--normal-border': 'var(--primary)' }}
      {...props}
    />
  );
}
