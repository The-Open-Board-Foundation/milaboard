import { isValidGitCardData } from '../../../shared/domain/gitCard';
import type { ItemData } from '../cardConfiguration';
import { getLinkCaptionContent } from '../../../shared/domain/linkContent';
import { isValidLinkImageSize } from '../../../shared/domain/linkImage';
import { isValidLinkMedia } from '../../../shared/domain/linkMedia';

const EMPTY_CAPTION = { type: 'doc', content: [{ type: 'paragraph' }] };

/** Normalize a response from the authenticated link-preview endpoint. */
export function normalizeLinkPreviewResult(result: Record<string, unknown> | null | undefined) {
  if (!result || typeof result !== 'object' || typeof result.url !== 'string' || !result.url.trim()) {
    throw new Error('The link preview did not return link details.');
  }
  const returnedUrl = result.url.trim();
  let normalizedUrl;
  try { normalizedUrl = new URL(returnedUrl); }
  catch { throw new Error('The link preview returned an invalid web address.'); }
  if (!['http:', 'https:'].includes(normalizedUrl.protocol) || !normalizedUrl.hostname
    || normalizedUrl.username || normalizedUrl.password) {
    throw new Error('The link preview returned an invalid web address.');
  }
  const metadata = {
    url: normalizedUrl.href,
    title: typeof result.title === 'string' ? result.title : '',
    description: typeof result.description === 'string' ? result.description : '',
    image: typeof result.image === 'string' ? result.image : '',
    icon: typeof result.icon === 'string' ? result.icon : '',
    siteName: typeof result.siteName === 'string' ? result.siteName : '',
    mediaType: (typeof result.mediaType === 'string' && ['RICH', 'IMAGE', 'NO_MEDIA'].includes(result.mediaType))
      ? result.mediaType : (typeof result.image === 'string' && result.image ? 'IMAGE' : 'NO_MEDIA'),
    media: result.mediaType === 'RICH' && isValidLinkMedia(result.media) ? result.media : null,
    ...(isValidGitCardData(result.git) ? { git: result.git } : {}),
    imageSize: result.mediaType !== 'RICH' && isValidLinkImageSize(result.imageSize) ? result.imageSize : null
  };
  if (metadata.mediaType === 'RICH' && !metadata.media) {
    throw new Error('The link preview returned invalid video details.');
  }
  return metadata;
}

/** Apply normalized preview fields and the LinkTool caption defaults. */
export function applyLinkPreviewMetadata(currentData: ItemData, metadata: ReturnType<typeof normalizeLinkPreviewResult>) {
  const next: ItemData = { ...currentData, ...metadata };
  if (!metadata.git) delete next.git;
  if (metadata.mediaType === 'RICH') delete next.imageFrameSize;
  else next.imageFrameSize = null;
  if (currentData.caption === undefined) {
    const hasGitResourceDetails = metadata.git && metadata.git.kind !== 'repository';
    next.caption = hasGitResourceDetails ? EMPTY_CAPTION : (getLinkCaptionContent({ description: metadata.description }) || EMPTY_CAPTION);
    if (currentData.showCaption === undefined) {
      next.showCaption = (metadata.mediaType === 'RICH' || hasGitResourceDetails) ? false : Boolean(metadata.description);
    }
  }
  return next;
}
