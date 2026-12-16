import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Ellipsis } from 'lucide-react';
import { Button } from '@the-open-board-foundation/milaboard-design/react';
import { publicReportPath } from '../../../shared/api/routes';
import { ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import ModalShell from '../../components/ModalShell';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { api, ApiError } from '../../lib/api';
import { ICON_SIZE, uiPx } from '../../lib/uiScale';

const title = 'Report inappropriate content';
const reasons = [
  { value: 'spam', label: 'Looks like spam' },
  { value: 'phishing', label: 'Looks like phishing' },
  { value: 'other', label: 'Other' }
] as const;
type Reason = typeof reasons[number]['value'];

function ReportDialog({ token, preview, onClose, returnFocusRef }: {
  token?: string;
  preview: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const titleId = useId();
  const reasonName = useId();
  const request = useRef<AbortController | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  useLayoutEffect(() => {
    if (submitted) closeRef.current?.focus({ preventScroll: true });
  }, [submitted]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (preview || !token || !reason || request.current || submitted) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await api.post(publicReportPath(token), { reason }, { signal: controller.signal });
      if (request.current !== controller || controller.signal.aborted) return;
      if (result?.ok !== true) throw new Error('Report was not confirmed.');
      setSubmitted(true);
    } catch (cause) {
      if (request.current !== controller || controller.signal.aborted) return;
      setError(cause instanceof ApiError && cause.status === 429
        ? 'Too many reports. Try again later.' : 'The report could not be submitted. Try again.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  };

  return <ModalShell portal ariaLabelledBy={titleId} onClose={onClose} returnFocusRef={returnFocusRef}
    style={{ width: `min(${uiPx(440)}, calc(100vw - 24px))` }}>
    <div className="min-h-0 overflow-y-auto p-5">
      <h2 id={titleId} className="mb-4 text-ui-xl font-semibold">{title}</h2>
      {submitted ? (
        <div className="space-y-4">
          <p role="status">Report submitted.</p>
          <Button ref={closeRef} type="button" onClick={onClose}>Close</Button>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          <fieldset className="space-y-2" disabled={busy}>
            <legend className="mb-2 text-ui-md">What&apos;s the reason you want to report this board?</legend>
            {reasons.map(option => <label key={option.value} className="flex items-center gap-2 text-ui-md">
              <input type="radio" name={reasonName} value={option.value} checked={reason === option.value}
                onChange={() => { setReason(option.value); setError(''); }} />
              {option.label}
            </label>)}
          </fieldset>
          {preview && <p className="text-ui-sm text-muted">Reports cannot be submitted in owner preview.</p>}
          {error && <p className="text-ui-sm text-danger-text" role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={preview || !reason || busy}>
              {busy ? 'Submitting…' : 'Submit report'}
            </Button>
          </div>
        </form>
      )}
    </div>
  </ModalShell>;
}

export default function PublicBoardReport({ token, preview }: { token?: string; preview: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  usePopupPosition({ open: menuOpen, anchorRef: trigger, popupRef: menu, placement: 'bottom-end', gap: 4 });
  useLayoutEffect(() => {
    if (menuOpen) focusFirstMenuControl(menu.current);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !menu.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onOutside, true);
    return () => document.removeEventListener('pointerdown', onOutside, true);
  }, [menuOpen]);

  const closeMenu = () => {
    setMenuOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };

  return <>
    <Button ref={trigger} type="button" variant="ghost" size="small" className="shrink-0 p-1"
      aria-label="Board options" title="Board options" aria-haspopup="menu" aria-expanded={menuOpen}
      aria-controls={menuOpen ? menuId : undefined} onClick={() => setMenuOpen(open => !open)}>
      <Ellipsis size={ICON_SIZE.md} aria-hidden="true" />
    </Button>
    {menuOpen && <ContextMenuSurface ref={menu} id={menuId} role="menu" aria-label="Board options"
      className="fixed z-popover w-56"
      onKeyDown={event => {
        event.stopPropagation();
        handleContextMenuKeyDown(event, menu.current, { onClose: closeMenu });
      }}>
      <ContextMenuRow onClick={() => { setMenuOpen(false); setReportOpen(true); }}>{title}</ContextMenuRow>
    </ContextMenuSurface>}
    {reportOpen && <ReportDialog token={token} preview={preview} returnFocusRef={trigger} onClose={() => setReportOpen(false)} />}
  </>;
}
