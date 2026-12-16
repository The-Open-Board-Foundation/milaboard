import { onDemandDialog } from '../../components/onDemandDialog';

const Panel = onDemandDialog(
  () => import('./QuickNotesPanelBody'),
  'Quick Notes',
  props => props.onClose?.({ restoreFocus: true })
);

export default function QuickNotesPanel(props: Parameters<typeof Panel>[0]) {
  return props.isOpen ? <Panel {...props} /> : null;
}
