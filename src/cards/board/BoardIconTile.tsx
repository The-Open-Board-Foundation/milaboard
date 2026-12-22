import { createElement, type ReactNode } from 'react';
import { getBoardIcon } from '../../frontend/lib/boardOptions';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON } from '../../shared/domain/containerContent';

export default function BoardIconTile({ data, className, cover, showSymbol = true, children }: {
  data: { icon?: string; color?: string; secondaryColor?: string | null };
  className: string;
  cover?: ReactNode;
  showSymbol?: boolean;
  children?: ReactNode;
}) {
  const Icon = getBoardIcon(data.icon || DEFAULT_BOARD_ICON);
  const color = data.secondaryColor && /^#[0-9a-f]{6}$/i.test(data.secondaryColor) ? data.secondaryColor : undefined;
  return <span className={className} style={{ backgroundColor: data.color || DEFAULT_BOARD_COLOR }}>
    {cover ?? (showSymbol && <span aria-hidden="true" className="mila-board-node-symbol flex h-9 w-9 items-center justify-center rounded-ui-md bg-white/15 text-white/90">
      {createElement(Icon, { size: 22, fill: 'currentColor', className: 'text-white/90', style: { color } })}
    </span>)}
    {children}
  </span>;
}
