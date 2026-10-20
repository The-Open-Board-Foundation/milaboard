import ContextMenuSurface from './ContextMenuSurface.jsx';
import { uiPx } from '../lib/uiScale.js';
export { ContextMenuSurface };

export const ContextMenuRow = ({ children, className = '', ...props }) => (
  <button
    type="button"
    role="menuitem"
    tabIndex={-1}
    className={`mila-context-menu-row flex w-full items-center gap-2 text-left transition-colors ${className}`}
    {...props}
  >
    {children}
  </button>
);

export const ContextMenuDivider = ({ margin = 5 }) => (
  <div role="separator" className="h-px" style={{ backgroundColor: 'var(--mila-ctx-divider)', margin: `${uiPx(margin)} 0` }} />
);

