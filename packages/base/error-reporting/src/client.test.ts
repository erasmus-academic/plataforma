import {
  createTransport,
  type Event,
  LightNodeClient,
  Scope,
} from "@sentry/node-core/light";
import { describe, expect, it } from "vitest";
import { errorClientOptions } from "./client.ts";
import { createErrorReporter } from "./index.ts";
import type { Component } from "./privacy.ts";

const DSN = "https://public@telemetry.example.test/1";
const email = "student+fixture@example.test";
const phone = "+34 612 345 678";
const ipv4 = "192.0.2.42";
const ipv6 = "2001:db8::42";
const username = "fixture-student";
const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmaXh0dXJlIn0.signature";
const cookie = "better-auth.session_token=opaque-fixture-session";
const body = "student-profile-body";
const message = `Sign-in for ${email} at ${phone} failed: Bearer ${token}`;
const breadcrumb = {
  category: "fetch",
  message,
  data: { cookie, url: `https://web.example.test/?token=${token}` },
};

function inMemoryClient(component: Component) {
  const sent: string[] = [];
  const options = errorClientOptions(DSN, component, (transportOptions) =>
    createTransport(transportOptions, async (request) => {
      sent.push(Buffer.from(request.body).toString("utf8"));
      return { statusCode: 200 };
    }),
  );
  return { sent, client: new LightNodeClient(options), options };
}

describe("error reporting privacy", () => {
  it.each(["web", "worker"] as const)(
    "sends only an allowlisted error envelope for %s",
    async (component) => {
      const { client, sent, options } = inMemoryClient(component);
      const event: Event = {
        user: { id: email, email, ip_address: ipv6, username },
        request: {
          url: `https://web.example.test/reset?token=${token}`,
          headers: {
            aUtHoRiZaTiOn: `Bearer ${token}`,
            Cookie: cookie,
            "Set-Cookie": `${cookie}; HttpOnly`,
            "x-forwarded-for": `${ipv4}, ${ipv6}`,
          },
          cookies: { session: cookie },
          data: { body, email, phone },
        },
        message,
        logentry: { message, params: [token] },
        breadcrumbs: [breadcrumb],
        contexts: { account: { phone, username } },
        tags: { [email]: token },
        extra: { payload: { phone, token } },
        server_name: username,
        transaction: `POST /users/${email}`,
        exception: {
          values: [
            {
              type: "TypeError",
              value: message,
              stacktrace: {
                frames: [
                  {
                    filename: `C:\\Users\\${username}\\app\\dist\\main.js`,
                    lineno: 42,
                    colno: 24,
                    function: email,
                    context_line: cookie,
                    vars: { token },
                  },
                  { filename: `https://web.example.test/${email}?${token}` },
                ],
              },
            },
            { type: username, value: body },
          ],
        },
      };
      const scope = new Scope();
      scope.addAttachment({ filename: `${email}.txt`, data: cookie });
      expect(options.beforeBreadcrumb?.(breadcrumb)).toBeNull();
      expect(options.sendDefaultPii).toBe(false);
      client.captureEvent(event, undefined, scope);
      await client.close(2_000);

      expect(sent).toHaveLength(1);
      const wire = sent[0] ?? "";
      for (const secret of [
        email,
        phone,
        ipv4,
        ipv6,
        username,
        token,
        cookie,
        body,
        "authorization",
        "set-cookie",
        "x-forwarded-for",
      ]) {
        expect(wire.toLowerCase()).not.toContain(secret.toLowerCase());
      }
      const lines = wire.split("\n");
      expect(lines).toHaveLength(3);
      expect(JSON.parse(lines[1] ?? "")).toEqual({ type: "event" });
      expect(JSON.parse(lines[2] ?? "")).toEqual({
        event_id: expect.stringMatching(/^[a-f0-9]{32}$/),
        timestamp: expect.any(Number),
        platform: "node",
        level: "error",
        tags: { component },
        sdk: expect.any(Object),
        exception: {
          values: [
            {
              type: "TypeError",
              value: "[redacted]",
              ...(component === "worker" && {
                stacktrace: {
                  frames: [
                    {
                      filename: "dist/main.js",
                      lineno: 42,
                      colno: 24,
                      in_app: true,
                    },
                  ],
                },
              }),
            },
            { type: "Error", value: "[redacted]" },
          ],
        },
      });
    },
  );

  it("drops events that bypass beforeSend", async () => {
    const { client, sent } = inMemoryClient("web");
    client.captureEvent({ message }, { data: { __sentry__: true } });
    client.captureEvent({ type: "transaction", transaction: message });
    await client.close(2_000);
    expect(sent).toEqual([]);
  });

  it.each([undefined, "", " \t", "disabled"])(
    "stays disabled with DSN %j",
    async (dsn) => {
      expect(await createErrorReporter(dsn, "worker")).toBeUndefined();
    },
  );
});
