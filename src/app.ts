import fastify from "fastify";
import type { Client } from "discord.js";
import type { SettingsManager } from "./core/types.js";
import type { GithubDeliveryRepository } from "./data/types.js";
import { createLegalController } from "./http/controllers/legalController.js";
import { registerLegalRoutes } from "./http/routes/legalRoutes.js";
import { createGithubWebhookController } from "./http/controllers/githubWebhookController.js";
import { registerGithubWebhookRoutes } from "./http/routes/githubWebhookRoutes.js";

export function buildApp(options: {
  getClient: () => Client | null;
  settingsManager: SettingsManager;
  githubDeliveryRepository: GithubDeliveryRepository;
}) {
  const app = fastify({ logger: true });

  app.get("/health", async () => ({ ok: true }));

  const legalController = createLegalController();
  registerLegalRoutes({ app, controller: legalController });

  const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) {
    app.log.warn("[github] GITHUB_WEBHOOK_SECRET not set. GitHub webhook disabled.");
  }
  const githubWebhookController = createGithubWebhookController({
    getClient: options.getClient,
    settingsManager: options.settingsManager,
    githubDeliveryRepository: options.githubDeliveryRepository,
    secret,
  });
  registerGithubWebhookRoutes({ app, controller: githubWebhookController });

  return app;
}
