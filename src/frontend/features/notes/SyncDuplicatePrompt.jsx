import { useEffect, useLayoutEffect, useState } from 'react';

export default function SyncDuplicatePrompt({ targetId, onChoose }) {
  const [position, setPosition] = useState(null);
  useLayoutEffect(() => {
    if (!targetId) return undefined;
    const update = () => {
      const selectors = ['data-board-item-id', 'data-column-card-id', 'data-unsorted-item-id'];
      const anchor = /** @type {HTMLElement | undefined} */ ([...document.querySelectorAll(selectors.map(attribute => `[${attribute}]`).join(','))]
        .find(element => selectors.some(attribute => element.getAttribute(attribute) === targetId)));
      if (!anchor) {
        setPosition(null);
        onChoose(false);
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const uiScale = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mila-ui-scale')) || 1;
      const visualScale = Math.max(0.25, Math.min(4, anchor.offsetWidth > 0 ? rect.width / anchor.offsetWidth : uiScale));
      const width = Math.max(0, rect.width - 48 * visualScale);
      const left = Math.max(8, Math.min(rect.left + 24 * visualScale, window.innerWidth - width - 8));
      const height = 40 * visualScale;
      const top = rect.bottom < window.innerHeight - height
        ? rect.bottom : Math.max(8, rect.top - (38 * visualScale));
      setPosition(previous => previous?.left === left && previous?.top === top && previous?.width === width
        && previous?.visualScale === visualScale ? previous : { left, top, width, visualScale });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    window.addEventListener('pointermove', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('pointermove', update);
    };
  }, [onChoose, targetId]);
  useEffect(() => {
    const onEscape = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onChoose(false);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [onChoose]);

  if (!position) return null;
  const promptPx = value => `calc(${value}px * ${position.visualScale})`;
  return (
    <div role="group" aria-label="Synced note choice" className="fixed z-[70] flex items-start whitespace-nowrap"
      style={{ left: position.left, top: position.top, width: position.width, height: promptPx(40), marginTop: promptPx(-2), paddingTop: promptPx(2),
        fontSize: promptPx(12), lineHeight: 1.2, color: 'rgb(95, 102, 114)', background: 'transparent' }}>
      <span>Keep this copy in sync?</span>
      <button type="button" style={{ marginLeft: promptPx(10), padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', lineHeight: 'inherit', cursor: 'pointer' }} onClick={() => onChoose(true)}>
        Yes
      </button>
      <button type="button" style={{ marginLeft: promptPx(10), padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', lineHeight: 'inherit', cursor: 'pointer' }} onClick={() => onChoose(false)}>
        No thanks
      </button>
    </div>
  );
}
