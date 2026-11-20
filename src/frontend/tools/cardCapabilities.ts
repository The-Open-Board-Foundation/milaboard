// Facts about a card type that other code asks for. Card definitions use the
// same entries, and this module has no runtime dependency on the registry.

export interface CardCapabilities {
  /** The card points at a board and opens it. Board tiles and shortcuts. */
  boardReference?: boolean;
  /** The card can still be opened in a board the user can only read. */
  readOnlyOpen?: boolean;
  /** The card still gets a context menu in a board the user can only read. */
  readOnlyMenu?: boolean;
  /** The card is a line between other cards. It has no box of its own. */
  line?: boolean;
}

export const cardCapabilities: Record<string, CardCapabilities> = {
  board: { boardReference: true, readOnlyOpen: true, readOnlyMenu: true },
  shortcut: { boardReference: true, readOnlyOpen: true, readOnlyMenu: true },
  file: { readOnlyOpen: true, readOnlyMenu: true },
  link: { readOnlyMenu: true },
  arrow: { line: true }
};

const has = (type: unknown, field: keyof CardCapabilities) => (
  typeof type === 'string' && cardCapabilities[type]?.[field] === true
);

export const isBoardReferenceType = (type: unknown) => has(type, 'boardReference');
export const opensInReadOnlyBoard = (type: unknown) => has(type, 'readOnlyOpen');
export const hasMenuInReadOnlyBoard = (type: unknown) => has(type, 'readOnlyMenu');
export const isLineType = (type: unknown) => has(type, 'line');
