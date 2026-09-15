import { Database } from 'bun:sqlite';
import { config } from '../config.js';
import { SCHEMA, ensureMigrationControls } from './schema.js';

export const createDatabase = (path = config.databasePath) => {
  const database = new Database(path);
  database.exec(SCHEMA);
  ensureMigrationControls(database);
  return database;
};

export const db = createDatabase();
