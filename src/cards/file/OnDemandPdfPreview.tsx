import type { ReactNode } from 'react';
import { Button } from '@the-open-board-foundation/milaboard-design/react';
import { onDemandComponent } from '../../frontend/lib/onDemandComponent';

export default onDemandComponent<{
  loading: ReactNode;
  url: string;
  scopeKey: string;
  onPasswordRequired?: () => void;
}>(() => import('./PdfCanvasPreview'), {
  loading: (props) => props.loading,
  onError: (retry) => <div className="flex flex-col items-start gap-3">
    <p role="alert" className="text-danger-text">Could not load the PDF viewer.</p>
    <Button variant="secondary" size="small" type="button" onClick={retry}>Retry</Button>
  </div>
});
