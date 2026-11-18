import { useContext } from 'react';
import { TaskAssigneeRosterContext } from './taskAssigneeRosterContext';

export function useTaskAssigneeRoster() {
  return useContext(TaskAssigneeRosterContext) || {
    people: [],
    loading: false,
    error: null,
    loadRoster: async (): Promise<any> => []
  };
}
