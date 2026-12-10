import { getNoteText, validateNoteContent } from './noteContent';
import { isItemAccentColor } from './itemColor';

export const MAX_COMMENT_MESSAGES = 200;
export const MAX_COMMENT_MESSAGE_TEXT_BYTES = 16_000;
export const MAX_COMMENT_AUTHOR_NAME_LENGTH = 160;
export const MAX_COMMENT_AUTHOR_ID_LENGTH = 128;
export const MAX_COMMENT_CREATOR_ID_LENGTH = 128;
export const MAX_COMMENT_MESSAGE_ID_LENGTH = 128;
export const MAX_COMMENT_REACTION_EMOJIS = 20;
export const MAX_COMMENT_REACTION_ENTRIES = 200;

const COMMENT_REACTION_EMOJI_PATTERN = /^(?:(?:\p{Regional_Indicator}{2})|(?:[0-9#*]\uFE0F?\u20E3)|(?:\p{Extended_Pictographic}\uFE0F?(?:[\u{E0020}-\u{E007E}])+\u{E007F})|(?:\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*))$/u;
const MAX_COMMENT_REACTION_EMOJI_LENGTH = 32;
export const isValidCommentReactionEmoji = (emoji: unknown) => typeof emoji === 'string'
  && emoji.length <= MAX_COMMENT_REACTION_EMOJI_LENGTH
  && COMMENT_REACTION_EMOJI_PATTERN.test(emoji);

const MESSAGE_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const utf8Length = (value: string) => new TextEncoder().encode(value).byteLength;

const hasControlCharacters = (value: string) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
};

const isValidTimestamp = (value: unknown): value is string => {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_PATTERN.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
};

/** Validate the server-authored identity of a comment thread creator. */
export const isValidCommentCreatorId = (value: unknown) => (
  typeof value === 'string'
  && value.length > 0
  && value.length <= MAX_COMMENT_CREATOR_ID_LENGTH
  && /^[0-9A-Za-z_-]+$/.test(value)
);

/** Create a new, empty comment thread. */
export const createCommentContent = () => ({ messages: [] as Record<string, unknown>[] });

/** Clone messages without copying reactions from the source thread. */
export const stripCommentMessageReactions = (messages: unknown) => (Array.isArray(messages) ? messages : [])
  .map(message => {
    if (!isObject(message) || !own(message, 'reactions')) return message;
    const copy = { ...message };
    delete copy.reactions;
    return copy;
  });

/** Validate message rich text before a server-authorized create or edit. */
export const validateCommentMessageContent = (content: unknown) => {
  if (validateNoteContent(content)) return 'A comment message has invalid rich text.';
  const readableText = getNoteText({ content });
  if (!readableText.trim() || utf8Length(readableText) > MAX_COMMENT_MESSAGE_TEXT_BYTES) {
    return 'A comment message must contain readable text within the size limit.';
  }
  return null;
};

/** Preserve a valid canonical message document; do not convert legacy text. */
export const normalizeCommentMessageContent = (content: unknown) => (
  validateCommentMessageContent(content) ? null : content
);

/** Return message text from a canonical safe rich-text document. */
export const getCommentMessageText = (message: unknown) => {
  if (!isObject(message) || validateCommentMessageContent(message.content)) return '';
  return getNoteText({ content: message.content });
};

/** Return all message text without author names or identifiers. */
export const getCommentText = (data: unknown) => {
  if (!isObject(data) || !Array.isArray(data.messages)) return '';
  return data.messages.map(getCommentMessageText).filter(Boolean).join('\n');
};

/** Validate the canonical message array. Return an error string or null. */
const validateMessageReactions = (reactions: unknown) => {
  if (!Array.isArray(reactions) || reactions.length === 0 || reactions.length > MAX_COMMENT_REACTION_EMOJIS) {
    return 'A comment message has invalid reactions.';
  }
  const emojiValues = new Set<unknown>();
  let userCount = 0;
  for (const reaction of reactions) {
    if (!isObject(reaction) || Object.keys(reaction).some(key => !['emoji', 'userIds'].includes(key))
        || !isValidCommentReactionEmoji(reaction.emoji)
        || emojiValues.has(reaction.emoji) || !Array.isArray(reaction.userIds)
        || reaction.userIds.length === 0 || reaction.userIds.some((userId: unknown) => typeof userId !== 'string'
          || userId.trim().length === 0 || userId.length > MAX_COMMENT_AUTHOR_ID_LENGTH || hasControlCharacters(userId))
        || new Set(reaction.userIds).size !== reaction.userIds.length) {
      return 'A comment message has invalid reactions.';
    }
    emojiValues.add(reaction.emoji);
    userCount += reaction.userIds.length;
    if (userCount > MAX_COMMENT_REACTION_ENTRIES) return 'A comment message has too many reactions.';
  }
  return null;
};

const validateMessageFields = (message: Record<string, unknown>) => {
  if (typeof message.authorId !== 'string' || message.authorId.trim().length === 0
    || message.authorId.length > MAX_COMMENT_AUTHOR_ID_LENGTH || hasControlCharacters(message.authorId)) {
    return 'A comment message has an invalid author id.';
  }
  if (typeof message.authorName !== 'string' || message.authorName.length > MAX_COMMENT_AUTHOR_NAME_LENGTH
    || hasControlCharacters(message.authorName)) {
    return 'A comment message has an invalid author name.';
  }
  if (!own(message, 'content')) return 'A comment message has invalid rich text.';
  const contentError = validateCommentMessageContent(message.content);
  if (contentError) return contentError;
  if (own(message, 'reactions')) {
    const reactionError = validateMessageReactions(message.reactions);
    if (reactionError) return reactionError;
  }
  if (!isValidTimestamp(message.createdAt)
    || (own(message, 'editedAt') && !isValidTimestamp(message.editedAt))) {
    return 'A comment message has an invalid timestamp.';
  }
  if (isValidTimestamp(message.editedAt) && isValidTimestamp(message.createdAt) && Date.parse(message.editedAt) < Date.parse(message.createdAt)) {
    return 'A comment message edit time cannot be earlier than its creation time.';
  }
  return null;
};

export const validateCommentMessages = (messages: unknown) => {
  if (!Array.isArray(messages) || messages.length > MAX_COMMENT_MESSAGES) {
    return `A comment thread must contain at most ${MAX_COMMENT_MESSAGES} messages.`;
  }
  const ids = new Set<unknown>();
  for (const message of messages) {
    if (!isObject(message)) return 'A comment message is invalid.';
    const keys = Object.keys(message);
    if (keys.some(key => !['id', 'content', 'authorId', 'authorName', 'createdAt', 'editedAt', 'reactions'].includes(key))) {
      return 'A comment message has unsupported fields.';
    }
    if (typeof message.id !== 'string' || !MESSAGE_ID_PATTERN.test(message.id) || ids.has(message.id)) {
      return 'A comment message has an invalid or duplicate id.';
    }
    ids.add(message.id);
    const fieldError = validateMessageFields(message);
    if (fieldError) return fieldError;
  }
  return null;
};

/** Validate and preserve canonical comment data without converting legacy text. */
export const normalizeCommentData = (data: unknown) => {
  if (!isObject(data) || validateCommentMessages(data.messages)) return null;
  if (data.color !== undefined && data.color !== null && !isItemAccentColor(data.color)) return null;
  if (data.collapsed !== undefined && typeof data.collapsed !== 'boolean') return null;
  return { ...data, messages: data.messages };
};
