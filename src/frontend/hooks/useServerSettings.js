import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../shared/domain/settings.js';

export function useServerSettings(authState, onUnauthorized) {
  const owner = authState?.homeBoardId || null;
  const normalized = normalizeSettings(authState?.settings || DEFAULT_SETTINGS);
  const [activeOwner, setActiveOwner] = useState(owner);
  const [settings, setSettings] = useState(normalized);
  const saveQueue = useRef(Promise.resolve());

  if (activeOwner !== owner) {
    setActiveOwner(owner);
    setSettings(normalized);
    saveQueue.current = Promise.resolve();
  }

  useEffect(() => {
    if (owner && authState?.settings) setSettings(authState.settings);
  }, [owner, authState?.settings]);

  const saveSettings = (next) => {
    setSettings(next);
    saveQueue.current = saveQueue.current
      .catch(() => {})
      .then(() => api.put('/api/account/settings', { settings: next }))
      .catch((error) => {
        if (error.status === 401) onUnauthorized?.();
      });
  };

  return { settings, saveSettings };
}
