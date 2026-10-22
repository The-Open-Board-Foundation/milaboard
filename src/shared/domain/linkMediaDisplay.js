import { isValidLinkMedia } from './linkMedia.js';

export const hasLinkMediaPoster = data => {
  const image = data?.image;
  if (typeof image !== 'string' || !image.trim()) return false;
  try {
    const url = new URL(image, 'https://local.invalid');
    return ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
};

export const canToggleLinkPreview = data => (
  Boolean(data?.link?.hasAttachment)
  || data?.mediaType === 'IMAGE'
  || (!data?.mediaType && Boolean(data?.image))
  || isValidLinkMedia(data?.media)
);

export const isRichLinkMediaVisible = (data, hasPoster = hasLinkMediaPoster(data)) => (
  data?.mediaType === 'RICH'
  && isValidLinkMedia(data.media)
  && data.showMedia !== false
  && hasPoster
);

export const isLinkMediaOnlyPreferred = data => (
  data?.mediaOnlyDisplay === 'mediaOnly-tooSmall'
  || data?.mediaOnlyDisplay === 'mediaOnly-preference'
);

export const shouldShowLinkMediaOnly = (data, widthGU, hasPoster = hasLinkMediaPoster(data)) => (
  isRichLinkMediaVisible(data, hasPoster)
  && (widthGU < 12 || isLinkMediaOnlyPreferred(data))
);

