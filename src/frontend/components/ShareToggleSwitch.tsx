import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { ICON_SIZE, uiPx } from '../lib/uiScale';

export default function ShareToggleSwitch({
  checked,
  disabled,
  onChange,
  ariaLabel,
  ariaLabelledBy,
  size = 'md'
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (nextChecked: boolean) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  size?: 'sm' | 'md';
}) {
  const width = size === 'sm' ? 28 : 36;
  const height = size === 'sm' ? 16 : 20;
  const knob = size === 'sm' ? 12 : 16;
  const inset = 2;
  const left = checked ? width - knob - inset : inset;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex shrink-0 cursor-pointer items-center rounded-full transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      style={{
        width: uiPx(width),
        height: uiPx(height),
        backgroundColor: checked ? 'var(--mila-success)' : 'var(--mila-toggle-off)'
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none block rounded-full bg-white shadow-xs transition-[left] duration-fast"
        style={{
          position: 'absolute',
          top: uiPx(inset),
          left: uiPx(left),
          width: uiPx(knob),
          height: uiPx(knob)
        }}
      />
    </button>
  );
}

export function CopyLinkButton({
  copied,
  disabled,
  onClick,
  height = 36,
  minWidth = 100
}: {
  copied: boolean;
  disabled?: boolean;
  onClick: () => void;
  height?: number;
  minWidth?: number;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="relative shrink-0 cursor-pointer overflow-hidden rounded-r-ui-sm border px-3 font-semibold transition-colors duration-fast hover:bg-hover-soft disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        height: uiPx(height),
        minWidth: uiPx(minWidth),
        fontSize: uiPx(12.5),
        borderColor: copied ? 'var(--mila-success)' : 'var(--mila-edge)',
        backgroundColor: copied ? 'var(--mila-success)' : 'transparent',
        color: copied ? 'var(--mila-white)' : 'var(--mila-text-heading)'
      }}
    >
      <span className={`inline-flex items-center justify-center gap-1 transition-opacity duration-fast ${copied ? 'opacity-0' : 'opacity-100'}`}>
        Copy link
      </span>
      <span
        aria-hidden={!copied}
        className={`pointer-events-none absolute inset-0 inline-flex items-center justify-center gap-1 text-white transition-opacity duration-fast ${copied ? 'opacity-100' : 'opacity-0'}`}
      >
        <Check size={ICON_SIZE.sm} strokeWidth={2.5} />
        Copied
      </span>
    </button>
  );
}

export function CollapsibleToggleContent({
  open,
  children
}: {
  open: boolean;
  children: ReactNode;
}) {
  return (
    <div
      aria-hidden={!open}
      className="grid transition-[grid-template-rows,opacity] duration-fast ease-out"
      style={{
        gridTemplateRows: open ? '1fr' : '0fr',
        opacity: open ? 1 : 0
      }}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
