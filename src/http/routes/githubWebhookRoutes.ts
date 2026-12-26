import type { FastifyInstance, RouteHandlerMethod } from "fastify";

export function registerGithubWebhookRoutes(params: {
  app: FastifyInstance;
  controller: { handleWebhook: RouteHandlerMethod };
}) {
  const { app, controller } = params;

  // The raw body is needed to verify GitHub's HMAC signature.
  app.register(async (scope) => {
    scope.addContentTypeParser(
      "application/json",
      { parseAs: "string" },
      (_request, body, done) => {
        done(null, body);
      }
    );
    scope.post("/webhooks/github", controller.handleWebhook);
  });
}
