import { createElement, type ComponentType, type ReactNode } from 'react';
import type { CardProps, CardTool, ItemData, ToolContext, ToolItem } from './cardConfiguration';

/** Shared defaults for card tools. Each card type overrides what it needs. */
export class BoardTool implements CardTool {
  type: string;
  name: string;
  icon: ReactNode;
  /** Set from the CardDefinition when the registry creates the tool. */
  component!: ComponentType<CardProps>;
  unsortedComponent?: ComponentType<CardProps>;
  editOnCreate = false;
  selectOnCreate = true;
  constructor(type: string, name: string, icon: ReactNode) { this.type = type; this.name = name; this.icon = icon; }
  getInitialData(): ItemData { return {}; }
  render(item: ToolItem, context: ToolContext): ReactNode { return createElement(this.component, { item, ctx: context }); }
  renderUnsorted(item: ToolItem, context: ToolContext): ReactNode { return createElement(this.unsortedComponent ?? this.component, { item, ctx: context }); }
  onDoubleClick(item: ToolItem, context: ToolContext): void { void item; void context; }
  renderBadge(item: ToolItem, context: ToolContext): ReactNode { void item; void context; return null; }
}
