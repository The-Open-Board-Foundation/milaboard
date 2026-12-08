import { ToggleIndicator as DesignToggleIndicator } from '@the-open-board-foundation/milaboard-design/react';

/** Passive toggle artwork. The containing control owns input and semantics. */
export default function ToggleIndicator({
  checked,
  variant = 'orange',
  compact = false
}: {
  checked: boolean;
  variant?: 'orange' | 'green';
  compact?: boolean;
}) {
  return (
    <DesignToggleIndicator
      checked={checked}
      size={compact ? 'sm' : 'md'}
      variant={variant === 'green' ? 'success' : 'accent'}
    />
  );
}
