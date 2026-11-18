import { uiPx } from '../lib/uiScale';

/** Passive toggle artwork. The containing control owns input and semantics. */
export default function ToggleIndicator({ checked, variant = 'orange', compact = false }: any) {
  const shell = compact ? 'h-[calc(15px*var(--mila-ui-scale))] w-[calc(28px*var(--mila-ui-scale))]' : 'h-[calc(20px*var(--mila-ui-scale))] w-[calc(38px*var(--mila-ui-scale))]';
  const knob = compact ? 'h-[calc(11px*var(--mila-ui-scale))] w-[calc(11px*var(--mila-ui-scale))]' : 'h-[calc(16px*var(--mila-ui-scale))] w-[calc(16px*var(--mila-ui-scale))]';
  const travel = compact ? 12 : 18;
  const color = checked
    ? variant === 'green' ? 'bg-success' : 'bg-accent'
    : 'bg-toggle-off';
  return (
    <span aria-hidden="true" className={`relative inline-block shrink-0 rounded-full transition-colors ${shell} ${color}`}>
      <span
        className={`absolute top-[2px] rounded-full transition-transform ${knob} ${checked ? 'bg-white' : 'bg-knob-off'}`}
        style={{ left: uiPx(2), transform: checked ? `translateX(${uiPx(travel)})` : 'translateX(0)' }}
      />
    </span>
  );
}
