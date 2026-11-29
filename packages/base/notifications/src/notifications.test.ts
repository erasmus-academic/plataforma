import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { azureSender } from "./azure.ts";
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

describe("createEmailSender with the azure transport", () => {
  const azureEnv = {
    EMAIL_TRANSPORT: "azure",
    ACS_CONNECTION_STRING: "endpoint=https://example.test/;accesskey=dGVzdA==",
    EMAIL_FROM: "DoNotReply@example.test",
  };

  it("is the only transport allowed in production", () => {
    expect(() =>
      createEmailSender({ ...azureEnv, NODE_ENV: "production" }),
    ).not.toThrow();
  });

  it.each(["ACS_CONNECTION_STRING", "EMAIL_FROM"])("requires %s", (key) => {
    expect(() =>
      createEmailSender({ ...azureEnv, [key]: undefined }),
    ).toThrow();
  });

  it("rejects an invalid sender address", () => {
    expect(() =>
      createEmailSender({ ...azureEnv, EMAIL_FROM: "not-an-address" }),
    ).toThrow();
  });
});

describe("azureSender", () => {
  const client = (status: string) => {
    const pollUntilDone = vi.fn().mockResolvedValue({ status });
    const beginSend = vi.fn().mockResolvedValue({ pollUntilDone });
    return { beginSend, pollUntilDone };
  };

  it("sends plain text from the configured sender and waits for the result", async () => {
    const fake = client("Succeeded");
    await azureSender(fake, "DoNotReply@example.test").send(msg);
    expect(fake.beginSend).toHaveBeenCalledWith({
      senderAddress: "DoNotReply@example.test",
      recipients: { to: [{ address: msg.to }] },
      content: { subject: msg.subject, plainText: msg.text },
    });
    expect(fake.pollUntilDone).toHaveBeenCalledOnce();
  });

  it("fails without leaking the recipient or the body", async () => {
    const fake = client("Failed");
    const error = await azureSender(fake, "DoNotReply@example.test")
      .send(msg)
      .catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    const text = (error as Error).message;
    expect(text).toContain("Failed");
    expect(text).not.toContain(msg.to);
    expect(text).not.toContain(msg.text);
  });
});
