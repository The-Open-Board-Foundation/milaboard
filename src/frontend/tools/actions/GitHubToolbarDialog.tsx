import GitHubPicker from '../../components/GitHubPicker';
import type { ToolbarActionDialogProps } from './bundledActions';

export default function GitHubToolbarDialog({ context, left, top, onClose }: ToolbarActionDialogProps) {
  return (
    <GitHubPicker
      {...context.github}
      left={left}
      top={top}
      boardScope={context.boardScope}
      onClose={onClose}
      onOpenIntegrations={() => {
        onClose();
        context.openIntegrations();
      }}
    />
  );
}
