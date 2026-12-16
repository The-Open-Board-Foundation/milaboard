import type { ResponsiveToolbarEntry } from '../tools/responsiveToolbar';

const getToolbarIconShapeClass = (shape?: ResponsiveToolbarEntry['iconShape']) => {
  if (shape === 'document') return 'mila-toolbar-symbol-document';
  if (shape === 'medium') return 'mila-toolbar-icon-medium-height';
  return '';
};

const getToolIconTileClass = (item: any) => {
  if (item.bareIcon) return 'bg-transparent group-hover/tool:opacity-100 opacity-60';
  if (item.tileClass) return item.tileClass;
  return item.accent ? `${item.accent}` : '';
};

const getToolIconTileStyle = (item: any) => ((!item.bareIcon && !item.accent && !item.tileClass)
  ? { backgroundColor: 'var(--mila-sidebar-icon-bg)', color: 'var(--mila-sidebar-icon-text)' }
  : {});

export function ToolbarToolIcon({ item }: { item: ResponsiveToolbarEntry }) {
  const Icon = item.icon;
  if (!Icon) return null;
  return (
    <span className={`mila-toolbar-icon ${getToolbarIconShapeClass(item.iconShape)} flex items-center justify-center rounded-ui-sm transition-colors ${getToolIconTileClass(item)}`} style={getToolIconTileStyle(item)}>
      <Icon className={`${item.bareIcon ? '' : getToolbarIconShapeClass(item.iconShape)} ${item.iconClass || ''}`} size={item.bareIcon ? 29 : 21} strokeWidth={item.bareIcon ? 1.5 : 2} />
    </span>
  );
}
