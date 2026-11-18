import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives.jsx';
import { isCopyableLinkAddress } from '../lib/linkAddress.js';

export default function LinkAddressContextMenuRow({ item, onCopy, withDivider = true }) {
  if (item?.type !== 'link' || !isCopyableLinkAddress(item.data?.url)
      || typeof globalThis.navigator?.clipboard?.writeText !== 'function') return null;
  return <>
    {withDivider && <ContextMenuDivider margin={4} />}
    <ContextMenuRow onClick={() => onCopy?.(item)}>Copy Link Address</ContextMenuRow>
  </>;
}
