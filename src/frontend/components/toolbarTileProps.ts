import type { ResponsiveToolbarEntry } from '../tools/responsiveToolbar';
import { getBundledToolbarAction } from '../tools/actions/bundledActions';

export const getToolbarPickerTriggerProps = (action: string | undefined, activeId: string | undefined) => {
  const dialog = action && getBundledToolbarAction(action)?.dialog;
  if (!dialog) return {};
  return { ...dialog.triggerAttributes, 'aria-expanded': activeId === action, 'aria-haspopup': 'dialog' as const };
};

export const getToolHint = (item: ResponsiveToolbarEntry) => {
  const label = item.label || item.id;
  return item.draggable ? `${label}. Click to add or drag onto the board.` : label;
};
