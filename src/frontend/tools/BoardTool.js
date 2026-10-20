import { createElement } from 'react';

export class BoardTool {
  constructor(type, name, icon) { this.type = type; this.name = name; this.icon = icon; this.editOnCreate = false; this.selectOnCreate = true; }
  getInitialData() { return {}; }
  /** @returns {import('react').ReactElement} */
  render(item, context) { void item; void context; return createElement('div', null, 'Abstract'); }
  onDoubleClick(item, context) { void item; void context; }
  renderBadge(item, context) { void item; void context; return null; }
}
