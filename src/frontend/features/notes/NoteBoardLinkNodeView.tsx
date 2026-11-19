import { useCallback, useSyncExternalStore } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import { getEditorBoardLinkMetadataStore } from './boardLinkMetadata';

export default function NoteBoardLinkNodeView({ node, editor }: any) {
  const subscribe = useCallback((listener: any) => getEditorBoardLinkMetadataStore(editor).subscribe(listener), [editor]);
  const getSnapshot = useCallback(() => getEditorBoardLinkMetadataStore(editor).getBoard(node.attrs.boardId), [editor, node.attrs.boardId]);
  const metadata = useSyncExternalStore(subscribe, getSnapshot, (): any => undefined);
  const color = metadata?.color || '#c5c6dc';

  return <NodeViewWrapper as="span" className="node-inlineBoardLink" contentEditable={false}
    data-board-link="" data-board-id={node.attrs.boardId}
    data-board-label={node.attrs.label} data-board-href={node.attrs.href}>
    <svg className="node-inlineBoardLink-icon" width="16" height="17" viewBox="0 0 16 17" aria-hidden="true" focusable="false">
      <path d="M2.25 3.25h11.5v10.5H2.25z" fill={color} stroke={color} strokeWidth="1.5" />
      <path d="M5.25 3.25v10.5m5.5-10.5v10.5" fill="none" stroke="var(--mila-ink)" strokeWidth="1.2" />
    </svg>
    <span className="node-inlineBoardLink-title">{metadata?.title || node.attrs.label || 'Board'}</span>
  </NodeViewWrapper>;
}
