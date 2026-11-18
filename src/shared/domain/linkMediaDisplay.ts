import { isValidLinkMedia } from './linkMedia';

export const hasLinkMediaPoster = (data: any) => {
  const image = data?.image;
  if (typeof image !== 'string' || !image.trim()) return false;
  try {
    const url = new URL(image, 'https://local.invalid');
    return ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
};

export const canToggleLinkPreview = (data: any) => (
  Boolean(data?.link?.hasAttachment)
  || data?.mediaType === 'IMAGE'
  || (!data?.mediaType && Boolean(data?.image))
  || isValidLinkMedia(data?.media)
);

export const isRichLinkMediaVisible = (data: any, hasPoster = hasLinkMediaPoster(data)) => (
  data?.mediaType === 'RICH'
  && isValidLinkMedia(data.media)
  && data.showMedia !== false
  && hasPoster
);

export const isLinkMediaVisible = (data: any, hasPoster = hasLinkMediaPoster(data)) => (
  data?.showMedia !== false
  && (data?.mediaType === 'RICH'
    ? isRichLinkMediaVisible(data, hasPoster)
    : (data?.mediaType === 'IMAGE' || !data?.mediaType && Boolean(data?.image)) && hasPoster)
);

export const isLinkMediaOnlyPreferred = (data: any) => (
  data?.mediaOnlyDisplay === 'mediaOnly-tooSmall'
  || data?.mediaOnlyDisplay === 'mediaOnly-preference'
);

export const shouldShowLinkMediaOnly = (data: any, widthGU: any, hasPoster = hasLinkMediaPoster(data)) => (
  isLinkMediaVisible(data, hasPoster)
  && (widthGU < 12 || isLinkMediaOnlyPreferred(data))
);

