import 'bun:sqlite';

// bun:sqlite types untyped queries as `Statement<unknown>`. Until the SQL row
// shapes are modelled, untyped `query()`/`prepare()` calls yield `any` rows;
// callers that pass explicit generics still get the precise bun-types overloads.
declare module 'bun:sqlite' {
  interface Database {
    query(sql: string): Statement<any, any[]>;
    prepare(sql: string, params?: unknown): Statement<any, any[]>;
  }
}
