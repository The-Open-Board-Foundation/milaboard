import ImagePicker from '../../components/ImagePicker';
import type { ToolbarActionDialogProps } from './bundledActions';

export default function ImageToolbarDialog({ context, left, top, onClose }: ToolbarActionDialogProps) {
  return <ImagePicker left={left} top={top} onClose={onClose}
    boardImages={context.boardImages} onPickFiles={context.addImages} />;
}
