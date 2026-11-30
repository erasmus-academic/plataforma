import { describe, expect, it } from "vitest";
import { isDisabledTwoFactorOtpRequest } from "./auth.ts";

describe("two-factor OTP policy (S-04)", () => {
  it("blocks every OTP endpoint and enable with method otp", () => {
    expect(isDisabledTwoFactorOtpRequest("/two-factor/send-otp", {})).toBe(
      true,
    );
    expect(
      isDisabledTwoFactorOtpRequest("/two-factor/verify-otp", {
        code: "123456",
      }),
    ).toBe(true);
    expect(
      isDisabledTwoFactorOtpRequest("/two-factor/enable", {
        password: "secret",
        method: "otp",
      }),
    ).toBe(true);
  });

  it("allows TOTP and backup-code two-factor endpoints", () => {
    expect(
      isDisabledTwoFactorOtpRequest("/two-factor/enable", {
        password: "secret",
        method: "totp",
      }),
    ).toBe(false);
    expect(
      isDisabledTwoFactorOtpRequest("/two-factor/enable", {
        password: "secret",
      }),
    ).toBe(false);
    expect(
      isDisabledTwoFactorOtpRequest("/two-factor/verify-totp", {
        code: "123456",
      }),
    ).toBe(false);
    expect(
      isDisabledTwoFactorOtpRequest("/two-factor/verify-backup-code", {
        code: "abcd-efgh",
      }),
    ).toBe(false);
    expect(isDisabledTwoFactorOtpRequest("/two-factor/disable", {})).toBe(
      false,
    );
  });
});
