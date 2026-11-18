import { forwardRef } from 'react';

/** @type {import('react').ForwardRefRenderFunction<HTMLDivElement, import('react').HTMLAttributes<HTMLDivElement> & { className?: string; style?: import('react').CSSProperties; children?: import('react').ReactNode }>} */
const renderContextMenuSurface = ({ children, className = '', style = {}, ...props }, ref) => (
  <div
    ref={ref}
    role="menu"
    tabIndex={-1}
    className={`mila-context-menu ${className}`}
    style={style}
    {...props}
  >
    {children}
  </div>
);

const ContextMenuSurface = forwardRef(renderContextMenuSurface);
export default ContextMenuSurface;
