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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForSends(sent: unknown[], count: number): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (sent.length >= count) return;
    await sleep(10);
  }
  throw new Error(`timed out waiting for ${count} sends, got ${sent.length}`);
}

async function waitForCondition(
  check: () => boolean,
  label: string
): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await sleep(10);
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function main(): Promise<void> {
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

  const seen = new Set<string>();
  const released: string[] = [];
  let failClaim = false;
  const githubDeliveryRepository = {
    claim: async (deliveryId: string) => {
      if (failClaim) throw new Error("db down");
      if (seen.has(deliveryId)) return false;
      seen.add(deliveryId);
      return true;
    },
    release: async (deliveryId: string) => {
      seen.delete(deliveryId);
      released.push(deliveryId);
    },
  };

  const app = fastify({ logger: false });
  registerGithubWebhookRoutes({
    app,
    controller: createGithubWebhookController({
      getClient: () => fakeClient,
      settingsManager,
      githubDeliveryRepository,
      secret,
    }),
  });

  const body = JSON.stringify({
    repository: { full_name: REPO },
    sender: { login: "u" },
    ref: "refs/heads/main",
    before: "aaa",
    after: "bbb",
    size: 1,
    commits: [{ message: "hi" }],
  });
  const post = (
    event: string,
    deliveryId: string | null,
    payload: string,
    signature: string
  ) =>
    app.inject({
      method: "POST",
      url: "/webhooks/github",
      headers: {
        "content-type": "application/json",
        "x-github-event": event,
        ...(deliveryId !== null ? { "x-github-delivery": deliveryId } : {}),
        "x-hub-signature-256": signature,
      },
      payload,
    });

  const ping = '{"zen":"hi"}';
  assert.equal((await post("ping", null, ping, sign(ping))).statusCode, 200);
  assert.equal(sent.length, 0);

  assert.equal((await post("push", null, body, sign(body))).statusCode, 400);
  assert.equal((await post("push", "bad-sig", body, "sha256=deadbeef")).statusCode, 401);
  assert.equal(sent.length, 0, "invalid requests are ignored");

  const first = await post("push", "dup-seq", body, sign(body));
  const second = await post("push", "dup-seq", body, sign(body));
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  await waitForSends(sent, 1);
  await sleep(50);
  assert.equal(sent.length, 1, "a repeated delivery ID is ignored");

  const concurrent = await Promise.all([
    post("push", "dup-concurrent", body, sign(body)),
    post("push", "dup-concurrent", body, sign(body)),
  ]);
  assert.deepEqual(concurrent.map((r) => r.statusCode), [200, 200]);
  await waitForSends(sent, 2);
  await sleep(50);
  assert.equal(sent.length, 2, "concurrent repeats still send once");

  assert.equal((await post("push", "fresh-1", body, sign(body))).statusCode, 200);
  assert.equal((await post("push", "fresh-2", body, sign(body))).statusCode, 200);
  await waitForSends(sent, 4);
  assert.equal(sent.length, 4, "new delivery IDs still notify");

  failClaim = true;
  assert.equal((await post("push", "db-down", body, sign(body))).statusCode, 503);
  await sleep(50);
  assert.equal(sent.length, 4, "a storage error sends nothing");
  failClaim = false;

  failSend = true;
  assert.equal((await post("push", "send-fail", body, sign(body))).statusCode, 200);
  await waitForCondition(
    () => released.includes("send-fail"),
    "failed send to release the delivery"
  );
  assert.equal(sent.length, 4);
  failSend = false;

  assert.equal((await post("push", "send-fail", body, sign(body))).statusCode, 200);
  await waitForSends(sent, 5);
  assert.equal(sent.length, 5, "a released delivery can be redelivered");

  await app.close();

  const disabled = fastify({ logger: false });
  registerGithubWebhookRoutes({
    app: disabled,
    controller: createGithubWebhookController({
      getClient: () => fakeClient,
      settingsManager,
      githubDeliveryRepository,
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
