import type { Client } from "discord.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { SettingsManager } from "../../core/types.js";
import { verifyGithubSignature } from "../../features/github.js";
import { notifyGithubWebhook } from "../../bot/githubNotifier.js";

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function createGithubWebhookController(deps: {
  getClient: () => Client | null;
  settingsManager: SettingsManager;
  secret: string;
}) {
  const { getClient, settingsManager, secret } = deps;

  async function handleWebhook(request: FastifyRequest, reply: FastifyReply) {
    if (!secret) {
      reply.code(503).send({ error: "GitHub webhook disabled" });
      return;
    }

    const client = getClient();
    if (!client) {
      reply.code(503).send({ error: "Discord bot not ready" });
      return;
    }

    const rawBody = request.body;
    const signature = headerValue(request.headers["x-hub-signature-256"]);
    if (
      typeof rawBody !== "string" ||
      !verifyGithubSignature(rawBody, signature, secret)
    ) {
      reply.code(401).send({ error: "Invalid signature" });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      reply.code(400).send({ error: "Invalid JSON" });
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      reply.code(400).send({ error: "Invalid payload" });
      return;
    }

    const eventName = headerValue(request.headers["x-github-event"]) ?? "";
    if (eventName === "ping") {
      reply.code(200).send({ ok: true });
      return;
    }

    const deliveryId = headerValue(request.headers["x-github-delivery"]) ?? null;
    reply.code(200).send({ ok: true });

    void notifyGithubWebhook({
      client,
      settingsManager,
      eventName,
      payload: parsed as Record<string, unknown>,
      deliveryId,
    }).catch((err) => {
      console.error(`[github] delivery=${deliveryId ?? "none"}: dispatch failed:`, err);
    });
  }

  return { handleWebhook };
}
