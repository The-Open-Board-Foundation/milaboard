import { useLayoutEffect, type ReactNode, type RefObject } from 'react';
import useOwnerPreviewFeedback from './OwnerPreviewFeedback';

type Feedback = ReturnType<typeof useOwnerPreviewFeedback>;
type Props = {
  actorId: string | null;
  route: any;
  payload: any;
  boardRef: RefObject<HTMLDivElement | null>;
  transform: { x: number; y: number; scale: number };
  onSaved: () => Promise<boolean>;
  children: (feedback: Feedback) => ReactNode;
  flushRef: RefObject<Feedback['flushActiveDrawing'] | null>;
};

export default function OwnerPreviewFeedbackLayer({ children, flushRef, ...props }: Props) {
  const feedback = useOwnerPreviewFeedback(props);
  const { flushActiveDrawing } = feedback;
  useLayoutEffect(() => {
    flushRef.current = props.route?.mode === 'preview' ? flushActiveDrawing : null;
    return () => { flushRef.current = null; };
  }, [flushActiveDrawing, flushRef, props.route?.mode]);
  return children(feedback);
}
