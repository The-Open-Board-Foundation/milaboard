import { createElement, type ReactNode } from 'react';
import type { CardTool, ToolContext, ToolItem } from './cardConfiguration';

/** Shared defaults for card tools. Each card type overrides what it needs. */
export class BoardTool implements CardTool {
  type: string;
  name: string;
  icon: ReactNode;
  editOnCreate = false;
  selectOnCreate = true;
  constructor(type: string, name: string, icon: ReactNode) { this.type = type; this.name = name; this.icon = icon; }
  getInitialData(): Record<string, any> { return {}; }
  render(item: ToolItem, context: ToolContext): ReactNode { void item; void context; return createElement('div', null, 'Abstract'); }
  onDoubleClick(item: ToolItem, context: ToolContext): void { void item; void context; }
  renderBadge(item: ToolItem, context: ToolContext): ReactNode { void item; void context; return null; }
}
