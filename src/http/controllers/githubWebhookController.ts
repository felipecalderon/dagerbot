import type { Client } from "discord.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { SettingsManager } from "../../core/types.js";
import type { GithubDeliveryRepository } from "../../data/types.js";
import { verifyGithubSignature } from "../../features/github.js";
import { notifyGithubWebhook } from "../../bot/githubNotifier.js";

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function createGithubWebhookController(deps: {
  getClient: () => Client | null;
  settingsManager: SettingsManager;
  githubDeliveryRepository: GithubDeliveryRepository;
  secret: string;
}) {
  const { getClient, settingsManager, githubDeliveryRepository, secret } = deps;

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

    const deliveryId = headerValue(request.headers["x-github-delivery"]);
    if (!deliveryId) {
      reply.code(400).send({ error: "Missing delivery ID" });
      return;
    }

    let claim;
    try {
      claim = await githubDeliveryRepository.claim(deliveryId);
    } catch (err) {
      request.log.error({ err, deliveryId }, "[github] could not claim delivery");
      reply.code(503).send({ error: "Webhook storage unavailable" });
      return;
    }

    if (!claim) {
      reply.code(200).send({ ok: true });
      return;
    }

    let complete = false;
    try {
      complete = await notifyGithubWebhook({
        client,
        settingsManager,
        eventName,
        payload: parsed as Record<string, unknown>,
        deliveryId,
        deliveredGuildIds: claim.deliveredGuildIds,
        onGuildDelivered: (guildId) =>
          githubDeliveryRepository.markDelivered(deliveryId, guildId),
      });
    } catch (err) {
      request.log.error({ err, deliveryId }, "[github] notification dispatch failed");
    }

    try {
      await githubDeliveryRepository.finish(deliveryId, complete);
    } catch (err) {
      request.log.error({ err, deliveryId }, "[github] could not finish delivery");
      reply.code(503).send({ error: "Webhook storage unavailable" });
      return;
    }

    if (!complete) {
      reply.code(503).send({ error: "Notification delivery failed" });
      return;
    }

    reply.code(200).send({ ok: true });
  }

  return { handleWebhook };
}
