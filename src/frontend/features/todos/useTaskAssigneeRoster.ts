import { useContext } from 'react';
import { TaskAssigneeRosterContext, type TaskAssigneeRoster } from './taskAssigneeRosterContext';

const unavailableRoster: TaskAssigneeRoster = {
  scope: '',
  people: [],
  ready: false,
  loading: false,
  error: null,
  loadRoster: async () => []
};

export function useTaskAssigneeRoster() {
  return useContext(TaskAssigneeRosterContext) ?? unavailableRoster;
}
