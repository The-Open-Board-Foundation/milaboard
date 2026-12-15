import { hasItemCapability } from '../../shared/domain/itemTypes';

export { ITEM_CAPABILITIES as cardCapabilities } from '../../shared/domain/itemTypes';
export type { CardCapabilities } from '../../shared/domain/itemTypes';

export const isBoardReferenceType = (type: unknown) => typeof type === 'string' && hasItemCapability(type, 'boardReference');
export const opensInReadOnlyBoard = (type: unknown) => typeof type === 'string' && hasItemCapability(type, 'readOnlyOpen');
export const hasMenuInReadOnlyBoard = (type: unknown) => typeof type === 'string' && hasItemCapability(type, 'readOnlyMenu');
export const isLineType = (type: unknown) => typeof type === 'string' && hasItemCapability(type, 'line');
