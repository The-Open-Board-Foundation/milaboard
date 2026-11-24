import { useEffect, useRef, useState } from 'react';
import { prepareOwnerPreviewFeedbackWriter } from './ownerPreviewFeedbackCoordination';
import { prepareOwnerPreviewReplyWriter } from './ownerPreviewReplyCoordination';

export default function useOwnerPreviewFeedbackMutation(scope: any, options: any = {}) {
  const [coordination, setCoordination] = useState<any>(options.coordination || { status: 'idle', message: '' });
  const scopeRef = useRef(scope);
  const mountedRef = useRef(options.mounted ?? true);
  const writerRef = useRef<any>(options.writer || { scope, lease: null, archive: null, sequence: 0 });

  useEffect(() => {
    if (!options.guard) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [options.guard]);

  return { coordination, setCoordination, scopeRef, mountedRef, writerRef,
    prepareWriter: prepareOwnerPreviewFeedbackWriter, prepareReplyWriter: prepareOwnerPreviewReplyWriter };
}
