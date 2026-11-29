/** Database access: connection pool and migrations. Tables belong to each module. */
export const moduleInfo = { name: "db", layer: "base" } as const;

export { closeDb, type Db, type DbTransaction, getDb } from "./client.ts";
export { runMigrations } from "./migrate.ts";
