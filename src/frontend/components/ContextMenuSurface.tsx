import { forwardRef, type HTMLAttributes, type Ref } from 'react';
import { MenuSurface } from '@the-open-board-foundation/milaboard-design/react';

const renderContextMenuSurface = (
  { children, className = '', style = {}, ...props }: HTMLAttributes<HTMLDivElement>,
  ref: Ref<HTMLDivElement>
) => (
  <MenuSurface
    ref={ref}
    className={`mila-context-menu ${className}`.trim()}
    style={style}
    {...props}
  >
    {children}
  </MenuSurface>
);

const ContextMenuSurface = forwardRef(renderContextMenuSurface);
export default ContextMenuSurface;
