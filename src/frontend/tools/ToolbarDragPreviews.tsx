import { getCardSurface } from '../../shared/cards';
import { memo, type RefObject } from 'react';
import { getCardTool, resolveDropSpec, tools, toolbarVariantPreviews } from './registry';
import type { CardTool, ItemData } from './cardConfiguration';
import { TOOLBAR_LINE_PREVIEW_SIZE } from './toolbarDragHotspot';

function renderPreview(id: string, tool: CardTool, dataOverrides: ItemData) {
  const ghostId = `ghost-${id}`;
  const item = { id: ghostId, type: tool.type, x: 0, y: 0, data: { ...tool.getInitialData(), ...dataOverrides } };
  return <div data-toolbar-preview={id} data-card-placement="canvas" data-card-surface={getCardSurface(item)} key={ghostId} className="mila-toolbar-drag-preview">
    {tool.render(item, { readOnly: true, isPreview: true, isEditing: false, isSelected: false })}
  </div>;
}

function ToolbarDragPreviews({ hostRef, drop }: { drop?: 'list' | 'shrink'; hostRef: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={hostRef} data-tool-drop={drop} className="mila-world-content absolute top-[-9999px] left-[-9999px] pointer-events-none" aria-hidden="true" inert={true}>
      <canvas width={1} height={1} />
      {tools.map(tool => renderPreview(tool.type, tool, {}))}
      {toolbarVariantPreviews.map(id => {
        const spec = resolveDropSpec(id);
        const tool = getCardTool(spec.type);
        return tool ? renderPreview(id, tool, spec.dataOverrides) : null;
      })}
      <div data-toolbar-preview="arrow" className="mila-toolbar-drag-preview">
        <svg width={TOOLBAR_LINE_PREVIEW_SIZE.width} height={TOOLBAR_LINE_PREVIEW_SIZE.height} viewBox="0 0 160 32">
          <defs>
            <marker id="ghost-arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="var(--mila-c-400)" />
            </marker>
          </defs>
          <path d="M 16 16 L 144 16" fill="none" stroke="var(--mila-c-400)" strokeWidth="2" markerEnd="url(#ghost-arrowhead)" />
        </svg>
      </div>
    </div>
  );
}

export default memo(ToolbarDragPreviews);
