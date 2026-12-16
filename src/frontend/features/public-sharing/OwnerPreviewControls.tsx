import { lazy, Suspense, type ComponentProps } from 'react';

const OwnerPreviewItemReactionControlContent = lazy(() => import('./OwnerPreviewItemReactionControl'));

export function OwnerPreviewItemReactionControl(props: ComponentProps<typeof OwnerPreviewItemReactionControlContent>) {
  return <Suspense fallback={null}><OwnerPreviewItemReactionControlContent {...props} /></Suspense>;
}

const OwnerPreviewReplyControlContent = lazy(() => import('./OwnerPreviewReplyControl'));

export function OwnerPreviewReplyControl(props: ComponentProps<typeof OwnerPreviewReplyControlContent>) {
  return <Suspense fallback={null}><OwnerPreviewReplyControlContent {...props} /></Suspense>;
}

const OwnerPreviewEditControlContent = lazy(() => import('./OwnerPreviewEditControl'));

export function OwnerPreviewEditControl(props: ComponentProps<typeof OwnerPreviewEditControlContent>) {
  return <Suspense fallback={null}><OwnerPreviewEditControlContent {...props} /></Suspense>;
}
