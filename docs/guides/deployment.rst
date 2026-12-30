.. _doc-guides-deployment:

Deployment
==========

Dagerbot runs as one long-lived Node process that serves HTTP and maintains a Discord gateway connection.

Build and start in production
-----------------------------

.. code-block:: bash

   pnpm install --frozen-lockfile
   pnpm build
   pnpm start

- Start from the repository root so ``docs/legal/`` resolves correctly.
- Node.js must be ``>=22.13``.
- The process must stay running; there is no separate worker or scheduler.

``nixpacks.toml`` installs build tools (``python3``, ``gcc``, ``gnumake``) and runs ``pnpm install --frozen-lockfile``. Configure the hosting platform to run ``pnpm build`` before start, or use the start command above, depending on the platform.

Environment
-----------

Set at least:

- ``OPENAI_API_KEY``
- ``MONGODB_URI``
- ``DISCORD_TOKEN``
- ``DISCORD_CLIENT_ID``
- ``GITHUB_WEBHOOK_SECRET`` if GitHub notifications are used
- ``PORT`` if the platform assigns a port; the server listens on ``0.0.0.0``

Do not set ``DISCORD_GUILD_ID`` in production unless you intentionally want guild-only slash commands. Without it, commands register globally. Leave ``DISCORD_MESSAGE_CONTENT`` enabled for full features; see :doc:`/guides/setup`.

MongoDB
-------

Use a persistent MongoDB instance reachable from the host. The connection pool is capped at 10 sockets per process. Grant read/write access, and ``dbAdmin`` if you want existing collections to receive validator updates through ``collMod``. See :doc:`/architecture/database`.

HTTP endpoints
--------------

Expose the HTTP port for:

- ``GET /health`` —platform health checks
- ``GET /privacy``, ``GET /terms`` —legal pages (:doc:`/guides/legal-guide`)
- ``POST /webhooks/github`` —GitHub webhook URL ``https://<your-domain>/webhooks/github`` (:doc:`/features/github`)

The HTTP server starts before the Discord client finishes login. Right after boot, webhook requests can return ``503`` with ``Discord bot not ready``; GitHub does not retry automatically, so resend the delivery from Recent Deliveries. See :doc:`/architecture/overview`.

Discord permissions
-------------------

Invite the bot with ``bot`` and ``applications.commands`` scopes and the permissions in :ref:`sec-discord-application`. If new scopes are added later, re-invite the bot with an updated OAuth2 URL.

Operational notes
-----------------

- In-memory state resets on restart: chat rate limits, meme cooldowns, meme notice tracking, rank cooldowns, and pending panel syncs.
- Chat history, settings, meme counts, guard stats, and GitHub delivery claims persist in MongoDB.
- ``channel_guard_stats`` panel references are restored on ``ClientReady``.
- Old panel messages and stale guarded-channel messages are cleaned by the hourly job.
- No secrets belong in the repository; keep ``.env`` out of commits.
