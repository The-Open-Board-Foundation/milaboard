import { getLinkCaptionText } from '../../shared/domain/linkContent';
import { areItemColorsEqual, isItemAccentColor } from '../../shared/domain/itemColor';
import { canToggleLinkPreview, isLinkMediaOnlyPreferred } from '../../shared/domain/linkMediaDisplay';
import { createElement } from 'react';
import { Link2, MapPin, Music, Video } from 'lucide-react';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { getLinkImageResizeData, getRichMediaResizeData, getRichMediaNonMediaHeight } from './linkResize';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, ItemData, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { LinkSelectedSidebar } from './linkSidebarView';
import { LinkOrMapCardView } from './MapCardView';

export const linkToolbar = { id: 'link', label: 'Link', icon: Link2 } as const;

export const linkMenu: CardMenuDefinition = { copyLinkAddress: true, sidebar: 'any', sidebarGitHub: true, sidebarLink: true };

const createMediaLinkData = (linkType: 'audio' | 'video') => ({
  linkType, url: null, width: 338, widthGU: 34, height: 68, minHeight: 58
});

export const audioToolbar = { id: 'audio', label: 'Audio', icon: Music, iconClass: 'text-white', tileClass: 'bg-tool-green', createData: () => createMediaLinkData('audio') } as const;

export const videoToolbar = { id: 'video', label: 'Video', icon: Video, iconClass: 'text-white', tileClass: 'bg-tool-sky', createData: () => createMediaLinkData('video') } as const;

export const mapToolbar = { id: 'map', label: 'Map', icon: MapPin, createData: () => ({ mapLocation: '', width: 338, widthGU: 34, height: 136, minHeight: 136 }) } as const;

const isLinkCaptionVisible = (data: ItemData | null | undefined) => data?.showCaption === true
  || (data?.showCaption !== false && Boolean(getLinkCaptionText(data)));

const linkAppearance: CardSidebarDefinition['appearance'] = {
  accent: {
    read: data => data.color,
    write: (data, value) => (value === null || isItemAccentColor(value)) && !areItemColorsEqual(data.color, value)
      ? { ...data, color: value } : data
  },
  caption: {
    read: isLinkCaptionVisible,
    write: (data, showCaption) => isLinkCaptionVisible(data) === showCaption ? data : { ...data, showCaption }
  },
  info: {
    read: isLinkMediaOnlyPreferred,
    write: (data, mediaOnly) => ({ ...data, mediaOnlyDisplay: mediaOnly ? 'mediaOnly-preference' : 'showAll' })
  },
  preview: {
    read: data => data.showMedia,
    write: (data, showMedia) => canToggleLinkPreview(data) ? { ...data, showMedia, mediaOnlyDisplay: 'showAll' } : data
  }
};

export const linkSidebar: CardSidebarDefinition = {
  hideBackgroundWhileEditing: true,
  captionVisible: isLinkCaptionVisible,
  appearance: linkAppearance,
  selected: slots => createElement(LinkSelectedSidebar, slots),
  editing: slots => slots.formatting
};

export class LinkTool extends BoardTool {
  constructor() { super('link', 'Link', createElement(Link2, { size: ICON_SIZE.xl })); }

  getInitialData() {
    return { url: '', title: '', description: '', image: '', icon: '', siteName: '', ...getDefaultItemDimensions(this.type) };
  }

  beginResize(_item: ToolItem, _event: unknown, details: Record<string, any>) {
    return details;
  }

  computeResize(drag: Record<string, any>, item: ToolItem, point: { x: number; y: number }, context: Record<string, any>) {
    if (item.type !== 'link') return null;
    if (drag.linkRichMediaModel) {
      return getRichMediaResizeData(drag, item, point, drag.startInterfaceScale, getRichMediaNonMediaHeight(drag, context.zoomScale, drag.startInterfaceScale), false);
    }
    if (drag.linkImageMediaModel) {
      return getLinkImageResizeData(drag, item, point, drag.startInterfaceScale, getRichMediaNonMediaHeight(drag, context.zoomScale, drag.startInterfaceScale), false);
    }
    if (!drag.linkWidthModel) return null;
    const distance = point.x - drag.resizeOriginX;
    const widthGU = Math.max(drag.minimumWidthGU || 4, drag.startWidthGU * distance / (drag.resizeStartDistance || 1));
    return { widthGU: Math.round(widthGU * 100) / 100, width: Math.round(widthGU) * 10 - 2 };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) { ctx.setEditing?.(true); }

}

export const linkCard: CardDefinition = { type: 'link', component: LinkOrMapCardView, sidebar: linkSidebar, createTool: () => new LinkTool(), menu: linkMenu, editOnCreate: true, toolbar: [linkToolbar, audioToolbar, videoToolbar, mapToolbar] };
