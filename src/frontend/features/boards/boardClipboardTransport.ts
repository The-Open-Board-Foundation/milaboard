import { MAX_BOARD_DATA_BYTES, MAX_BOARD_ITEMS, MAX_CLONE_SUBTREE_DEPTH } from '../../../shared/domain/limits';
import { BOARD_ITEMS_MIME } from '../../../shared/domain/clipboardTypes';

const MIME_HTML = 'text/html';
const MIME_TEXT = 'text/plain';
const PAYLOAD_ATTRIBUTE = 'data-milaboard-items';
const MAX_PAYLOAD_BYTES = 1024 * 1024;
const MAX_ID_LENGTH = 256;
const MAX_ENTRIES = MAX_BOARD_ITEMS;
const FINGERPRINT_PATTERN = /^h1-[0-9a-f]{32}$/;

const isRecord = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isId = (value: any) => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH
  && !Array.from(value).some(char => {
    const code = char.charCodeAt(0);
    return code <= 31 || code === 127;
  });
const byteLength = (value: any) => new TextEncoder().encode(value).byteLength;

function canonicalJson(value: any, { maxBytes = MAX_BOARD_DATA_BYTES }: any = {}) {
  const ancestors = new Set<any>();
  let visited = 0;
  const append = (part: any, output: any) => {
    const next = output + part;
    if (next.length > maxBytes) throw new Error('Fingerprint input is too large.');
    return next;
  };
  const visit = (current: any, depth: any, root: any, output: any) => {
    visited += 1;
    if (visited > MAX_BOARD_ITEMS * 16 || depth > MAX_CLONE_SUBTREE_DEPTH) {
      throw new Error('Fingerprint input exceeds supported limits.');
    }
    if (current === null) return append('null', output);
    if (typeof current === 'string') return append(JSON.stringify(current), output);
    if (typeof current === 'boolean') return append(current ? 'true' : 'false', output);
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) throw new Error('Fingerprint input contains an invalid number.');
      return append(JSON.stringify(current), output);
    }
    if (!current || typeof current !== 'object') throw new Error('Fingerprint input is not JSON data.');
    if (ancestors.has(current)) throw new Error('Fingerprint input contains a cycle.');
    ancestors.add(current);
    let result;
    if (Array.isArray(current)) {
      result = append('[', output);
      for (let index = 0; index < current.length; index += 1) {
        if (index) result = append(',', result);
        result = visit(current[index], depth + 1, false, result);
      }
      result = append(']', result);
    } else {
      const prototype = Object.getPrototypeOf(current);
      if (prototype !== Object.prototype && prototype !== null) throw new Error('Fingerprint input is not a plain object.');
      const keys = Object.keys(current).filter(key => !(root && key === 'revision')).sort();
      result = append('{', output);
      for (let index = 0; index < keys.length; index += 1) {
        const key = keys[index];
        if (current[key] === undefined) throw new Error('Fingerprint input contains undefined data.');
        if (index) result = append(',', result);
        result = append(`${JSON.stringify(key)}:`, result);
        result = visit(current[key], depth + 1, false, result);
      }
      result = append('}', result);
    }
    ancestors.delete(current);
    return result;
  };
  const text = visit(value, 0, true, '');
  if (byteLength(text) > maxBytes) throw new Error('Fingerprint input is too large.');
  return text;
}

function hashCanonicalText(text: any) {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  const words = seeds.map(seed => {
    let hash = seed;
    for (let index = 0; index < text.length; index += 1) {
      hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
      hash ^= hash >>> 13;
    }
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
    return (hash ^ (hash >>> 16)) >>> 0;
  });
  return `h1-${words.map(word => word.toString(16).padStart(8, '0')).join('')}`;
}

function fingerprintWithSize(value: any) {
  const canonical = canonicalJson(value);
  return { fingerprint: hashCanonicalText(canonical), bytes: byteLength(canonical) };
}

/** Compute the deterministic change fingerprint used by cut descriptors. */
export function computeBoardClipboardFingerprint(value: any) {
  try {
    return fingerprintWithSize(value).fingerprint;
  } catch {
    return null;
  }
}

function normalizeDescriptor(value: any) {
  if (!isRecord(value) || value.version !== 1 || !['copy', 'cut'].includes(value.intent)
    || !isId(value.copyId) || !isRecord(value.source)) return null;
  const { actorIdentity, ownerUserId, namespace, boardKey, stableBoardId } = value.source;
  if (![actorIdentity, ownerUserId, boardKey, stableBoardId].every(isId)
    || !['owner', 'shared'].includes(namespace) || !Array.isArray(value.entries)
    || value.entries.length === 0 || value.entries.length > MAX_ENTRIES) return null;
  const seen = new Set<any>();
  const entries: any[] = [];
  for (const entry of value.entries) {
    if (!isRecord(entry) || !isId(entry.itemId)
      || !(entry.containerId === null || isId(entry.containerId)) || seen.has(entry.itemId)) return null;
    seen.add(entry.itemId);
    if (value.intent === 'cut') {
      if (typeof entry.itemFingerprint !== 'string' || !FINGERPRINT_PATTERN.test(entry.itemFingerprint)
        || (entry.containerId === null
          ? entry.containerFingerprint !== undefined
          : typeof entry.containerFingerprint !== 'string' || !FINGERPRINT_PATTERN.test(entry.containerFingerprint))) return null;
      entries.push({
        itemId: entry.itemId,
        containerId: entry.containerId,
        itemFingerprint: entry.itemFingerprint,
        ...(entry.containerId !== null ? { containerFingerprint: entry.containerFingerprint } : {})
      });
    } else entries.push({ itemId: entry.itemId, containerId: entry.containerId });
  }
  const descriptor = {
    version: 1,
    intent: value.intent,
    copyId: value.copyId,
    source: { actorIdentity, ownerUserId, namespace, boardKey, stableBoardId },
    entries,
  };
  return byteLength(JSON.stringify(descriptor)) <= MAX_PAYLOAD_BYTES ? descriptor : null;
}

const encodeAttribute = (value: any) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeText = (value: any) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');

function makePayload(descriptor: any, plainText: any) {
  const safeDescriptor = normalizeDescriptor(descriptor);
  if (!safeDescriptor || typeof plainText !== 'string' || byteLength(plainText) > MAX_PAYLOAD_BYTES) return null;
  const json = JSON.stringify(safeDescriptor);
  if (byteLength(json) > MAX_PAYLOAD_BYTES) return null;
  const html = `<div>${escapeText(plainText)}</div><div ${PAYLOAD_ATTRIBUTE}="${encodeAttribute(json)}"></div>`;
  if (byteLength(html) + byteLength(plainText) > MAX_PAYLOAD_BYTES) return null;
  return { descriptor: safeDescriptor, json, html, text: plainText };
}

/** Create a system-clipboard descriptor from an app clipboard packet. */
export function createBoardClipboardDescriptor(packet: any, copyId?: any) {
  if (!isRecord(packet) || !isRecord(packet.source) || !Array.isArray(packet.entries)) return null;
  const stableCopyId = packet.copyId ?? copyId ?? globalThis.crypto?.randomUUID?.();
  if (!isId(stableCopyId)) return null;
  let fingerprintBytes = 0;
  const entries: any[] = [];
  for (const entry of packet.entries) {
    const descriptorEntry: any = {
      itemId: entry?.item?.id,
      containerId: entry?.containerId ?? null,
    };
    if (packet.intent === 'cut') {
      try {
        if (!isRecord(entry?.item)
          || (descriptorEntry.containerId !== null
            && (!isRecord(entry?.containerSnapshot) || entry.containerSnapshot.id !== descriptorEntry.containerId))) return null;
        const item = fingerprintWithSize(entry?.item);
        fingerprintBytes += item.bytes;
        if (fingerprintBytes > MAX_PAYLOAD_BYTES) return null;
        descriptorEntry.itemFingerprint = item.fingerprint;
        if (descriptorEntry.containerId !== null) {
          const container = fingerprintWithSize(entry?.containerSnapshot);
          fingerprintBytes += container.bytes;
          if (fingerprintBytes > MAX_PAYLOAD_BYTES) return null;
          descriptorEntry.containerFingerprint = container.fingerprint;
        }
      } catch {
        return null;
      }
    }
    entries.push(descriptorEntry);
  }
  return normalizeDescriptor({
    version: 1,
    intent: packet.intent,
    copyId: stableCopyId,
    source: packet.source,
    entries,
  });
}

/** Write the custom type and interoperable HTML/text forms during a clipboard event. */
export function writeBoardClipboardEvent(dataTransfer: any, descriptor: any, plainText: any) {
  if (!dataTransfer || typeof dataTransfer.setData !== 'function') return false;
  const payload = makePayload(descriptor, plainText);
  if (!payload) return false;
  try {
    dataTransfer.setData(BOARD_ITEMS_MIME, payload.json);
    dataTransfer.setData(MIME_HTML, payload.html);
    dataTransfer.setData(MIME_TEXT, payload.text);
    return true;
  } catch {
    return false;
  }
}

/** Parse an untrusted descriptor. This checks shape only; it does not grant access. */
export function parseBoardClipboardEvent(eventOrDataTransfer: any) {
  const transfer = eventOrDataTransfer?.clipboardData || eventOrDataTransfer;
  if (!transfer || typeof transfer.getData !== 'function') return null;
  let raw = '';
  try {
    const types = transfer.types;
    if (types && Array.from(types).includes(BOARD_ITEMS_MIME)) raw = transfer.getData(BOARD_ITEMS_MIME);
    if (!raw) {
      const html = transfer.getData(MIME_HTML);
      if (typeof html !== 'string' || byteLength(html) > MAX_PAYLOAD_BYTES
        || !html.includes(PAYLOAD_ATTRIBUTE) || typeof DOMParser === 'undefined') return null;
      const doc = new DOMParser().parseFromString(html, 'text/html');
      raw = doc.querySelector(`[${PAYLOAD_ATTRIBUTE}]`)?.getAttribute(PAYLOAD_ATTRIBUTE) || '';
    }
    if (!raw || byteLength(raw) > MAX_PAYLOAD_BYTES) return null;
    return normalizeDescriptor(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Write HTML and caller-provided plain text with the async Clipboard API. */
export async function writeBoardClipboard(descriptor: any, plainText: any, clipboard = globalThis.navigator?.clipboard) {
  const payload = makePayload(descriptor, plainText);
  if (!payload || !clipboard || typeof clipboard.write !== 'function'
    || typeof globalThis.ClipboardItem !== 'function' || typeof globalThis.Blob !== 'function') return false;
  try {
    await clipboard.write([new ClipboardItem({
      [MIME_HTML]: new Blob([payload.html], { type: MIME_HTML }),
      [MIME_TEXT]: new Blob([payload.text], { type: MIME_TEXT }),
    })]);
    return true;
  } catch {
    return false;
  }
}

export const BOARD_CLIPBOARD_MIME_TYPE = BOARD_ITEMS_MIME;
