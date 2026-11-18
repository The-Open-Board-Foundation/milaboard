import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { uiPx } from '../lib/uiScale';

export default function PublicLinkControls({ boardId, onUnauthorized }: any) {
  return <PublicLinkControlsForBoard key={boardId} boardId={boardId} onUnauthorized={onUnauthorized} />;
}

function PublicLinkControlsForBoard({ boardId, onUnauthorized }: any) {
  const [link, setLink] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState('status');
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [showDownloadLinks, setShowDownloadLinks] = useState(true);
  const [publishedFeedbackEnabled, setPublishedFeedbackEnabled] = useState(true);
  const [effectivePublishedFeedbackEnabled, setEffectivePublishedFeedbackEnabled] = useState(true);
  const [editingPassword, setEditingPassword] = useState(false);
  const mountedRef = useRef(false);
  const busyRef = useRef(false);
  const requestVersionRef = useRef(0);
  const linkInputRef = useRef((null as HTMLInputElement | null));
  const passwordInputRef = useRef((null as HTMLInputElement | null));

  useEffect(() => {
    mountedRef.current = true;
    const version = ++requestVersionRef.current;

    api.get(`/api/boards/${encodeURIComponent(boardId)}/public-link`)
      .then((result) => {
        if (!mountedRef.current || requestVersionRef.current !== version) return;
        setLink(result.enabled && result.token
          ? `${window.location.origin}/publish/${encodeURIComponent(result.token)}`
          : '');
        setPasswordProtected(Boolean(result.passwordProtected));
        setShowDownloadLinks(result.showDownloadLinks !== false);
        setPublishedFeedbackEnabled(result.publishedFeedbackEnabled !== false);
        setEffectivePublishedFeedbackEnabled(typeof result.effectivePublishedFeedbackEnabled === 'boolean'
          ? result.effectivePublishedFeedbackEnabled : result.publishedFeedbackEnabled !== false);
      })
      .catch((error) => {
        if (!mountedRef.current || requestVersionRef.current !== version) return;
        if (error.status === 401) onUnauthorized?.();
        setMessageKind('error');
        setMessage(error.message || 'Could not load the public link.');
      })
      .finally(() => {
        if (mountedRef.current && requestVersionRef.current === version) setLoading(false);
      });

    return () => {
      mountedRef.current = false;
      requestVersionRef.current += 1;
    };
  }, [boardId, onUnauthorized]);

  useEffect(() => {
    if (!editingPassword) return undefined;
    const frame = requestAnimationFrame(() => passwordInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [editingPassword, boardId]);

  const setEnabled = async (enabled: any) => {
    if (busyRef.current || loading) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    const version = ++requestVersionRef.current;
    try {
      const result = await api.put(`/api/boards/${encodeURIComponent(boardId)}/public-link`, { enabled });
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      setLink(result.enabled && result.token
        ? `${window.location.origin}/publish/${encodeURIComponent(result.token)}`
        : '');
      setPasswordProtected(Boolean(result.passwordProtected));
      if (typeof result.showDownloadLinks === 'boolean') setShowDownloadLinks(result.showDownloadLinks);
      if (typeof result.publishedFeedbackEnabled === 'boolean') {
        setPublishedFeedbackEnabled(result.publishedFeedbackEnabled);
      }
      if (typeof result.effectivePublishedFeedbackEnabled === 'boolean') {
        setEffectivePublishedFeedbackEnabled(result.effectivePublishedFeedbackEnabled);
      }
      setEditingPassword(false);
      if (passwordInputRef.current) passwordInputRef.current.value = '';
      setMessageKind('status');
      setMessage(enabled ? 'Public link enabled.' : 'Public link disabled.');
    } catch (error: any) {
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update the public link.');
    } finally {
      if (mountedRef.current && requestVersionRef.current === version) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const setDownloadLinks = async (showDownloadLinks: any) => {
    if (busyRef.current || loading || !link) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    const version = ++requestVersionRef.current;
    try {
      const result = await api.put(`/api/boards/${encodeURIComponent(boardId)}/public-link`, { showDownloadLinks });
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      setShowDownloadLinks(typeof result.showDownloadLinks === 'boolean' ? result.showDownloadLinks : showDownloadLinks);
      setMessageKind('status');
      setMessage(showDownloadLinks ? 'Download links shown on files.' : 'Download links hidden on files.');
    } catch (error: any) {
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update download links.');
    } finally {
      if (mountedRef.current && requestVersionRef.current === version) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const setPublishedFeedback = async (enabled: any) => {
    if (busyRef.current || loading || !link) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    const version = ++requestVersionRef.current;
    try {
      const result = await api.put(`/api/boards/${encodeURIComponent(boardId)}/public-link`, {
        publishedFeedbackEnabled: enabled
      });
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      setPublishedFeedbackEnabled(typeof result.publishedFeedbackEnabled === 'boolean'
        ? result.publishedFeedbackEnabled : enabled);
      setEffectivePublishedFeedbackEnabled(typeof result.effectivePublishedFeedbackEnabled === 'boolean'
        ? result.effectivePublishedFeedbackEnabled : enabled);
      setMessageKind('status');
      setMessage(enabled ? 'Preview feedback enabled.' : 'Preview feedback disabled.');
    } catch (error: any) {
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update Preview feedback.');
    } finally {
      if (mountedRef.current && requestVersionRef.current === version) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const setPassword = async (password: any) => {
    if (busyRef.current || loading || !link) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    const version = ++requestVersionRef.current;
    try {
      const result = await api.put(`/api/boards/${encodeURIComponent(boardId)}/public-link/password`, { password });
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      setPasswordProtected(Boolean(result.passwordProtected ?? (password !== null)));
      setEditingPassword(false);
      setMessageKind('status');
      setMessage(password === null ? 'Password protection removed.' : 'Password protection enabled.');
    } catch (error: any) {
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update password protection.');
    } finally {
      if (mountedRef.current && requestVersionRef.current === version) {
        busyRef.current = false;
        setBusy(false);
        if (passwordInputRef.current) passwordInputRef.current.value = '';
      }
    }
  };

  const savePassword = () => {
    const password = passwordInputRef.current?.value ?? '';
    if (password.length < 1 || password.length > 128) {
      setMessageKind('error');
      setMessage('Enter a password from 1 to 128 characters.');
      return;
    }
    void setPassword(password);
  };

  const removePassword = () => {
    setEditingPassword(false);
    if (passwordInputRef.current) passwordInputRef.current.value = '';
    if (!passwordProtected) return;
    void setPassword(null);
  };

  const copyLink = async () => {
    if (!link) return;
    const version = requestVersionRef.current;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available.');
      await navigator.clipboard.writeText(link);
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      setMessageKind('status');
      setMessage('Public link copied.');
    } catch {
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      linkInputRef.current?.select();
      setMessageKind('error');
      setMessage('Could not copy the link. Select and copy it from the field.');
    }
  };

  return <section className="mt-5" aria-label="Read-only link controls">
    <label className="flex min-h-11 items-center justify-between gap-3" style={{ fontSize: uiPx(14) }}>
      <input
        type="checkbox"
        checked={Boolean(link)}
        disabled={loading || busy}
        onChange={(event) => setEnabled(event.target.checked)}
        aria-label="Enable read-only link"
        className="h-5 w-9 shrink-0 accent-orange-500 disabled:opacity-50"
      />
      <span className="flex-1">Enable read-only link</span>
    </label>
    <div className="mt-2 flex min-w-0 gap-1.5">
      <input
        ref={linkInputRef}
        readOnly
        value={link}
        disabled={!link || loading || busy}
        placeholder="Enable link to show URL"
        className="min-w-0 flex-1 rounded-[3px] border px-2"
        style={{ height: uiPx(32.5), fontSize: uiPx(11), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)', opacity: !link ? 0.58 : undefined }}
        aria-label="Public read-only link"
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" disabled={!link || loading || busy} className="shrink-0 rounded-[3px] border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(11), borderColor: 'var(--mila-edge)' }} onClick={copyLink}>Copy link</button>
    </div>
    <label className="mt-3 flex min-h-8 items-center justify-between gap-3" style={{ fontSize: uiPx(14), opacity: !link || loading ? 0.5 : undefined }}>
      <input
        type="checkbox"
        checked={showDownloadLinks}
        disabled={!link || loading || busy}
        onChange={event => { void setDownloadLinks(event.target.checked); }}
        aria-label="Show download links on files"
        className="h-5 w-5 shrink-0 accent-orange-500 disabled:opacity-50"
      />
      <span className="flex-1">Show download links on files</span>
    </label>
    <p className="ml-8 text-xs opacity-70">This hides download links and buttons. It does not prevent visitors from saving file content.</p>
    <label className="mt-3 flex min-h-8 items-center justify-between gap-3" style={{ fontSize: uiPx(14), opacity: !link || loading ? 0.5 : undefined }}>
      <input
        type="checkbox"
        checked={link ? publishedFeedbackEnabled : effectivePublishedFeedbackEnabled}
        disabled={!link || loading || busy}
        onChange={event => { void setPublishedFeedback(event.target.checked); }}
        aria-label="Allow comments, reactions & drawing"
        className="h-5 w-5 shrink-0 accent-orange-500 disabled:opacity-50"
      />
      <span className="flex-1">Allow comments, reactions &amp; drawing</span>
    </label>
    <div className="mt-5">
      <div className="flex min-h-8 items-center gap-3" style={{ fontSize: uiPx(14), opacity: !link || loading ? 0.5 : undefined }}>
        <label className="flex min-h-8 min-w-0 flex-1 items-center gap-3">
        <input
          type="checkbox"
          checked={passwordProtected || editingPassword}
          disabled={!link || loading || busy}
          aria-label="Require a password"
          className="h-5 w-5 shrink-0 accent-orange-500 disabled:opacity-50"
          onChange={event => {
            setMessage('');
            if (event.target.checked) setEditingPassword(true);
            else if (editingPassword && !passwordProtected) {
              setEditingPassword(false);
              if (passwordInputRef.current) passwordInputRef.current.value = '';
            } else removePassword();
          }}
        />
        <span className="flex-1">Require a password</span>
        </label>
        {passwordProtected && !editingPassword && <button type="button" disabled={!link || busy || loading} className="shrink-0 text-xs underline disabled:opacity-50" onClick={() => { setMessage(''); setEditingPassword(true); }}>Change password</button>}
      </div>
      {editingPassword && <div className="mt-2 ml-8 flex min-w-0 flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`public-link-password-${boardId}`}>{passwordProtected ? 'New password' : 'Password'}</label>
        <input
          ref={passwordInputRef}
          id={`public-link-password-${boardId}`}
          type="password"
          autoComplete="new-password"
          maxLength={128}
          required
          disabled={busy}
          aria-label={passwordProtected ? 'New password' : 'Password'}
          placeholder={passwordProtected ? 'New password' : 'Enter a password'}
          className="min-w-0 flex-1 rounded-[3px] border px-2"
          style={{ height: uiPx(32.5), fontSize: uiPx(11), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }}
          onKeyDown={event => {
            if (event.nativeEvent?.isComposing || event.keyCode === 229) return;
            if (event.key === 'Enter') { event.preventDefault(); savePassword(); }
          }}
        />
        <button type="button" disabled={busy} className="rounded-[3px] border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(11), borderColor: 'var(--mila-edge)' }} onClick={savePassword}>Save</button>
        <button type="button" disabled={busy} className="rounded-[3px] border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(11), borderColor: 'var(--mila-edge)' }} onClick={() => { setEditingPassword(false); if (passwordInputRef.current) passwordInputRef.current.value = ''; }}>Cancel</button>
      </div>}
    </div>
    {message && <p className={`mt-3 ${messageKind === 'error' ? 'text-red-600' : ''}`} style={{ fontSize: uiPx(12) }} role={messageKind === 'error' ? 'alert' : 'status'}>{message}</p>}
  </section>;
}
