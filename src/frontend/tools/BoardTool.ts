import { createElement } from 'react';

export class BoardTool {
  type: any;
  name: any;
  icon: any;
  editOnCreate: boolean;
  selectOnCreate: boolean;
  constructor(type: any, name: any, icon: any) { this.type = type; this.name = name; this.icon = icon; this.editOnCreate = false; this.selectOnCreate = true; }
  getInitialData(): any { return {}; }
  render(item?: any, context?: any): any { void item; void context; return createElement('div', null, 'Abstract'); }
  onDoubleClick(item: any, context: any) { void item; void context; }
  renderBadge(item: any, context: any): any { void item; void context; return null; }
}
