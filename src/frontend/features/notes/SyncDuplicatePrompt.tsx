import { useLayoutEffect, useState } from 'react';
import { Button } from '@the-open-board-foundation/milaboard-design/react';

export default function SyncDuplicatePrompt({ targetIds = [], onChoose }: any) {
  const [position, setPosition] = useState<any>(null);
  useLayoutEffect(() => {
    if (!targetIds.length || typeof document === 'undefined') return undefined;
    const selectors = ['data-board-item-id', 'data-column-card-id', 'data-unsorted-item-id'];
    const update = () => {
      const anchors = ([...document.querySelectorAll(selectors.map(attribute => `[${attribute}]`).join(','))] as HTMLElement[]);
      let targetId = null;
      let anchor = null;
      for (const candidateId of targetIds) {
        const candidate = anchors.find(element => selectors.some(attribute => element.getAttribute(attribute) === candidateId));
        if (candidate?.isConnected && candidate.getClientRects().length > 0) {
          targetId = candidateId;
          anchor = candidate;
          break;
        }
      }
      if (!anchor || !targetId) {
        setPosition(null);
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
      setPosition((previous: any) => previous?.left === left && previous?.top === top && previous?.width === width
        && previous?.visualScale === visualScale && previous?.targetId === targetId
        ? previous : { left, top, width, visualScale, targetId });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    window.addEventListener('pointermove', update);
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update);
    observer?.observe(document.body || document.documentElement, {
      attributes: true, childList: true, subtree: true,
      attributeFilter: ['class', 'style', 'data-board-item-id', 'data-column-card-id', 'data-unsorted-item-id']
    });
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('pointermove', update);
      observer?.disconnect();
    };
  }, [targetIds]);

  if (!position || !targetIds.includes(position.targetId)) return null;
  const promptPx = (value: any) => `calc(${value}px * ${position.visualScale})`;
  return (
    <div role="group" aria-label="Synced note choice" className="fixed z-toast flex items-start whitespace-nowrap"
      style={{ left: position.left, top: position.top, width: position.width, height: promptPx(40), marginTop: promptPx(-2), paddingTop: promptPx(2),
        fontSize: promptPx(12), lineHeight: 1.2, color: 'var(--mila-c-600)', background: 'transparent' }}>
      <span>Keep this copy in sync?</span>
      <Button type="button" variant="link" size="small" style={{ marginLeft: promptPx(10), padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', lineHeight: 'inherit', cursor: 'pointer' }} onClick={() => onChoose(true, position.targetId)}>
        Yes
      </Button>
      <Button type="button" variant="link" size="small" style={{ marginLeft: promptPx(10), padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit', lineHeight: 'inherit', cursor: 'pointer' }} onClick={() => onChoose(false, position.targetId)}>
        No thanks
      </Button>
    </div>
  );
}
