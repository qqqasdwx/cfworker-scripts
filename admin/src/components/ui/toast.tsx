import { X } from 'lucide-react';
import { Button } from './button';

export interface ToastState {
  message: string;
  tone?: 'default' | 'error';
}

interface ToastProps {
  toast: ToastState | null;
  onClose: () => void;
}

export function Toast({ toast, onClose }: ToastProps) {
  if (!toast) {
    return null;
  }

  return (
    <div className="fixed bottom-5 right-5 z-[70] flex max-w-sm items-start gap-3 rounded-lg border border-border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-2xl">
      <div className={toast.tone === 'error' ? 'text-destructive' : 'text-foreground'}>{toast.message}</div>
      <Button type="button" variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={onClose}>
        <X className="h-4 w-4" />
        <span className="sr-only">关闭</span>
      </Button>
    </div>
  );
}
