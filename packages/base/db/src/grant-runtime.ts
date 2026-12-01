import { grantRuntimeAccess } from "./runtime-access.ts";

await grantRuntimeAccess();
console.log("application database access ready");
