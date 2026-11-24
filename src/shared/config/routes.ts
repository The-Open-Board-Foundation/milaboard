export const FILE_PREVIEW_ROUTE_ID = 'e';
export const FILE_PREVIEW_PREFIX = `/${FILE_PREVIEW_ROUTE_ID}`;

export const RESERVED_ROUTE_IDS = Object.freeze([
  'home',
  'unsorted',
  FILE_PREVIEW_ROUTE_ID,
  'api',
  'shared',
  'account',
  'assets'
]);

const reservedRouteIds = new Set<string>(RESERVED_ROUTE_IDS);

export const isReservedRouteId = (id: unknown) => typeof id === 'string' && reservedRouteIds.has(id);
