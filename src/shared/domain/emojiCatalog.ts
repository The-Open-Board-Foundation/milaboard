import emojiRows from './emojiData.json' with { type: 'json' };
import emojiToneRows from './emojiToneData.json' with { type: 'json' };

interface EmojiEntryInput { emoji: string; name: string; category: string; baseEmoji: string; skinTone: string[] | null; isBase: boolean; skinToneSupport?: boolean }
const makeEntry = ({ emoji, name, category, baseEmoji, skinTone, isBase, skinToneSupport = false }: EmojiEntryInput) => Object.freeze({
  emoji,
  name,
  category,
  searchText: `${name} ${category}`.toLocaleLowerCase('en'),
  baseEmoji,
  skinTone,
  isBase,
  skinToneSupport
});

const baseEntries = (emojiRows as [string, string, string, number][]).map(([emoji, name, category, skinToneSupport]) => makeEntry({
  emoji,
  name,
  category,
  baseEmoji: emoji,
  skinTone: null,
  isBase: true,
  skinToneSupport: Boolean(skinToneSupport)
}));
const categoryByBase = new Map<string, string>(baseEntries.map(entry => [entry.emoji, entry.category]));

const toneEntries = (emojiToneRows as [string, string, string | null, string[], string][]).map(([emoji, name, linkedBaseEmoji, skinTone, category]) => {
  const isBase = !linkedBaseEmoji;
  return makeEntry({
    emoji,
    name,
    category: (linkedBaseEmoji && categoryByBase.get(linkedBaseEmoji)) || category,
    baseEmoji: linkedBaseEmoji || emoji,
    skinTone,
    isBase
  });
});

const variantsByBase = new Map<string, ReturnType<typeof makeEntry>[]>();
for (const entry of toneEntries) {
  if (entry.isBase) continue;
  const variants = variantsByBase.get(entry.baseEmoji) || [];
  variants.push(entry);
  variantsByBase.set(entry.baseEmoji, variants);
}

export const CALLOUT_EMOJI_CATALOG = Object.freeze([...baseEntries, ...toneEntries]);

export const getSkinToneVariants = (baseEmoji: string) => variantsByBase.get(baseEmoji) || [];

export const getEmojiWithSkinTone = (baseEmoji: string, tone: unknown) => {
  if (!tone) return baseEmoji;
  const requestedTones = Array.isArray(tone) ? tone : null;
  return getSkinToneVariants(baseEmoji).find((entry) => (
    requestedTones
      ? Array.isArray(entry.skinTone) && entry.skinTone.length === requestedTones.length
        && entry.skinTone.every((modifier, index) => modifier === requestedTones[index])
      : Array.isArray(entry.skinTone) && entry.skinTone.length > 0 && entry.skinTone.every((modifier) => modifier === tone)
  ))?.emoji || null;
};
