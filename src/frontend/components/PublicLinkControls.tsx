import { useEffect, useId, useRef, useState } from 'react';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import { api } from '../lib/api';
import { uiPx } from '../lib/uiScale';
import { boardPublicLinkPasswordPath, boardPublicLinkPath } from '../../shared/api/routes';
import ShareToggleSwitch, { CollapsibleToggleContent, CopyLinkButton } from './ShareToggleSwitch';

export default function PublicLinkControls({ boardId, onUnauthorized }: any) {
  return <PublicLinkControlsForBoard key={boardId} boardId={boardId} onUnauthorized={onUnauthorized} />;
}

function PublicLinkControlsForBoard({ boardId, onUnauthorized }: any) {
  const enableLabelId = useId();
  const feedbackLabelId = useId();
  const downloadLabelId = useId();
  const passwordLabelId = useId();
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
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

  useEffect(() => {
    mountedRef.current = true;
    const version = ++requestVersionRef.current;

    api.get(boardPublicLinkPath(boardId))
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
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    };
  }, [boardId, onUnauthorized]);

  useEffect(() => {
    if (!editingPassword) return undefined;
    const frame = requestAnimationFrame(() => passwordInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [editingPassword, boardId]);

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
      setPasswordProtected(Boolean(result.passwordProtected ?? (password !== null)));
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

  const copyLink = async () => {
    if (!link) return;
    const version = requestVersionRef.current;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available.');
      await navigator.clipboard.writeText(link);
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      setCopied(true);
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopied(false);
      }, 1800);
      setMessageKind('status');
      setMessage('Public link copied.');
    } catch {
      if (!mountedRef.current || requestVersionRef.current !== version) return;
      linkInputRef.current?.select();
      setMessageKind('error');
      setMessage('Could not copy the link. Select and copy it from the field.');
    }
  };

  const optionsDisabled = !link || loading || busy;

  const renderLinkSettings = () => {
    const settingsOpacity = !link || loading ? 0.5 : undefined;
    const passwordInputDisabled = busy || !editingPassword;
    const passwordTabIndex = editingPassword ? 0 : -1;
    const passwordLabel = passwordProtected ? 'New password' : 'Password';
    return (
      <div className="mt-5 space-y-3">
        <div className="flex items-center justify-between gap-3" style={{ opacity: settingsOpacity }}>
          <span id={feedbackLabelId} className="font-semibold" style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-heading)' }}>
            Allow comments, reactions &amp; drawing
          </span>
          <ShareToggleSwitch
            size="sm"
            checked={link ? publishedFeedbackEnabled : effectivePublishedFeedbackEnabled}
            disabled={optionsDisabled}
            onChange={next => { void setPublishedFeedback(next); }}
            ariaLabel="Allow comments, reactions & drawing"
            ariaLabelledBy={feedbackLabelId}
          />
        </div>

        <div
          className="flex items-center justify-between gap-3"
          style={{ opacity: settingsOpacity }}
        >
          <span id={downloadLabelId} className="font-semibold" style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-heading)' }}>
            Show download links on files
          </span>
          <ShareToggleSwitch
            size="sm"
            checked={showDownloadLinks}
            disabled={optionsDisabled}
            onChange={next => { void setDownloadLinks(next); }}
            ariaLabel="Show download links on files"
            ariaLabelledBy={downloadLabelId}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-3" style={{ opacity: settingsOpacity }}>
            <div className="flex min-w-0 items-center gap-2.5">
              <span id={passwordLabelId} className="font-semibold" style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-heading)' }}>
                Require a password
              </span>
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
              ariaLabelledBy={passwordLabelId}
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
              <label className="sr-only" htmlFor={`public-link-password-${boardId}`}>{passwordLabel}</label>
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
      </div>
    );
  };


  return <section className="mt-6" aria-label="Read-only link controls">
    <div className="flex items-center justify-between gap-3">
      <span id={enableLabelId} className="font-semibold" style={{ fontSize: uiPx(13.5), color: 'var(--mila-text-heading)' }}>Enable read-only link</span>
      <ShareToggleSwitch
        size="md"
        checked={Boolean(link)}
        disabled={loading || busy}
        onChange={next => { void setEnabled(next); }}
        ariaLabel="Enable read-only link"
        ariaLabelledBy={enableLabelId}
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
      <CopyLinkButton copied={copied} disabled={optionsDisabled} onClick={copyLink} />
    </div>

    {renderLinkSettings()}

    {message && (
      <p className={`mt-4 ${messageKind === 'error' ? 'text-danger-text' : ''}`} style={{ fontSize: uiPx(12), color: messageKind === 'error' ? undefined : 'var(--mila-text-muted-ink)' }} role={messageKind === 'error' ? 'alert' : 'status'}>
        {message}
      </p>
    )}
  </section>;
}
