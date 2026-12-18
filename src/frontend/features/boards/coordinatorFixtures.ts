import { createCoordinator } from '../../hooks/useOperationCoordinator';
import { RECOVERY_VERSION } from './recovery';

export function boardPayload(first = 'alpha', last = 'omega', revision = 1, boardId = 'root') {
  const content = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: first, marks: [{ type: 'bold' }] },
    { type: 'text', text: ' middle ' },
    { type: 'text', text: last, marks: [{ type: 'italic' }] }
  ] }] };
  return { boardId, kind: 'board', ownerUserId: 'owner', accessRole: 'owner', operationEpoch: 'epoch', revision,
    items: [{ id: 'note', type: 'note', section: 'canvas', x: 0, y: 0, revision, data: { content } }] };
}

export function session(actor: string) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const records = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key)
  } });
  const open = () => createCoordinator(actor, () => { throw new Error('Unauthorized'); });
  const store = open();
  return { store, open, raw: () => records.get(`milaboard.operations.v${RECOVERY_VERSION}:${actor}`)!,
    close() {
      store.stop();
      if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
      else Reflect.deleteProperty(globalThis, 'sessionStorage');
    } };
}
