import { describe, expect, it } from "vitest";
import { CLIENT_IP_HEADERS, isPasswordlessDeleteUserRequest } from "./auth.ts";

describe("client IP header configuration (S-01)", () => {
  it("reads Envoy's external client address before x-forwarded-for", () => {
    expect(CLIENT_IP_HEADERS).toEqual([
      "x-envoy-external-address",
      "x-forwarded-for",
    ]);
  });
});

describe("account deletion password requirement (S-07)", () => {
  it("rejects /delete-user requests without a non-empty password", () => {
    expect(isPasswordlessDeleteUserRequest("/delete-user", undefined)).toBe(
      true,
    );
    expect(isPasswordlessDeleteUserRequest("/delete-user", {})).toBe(true);
    expect(
      isPasswordlessDeleteUserRequest("/delete-user", { password: "" }),
    ).toBe(true);
    expect(
      isPasswordlessDeleteUserRequest("/delete-user", { password: 123 }),
    ).toBe(true);
    expect(
      isPasswordlessDeleteUserRequest("/delete-user", {
        password: "valid password",
      }),
    ).toBe(false);
    expect(isPasswordlessDeleteUserRequest("/sign-out", {})).toBe(false);
  });
});
