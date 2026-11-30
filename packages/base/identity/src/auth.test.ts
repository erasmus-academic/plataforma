import { describe, expect, it } from "vitest";
import { CLIENT_IP_HEADERS } from "./auth.ts";

describe("client IP header configuration (S-01)", () => {
  it("reads Envoy's external client address before x-forwarded-for", () => {
    expect(CLIENT_IP_HEADERS).toEqual([
      "x-envoy-external-address",
      "x-forwarded-for",
    ]);
  });
});
