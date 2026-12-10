export const isUnresolvedFlight = (flight: any) => Boolean(flight?.request && !flight.rejected);

export const isRejectedFlight = (flight: any) => Boolean(flight?.request && flight.rejected);

export const hasAllValues = (...values: any[]) => values.every(Boolean);

export const sameLease = (lease: any, observed: any) => lease?.id === observed?.id
  && lease?.token === observed?.token && lease?.generation === observed?.generation;

export const confirmOwnerPreviewAction = (message: string) => typeof window === 'undefined'
  || typeof window.confirm !== 'function' || window.confirm(message);

export const expectedItemRevisionFor = (target: any, item: any) =>
  Number.isSafeInteger(target?.expectedItemRevision) ? target.expectedItemRevision : item.revision;

export const validOwnerPreviewRevisions = (itemRevision: any, revision: any) => Number.isSafeInteger(itemRevision)
  && itemRevision >= 0 && Number.isSafeInteger(revision) && revision >= 0;

export const matchesFeedbackRequest = (stored: any, flight: any, request: any) => Boolean(stored?.request
  && stored.raw === flight.raw && JSON.stringify(stored.request) === JSON.stringify(request));
