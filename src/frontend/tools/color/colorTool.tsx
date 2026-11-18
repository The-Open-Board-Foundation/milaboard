import { Palette } from 'lucide-react';
import { createColorSwatchData } from '../../../shared/domain/colorSwatch';
import { BoardTool } from '../BoardTool';
import ColorSwatchCard from '../../features/colors/ColorSwatchCard';

export class ColorTool extends BoardTool {
  constructor() {
    super('color', 'Color', <Palette size={20} />);
    this.selectOnCreate = false;
  }

  getInitialData() {
    return createColorSwatchData('#6592c5', 'HEX');
  }

  onDoubleClick() {}

  render(item: any, context: any) {
    return <ColorSwatchCard item={item} ctx={context} />;
  }
}
