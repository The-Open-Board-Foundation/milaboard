import { onDemandDialog } from './onDemandDialog';

export default onDemandDialog(
  () => import('./DrawingToolbarPanel'),
  'Drawing toolbar',
  props => props.onDiscard()
);
