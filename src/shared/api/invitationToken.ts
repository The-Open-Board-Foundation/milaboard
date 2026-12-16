export const BOARD_INVITE_TOKEN_LENGTH = 11;

export function isBoardInviteToken(value: unknown): value is string {
  return typeof value === 'string' && (value.length === BOARD_INVITE_TOKEN_LENGTH || value.length === 22)
    && !/[^A-Za-z0-9_-]/.test(value);
}

export function isEditorLinkToken(value: unknown): value is string {
  return typeof value === 'string' && ((value.length === 11 && !/[^A-Za-z0-9]/.test(value))
    || (value.length === 47 && value.startsWith('ed1_') && !/[^A-Za-z0-9_-]/.test(value)));
}
