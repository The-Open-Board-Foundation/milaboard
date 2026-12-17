import NoteRichEditor from '../../frontend/features/notes/OnDemandNoteRichEditor';
import { useLinkLabelContext } from '../../frontend/features/labels/LabelContext';
import { getCardTextSearchQuery } from '../../frontend/features/search/canvasSearchQuery';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from 'react';
import type { CardProps, ItemData } from '../../frontend/tools/cardConfiguration';
import { getAvailableWidth, getInterfaceScale, getUpdateItemData } from '../../frontend/tools/toolContext';
import { COLOR_SWATCH_DEFAULT_WIDTH_GU, COLOR_SWATCH_MIN_HEIGHT_GU, COLOR_SWATCH_MIN_WIDTH_GU, createColorSwatchCaption, getColorSwatchDisplayValue, getColorSwatchHex, normalizeColorSwatchColor, parseColorSwatchValue } from '../../shared/domain/colorSwatch';
import { COLUMN_CARD_FRAME, COLUMN_SWATCH_CAPTION_HEIGHT, COLUMN_SWATCH_PADDING, getColumnSwatchGeometry } from '../../shared/domain/columnCardGeometry';
import './colorSwatchColumn.css';
import { ResizeGrabber } from '../../frontend/tools/shared';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import CardReactionControl from '../../frontend/features/items/CardReactionControl';
import LinkLabelChips from '../../frontend/features/labels/LinkLabelChips';
import AttachedComments from '../comment/AttachedComments';
import { useColorSwatchPreview } from './ColorSwatchPreviewContext';


/** One color in the space the swatch shows. The channels are 0 to 255. */
type SwatchColor = NonNullable<ReturnType<typeof parseColorSwatchValue>>;

const getContrastColor = (color: SwatchColor | null | undefined) => {
  if (!color || !('r' in color) || ![color.r, color.g, color.b].every(Number.isFinite)) return '#3d4554';
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
  const dark = { r: 61, g: 69, b: 84 };
  const darkLuminance = 0.2126 * channel(dark.r) + 0.7152 * channel(dark.g) + 0.0722 * channel(dark.b);
  const darkContrast = (Math.max(luminance, darkLuminance) + 0.05) / (Math.min(luminance, darkLuminance) + 0.05);
  const lightContrast = (Math.max(luminance, 1) + 0.05) / (Math.min(luminance, 1) + 0.05);
  return darkContrast >= lightContrast ? '#3d4554' : '#ffffff';
};

/** Compute the rendered swatch width and media height in board units. */
const getSwatchMediaSize = (data: ItemData, ctx: CardProps['ctx'], interfaceScale: number) => {
  const media = data.media || { width: 170, height: 120 };
  const mediaWidth = Number.isFinite(media.width) && media.width > 0 ? media.width : 170;
  const mediaHeightValue = Number.isFinite(media.height) && media.height > 0 ? media.height : 120;
  const gridSize = 10 * interfaceScale;
  const widthGU = Math.max(COLOR_SWATCH_MIN_WIDTH_GU, Number.isFinite(data.width) ? data.width : 17);
  const canvasWidth = Math.max(2.01, widthGU * gridSize - 2) / interfaceScale;
  const availableWidth = getAvailableWidth(ctx);
  const listRender = Boolean(ctx.isColumnCard || ctx.isUnsorted);
  const constrainedWidth = listRender && availableWidth !== null
    ? Math.min(canvasWidth, availableWidth)
    : canvasWidth;
  const roundedMediaHeight = Math.round(constrainedWidth * interfaceScale * mediaHeightValue / mediaWidth);
  const mediaScreenHeight = listRender
    ? roundedMediaHeight
    : Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize - 2,
      Math.round(roundedMediaHeight / gridSize) * gridSize - 2);
  return { constrainedWidth, mediaHeight: mediaScreenHeight / interfaceScale };
};

const getGlobalPreview = (ctx: CardProps['ctx'], previewHex: unknown, color: any) => (
  ctx.isSelected && previewHex
    ? normalizeColorSwatchColor(parseColorSwatchValue(previewHex, 'HEX'), color?.space || 'HEX')
    : null
);

const getSwatchRender = (renderColor: any, globalPreview: any, data: ItemData) => ({
  renderCaption: globalPreview && !data.captionModified ? createColorSwatchCaption(globalPreview) : data.caption,
  hex: getColorSwatchHex(renderColor) || '#FFFFFF',
  displayValue: getColorSwatchDisplayValue(renderColor) || '',
  contrastColor: getContrastColor(parseColorSwatchValue(renderColor, 'RGB'))
});

const hasSwatchShadow = (ctx: CardProps['ctx']) => ctx.isUnsorted
  || (!ctx.isColumnCard && !ctx.isPreview && !ctx.presentationActive && !ctx.isBeingDragged);

const swatchRootStyle = (ctx: CardProps['ctx'], constrainedWidth: number): CSSProperties => ({
  width: ctx.isUnsorted ? '100%' : constrainedWidth,
  height: 'auto',
  position: 'relative',
  boxSizing: 'border-box',
  borderRadius: 0,
  outline: '2px solid transparent',
  boxShadow: hasSwatchShadow(ctx)
    ? '0 1px 3px color-mix(in srgb, var(--mila-black) 22%, transparent)'
    : 'none',
  overflow: 'visible'
});

const canResizeSwatch = (ctx: CardProps['ctx'], readOnly: boolean) => (
  !readOnly && !ctx.isColumnCard && !ctx.isUnsorted && Boolean(ctx.onResizeStart)
);

type SwatchCaptionProps = {
  ctx: CardProps['ctx'];
  caption: unknown;
  renderCaption: unknown;
  editing: boolean;
  readOnly: boolean;
  padding: string;
  onChange: (caption: unknown, height: unknown, reason?: string) => void;
};

function SwatchCaption({ ctx, caption, renderCaption, editing, readOnly, padding, onChange }: SwatchCaptionProps) {
  const { searchContext } = useLinkLabelContext();
  const searchQuery = getCardTextSearchQuery(ctx, searchContext);
  return (
    <div
      className="color-swatch-card__caption"
      onDoubleClick={event => {
        if (readOnly) return;
        event.stopPropagation();
        ctx.setEditing?.(true);
      }}
      style={{ padding, boxSizing: 'border-box', minHeight: ctx.isColumnCard ? COLUMN_SWATCH_CAPTION_HEIGHT : undefined, fontSize: 12, lineHeight: '20px', color: 'var(--mila-text-primary)' }}
    >
      {editing ? (
        <NoteRichEditor loading={<NoteContentView data={{ content: caption }} searchQuery={searchQuery} />}
            itemPresentationKey={ctx.itemPresentationKey}
            data={{ content: caption }}
            searchQuery={searchQuery} searchMode="word"
            onChange={onChange}
            onFinish={() => { ctx.setEditing?.(false); }}
          />
      ) : (
        <NoteContentView data={{ content: renderCaption }} searchQuery={searchQuery} className="color-swatch-card__caption-content" />
      )}
    </div>
  );
}

function canEditSwatchValue(visible: boolean, editing: boolean, readOnly: boolean) {
  return visible && editing && !readOnly;
}

function swatchMediaStyle(width: number, height: number, color: string, globalPreview: SwatchColor | null, pickerPreview: SwatchColor | null): CSSProperties {
  return {
    width,
    height,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: color,
    ...(globalPreview && !pickerPreview ? { transition: 'none' } : {})
  };
}

function swatchCaptionPadding(scale: number) {
  return scale <= 0.8 ? '2px 18px 16px' : '3px 21px 18px';
}

function getPickerColor(preview: SwatchColor | null, color: SwatchColor) {
  return getColorSwatchHex(preview || color) || '#FFFFFF';
}

export default function ColorSwatchCard({ item, ctx }: CardProps) {
  const selectionPreview = useColorSwatchPreview();
  const data = item?.data || {};
  const color = data.color;
  const globalPreview = getGlobalPreview(ctx, selectionPreview.previewHex, color);
  const interfaceScale = getInterfaceScale(ctx);
  const availableWidth = getAvailableWidth(ctx);
  const columnGeometry = ctx.isColumnCard && availableWidth !== null
    ? getColumnSwatchGeometry(data.media, availableWidth, interfaceScale) : null;
  const { constrainedWidth, mediaHeight } = columnGeometry
    ? { constrainedWidth: columnGeometry.width, mediaHeight: columnGeometry.mediaHeight }
    : getSwatchMediaSize(data, ctx, interfaceScale);
  const [editingValue, setEditingValue] = useState(false);
  const [draftValue, setDraftValue] = useState('');
  const [pickerPreview, setPickerPreview] = useState<SwatchColor | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const cancelValueRef = useRef(false);
  const valueLabelRef = useRef<HTMLButtonElement>(null);
  const valueInputRef = useRef<HTMLInputElement | null>(null);
  const pickerInputRef = useRef<HTMLInputElement | null>(null);
  const pickerPreviewRef = useRef<SwatchColor | null>(null);
  const readOnly = Boolean(ctx.readOnly || ctx.isPreview || ctx.isTrashPreview || data.locked);
  const updateItemData = getUpdateItemData(ctx);
  const { renderCaption, hex, displayValue, contrastColor } = getSwatchRender(pickerPreview || globalPreview || color, globalPreview, data);
  const valueVisible = data.showColorValue !== false && Number(data.width) >= 15;
  const captionVisible = data.showCaption !== false;
  const captionEditorOpen = captionVisible && ctx.isEditing;

  const setColor = useCallback((nextColor: SwatchColor | null) => {
    if (readOnly || !nextColor) return;
    updateItemData(item.id, (current: ItemData) => ({
      ...current,
      color: nextColor,
      ...(!current.captionModified ? { caption: createColorSwatchCaption(nextColor) } : {})
    }));
  }, [item.id, readOnly, updateItemData]);

  const commitValue = useCallback(() => {
    if (cancelValueRef.current) {
      cancelValueRef.current = false;
      setEditingValue(false);
      return;
    }
    const parsed = parseColorSwatchValue(draftValue);
    if (parsed) setColor(parsed);
    setEditingValue(false);
  }, [draftValue, setColor, setEditingValue]);

  const commitPickerPreview = useCallback(() => {
    const preview = pickerPreviewRef.current;
    if (preview) setColor(preview);
    pickerPreviewRef.current = null;
    setPickerPreview(null);
    setPickerOpen(false);
  }, [setColor, setPickerPreview, setPickerOpen]);

  useEffect(() => {
    if (!editingValue) return undefined;
    const input = valueInputRef.current;
    input?.focus();
    input?.select();
    return undefined;
  }, [editingValue]);

  useEffect(() => {
    if (!pickerOpen) return undefined;
    const finish = (event: Event) => {
      if (event.target === pickerInputRef.current) return;
      commitPickerPreview();
    };
    document.addEventListener('pointerdown', finish, true);
    document.addEventListener('mousedown', finish, true);
    document.addEventListener('keydown', finish, true);
    return () => {
      document.removeEventListener('pointerdown', finish, true);
      document.removeEventListener('mousedown', finish, true);
      document.removeEventListener('keydown', finish, true);
    };
  }, [commitPickerPreview, pickerOpen]);

  const openPicker = (event: SyntheticEvent) => {
    if (readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    setPickerOpen(true);
    const input = pickerInputRef.current;
    try {
      if (typeof input?.showPicker === 'function') input.showPicker();
      else input?.click();
    } catch {
      input?.click();
    }
  };

  const updateCaption = useCallback((caption: unknown, _height: unknown, reason = 'document') => {
    if (reason === 'measure' || readOnly) return;
    updateItemData(item.id, (current: ItemData) => JSON.stringify(current.caption) === JSON.stringify(caption)
      ? current
      : { ...current, caption, captionModified: true });
  }, [item.id, readOnly, updateItemData]);

  const stopPointer = (event: SyntheticEvent) => event.stopPropagation();
  const previewPickerValue = (event: SyntheticEvent<HTMLInputElement>) => {
    const parsed = parseColorSwatchValue(event.currentTarget.value, 'HEX');
    if (parsed) { pickerPreviewRef.current = parsed; setPickerPreview(parsed); }
  };
  const valueLabelVisible = valueVisible && !editingValue;
  const valueEditorVisible = canEditSwatchValue(valueVisible, editingValue, readOnly);
  const mediaStyle = swatchMediaStyle(columnGeometry?.mediaWidth ?? constrainedWidth, mediaHeight, hex, globalPreview, pickerPreview);
  const captionPadding = columnGeometry ? '20px min(24px, 12%)' : swatchCaptionPadding(interfaceScale);
  const rootStyle = swatchRootStyle(ctx, constrainedWidth);

  const swatch = (
    <div data-color-swatch-card={item.id} className={`color-swatch-card ${ctx.isSelected ? 'mila-card-selected' : ''}`} style={columnGeometry ? { ...rootStyle, width: '100%', backgroundColor: 'var(--mila-card-bg)', border: `${COLUMN_CARD_FRAME}px solid var(--mila-card-border)` } : rootStyle}>
      <div
        className="color-swatch-card__media"
        style={mediaStyle}
        onDoubleClick={openPicker}
      >
        {valueLabelVisible && (readOnly ? (
          <span className="color-swatch-card__value" style={{ color: contrastColor }}>{displayValue}</span>
        ) : (
          <button type="button" ref={valueLabelRef} aria-label={`Edit color value, ${displayValue}`}
            className="color-swatch-card__value cursor-text border-0 bg-transparent p-0 text-left"
            style={{ color: contrastColor }}
            onPointerDown={stopPointer}
            onClick={event => {
              event.stopPropagation();
              setDraftValue(displayValue);
              setEditingValue(true);
            }}
            onDoubleClick={stopPointer}>
            {displayValue}
          </button>
        ))}
        {valueEditorVisible && (
          <input
            ref={valueInputRef}
            aria-label="Color value"
            className="color-swatch-card__value-editor"
            value={draftValue}
            onPointerDown={stopPointer}
            onChange={event => setDraftValue(event.target.value)}
            onBlur={commitValue}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key !== 'Enter' && event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              cancelValueRef.current = event.key === 'Escape';
              event.currentTarget.blur();
              requestAnimationFrame(() => valueLabelRef.current?.focus({ preventScroll: true }));
            }}
            style={{ position: 'absolute', top: 20, left: 24, width: 'calc(100% - 48px)', padding: 0, border: 0, outline: 0, background: 'transparent', color: contrastColor, fontSize: 14, lineHeight: 1.25, fontWeight: 600, fontFamily: 'inherit' }}
          />
        )}
        {!readOnly && <input
          ref={pickerInputRef}
          aria-label="Choose color"
          type="color"
          value={getPickerColor(pickerPreview, color)}
          onInput={previewPickerValue}
          onChange={previewPickerValue}
          onBlur={commitPickerPreview}
          tabIndex={-1}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none', top: 0, left: 0 }}
        />}
      </div>
      {captionVisible && (
        <SwatchCaption
          ctx={ctx}
          caption={data.caption}
          renderCaption={renderCaption}
          editing={Boolean(captionEditorOpen && !readOnly)}
          readOnly={readOnly}
          padding={captionPadding}
          onChange={updateCaption}
        />
      )}
      <LinkLabelChips item={item} className="px-3 pb-2" searchEnabled={!ctx.isPreview && !ctx.isTrashPreview} />
      <CardReactionControl item={item} ctx={ctx} />
      <AttachedComments item={item} ctx={ctx} />
      {canResizeSwatch(ctx, readOnly) && (
        <ResizeGrabber
          cursorClass="cursor-nwse-resize"
          onPointerDown={event => ctx.onResizeStart?.(event, item)}
          onDoubleClick={event => {
            event.preventDefault();
            event.stopPropagation();
            updateItemData(item.id, (current: ItemData) => ({
              ...current,
              width: COLOR_SWATCH_DEFAULT_WIDTH_GU,
              media: { width: 170, height: 120 }
            }));
          }}
        />
      )}
    </div>
  );
  return columnGeometry ? <div className="color-swatch-column-slot" style={{ padding: `${COLUMN_SWATCH_PADDING}px ${columnGeometry.padding}px` }}>
    {swatch}
  </div> : swatch;
}