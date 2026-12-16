import { createContext } from 'react';

export interface RosterPerson {
  userId: string;
  firstName?: string;
  lastName?: string;
  role?: string;
}

export interface TaskAssigneeRoster {
  scope: string;
  people: RosterPerson[];
  ready: boolean;
  loading: boolean;
  error: string | null;
  loadRoster: (options?: { force?: boolean }) => Promise<RosterPerson[]>;
}

export const TaskAssigneeRosterContext = createContext<TaskAssigneeRoster | null>(null);
