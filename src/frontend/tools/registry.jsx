import { ArrowTool, BoardNodeTool, ColumnTool, DrawTool, NoteTool } from './boardTools.jsx';

export const tools = [
  new BoardNodeTool(),
  new NoteTool(),
  new ColumnTool(),
  new DrawTool()
];

// Combine standard sidebar tools with hidden system tools like arrows
export const toolRegistry = { 
  ...tools.reduce((acc, tool) => { acc[tool.type] = tool; return acc; }, {}),
  'arrow': new ArrowTool() 
};


