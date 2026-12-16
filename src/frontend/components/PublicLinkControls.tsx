import { useEffect, useId, useRef, useState } from 'react';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import { api } from '../lib/api';
import { uiPx } from '../lib/uiScale';
import { boardPublicLinkPasswordPath, boardPublicLinkPath } from '../../shared/api/routes';
import ShareToggleSwitch, { CollapsibleToggleContent, CopyLinkButton } from './ShareToggleSwitch';

const WELCOME_LIMIT = 500;
const PUBLIC_TOKEN = /^(?:[A-Za-z0-9_-]{43}|[A-Za-z0-9]{11})$/;
const escapeHtmlAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');

function publicLinkUrl(path: 'publish' | 'embed', token: string) {
  return new URL(`/${path}/${encodeURIComponent(token)}`, window.location.origin).href;
}

export default function PublicLinkControls({ boardId, onUnauthorized }: any) {
  return <PublicLinkControlsForBoard key={boardId} boardId={boardId} onUnauthorized={onUnauthorized} />;
}

function PublicLinkControlsForBoard({ boardId, onUnauthorized }: any) {
  const enableLabelId = useId();
  const feedbackLabelId = useId();
  const downloadLabelId = useId();
  const passwordLabelId = useId();
  const welcomeLabelId = useId();
  const embedLabelId = useId();
  const [token, setToken] = useState('');
  const link = token ? publicLinkUrl('publish', token) : '';
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [welcomeDraft, setWelcomeDraft] = useState('');
  const [editingWelcome, setEditingWelcome] = useState(false);
  const [embedEnabled, setEmbedEnabled] = useState(false);
  const [viewCount, setViewCount] = useState(0);
  const welcomeInputRef = useRef<HTMLTextAreaElement>(null);
  const embedInputRef = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'link' | 'embed' | null>(null);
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
  const copiedTimerRef = useRef<any>(null);
  const linkInputRef = useRef((null as HTMLInputElement | null));
  const passwordInputRef = useRef((null as HTMLInputElement | null));

  const updateLink = (result: any) => {
    const nextToken = result.enabled && typeof result.token === 'string' && PUBLIC_TOKEN.test(result.token) ? result.token : '';
    setToken(nextToken);
    setWelcomeMessage(nextToken && typeof result.welcomeMessage === 'string' ? result.welcomeMessage : '');
    setEmbedEnabled(Boolean(nextToken && result.embedEnabled && !result.passwordProtected));
    setViewCount(nextToken && Number.isSafeInteger(result.viewCount) && result.viewCount >= 0 ? result.viewCount : 0);
  };

  useEffect(() => {
    mountedRef.current = true;
    const version = ++requestVersionRef.current;

    api.get(boardPublicLinkPath(boardId))
      .then((result) => {
        if (!mountedRef.current || requestVersionRef.current !== version) return;
        updateLink(result);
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
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    };
  }, [boardId, onUnauthorized]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let pending = false;
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || pending || busyRef.current) return;
      pending = true;
      const version = requestVersionRef.current;
      try {
        const result = await api.get(boardPublicLinkPath(boardId), { signal: controller.signal, cache: 'no-store' });
        if (controller.signal.aborted || requestVersionRef.current !== version || result.token !== token || !result.enabled) return;
        if (Number.isSafeInteger(result.viewCount) && result.viewCount >= 0) setViewCount(result.viewCount);
      } catch {
        // A refresh failure does not interrupt editing or clear the last count.
      } finally {
        pending = false;
      }
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [boardId, token]);

  useEffect(() => {
    if (editingPassword) passwordInputRef.current?.focus();
  }, [editingPassword, boardId]);

  useEffect(() => {
    if (editingWelcome) welcomeInputRef.current?.focus();
  }, [editingWelcome]);

  const runPublicLinkUpdate = async ({ requiresLink, request, applyResult, errorMessage, onSettled }: {
    requiresLink: boolean;
    request: () => Promise<any>;
    applyResult: (result: any) => string;
    errorMessage: string;
    onSettled?: () => void;
  }) => {
    if (busyRef.current || loading || (requiresLink && !link)) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    const version = ++requestVersionRef.current;
    const isCurrent = () => mountedRef.current && requestVersionRef.current === version;
    try {
      const result = await request();
      if (!isCurrent()) return;
      const successMessage = applyResult(result);
      setMessageKind('status');
      setMessage(successMessage);
    } catch (error: any) {
      if (!isCurrent()) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || errorMessage);
    } finally {
      busyRef.current = false;
      if (isCurrent()) {
        setBusy(false);
        onSettled?.();
      }
    }
  };

  const setEnabled = (enabled: any) => runPublicLinkUpdate({
    requiresLink: false,
    request: () => api.put(boardPublicLinkPath(boardId), { enabled }),
    applyResult: (result) => {
      updateLink(result);
      setEditingWelcome(false);
      setWelcomeDraft('');
      setCopied(null);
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
      return enabled ? 'Public link enabled.' : 'Public link disabled.';
    },
    errorMessage: 'Could not update the public link.'
  });

  const setDownloadLinks = (showDownloadLinks: any) => runPublicLinkUpdate({
    requiresLink: true,
    request: () => api.put(boardPublicLinkPath(boardId), { showDownloadLinks }),
    applyResult: (result) => {
      setShowDownloadLinks(typeof result.showDownloadLinks === 'boolean' ? result.showDownloadLinks : showDownloadLinks);
      return showDownloadLinks ? 'Download links shown on files.' : 'Download links hidden on files.';
    },
    errorMessage: 'Could not update download links.'
  });

  const setPublishedFeedback = (enabled: any) => runPublicLinkUpdate({
    requiresLink: true,
    request: () => api.put(boardPublicLinkPath(boardId), {
      publishedFeedbackEnabled: enabled
    }),
    applyResult: (result) => {
      setPublishedFeedbackEnabled(typeof result.publishedFeedbackEnabled === 'boolean'
        ? result.publishedFeedbackEnabled : enabled);
      setEffectivePublishedFeedbackEnabled(typeof result.effectivePublishedFeedbackEnabled === 'boolean'
        ? result.effectivePublishedFeedbackEnabled : enabled);
      return enabled ? 'Preview feedback enabled.' : 'Preview feedback disabled.';
    },
    errorMessage: 'Could not update Preview feedback.'
  });

  const setPassword = (password: any) => runPublicLinkUpdate({
    requiresLink: true,
    request: () => api.put(boardPublicLinkPasswordPath(boardId), { password }),
    applyResult: (result) => {
      const protectedLink = Boolean(result.passwordProtected ?? (password !== null));
      setPasswordProtected(protectedLink);
      if (protectedLink || result.embedEnabled === false) {
        setEmbedEnabled(false);
        setCopied(null);
      }
      setEditingPassword(false);
      return password === null ? 'Password protection removed.' : 'Password protection enabled.';
    },
    errorMessage: 'Could not update password protection.',
    onSettled: () => {
      if (passwordInputRef.current) passwordInputRef.current.value = '';
    }
  });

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

  const setWelcome = (next: string) => runPublicLinkUpdate({
    requiresLink: true,
    request: () => api.put(boardPublicLinkPath(boardId), { welcomeMessage: next }),
    applyResult: (result) => {
      setWelcomeMessage(typeof result.welcomeMessage === 'string' ? result.welcomeMessage : next);
      setEditingWelcome(false);
      setWelcomeDraft('');
      return next.trim() ? 'Welcome message saved.' : 'Welcome message removed.';
    },
    errorMessage: 'Could not save the welcome message.'
  });

  const setEmbed = (next: boolean) => runPublicLinkUpdate({
    requiresLink: true,
    request: () => api.put(boardPublicLinkPath(boardId), { embedEnabled: next }),
    applyResult: (result) => {
      setEmbedEnabled(typeof result.embedEnabled === 'boolean' ? result.embedEnabled : next);
      setCopied(null);
      return next ? 'Embed code enabled.' : 'Embed code disabled.';
    },
    errorMessage: 'Could not update the embed code.'
  });

  const embedCode = token && embedEnabled && !passwordProtected
    ? `<iframe src="${escapeHtmlAttribute(publicLinkUrl('embed', token))}" title="Shared Milaboard board" width="640" height="480" loading="lazy" referrerpolicy="no-referrer"></iframe>`
    : '';
  const welcomeLength = Array.from(welcomeDraft).length;

  const copy = async (target: 'link' | 'embed') => {
    const value = target === 'link' ? link : embedCode;
    if (!value || busyRef.current) return;
    const version = requestVersionRef.current;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available.');
      await navigator.clipboard.writeText(value);
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      setCopied(target);
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopied(null);
      }, 1800);
      setMessageKind('status');
      setMessage(target === 'link' ? 'Public link copied.' : 'Embed code copied.');
    } catch {
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      const field = target === 'link' ? linkInputRef.current : embedInputRef.current;
      field?.focus();
      field?.select();
      setMessageKind('error');
      setMessage(target === 'link' ? 'Could not copy the link. Copy it from the field.' : 'Could not copy the embed code. Copy it from the field.');
    }
  };

  const optionsDisabled = !link || loading || busy;

  const renderLinkSettings = () => {
    const settingsOpacity = !link || loading ? 0.5 : undefined;
    const passwordInputDisabled = busy || !editingPassword;
    const passwordTabIndex = editingPassword ? 0 : -1;
    const passwordLabel = passwordProtected ? 'New password' : 'Password';
    return (
      <div className="mt-4">
        <div className="flex items-center justify-between gap-3" style={{ minHeight: uiPx(25), opacity: settingsOpacity }}>
          <label id={feedbackLabelId} htmlFor={`${feedbackLabelId}-switch`} className="font-semibold" style={{ fontSize: uiPx(12), color: 'var(--mila-text-heading)' }}>
            Allow comments, reactions &amp; drawing
          </label>
          <ShareToggleSwitch
            size="sm"
            checked={link ? publishedFeedbackEnabled : effectivePublishedFeedbackEnabled}
            disabled={optionsDisabled}
            onChange={next => { void setPublishedFeedback(next); }}
            ariaLabel="Allow comments, reactions & drawing"
            id={`${feedbackLabelId}-switch`} ariaLabelledBy={feedbackLabelId}
          />
        </div>

        <div
          className="flex items-center justify-between gap-3"
          style={{ minHeight: uiPx(25), opacity: settingsOpacity }}
        >
          <label id={downloadLabelId} htmlFor={`${downloadLabelId}-switch`} className="font-semibold" style={{ fontSize: uiPx(12), color: 'var(--mila-text-heading)' }}>
            Show download links on files
          </label>
          <ShareToggleSwitch
            size="sm"
            checked={showDownloadLinks}
            disabled={optionsDisabled}
            onChange={next => { void setDownloadLinks(next); }}
            ariaLabel="Show download links on files"
            id={`${downloadLabelId}-switch`} ariaLabelledBy={downloadLabelId}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-3" style={{ minHeight: uiPx(25), opacity: settingsOpacity }}>
            <div className="flex min-w-0 items-center gap-2">
              <label id={welcomeLabelId} htmlFor={`${welcomeLabelId}-switch`} className="font-semibold" style={{ fontSize: uiPx(12), color: 'var(--mila-text-heading)' }}>Set a welcome message</label>
              {welcomeMessage && !editingWelcome && <button type="button" className="text-ui-xs underline disabled:opacity-50"
                disabled={optionsDisabled} onClick={() => { setMessage(''); setWelcomeDraft(welcomeMessage); setEditingWelcome(true); }}>Change</button>}
            </div>
            <ShareToggleSwitch size="sm" checked={Boolean(welcomeMessage || editingWelcome)} disabled={optionsDisabled}
              id={`${welcomeLabelId}-switch`} ariaLabelledBy={welcomeLabelId} onChange={next => {
                if (next) { setMessage(''); setWelcomeDraft(welcomeMessage); setEditingWelcome(true); }
                else if (welcomeMessage) void setWelcome('');
                else { setEditingWelcome(false); setWelcomeDraft(''); }
              }} />
          </div>
          <CollapsibleToggleContent open={editingWelcome && Boolean(link)}>
            {editingWelcome && link && <form className="space-y-2 py-2" onSubmit={event => {
              event.preventDefault();
              if (welcomeLength <= WELCOME_LIMIT) void setWelcome(welcomeDraft);
            }}>
              <textarea ref={welcomeInputRef} aria-label="Welcome message" aria-describedby={`${welcomeLabelId}-length`}
                rows={3} value={welcomeDraft} onChange={event => setWelcomeDraft(event.target.value)} disabled={optionsDisabled}
                className="w-full resize-y rounded-ui-sm border border-edge bg-surface px-2 py-1 text-ui-sm" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span id={`${welcomeLabelId}-length`} className={`text-ui-xs ${welcomeLength > WELCOME_LIMIT ? 'text-danger-text' : 'text-muted'}`}>
                  {welcomeLength} / {WELCOME_LIMIT} characters
                </span>
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" size="small" disabled={optionsDisabled || welcomeLength > WELCOME_LIMIT}>Save</Button>
                  <Button type="button" variant="secondary" size="small" disabled={optionsDisabled}
                    onClick={() => { setEditingWelcome(false); setWelcomeDraft(''); }}>Cancel</Button>
                </div>
              </div>
            </form>}
          </CollapsibleToggleContent>
        </div>

        <div>
          <div className="flex items-center justify-between gap-3" style={{ minHeight: uiPx(25), opacity: settingsOpacity }}>
            <div className="flex min-w-0 items-center gap-2.5">
              <label id={passwordLabelId} htmlFor={`${passwordLabelId}-switch`} className="font-semibold" style={{ fontSize: uiPx(12), color: 'var(--mila-text-heading)' }}>
                Require a password
              </label>
              {passwordProtected && !editingPassword && (
                <button
                  type="button"
                  disabled={optionsDisabled}
                  className="shrink-0 underline opacity-75 hover:opacity-100 disabled:opacity-50"
                  style={{ fontSize: uiPx(12), color: 'var(--mila-text-muted-ink)' }}
                  onClick={() => { setMessage(''); setEditingPassword(true); }}
                >
                  Change
                </button>
              )}
            </div>
            <ShareToggleSwitch
              size="sm"
              checked={passwordProtected || editingPassword}
              disabled={optionsDisabled}
              ariaLabel="Require a password"
              id={`${passwordLabelId}-switch`} ariaLabelledBy={passwordLabelId}
              onChange={next => {
                setMessage('');
                if (next) setEditingPassword(true);
                else if (editingPassword && !passwordProtected) {
                  setEditingPassword(false);
                  if (passwordInputRef.current) passwordInputRef.current.value = '';
                } else removePassword();
              }}
            />
          </div>
          <CollapsibleToggleContent open={editingPassword}>
            <div className="mt-2.5 flex min-w-0 items-center gap-1.5">
              <Input
                ref={passwordInputRef}
                id={`public-link-password-${boardId}`}
                type="password"
                autoComplete="new-password"
                maxLength={128}
                required={editingPassword}
                disabled={passwordInputDisabled}
                tabIndex={passwordTabIndex}
                aria-label={passwordLabel}
                placeholder={passwordProtected ? 'New password' : 'Enter a password'}
                className="min-w-0 flex-1 rounded-ui-sm px-2.5"
                style={{ height: uiPx(34), fontSize: uiPx(12) }}
                onKeyDown={event => {
                  if (event.nativeEvent?.isComposing || event.keyCode === 229) return;
                  if (event.key === 'Enter') { event.preventDefault(); savePassword(); }
                }}
              />
              <Button variant="primary" size="small" disabled={passwordInputDisabled} tabIndex={passwordTabIndex} style={{ height: uiPx(34), fontSize: uiPx(12) }} onClick={savePassword}>Save</Button>
              <Button variant="secondary" size="small" disabled={passwordInputDisabled} tabIndex={passwordTabIndex} style={{ height: uiPx(34), fontSize: uiPx(12) }} onClick={() => { setEditingPassword(false); if (passwordInputRef.current) passwordInputRef.current.value = ''; }}>Cancel</Button>
            </div>
          </CollapsibleToggleContent>
        </div>
        <div>
          <div className="flex items-center justify-between gap-3" style={{ minHeight: uiPx(25), opacity: settingsOpacity }}>
            <label id={embedLabelId} htmlFor={`${embedLabelId}-switch`} className="font-semibold" style={{ fontSize: uiPx(12), color: 'var(--mila-text-heading)' }}>Generate HTML embed code</label>
            <ShareToggleSwitch size="sm" checked={Boolean(embedCode)} disabled={optionsDisabled || passwordProtected}
              id={`${embedLabelId}-switch`} ariaLabelledBy={embedLabelId} onChange={next => { if (!passwordProtected) void setEmbed(next); }} />
          </div>
          {link && passwordProtected && <p className="text-ui-xs text-muted">Password-protected boards cannot be embedded.</p>}
          <CollapsibleToggleContent open={Boolean(embedCode)}>
            {embedCode && <div className="space-y-2 py-2">
              <textarea ref={embedInputRef} readOnly aria-label="HTML embed code" rows={3} value={embedCode}
                onFocus={event => event.currentTarget.select()}
                className="w-full resize-y break-all rounded-ui-sm border border-edge bg-surface px-2 py-1 font-mono text-ui-xs" />
              <Button type="button" size="small" variant="secondary" disabled={optionsDisabled}
                onClick={() => { void copy('embed'); }}>{copied === 'embed' ? 'Copied' : 'Copy embed code'}</Button>
            </div>}
          </CollapsibleToggleContent>
        </div>
      </div>
    );
  };


  return <section className="mt-6" aria-label="Read-only link controls">
    <div className="flex items-center justify-between gap-3">
      <label id={enableLabelId} htmlFor={`${enableLabelId}-switch`} className="font-semibold" style={{ fontSize: uiPx(14), color: 'var(--mila-text-heading)' }}>Enable read-only link</label>
      <ShareToggleSwitch
        size="md"
        checked={Boolean(link)}
        disabled={loading || busy}
        onChange={next => { void setEnabled(next); }}
        ariaLabel="Enable read-only link"
        id={`${enableLabelId}-switch`} ariaLabelledBy={enableLabelId}
      />
    </div>
    <div
      className="mt-2.5 flex min-w-0 transition-opacity duration-fast"
      style={{ opacity: link ? 1 : 0.45 }}
    >
      <input
        ref={linkInputRef}
        readOnly
        value={link}
        disabled={optionsDisabled}
        placeholder={`${window.location.origin}/publish/…`}
        className="min-w-0 flex-1 rounded-l-ui-sm border border-r-0 px-3 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-accent"
        style={{
          height: uiPx(36),
          fontSize: uiPx(12.5),
          backgroundColor: 'var(--mila-input-bg)',
          borderColor: 'var(--mila-edge)',
          color: 'var(--mila-text-muted-ink)'
        }}
        aria-label="Public read-only link"
        onFocus={(event) => event.currentTarget.select()}
      />
      <CopyLinkButton copied={copied === 'link'} disabled={optionsDisabled} onClick={() => { void copy('link'); }} />
    </div>

    {renderLinkSettings()}

    {link && <p className="mt-4 text-ui-xs text-muted">{viewCount} {viewCount === 1 ? 'view' : 'views'}</p>}

    {message && (
      <p className={`mt-4 ${messageKind === 'error' ? 'text-danger-text' : ''}`} style={{ fontSize: uiPx(12), color: messageKind === 'error' ? undefined : 'var(--mila-text-muted-ink)' }} role={messageKind === 'error' ? 'alert' : 'status'}>
        {message}
      </p>
    )}
  </section>;
}
