import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import * as Sentry from "@sentry/nextjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sentryOptions } from "@/lib/sentryOptions";

// SPEC §5.9: what a report may hold. The real Sentry code runs, so that an update that renames a
// setting shows here; its transport is replaced, so that nothing leaves the machine.
type Report = Record<string, unknown> & { request?: { url?: string; headers?: Record<string, string> } };
const sent: { type: string; body: Report }[] = [];

beforeAll(() => {
  Sentry.init({
    ...sentryOptions("https://public@example.invalid/1"),
    transport: () => ({
      send: async (envelope: unknown) => {
        for (const [head, body] of (envelope as [object, [{ type: string }, Report][]])[1]) sent.push({ type: head.type, body });
        return {};
      },
      flush: async () => true,
    }),
  });
});
afterAll(async () => { await Sentry.close(0); });

describe("error reports", () => {
  it("hold the error, the page and the browser, and nothing about the visitor", async () => {
    // A page that breaks while it handles a form.
    const server = createServer(async (req, res) => {
      await text(req);
      Sentry.addBreadcrumb({ category: "console", message: "FAKE-CONSOLE" });
      Sentry.captureException(new Error("Something broke"));
      res.end();
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const page = `http://127.0.0.1:${(server.address() as AddressInfo).port}/account`;
    await fetch(`${page}?email=visitor@example.com`, {
      method: "POST", body: JSON.stringify({ email: "visitor@example.com", password: "FAKE-PASSWORD" }),
      headers: {
        "content-type": "application/json", cookie: "theme=FAKE-COOKIE", referer: `${page}?email=visitor@example.com`,
        "user-agent": "Test browser", "x-forwarded-for": "203.0.113.9", "x-other": "FAKE-HEADER",
      },
    });
    server.close();
    await Sentry.flush(1000);

    const event = sent.find((r) => r.type === "event")?.body;
    expect(event).toBeDefined();
    const { exception, ...rest } = event!; // the error quotes the lines of code around it: this test's own
    expect(JSON.stringify(exception)).toContain("Something broke");
    expect(event?.request).toMatchObject({ url: page, headers: { "user-agent": "Test browser" } });
    for (const word of ["203.0.113.9", "FAKE-", "visitor", "ip_address"]) expect(JSON.stringify(rest)).not.toContain(word);
  });

  it("tell Sentry not to work out the IP address", () => {
    expect(Sentry.getClient()?.getDataCollectionOptions().userInfo).toBe(false);
  });

  it("are all the browser sends: no message on every visit", () => {
    // The browser's own list, from the package that @sentry/nextjs uses there.
    const { getDefaultIntegrations } = createRequire(createRequire(import.meta.url).resolve("@sentry/nextjs"))("@sentry/react") as
      { getDefaultIntegrations: (options: object) => { name: string }[] };
    const all = getDefaultIntegrations({});
    const kept = sentryOptions("x").integrations(all).map((i) => i.name);
    expect(all.map((i) => i.name)).toContain("BrowserSession"); // renamed? then update lib/sentryOptions.ts
    expect(kept).not.toContain("BrowserSession");
    expect(kept).toContain("GlobalHandlers"); // still catches errors
    expect(sentryOptions("x").sendClientReports).toBe(false);
  });

  it("stay off without a DSN", () => {
    expect(sentryOptions(undefined).enabled).toBe(false);
  });
});
