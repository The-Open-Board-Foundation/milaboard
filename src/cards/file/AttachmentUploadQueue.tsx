import { useEffect, useState } from 'react';
import { UploadQueue, type UploadQueueItem } from '@the-open-board-foundation/milaboard-design/react';

const SHOW_PROGRESS_DELAY_MS = 800;

export default function AttachmentUploadQueue({ uploads, onCancel, onRetry, onDismiss }: any) {
  const active = uploads.filter((upload: any) => upload.status !== 'cancelled' && upload.status !== 'complete');
  const hasError = active.some((upload: any) => upload.status === 'error');
  const hasInFlight = active.some((upload: any) => upload.status === 'queued' || upload.status === 'uploading');
  const [showProgress, setShowProgress] = useState(false);

  useEffect(() => {
    if (!hasInFlight) {
      const reset = window.setTimeout(() => setShowProgress(false), 0);
      return () => window.clearTimeout(reset);
    }
    const timer = window.setTimeout(() => setShowProgress(true), SHOW_PROGRESS_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [hasInFlight]);

  if (!active.length || (!hasError && !showProgress)) return null;

  const items: UploadQueueItem[] = active.map((upload: any) => ({
    id: upload.id,
    name: upload.name || upload.attachment?.name || 'File',
    status: upload.status,
    progress: upload.progress,
    error: upload.error
  }));

  return (
    <UploadQueue
      open
      items={items}
      onCancel={onCancel}
      onRetry={onRetry}
      onDismiss={onDismiss}
      portal={false}
    />
  );
}
