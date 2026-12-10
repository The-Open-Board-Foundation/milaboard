import { useCallback, useEffect, useRef, useState } from 'react';
import { accountProfilePhotoPath } from '../../../shared/api/routes';

const endpoint = accountProfilePhotoPath;
const maxBytes = 2 * 1024 * 1024;
const allowedTypes = new Set<any>(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const initialState = (userId: any) => ({ userId, metadata: null as any, loading: Boolean(userId), busy: false, error: '' });
const validMetadata = (value: any) => value && Number.isSafeInteger(value.revision) && value.revision >= 0
  && typeof value.hasPhoto === 'boolean'
  && (value.contentType === null || typeof value.contentType === 'string')
  && Number.isSafeInteger(value.size) && value.size >= 0;

async function readError(response: any) {
  const payload = await response.json().catch((): any => null);
  return payload?.error || `Profile photo request failed (${response.status}).`;
}

function getPhotoValidationError(file: File | null) {
  if (!file || (allowedTypes.has(file.type) && !(file.size > maxBytes))) return '';
  return file.size > maxBytes ? 'Choose a photo of 2 MiB or less.' : 'Choose a PNG, JPEG, GIF, or WebP photo.';
}

const sendProfilePhotoRequest = (endpoint: string, method: any, file: any, revision: any, signal: AbortSignal) => {
  const headers = new Headers({ 'X-Profile-Photo-Revision': String(revision) });
  if (file) headers.set('Content-Type', file.type);
  return fetch(endpoint, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: file || undefined,
    signal
  });
};
const photoConflictMessage = (latest: any) => (latest
  ? 'The profile photo changed in another session. The latest photo is now shown.'
  : 'The profile photo changed in another session. Reload the menu and try again.');

export function useProfilePhoto(userId: any) {
  const [snapshot, setSnapshot] = useState(() => initialState(userId));
  const state = snapshot.userId === userId ? snapshot : initialState(userId);
  const epochRef = useRef(0);
  const revisionRef = useRef(null);
  const metadataRequestRef = useRef<any>(null);
  const metadataRequestIdRef = useRef(0);
  const mutationRequestRef = useRef<any>(null);
  const mutationLockRef = useRef(false);
  const setCurrent = useCallback((update: any, epoch = epochRef.current) => {
    if (epoch !== epochRef.current) return;
    setSnapshot(current => {
      const base = current.userId === userId ? current : initialState(userId);
      return typeof update === 'function' ? update(base) : { ...base, ...update };
    });
  }, [userId]);

  const refresh = useCallback(async (epoch = epochRef.current) => {
    if (!userId || epoch !== epochRef.current) return null;
    const controller = new AbortController();
    metadataRequestRef.current?.abort();
    metadataRequestRef.current = controller;
    const requestId = ++metadataRequestIdRef.current;
    try {
      const response = await fetch(`${endpoint}/meta`, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error(await readError(response));
      const metadata = await response.json();
      if (!validMetadata(metadata)) throw new Error('Profile photo metadata is invalid.');
      if (epoch !== epochRef.current || requestId !== metadataRequestIdRef.current) return null;
      revisionRef.current = metadata.revision;
      setCurrent({ metadata, loading: false, error: '' }, epoch);
      return metadata;
    } catch (error: any) {
      if (error.name !== 'AbortError' && epoch === epochRef.current && requestId === metadataRequestIdRef.current) setCurrent({ loading: false, error: error.message || 'Profile photo could not be loaded.' }, epoch);
      return null;
    }
  }, [setCurrent, userId]);

  useEffect(() => {
    const epoch = ++epochRef.current;
    revisionRef.current = null;
    void refresh(epoch);
    return () => {
      if (epochRef.current === epoch) epochRef.current += 1;
      metadataRequestIdRef.current += 1;
      metadataRequestRef.current?.abort();
      mutationRequestRef.current?.abort();
      mutationLockRef.current = false;
    };
  }, [refresh, userId]);

  const mutate = useCallback(async (method: any, file: any = null) => {
    const epoch = epochRef.current;
    const revision = revisionRef.current;
    if (!userId || revision === null || mutationLockRef.current) return false;
    const validationError = getPhotoValidationError(file);
    if (validationError) {
      setCurrent({ error: validationError }, epoch);
      return false;
    }
    mutationLockRef.current = true;
    metadataRequestIdRef.current += 1;
    metadataRequestRef.current?.abort();
    const controller = new AbortController();
    mutationRequestRef.current = controller;
    setCurrent({ busy: true, error: '' }, epoch);
    try {
      const response = await sendProfilePhotoRequest(endpoint, method, file, revision, controller.signal);
      if (response.status === 409) {
        const latest = await refresh(epoch);
        setCurrent({ error: photoConflictMessage(latest) }, epoch);
        return false;
      }
      if (!response.ok) throw new Error(await readError(response));
      const metadata = await response.json();
      if (epoch !== epochRef.current) return false;
      if (!validMetadata(metadata)) throw new Error('Profile photo metadata is invalid.');
      revisionRef.current = metadata.revision;
      setCurrent({ metadata, error: '' }, epoch);
      return true;
    } catch (error: any) {
      if (error.name !== 'AbortError' && epoch === epochRef.current) setCurrent({ error: error.message || 'Profile photo could not be saved.' }, epoch);
      return false;
    } finally {
      if (mutationRequestRef.current === controller) {
        mutationLockRef.current = false;
        mutationRequestRef.current = null;
      }
      setCurrent({ busy: false }, epoch);
    }
  }, [refresh, setCurrent, userId]);

  const upload = useCallback((file: any) => mutate('PUT', file), [mutate]);
  const remove = useCallback(() => mutate('DELETE'), [mutate]);
  const photoUrl = state.metadata?.hasPhoto && Number.isInteger(state.metadata.revision)
    ? `${endpoint}?revision=${encodeURIComponent(state.metadata.revision)}`
    : null;

  return { ...state, photoUrl, upload, remove, refresh };
}
