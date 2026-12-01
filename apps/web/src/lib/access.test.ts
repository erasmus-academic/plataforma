import { beforeEach, describe, expect, it, vi } from "vitest";

const authorize = vi.fn();
const getActor = vi.fn();
vi.mock("@ea/identity", () => ({
  authorize,
  getActor,
  GLOBAL_RESOURCE: { kind: "global" },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  forbidden: () => {
    throw new Error("forbidden");
  },
}));

const { requireAccess } = await import("./access.ts");

const user = {
  kind: "user",
  userId: "u1",
  mfaEnabled: false,
  memberships: [],
};

describe("requireAccess", () => {
  beforeEach(() => {
    authorize.mockReset();
    getActor.mockReset();
  });

  it("returns the actor when the decision allows", async () => {
    getActor.mockResolvedValue(user);
    authorize.mockReturnValue({ allowed: true });
    await expect(
      requireAccess("student.area.enter", "/estudiante"),
    ).resolves.toBe(user);
    expect(authorize).toHaveBeenCalledWith(user, "student.area.enter", {
      kind: "global",
    });
  });

  it("sends a visitor to sign-in, remembering the page", async () => {
    getActor.mockResolvedValue({ kind: "visitor" });
    authorize.mockReturnValue({ allowed: false, reason: "unauthenticated" });
    await expect(
      requireAccess("team.backoffice.enter", "/equipo"),
    ).rejects.toThrow("redirect:/entrar?siguiente=%2Fequipo");
  });

  it("sends a team member without a second factor to set it up", async () => {
    getActor.mockResolvedValue(user);
    authorize.mockReturnValue({ allowed: false, reason: "mfa_required" });
    await expect(
      requireAccess("team.backoffice.enter", "/equipo"),
    ).rejects.toThrow("redirect:/cuenta/seguridad?motivo=equipo");
  });

  it("answers 403 when forbidden", async () => {
    getActor.mockResolvedValue(user);
    authorize.mockReturnValue({ allowed: false, reason: "forbidden" });
    await expect(
      requireAccess("team.backoffice.enter", "/equipo"),
    ).rejects.toThrow("forbidden");
  });

  it("allows a visitor to read the public catalog when authorized", async () => {
    const visitor = { kind: "visitor" };
    getActor.mockResolvedValue(visitor);
    authorize.mockReturnValue({ allowed: true });
    await expect(
      requireAccess("catalog.public.read", "/catalogo"),
    ).resolves.toBe(visitor);
    expect(authorize).toHaveBeenCalledWith(visitor, "catalog.public.read", {
      kind: "global",
    });
  });

  it("never lets through an allowed decision for a visitor on a private page", async () => {
    getActor.mockResolvedValue({ kind: "visitor" });
    authorize.mockReturnValue({ allowed: true });
    await expect(
      requireAccess("student.area.enter", "/estudiante"),
    ).rejects.toThrow("redirect:/entrar");
  });
});
