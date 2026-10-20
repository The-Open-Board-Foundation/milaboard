import { Palette } from 'lucide-react';
import { createColorSwatchData } from '../../../shared/domain/colorSwatch.js';
import { BoardTool } from '../BoardTool.js';
import ColorSwatchCard from '../../features/colors/ColorSwatchCard.jsx';

export class ColorTool extends BoardTool {
  constructor() {
    super('color', 'Color', <Palette size={20} />);
    this.selectOnCreate = false;
  }

  getInitialData() {
    return createColorSwatchData('#6592c5', 'HEX');
  }

  onDoubleClick() {}

  render(item, context) {
    return <ColorSwatchCard item={item} ctx={context} />;
  }
}
