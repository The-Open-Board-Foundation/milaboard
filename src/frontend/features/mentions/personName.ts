export const personName = (person: any) => `${person.firstName || ''} ${person.lastName || ''}`.trim();
