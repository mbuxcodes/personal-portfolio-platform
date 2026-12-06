import type { ReactNode, Ref } from 'react';

interface FormMessageProps {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/**
 * A failure for the form as a whole. It is an `alert`, so a screen reader announces it when it
 * appears, and it can take focus (`tabIndex=-1`) so a keyboard user lands on it after a failed
 * submit. The edge and the words carry the meaning, not the color alone.
 */
export function FormAlert({ children, ref }: FormMessageProps) {
  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="rounded-md border-2 border-danger bg-surface p-4 text-body-sm text-text-primary"
    >
      {children}
    </div>
  );
}

/** A confirmation that something worked. Always in the page, so its changes are announced. */
export function FormStatus({ children, ref }: FormMessageProps) {
  return (
    <div
      ref={ref}
      role="status"
      tabIndex={-1}
      className={
        children
          ? 'rounded-md border-2 border-success bg-surface p-4 text-body-sm text-text-primary'
          : undefined
      }
    >
      {children}
    </div>
  );
}
