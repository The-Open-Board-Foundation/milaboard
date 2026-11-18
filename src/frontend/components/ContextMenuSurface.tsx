import { forwardRef } from 'react';

const renderContextMenuSurface = ({ children, className = '', style = {}, ...props }: React.HTMLAttributes<HTMLDivElement>, ref: React.Ref<HTMLDivElement>) => (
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
