import { uiPx } from '../lib/uiScale';

/** Passive toggle artwork. The containing control owns input and semantics. */
export default function ToggleIndicator({ checked, variant = 'orange', compact = false }: any) {
  const shell = compact ? 'h-3.75 w-7' : 'h-5 w-9.5';
  const knob = compact ? 'h-2.75 w-2.75' : 'h-4 w-4';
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
