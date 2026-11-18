import emojiRows from './emojiData.json' with { type: 'json' };
import emojiToneRows from './emojiToneData.json' with { type: 'json' };

const makeEntry = ({ emoji, name, category, baseEmoji, skinTone, isBase, skinToneSupport = false }: any) => Object.freeze({
  emoji,
  name,
  category,
  searchText: `${name} ${category}`.toLocaleLowerCase('en'),
  baseEmoji,
  skinTone,
  isBase,
  skinToneSupport
});

const baseEntries = emojiRows.map(([emoji, name, category, skinToneSupport]) => makeEntry({
  emoji,
  name,
  category,
  baseEmoji: emoji,
  skinTone: null,
  isBase: true,
  skinToneSupport: Boolean(skinToneSupport)
}));
const categoryByBase = new Map<any, any>(baseEntries.map(entry => [entry.emoji, entry.category]));

const toneEntries = emojiToneRows.map(([emoji, name, linkedBaseEmoji, skinTone, category]) => {
  const isBase = !linkedBaseEmoji;
  return makeEntry({
    emoji,
    name,
    category: categoryByBase.get(linkedBaseEmoji) || category,
    baseEmoji: linkedBaseEmoji || emoji,
    skinTone,
    isBase
  });
});

const variantsByBase = new Map<any, any>();
for (const entry of toneEntries) {
  if (entry.isBase) continue;
  const variants = variantsByBase.get(entry.baseEmoji) || [];
  variants.push(entry);
  variantsByBase.set(entry.baseEmoji, variants);
}

export const CALLOUT_EMOJI_CATALOG = Object.freeze([...baseEntries, ...toneEntries]);

export const getSkinToneVariants = (baseEmoji: any) => variantsByBase.get(baseEmoji) || [];

export const getEmojiWithSkinTone = (baseEmoji: any, tone: any) => {
  if (!tone) return baseEmoji;
  const requestedTones = Array.isArray(tone) ? tone : null;
  return getSkinToneVariants(baseEmoji).find((entry: any) => (
    requestedTones
      ? entry.skinTone.length === requestedTones.length
        && entry.skinTone.every((modifier: any, index: any) => modifier === requestedTones[index])
      : entry.skinTone.length > 0 && entry.skinTone.every((modifier: any) => modifier === tone)
  ))?.emoji || null;
};
