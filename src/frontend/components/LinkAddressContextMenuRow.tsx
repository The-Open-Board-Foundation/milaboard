import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives';
import { isCopyableLinkAddress } from '../lib/linkAddress';

export default function LinkAddressContextMenuRow({ item, onCopy, withDivider = true }: any) {
  if (item?.type !== 'link' || !isCopyableLinkAddress(item.data?.url)
      || typeof globalThis.navigator?.clipboard?.writeText !== 'function') return null;
  return <>
    {withDivider && <ContextMenuDivider margin={4} />}
    <ContextMenuRow onClick={() => onCopy?.(item)}>Copy Link Address</ContextMenuRow>
  </>;
}
