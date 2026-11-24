import { lazy, Suspense, type ComponentProps } from 'react';
import type EmojiPicker from './EmojiPicker';

const Picker = lazy(() => import('./EmojiPicker'));

export default function LazyEmojiPicker(props: ComponentProps<typeof EmojiPicker>) {
  return <Suspense fallback={null}><Picker {...props} /></Suspense>;
}
