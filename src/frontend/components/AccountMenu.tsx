import { useLayoutEffect } from 'react';
import { onDemandDialog } from './onDemandDialog';

const AccountMenuBody = onDemandDialog(
  () => import('./AccountMenuBody'),
  'Account menu',
  props => props.onClose({ restoreFocus: true })
);

export default function AccountMenu(props: React.ComponentProps<typeof AccountMenuBody>) {
  const { onClose } = props;

  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onClose({ restoreFocus: true });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return <AccountMenuBody {...props} />;
}
