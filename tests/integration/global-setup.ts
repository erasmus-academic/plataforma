import { recreateTestDatabase } from "../test-database.ts";

export default async function setup(): Promise<void> {
  await recreateTestDatabase("ea_test");
}
