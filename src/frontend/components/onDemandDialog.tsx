import type { ComponentType, ReactNode } from 'react';
import { onDemandComponent } from '../lib/onDemandComponent';
import ModalShell from './ModalShell';

export function onDemandDialog<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  name: string,
  dismiss: (props: Props) => void,
  loading?: ReactNode
) {
  return onDemandComponent(load, {
    loading,
    onError: (retry, props) => (
      <ModalShell portal ariaLabel={name} onClose={() => dismiss(props)}>
        {close => (
          <div className="space-y-4 p-5">
            <p role="alert">Could not load {name.toLowerCase()}.</p>
            <div className="flex flex-wrap gap-4">
              <button type="button" className="font-semibold underline" onClick={retry}>Retry</button>
              <button type="button" className="underline" onClick={close}>Dismiss</button>
            </div>
          </div>
        )}
      </ModalShell>
    )
  });
}
