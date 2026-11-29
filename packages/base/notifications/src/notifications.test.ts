import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { consoleSender } from "./console.ts";
import { createEmailSender } from "./index.ts";

const msg = {
  to: "ana@example.test",
  subject: "Asunto",
  text: "Cuerpo del mensaje",
};

describe("createEmailSender", () => {
  it.each(["console", "file"])("refuses %s in production", (transport) => {
    expect(() =>
      createEmailSender({
        NODE_ENV: "production",
        EMAIL_TRANSPORT: transport,
        EMAIL_OUTBOX_FILE: "/tmp/outbox.jsonl",
      }),
    ).toThrow();
  });

  it("refuses a missing or unknown transport", () => {
    expect(() => createEmailSender({})).toThrow();
    expect(() => createEmailSender({ EMAIL_TRANSPORT: "smtp" })).toThrow();
  });

  it("requires an outbox path for the file transport", () => {
    expect(() => createEmailSender({ EMAIL_TRANSPORT: "file" })).toThrow();
  });

  it("builds the console adapter outside production", () => {
    expect(
      createEmailSender({ NODE_ENV: "test", EMAIL_TRANSPORT: "console" }),
    ).toBeDefined();
  });
});

describe("consoleSender", () => {
  it("prints subject and text but not the recipient", async () => {
    const write = vi.fn();
    await consoleSender(write).send(msg);
    const printed = write.mock.calls.flat().join("\n");
    expect(printed).toContain(msg.subject);
    expect(printed).toContain(msg.text);
    expect(printed).not.toContain("ana@example.test");
  });
});

describe("fileSender", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("appends one JSON line per message", async () => {
    dir = mkdtempSync(join(tmpdir(), "ea-outbox-"));
    const file = join(dir, "nested", "outbox.jsonl");
    const sender = createEmailSender({
      NODE_ENV: "test",
      EMAIL_TRANSPORT: "file",
      EMAIL_OUTBOX_FILE: file,
    });
    await sender.send(msg);
    await sender.send({ ...msg, subject: "Otro" });
    const lines = readFileSync(file, "utf8").trim().split("\n");
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      msg,
      { ...msg, subject: "Otro" },
    ]);
  });
});
