import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Switch } from '@the-open-board-foundation/milaboard-design/react';
import { ICON_SIZE, uiPx } from '../lib/uiScale';

export default function ShareToggleSwitch({
  checked,
  id,
  disabled,
  onChange,
  ariaLabel,
  ariaLabelledBy,
  size = 'md'
}: {
  checked: boolean;
  id?: string;
  disabled?: boolean;
  onChange: (nextChecked: boolean) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <Switch
      checked={checked}
      id={id}
      disabled={disabled}
      onCheckedChange={onChange}
      ariaLabel={ariaLabel}
      ariaLabelledBy={ariaLabelledBy}
      size={size}
      variant="success"
    />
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
