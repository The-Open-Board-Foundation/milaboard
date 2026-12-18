import { expect, test } from 'bun:test';
import { getColumnRowGeometry, getEmptyColumnSlotHeight } from './columnCardGeometry';
import { getItemDimensions } from './itemGeometry';
import { getCardSurface } from '../cards';

const data = { attachmentId: 'asset', width: 400, height: 200, imageAspectRatio: 2 };
for (const mimeType of ['image/png', 'IMAGE/Jpeg; quality=90', 'Image/GIF', 'image/webp; charset=binary', 'application/pdf', 'image/svg+xml']) {
  test(`attachment metadata controls ${mimeType} placement`, () => {
    const raster = !['application/pdf', 'image/svg+xml'].includes(mimeType);
    const card = { type: 'file', data: { ...data, mimeType: raster ? 'application/pdf' : 'image/png' } };
    const attachments = { asset: { mimeType } };
    const measure = (section: string) => getItemDimensions({ ...card, section }, 120, 1, attachments);
    expect(getCardSurface(card, attachments)).toBe(raster ? 'elevated' : 'icon');
    expect(measure('canvas')).toEqual(raster ? { width: 400, height: 200 } : { width: 98, height: 157 });
    expect(measure('unsorted')).toEqual(raster ? { width: 400, height: 200 } : { width: 338, height: 102 });
    expect(getColumnRowGeometry(card, 300, 1, attachments)).toEqual({ width: 300, height: raster ? 150 : 102 });
    expect(getEmptyColumnSlotHeight(card, 300, 1, attachments)).toBe(raster ? 150 : 102);
  });
}

test('retains the saved frame while metadata is missing', () => {
  const card = { type: 'file', data };
  expect(getItemDimensions(card)).toEqual({ width: 400, height: 200 });
  expect(getItemDimensions({ ...card, section: 'unsorted' })).toEqual({ width: 400, height: 200 });
  expect(getColumnRowGeometry(card, 300)).toEqual({ width: 300, height: 150 });
  expect(getEmptyColumnSlotHeight(card, 300)).toBe(150);
});
