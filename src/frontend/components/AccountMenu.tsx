import { onDemandDialog } from './onDemandDialog';

export default onDemandDialog(
  () => import('./AccountMenuBody'),
  'Account menu',
  props => props.onClose({ restoreFocus: true })
);
