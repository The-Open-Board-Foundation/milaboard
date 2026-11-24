import { isValidLinkMedia } from './linkMedia';

interface LinkMediaDisplayData {
  image?: unknown;
  link?: { hasAttachment?: unknown } | null;
  mediaType?: unknown;
  media?: unknown;
  showMedia?: unknown;
  mediaOnlyDisplay?: unknown;
}

export const hasLinkMediaPoster = (data: LinkMediaDisplayData | null | undefined) => {
  const image = data?.image;
  if (typeof image !== 'string' || !image.trim()) return false;
  try {
    const url = new URL(image, 'https://local.invalid');
    return ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
};

export const canToggleLinkPreview = (data: LinkMediaDisplayData | null | undefined) => (
  Boolean(data?.link?.hasAttachment)
  || data?.mediaType === 'IMAGE'
  || (!data?.mediaType && Boolean(data?.image))
  || isValidLinkMedia(data?.media)
);

export const isRichLinkMediaVisible = (data: LinkMediaDisplayData | null | undefined, hasPoster = hasLinkMediaPoster(data)) => (
  data?.mediaType === 'RICH'
  && isValidLinkMedia(data.media)
  && data.showMedia !== false
  && hasPoster
);

export const isLinkMediaVisible = (data: LinkMediaDisplayData | null | undefined, hasPoster = hasLinkMediaPoster(data)) => (
  data?.showMedia !== false
  && (data?.mediaType === 'RICH'
    ? isRichLinkMediaVisible(data, hasPoster)
    : (data?.mediaType === 'IMAGE' || !data?.mediaType && Boolean(data?.image)) && hasPoster)
);

export const isLinkMediaOnlyPreferred = (data: LinkMediaDisplayData | null | undefined) => (
  data?.mediaOnlyDisplay === 'mediaOnly-tooSmall'
  || data?.mediaOnlyDisplay === 'mediaOnly-preference'
);

export const shouldShowLinkMediaOnly = (data: LinkMediaDisplayData | null | undefined, widthGU?: number, hasPoster = hasLinkMediaPoster(data)) => (
  isLinkMediaVisible(data, hasPoster)
  && ((typeof widthGU === 'number' && widthGU < 12) || isLinkMediaOnlyPreferred(data))
);

