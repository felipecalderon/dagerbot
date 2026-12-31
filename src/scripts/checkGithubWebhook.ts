// Note: self-check for GitHub webhook idempotency; runs via `pnpm tsx src/scripts/checkGithubWebhook.ts`.

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fastify from "fastify";
import type { Client } from "discord.js";
import type { SettingsManager } from "../core/types.js";
import { registerGithubWebhookRoutes } from "../http/routes/githubWebhookRoutes.js";
import { createGithubWebhookController } from "../http/controllers/githubWebhookController.js";

const REPO = "a/b";
const secret = "webhook-secret";

function sign(body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

function createFakeDeliveryRepository() {
  const deliveries = new Map<
    string,
    { status: "processing" | "done" | "failed"; delivered: Set<string> }
  >();
  let failClaim = false;

  return {
    deliveries,
    setFailClaim(value: boolean) {
      failClaim = value;
    },
    repository: {
      claim: async (deliveryId: string) => {
        if (failClaim) throw new Error("db down");
        const existing = deliveries.get(deliveryId);
        if (!existing) {
          deliveries.set(deliveryId, { status: "processing", delivered: new Set() });
          return { deliveredGuildIds: [] as string[] };
        }
        if (existing.status === "failed") {
          existing.status = "processing";
          return { deliveredGuildIds: [...existing.delivered] };
        }
        return null;
      },
      markDelivered: async (deliveryId: string, guildId: string) => {
        deliveries.get(deliveryId)?.delivered.add(guildId);
      },
      finish: async (deliveryId: string, complete: boolean) => {
        const delivery = deliveries.get(deliveryId);
        if (delivery) delivery.status = complete ? "done" : "failed";
      },
    },
  };
}

function makePoster(
  app: ReturnType<typeof fastify>,
  body: string,
  signature: string
) {
  return (
    event: string,
    deliveryId: string | null,
    payload = body,
    sig = signature
  ) =>
    app.inject({
      method: "POST",
      url: "/webhooks/github",
      headers: {
        "content-type": "application/json",
        "x-github-event": event,
        ...(deliveryId !== null ? { "x-github-delivery": deliveryId } : {}),
        "x-hub-signature-256": sig,
      },
      payload,
    });
}

async function main(): Promise<void> {
  const body = JSON.stringify({
    repository: { full_name: REPO },
    sender: { login: "u" },
    ref: "refs/heads/main",
    before: "aaa",
    after: "bbb",
    size: 1,
    commits: [{ message: "hi" }],
  });
  const bodySignature = sign(body);

  // Single guild flow: duplicates, storage failures, and a failed send retried.
  const sent: unknown[] = [];
  let failSend = false;
  const fakeChannel = {
    isTextBased: () => true,
    isSendable: () => true,
    send: async (payload: unknown) => {
      if (failSend) throw new Error("discord down");
      sent.push(payload);
    },
  };
  const fakeGuild = {
    id: "g1",
    channels: { cache: new Map([["c1", fakeChannel]]) },
  };
  const fakeClient = {
    guilds: { cache: new Map([["g1", fakeGuild]]) },
  } as unknown as Client;
  const settingsManager = {
    getSettings: async () => ({
      github: {
        enabled: true,
        channelId: "c1",
        repo: REPO,
        events: { push: true, pullRequest: true, issues: true, issueComment: true },
      },
    }),
  } as unknown as SettingsManager;

  const fake = createFakeDeliveryRepository();
  const app = fastify({ logger: false });
  registerGithubWebhookRoutes({
    app,
    controller: createGithubWebhookController({
      getClient: () => fakeClient,
      settingsManager,
      githubDeliveryRepository: fake.repository,
      secret,
    }),
  });
  const post = makePoster(app, body, bodySignature);

  const ping = '{"zen":"hi"}';
  assert.equal((await post("ping", null, ping, sign(ping))).statusCode, 200);
  assert.equal(sent.length, 0);

  assert.equal((await post("push", null)).statusCode, 400);
  assert.equal((await post("push", "bad-sig", body, "sha256=deadbeef")).statusCode, 401);
  assert.equal(sent.length, 0, "invalid requests are ignored");

  assert.equal((await post("push", "dup-seq")).statusCode, 200);
  assert.equal((await post("push", "dup-seq")).statusCode, 200);
  assert.equal(sent.length, 1, "a repeated delivery ID is ignored");

  const concurrent = await Promise.all([
    post("push", "dup-concurrent"),
    post("push", "dup-concurrent"),
  ]);
  assert.deepEqual(concurrent.map((r) => r.statusCode), [200, 200]);
  assert.equal(sent.length, 2, "concurrent repeats still send once");

  assert.equal((await post("push", "fresh-1")).statusCode, 200);
  assert.equal((await post("push", "fresh-2")).statusCode, 200);
  assert.equal(sent.length, 4, "new delivery IDs still notify");

  fake.setFailClaim(true);
  assert.equal((await post("push", "db-down")).statusCode, 503);
  assert.equal(sent.length, 4, "a storage error sends nothing");
  fake.setFailClaim(false);

  failSend = true;
  assert.equal((await post("push", "send-fail")).statusCode, 503);
  assert.equal(sent.length, 4);
  assert.equal(fake.deliveries.get("send-fail")?.status, "failed");
  failSend = false;

  assert.equal((await post("push", "send-fail")).statusCode, 200);
  assert.equal(sent.length, 5, "a failed delivery can be retried");
  assert.equal(fake.deliveries.get("send-fail")?.status, "done");
  assert.equal((await post("push", "send-fail")).statusCode, 200);
  assert.equal(sent.length, 5, "a completed delivery is still deduplicated");
  await app.close();

  // Partial failure: retry notifies only the guild that failed the first time.
  const partialSent: string[] = [];
  let failSecond = true;
  const firstChannel = {
    isTextBased: () => true,
    isSendable: () => true,
    send: async () => {
      partialSent.push("g1");
    },
  };
  const secondChannel = {
    isTextBased: () => true,
    isSendable: () => true,
    send: async () => {
      if (failSecond) throw new Error("discord down");
      partialSent.push("g2");
    },
  };
  const partialClient = {
    guilds: {
      cache: new Map([
        ["g1", { id: "g1", channels: { cache: new Map([["c1", firstChannel]]) } }],
        ["g2", { id: "g2", channels: { cache: new Map([["c2", secondChannel]]) } }],
      ]),
    },
  } as unknown as Client;
  const partialSettings = {
    getSettings: async (guildId: string) => ({
      github: {
        enabled: true,
        channelId: guildId === "g1" ? "c1" : "c2",
        repo: REPO,
        events: { push: true, pullRequest: true, issues: true, issueComment: true },
      },
    }),
  } as unknown as SettingsManager;
  const partialFake = createFakeDeliveryRepository();
  const partialApp = fastify({ logger: false });
  registerGithubWebhookRoutes({
    app: partialApp,
    controller: createGithubWebhookController({
      getClient: () => partialClient,
      settingsManager: partialSettings,
      githubDeliveryRepository: partialFake.repository,
      secret,
    }),
  });
  const partialPost = makePoster(partialApp, body, bodySignature);
  assert.equal((await partialPost("push", "partial-1")).statusCode, 503);
  assert.deepEqual(partialSent, ["g1"]);
  failSecond = false;
  assert.equal((await partialPost("push", "partial-1")).statusCode, 200);
  assert.deepEqual(partialSent, ["g1", "g2"], "retry skips the guild already notified");
  await partialApp.close();

  const disabled = fastify({ logger: false });
  registerGithubWebhookRoutes({
    app: disabled,
    controller: createGithubWebhookController({
      getClient: () => fakeClient,
      settingsManager,
      githubDeliveryRepository: createFakeDeliveryRepository().repository,
      secret: "",
    }),
  });
  const disabledResponse = await disabled.inject({
    method: "POST",
    url: "/webhooks/github",
    headers: { "content-type": "application/json" },
    payload: "{}",
  });
  assert.equal(disabledResponse.statusCode, 503);
  await disabled.close();

  console.log("github webhook checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
