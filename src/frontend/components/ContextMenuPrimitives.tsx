import { MenuItem, MenuSeparator } from '@the-open-board-foundation/milaboard-design/react';
import ContextMenuSurface from './ContextMenuSurface';
import { uiPx } from '../lib/uiScale';

export { ContextMenuSurface };

export const ContextMenuRow = ({ children, className = '', ...props }: any) => (
  <MenuItem
    keepOpen
    className={`mila-context-menu-row mila-context-action flex w-full items-center gap-2 text-left ${className}`.trim()}
    {...props}
  >
    {children}
  </MenuItem>
);

export const ContextMenuDivider = ({ margin = 5 }: any) => (
  <MenuSeparator style={{ margin: `${uiPx(margin)} 0` }} />
);
