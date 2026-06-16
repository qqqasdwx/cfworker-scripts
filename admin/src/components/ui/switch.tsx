import type { InputHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

export function Switch({ className, checked, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <span className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-border bg-muted transition-colors has-[:checked]:bg-primary', className)}>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        {...props}
      />
      <span className="pointer-events-none ml-0.5 h-5 w-5 rounded-full bg-foreground shadow transition-transform peer-checked:translate-x-5 peer-checked:bg-primary-foreground" />
    </span>
  );
}
