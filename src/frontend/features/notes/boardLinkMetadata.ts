import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { boardLinkMetadataPath } from '../../../shared/api/routes';

const EMPTY_METADATA = Object.freeze(Object.create(null));
const editorStores = new WeakMap();
export const BoardLinkPresentationContext = createContext<any>(null);

export function collectBoardLinkIds(value: any) {
  const ids = new Set<any>();
  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'boardLink' && typeof node.attrs?.boardId === 'string' && node.attrs.boardId) {
      ids.add(node.attrs.boardId);
    }
    for (const child of node.content || []) visit(child);
  };
  visit(value);
  return [...ids].sort();
}

async function fetchMetadata(ids: any, signal: any) {
  const metadata = Object.create(null);
  const chunks: any[] = [];
  for (let index = 0; index < ids.length; index += 100) chunks.push(ids.slice(index, index + 100));
  const results = await Promise.allSettled(chunks.map(async chunk => {
    const params = new URLSearchParams({ ids: chunk.join(',') });
    const payload = await api.get(`${boardLinkMetadataPath}?${params}`, { signal });
    if (!Array.isArray(payload?.boards)) return;
    for (const board of payload.boards) {
      if (typeof board?.boardId === 'string' && typeof board.title === 'string') {
        metadata[board.boardId] = {
          title: board.title,
          color: typeof board.color === 'string' ? board.color : null,
          secondaryColor: typeof board.secondaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(board.secondaryColor)
            ? board.secondaryColor : null
        };
      }
    }
  }));
  if (signal.aborted) return metadata;
  return results.some((result): boolean => result.status === 'fulfilled') ? metadata : EMPTY_METADATA;
}

class EditorMetadataStore {
  listeners = new Set<any>();
  metadata = EMPTY_METADATA;
  signature = '';
  controller: any = null;
  generation = 0;

  subscribe = (listener: any) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getBoard = (boardId: any) => this.metadata[boardId];

  publish() {
    for (const listener of this.listeners) listener();
  }

  setIds(ids: any, force = false) {
    const signature = ids.join('\u0000');
    if (signature === this.signature && !force) return;
    this.signature = signature;
    this.controller?.abort();
    this.controller = null;
    const generation = ++this.generation;
    this.metadata = EMPTY_METADATA;
    this.publish();
    if (!ids.length) return;
    const controller = new AbortController();
    this.controller = controller;
    fetchMetadata(ids, controller.signal).then(metadata => {
      if (controller.signal.aborted || this.generation !== generation) return;
      this.metadata = metadata;
      this.publish();
    });
  }

  dispose() {
    this.controller?.abort();
    this.generation += 1;
    this.listeners.clear();
  }
}

export function getEditorBoardLinkMetadataStore(editor: any) {
  let store = editorStores.get(editor);
  if (!store) {
    store = new EditorMetadataStore();
    editorStores.set(editor, store);
  }
  return store;
}

export function disposeEditorBoardLinkMetadataStore(editor: any) {
  const store = editorStores.get(editor);
  if (!store) return;
  store.dispose();
  editorStores.delete(editor);
}

export function useBoardLinkMetadata(ids: any, disabled = false) {
  const publicPresentation = useContext(BoardLinkPresentationContext);
  const isDisabled = disabled || Boolean(publicPresentation);
  const safeIds = isDisabled ? [] : ids;
  const signature = safeIds.join('\u0000');
  const [state, setState] = useState({ signature: null, metadata: EMPTY_METADATA });

  useEffect(() => {
    const stableIds = signature ? signature.split('\u0000') : [];
    if (!stableIds.length) return undefined;
    const controller = new AbortController();
    fetchMetadata(stableIds, controller.signal).then(metadata => {
      if (!controller.signal.aborted) setState({ signature, metadata });
    });
    return () => controller.abort();
  }, [signature]);

  return state.signature === signature ? state.metadata : EMPTY_METADATA;
}
