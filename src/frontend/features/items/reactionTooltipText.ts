const MAX_NAMES = 6;

export const formatReactionNames = (values: any) => {
  if (values.length < 2) return values[0] || '';
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`;
};

export function getReactionTooltipParts(userIds: any, people: any, actorId: any, count = 0) {
  const ids = Array.isArray(userIds)
    ? [...new Set<any>(userIds.filter(id => typeof id === 'string' && id.length > 0))]
    : [];
  if (!ids.length) return { names: [count > 1 ? `${count} people` : 'Someone'], suffix: 'reacted' };

  const roster = new Map<any, any>((Array.isArray(people) ? people : [])
    .filter(person => typeof person?.userId === 'string')
    .map(person => [person.userId, person]));
  const names = ids
    .map((id, index) => ({ id, index }))
    .sort((left, right) => Number(right.id === actorId) - Number(left.id === actorId) || left.index - right.index)
    .map(({ id }: any) => {
      if (id === actorId) return 'You';
      const firstName = roster.get(id)?.firstName;
      return typeof firstName === 'string' && firstName.trim() ? firstName.trim() : 'Someone';
    });

  if (names.length > MAX_NAMES) {
    const otherCount = names.length - MAX_NAMES;
    names.splice(MAX_NAMES, names.length, `${otherCount} ${otherCount === 1 ? 'other' : 'others'}`);
  }
  return { names, suffix: 'reacted' };
}

export function getReactionTooltipText(userIds: any, people: any, actorId: any, count = 0) {
  const { names, suffix } = getReactionTooltipParts(userIds, people, actorId, count);
  return `${formatReactionNames(names)} ${suffix}`;
}
