.. _doc-architecture-overview:

Architecture overview
=====================

Dagerbot runs one Node.js process with two entry surfaces: a Discord client and a Fastify HTTP server. Both share the same settings manager, data layer, and chat service.

Boot flow
---------

1. ``src/main.ts`` checks ``OPENAI_API_KEY``, loads config from ``src/config/env.ts``, and creates the OpenAI client.
2. ``createDataLayer()`` connects MongoDB and creates every repository. See :doc:`/architecture/database`.
3. ``createSettingsManager()`` repairs stored guild settings before serving traffic. See :doc:`/guides/settings`.
4. Fixed-window rate limiters and the chat service are created.
5. ``buildApp()`` registers ``/health``, legal pages, and the GitHub webhook. ``app.listen()`` starts HTTP first.
6. ``startDiscordBot()`` connects to Discord when enabled. If Discord setup fails, the HTTP server keeps running.

Layer map
---------

.. list-table::
   :header-rows: 1

   * - Path
     - Responsibility
   * - ``src/main.ts``, ``src/app.ts``
     - Composition root and Fastify wiring
   * - ``src/config/``
     - Environment values, defaults, and settings manager
   * - ``src/core/``
     - Shared types and rate-limit helpers
   * - ``src/bot/``
     - Discord client, commands, events, views, scheduled jobs
   * - ``src/features/``
     - Feature logic that does not import ``discord.js``
   * - ``src/http/``
     - Routes, controllers, and legal page views
   * - ``src/infra/``
     - External clients such as OpenAI
   * - ``src/data/``
     - Provider, repositories, contracts, and Mongo structure guard
   * - ``src/scripts/``
     - Self-checks, command cleanup, and one-off tools

Dependency direction
--------------------

- ``main.ts`` builds concrete dependencies once and injects them.
- ``src/features/*`` receives plain data and returns plain values. It must not import ``discord.js``.
- ``src/bot/*`` talks to Discord and calls features and repositories.
- ``src/data/index.ts`` is the only place that chooses the storage provider.
- ``src/http/*`` uses Fastify and never connects to MongoDB directly.

Runtime flow
------------

- **Commands:** ``src/bot/commands/commandManager.ts`` builds ``/config`` and ``/rank``, registers them on ``ClientReady`` (guild if ``DISCORD_GUILD_ID`` is set, otherwise global), and routes interactions. Handler errors are logged and answered with a fixed ephemeral message. See :doc:`/architecture/extension`.
- **Events:** ``src/bot/events/eventDispatcher.ts`` registers ``MessageCreate`` and ``ClientReady``. Guild settings load once; channel guard runs first, then meme, meme reward, and AI chat if ``DISCORD_AI_CHAT_ENABLED`` is not ``false``. Each feature has its own error catch. On first ready, channel-guard panels resync and cleanup starts.
- **Chat:** Replies trigger on DMs, mentions, prefix, or replies to the bot. Details are in :doc:`/features/chat-ai`.
- **HTTP:** ``GET /health`` returns ``{ "ok": true }``; legal routes serve HTML or JSON (see :doc:`/guides/legal-guide`); ``POST /webhooks/github`` keeps the raw body for signature verification (see :doc:`/features/github`).
- **Startup behavior:** Discord is disabled when ``DISCORD_BOT_ENABLED=false`` or ``DISCORD_TOKEN`` is missing. Slash commands register only when ``DISCORD_CLIENT_ID`` is present. Without ``GITHUB_WEBHOOK_SECRET``, the webhook returns ``503``.
