import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { COLOR_SWATCH_DEFAULT_WIDTH_GU, COLOR_SWATCH_MIN_HEIGHT_GU, COLOR_SWATCH_MIN_WIDTH_GU, createColorSwatchCaption, getColorSwatchDisplayValue, getColorSwatchHex, normalizeColorSwatchColor, parseColorSwatchValue } from '../../../shared/domain/colorSwatch';
import { ResizeGrabber } from '../../tools/shared';
import NoteContentView from '../notes/NoteContentView';
import AttachedComments from '../comments/AttachedComments';
import { useColorSwatchPreview } from './ColorSwatchPreviewContext';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor'));

const getContrastColor = (color: any) => {
  if (!color || ![color.r, color.g, color.b].every(Number.isFinite)) return '#3d4554';
  const channel = (value: any) => {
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

export default function ColorSwatchCard({ item, ctx }: any) {
  const selectionPreview = useColorSwatchPreview();
  const data = item?.data || {};
  const color = data.color;
  const globalPreview = ctx.isSelected && selectionPreview.previewHex
    ? normalizeColorSwatchColor(parseColorSwatchValue(selectionPreview.previewHex, 'HEX'), color?.space || 'HEX')
    : null;
  const media = data.media || { width: 170, height: 120 };
  const interfaceScale = Number.isFinite(ctx.interfaceScale) && ctx.interfaceScale > 0 ? ctx.interfaceScale : 1;
  const mediaWidth = Number.isFinite(media.width) && media.width > 0 ? media.width : 170;
  const mediaHeightValue = Number.isFinite(media.height) && media.height > 0 ? media.height : 120;
  const gridSize = 10 * interfaceScale;
  const widthGU = Math.max(COLOR_SWATCH_MIN_WIDTH_GU, Number.isFinite(data.width) ? data.width : 17);
  const canvasWidth = Math.max(2.01, widthGU * gridSize - 2) / interfaceScale;
  const constrainedWidth = (ctx.isColumnCard || ctx.isUnsorted) && Number.isFinite(ctx.availableWidth) && ctx.availableWidth > 0
    ? Math.min(canvasWidth, ctx.availableWidth)
    : canvasWidth;
  const mediaScreenWidth = constrainedWidth * interfaceScale;
  const roundedMediaHeight = Math.round(mediaScreenWidth * mediaHeightValue / mediaWidth);
  const listRender = Boolean(ctx.isColumnCard || ctx.isUnsorted);
  const mediaScreenHeight = listRender
    ? roundedMediaHeight
    : Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize - 2,
      Math.round(roundedMediaHeight / gridSize) * gridSize - 2);
  const mediaHeight = mediaScreenHeight / interfaceScale;
  const [editingValue, setEditingValue] = useState(false);
  const [draftValue, setDraftValue] = useState('');
  const [pickerPreview, setPickerPreview] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const cancelValueRef = useRef(false);
  const valueInputRef = useRef(null);
  const pickerInputRef = useRef(null);
  const pickerPreviewRef = useRef(null);
  const readOnly = Boolean(ctx.readOnly);
  const updateItemData = ctx.updateItemData;
  const renderColor = pickerPreview || globalPreview || color;
  const renderCaption = globalPreview && !data.captionModified ? createColorSwatchCaption(globalPreview) : data.caption;
  const hex = getColorSwatchHex(renderColor) || '#FFFFFF';
  const displayValue = getColorSwatchDisplayValue(renderColor) || '';
  const contrastColor = getContrastColor(parseColorSwatchValue(renderColor, 'RGB'));
  const valueVisible = data.showColorValue !== false && Number(data.width) >= 15;
  const captionVisible = data.showCaption !== false;
  const captionEditorOpen = captionVisible && ctx.isEditing;
  const isSmall = interfaceScale <= 0.8;

  const setColor = useCallback((nextColor: any) => {
    if (readOnly || !nextColor) return;
    updateItemData(item.id, (current: any) => ({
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
    const input: any = valueInputRef.current;
    input?.focus();
    input?.select();
    return undefined;
  }, [editingValue]);

  useEffect(() => {
    if (!pickerOpen) return undefined;
    const finish = (event: any) => {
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

  const openPicker = (event: any) => {
    if (readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    setPickerOpen(true);
    const input: any = pickerInputRef.current;
    try {
      if (typeof input?.showPicker === 'function') input.showPicker();
      else input?.click();
    } catch {
      input?.click();
    }
  };

  const updateCaption = useCallback((caption: any, _height: any, reason = 'document') => {
    if (reason === 'measure' || readOnly) return;
    updateItemData(item.id, (current: any) => JSON.stringify(current.caption) === JSON.stringify(caption)
      ? current
      : { ...current, caption, captionModified: true });
  }, [item.id, readOnly, updateItemData]);

  const stopPointer = (event: any) => event.stopPropagation();
  
  const rootStyle: import('react').CSSProperties = {
    width: ctx.isUnsorted ? '100%' : constrainedWidth,
    height: 'auto',
    position: 'relative',
    boxSizing: 'border-box',
    borderRadius: 0,
    outline: '2px solid transparent',
    boxShadow: ctx.isUnsorted || (!ctx.isColumnCard && !ctx.isPreview && !ctx.presentationActive && !ctx.isBeingDragged)
      ? '0 1px 3px color-mix(in srgb, var(--mila-black) 22%, transparent)'
      : 'none',
    overflow: 'visible'
  };
  
  const mediaStyle: import('react').CSSProperties = {
    width: constrainedWidth,
    height: mediaHeight,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: hex,
    ...(globalPreview && !pickerPreview ? { transition: 'none' } : {})
  };
  const captionPadding = isSmall ? '2px 18px 16px' : '3px 21px 18px';

  return (
    <div data-color-swatch-card={item.id} className="color-swatch-card" style={rootStyle}>
      <div
        className="color-swatch-card__media"
        style={mediaStyle}
        onDoubleClick={openPicker}
      >
        {valueVisible && !editingValue && (
          <span
            className="color-swatch-card__value"
            onClick={event => {
              if (readOnly) return;
              event.stopPropagation();
              setDraftValue(displayValue);
              setEditingValue(true);
            }}
            onDoubleClick={event => event.stopPropagation()}
            style={{ position: 'absolute', top: 20, left: 24, color: contrastColor, fontSize: 14, lineHeight: 1.25, fontWeight: 600, userSelect: 'none', cursor: readOnly ? 'default' : 'text' }}
          >
            {displayValue}
          </span>
        )}
        {editingValue && !readOnly && valueVisible && (
          <input
            ref={valueInputRef}
            aria-label="Color value"
            className="color-swatch-card__value-editor"
            value={draftValue}
            onPointerDown={stopPointer}
            onChange={event => setDraftValue(event.target.value)}
            onBlur={commitValue}
            onKeyDown={event => {
              if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
              if (event.key === 'Escape') {
                event.preventDefault();
                cancelValueRef.current = true;
                event.currentTarget.blur();
              }
            }}
            style={{ position: 'absolute', top: 20, left: 24, width: 'calc(100% - 48px)', padding: 0, border: 0, outline: 0, background: 'transparent', color: contrastColor, fontSize: 14, lineHeight: 1.25, fontWeight: 600, fontFamily: 'inherit' }}
          />
        )}
        <input
          ref={pickerInputRef}
          aria-label="Choose color"
          type="color"
          value={getColorSwatchHex(pickerPreview || color) || '#FFFFFF'}
          onInput={event => {
            const parsed = parseColorSwatchValue(event.currentTarget.value, 'HEX');
            if (parsed) { pickerPreviewRef.current = parsed; setPickerPreview(parsed); }
          }}
          onChange={event => {
            const parsed = parseColorSwatchValue(event.currentTarget.value, 'HEX');
            if (parsed) { pickerPreviewRef.current = parsed; setPickerPreview(parsed); }
          }}
          onBlur={commitPickerPreview}
          tabIndex={-1}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none', top: 0, left: 0 }}
        />
      </div>
      {captionVisible && (
        <div
          className="color-swatch-card__caption"
          onDoubleClick={event => {
            if (readOnly) return;
            event.stopPropagation();
            ctx.setEditing?.(true);
          }}
          style={{ padding: captionPadding, boxSizing: 'border-box', fontSize: 12, lineHeight: '20px', color: 'var(--mila-text-primary)' }}
        >
          {captionEditorOpen && !readOnly ? (
            <Suspense fallback={<NoteContentView data={{ content: data.caption }} />}>
              <NoteRichEditor
                itemPresentationKey={ctx.itemPresentationKey}
                data={{ content: data.caption }}
                onChange={updateCaption}
                onFinish={() => { ctx.setEditing?.(false); }}
              />
            </Suspense>
          ) : (
            <NoteContentView data={{ content: renderCaption }} className="color-swatch-card__caption-content" />
          )}
        </div>
      )}
      {ctx.isSelected && (
        <span aria-hidden="true" className="color-swatch-card__selection-border" style={{ position: 'absolute', inset: 0, border: '2px solid var(--mila-selection-ring)', pointerEvents: 'none', boxSizing: 'border-box' }} />
      )}
      <AttachedComments item={item} ctx={ctx} />
      {!readOnly && !ctx.isColumnCard && !ctx.isUnsorted && ctx.onResizeStart && (
        <ResizeGrabber
          cursorClass="cursor-nwse-resize"
          onPointerDown={(event: any) => ctx.onResizeStart(event, item)}
          onDoubleClick={(event: any) => {
            event.preventDefault();
            event.stopPropagation();
            updateItemData(item.id, (current: any) => ({
              ...current,
              width: COLOR_SWATCH_DEFAULT_WIDTH_GU,
              media: { width: 170, height: 120 }
            }));
          }}
        />
      )}
    </div>
  );
}
