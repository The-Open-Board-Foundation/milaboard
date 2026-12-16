import type { ComponentProps, ReactNode } from 'react';
import { onDemandComponent } from '../../lib/onDemandComponent';
import { getLoadedNoteRichEditor, loadNoteRichEditor } from './loadNoteRichEditor';

type EditorProps = ComponentProps<typeof import('./NoteRichEditor').default>;

export default onDemandComponent<EditorProps & { loading?: ReactNode }>(loadNoteRichEditor, {
  getLoaded: getLoadedNoteRichEditor,
  loading: props => props.loading
});
