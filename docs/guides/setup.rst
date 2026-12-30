.. _doc-guides-setup:

Setup
=====

Complete checklist to run Dagerbot locally or prepare a new server.

1. Requirements
---------------

- Node.js ``>=22.13``
- pnpm ``11.6.0`` (declared in ``packageManager``)
- A MongoDB database
- An OpenAI API key
- A Discord application and bot token

2. Install and configure
------------------------

.. code-block:: bash

   pnpm install
   cp .env.example .env

Fill ``.env``. Required variables:

.. list-table::
   :header-rows: 1

   * - Variable
     - Required
     - Purpose
   * - ``OPENAI_API_KEY``
     - yes
     - Startup fails without it
   * - ``MONGODB_URI``
     - yes
     - MongoDB connection; ``MONGO_URL`` and ``DATABASE_URL`` are also read as fallbacks
   * - ``DISCORD_TOKEN``
     - for bot
     - Bot token; without it Discord is disabled and only HTTP runs
   * - ``DISCORD_CLIENT_ID``
     - for slash commands
     - Application ID used for command registration
   * - ``GITHUB_WEBHOOK_SECRET``
     - for GitHub feature
     - Shared secret for webhook signature verification

Optional variables:

.. list-table::
   :header-rows: 1

   * - Variable
     - Default
     - Purpose
   * - ``OPENAI_MODEL``
     - ``gpt-4.1-mini``
     - OpenAI model
   * - ``OPENAI_SYSTEM_PROMPT``
     - ``src/config/systemPrompt.ts``
     - Persona prompt override
   * - ``PORT``
     - ``3000``
     - HTTP port
   * - ``MAX_INPUT_CHARS``
     - ``4096``
     - Chat input limit
   * - ``HISTORY_LIMIT``
     - ``10``
     - Chat history messages per session
   * - ``SESSION_TTL_SECONDS``
     - ``3600``
     - Chat session inactivity timeout
   * - ``RATE_LIMIT_IP_PER_MIN``
     - ``60``
     - Per-Discord-user chat requests per minute
   * - ``RATE_LIMIT_SESSION_PER_MIN``
     - ``100``
     - Per-session chat requests per minute
   * - ``CONFIG_PERMISSION``
     - ``Administrator``
     - Permission for ``/config``: ``Administrator``, ``ManageGuild``, ``BanMembers``, ``KickMembers``, ``ModerateMembers``, ``ManageChannels``
   * - ``DISCORD_PREFIX``
     - ``!``
     - Text prefix for guild chat
   * - ``DISCORD_GUILD_ID``
     - unset
     - Register slash commands to one guild for development; unset in production for global registration
   * - ``DISCORD_BOT_ENABLED``
     - enabled
     - Set ``false`` to skip the Discord connection
   * - ``DISCORD_AI_CHAT_ENABLED``
     - enabled
     - Set ``false`` to disable AI replies
   * - ``DISCORD_MESSAGE_CONTENT``
     - enabled
     - Set ``false`` to omit Message Content intent
   * - ``DISCORD_DISABLE_MESSAGE_CONTENT``
     - unset
     - Set ``true`` for the same effect

.. _sec-discord-application:

3. Discord application
----------------------

1. Create an application in the Discord Developer Portal and add a bot.
2. Copy the bot token to ``DISCORD_TOKEN`` and the application ID to ``DISCORD_CLIENT_ID``.
3. In the Bot settings, enable the **Message Content** privileged intent unless you set ``DISCORD_MESSAGE_CONTENT=false``. Chat, meme, and channel guard need message text.
4. Invite the bot with scopes ``bot`` and ``applications.commands``.

Required bot permissions:

.. list-table::
   :header-rows: 1

   * - Permission
     - Used by
   * - ``Send Messages``
     - Chat replies, rewards, GitHub notifications, panel
   * - ``Send Messages in Threads``
     - GitHub notifications sent to threads
   * - ``Add Reactions``
     - Meme auto-react
   * - ``Manage Messages``
     - Meme media-only/cooldown; channel guard deletes
   * - ``Manage Roles``
     - Meme reward role assignment
   * - ``Ban Members``
     - Channel guard
   * - ``Embed Links``
     - Channel guard panel
   * - ``Read Message History``
     - Channel guard panel lookup and cleanup
   * - ``View Channel``
     - Reading and posting in configured channels

The bot's role must be higher than any role it assigns or bans.

4. MongoDB
----------

Set ``MONGODB_URI``, for example ``mongodb://localhost:27017/dagerbot``. Collections and indexes are created automatically on first use. If the database user cannot run ``collMod`` (no ``dbAdmin`` permission), the bot logs a warning and continues without server-side validators. See :doc:`/architecture/database`.

5. Build and run
----------------

.. list-table::
   :header-rows: 1

   * - Script
     - Command
     - Notes
   * - ``pnpm dev``
     - ``tsx watch src/main.ts``
     - Development run with reload
   * - ``pnpm build``
     - ``tsc``
     - Compiles ``src/`` to ``dist/``
   * - ``pnpm build:watch``
     - ``tsc -w``
     - Continuous compile
   * - ``pnpm start``
     - ``node dist/main.js``
     - Production start after build
   * - ``pnpm commands:clear``
     - ``tsx src/scripts/clearCommands.ts``
     - Clear Discord command registrations
   * - ``pnpm migrate:chats``
     - ``tsx src/scripts/migrateChatsToMongo.ts``
     - Target file is missing in this repo; see :doc:`/guides/migrations`
   * - ``pnpm test``
     - placeholder
     - Exits with an error; use the self-checks in :doc:`/dev-tools/checks`
   * - ``pnpm docs:check``
     - ``tsx src/scripts/checkDocs.ts``
     - Check documentation structure, links, and required files
   * - ``pnpm docs:build``
     - ``tsx src/scripts/buildDocs.ts``
     - Build HTML documentation with Sphinx

.. code-block:: bash

   pnpm dev      # tsx watch src/main.ts
   # or
   pnpm build
   pnpm start    # node dist/main.js

Start from the repository root: legal texts are loaded from ``docs/legal/`` relative to the working directory. ``tsconfig.json`` targets ``ES2020``, uses ``nodenext`` modules, outputs to ``dist/``, and enables strict mode. Imports in TypeScript use ``.js`` extensions. ``package.json`` sets ``"type": "commonjs"`` and ``"main": "dist/main.js"``.

``src/main.ts`` starts HTTP first, then tries to connect Discord. If Discord startup throws, the error is logged and HTTP keeps running. OpenAI key and MongoDB connection are required before either starts.

On startup, check logs for ``[mongo] Connected.``, ``HTTP listening on port ...``, ``Discord bot logged in as ...``, and command registration. Verify legal pages at ``http://localhost:3000/privacy`` and ``/terms``; see :doc:`/guides/legal-guide`.

6. Configure features in Discord
--------------------------------

Use ``/config show`` in a server to see settings, then:

- ``/config meme`` —see :doc:`/features/meme`
- ``/config meme-reward`` —meme role reward
- ``/config channel-guard`` —see :doc:`/features/channel-guard`
- ``/config github`` —see :doc:`/features/github`

For GitHub notifications, also set up the repository webhook described in :ref:`sec-github-webhook-setup`.

7. Verify and troubleshoot
--------------------------

Run the self-checks in :doc:`/dev-tools/checks`, including ``pnpm docs:check``.

.. list-table::
   :header-rows: 1

   * - Symptom
     - Cause / fix
   * - ``OPENAI_API_KEY is required.``
     - Set ``OPENAI_API_KEY`` in ``.env``
   * - ``MONGODB_URI is required.``
     - Set ``MONGODB_URI`` (or ``MONGO_URL``/``DATABASE_URL``)
   * - ``Failed to start Discord bot`` logged, HTTP still up
     - Check ``DISCORD_TOKEN``, intents, and network; fix and restart
   * - Discord bot disabled warning
     - ``DISCORD_TOKEN`` empty or ``DISCORD_BOT_ENABLED=false``
   * - Slash commands missing or old commands remain
     - Check ``DISCORD_CLIENT_ID`` and login logs; refresh Discord; remove stale scopes with ``pnpm commands:clear`` (:doc:`/dev-tools/checks`)
   * - Bot ignores normal guild messages
     - Enable Message Content intent and remove ``DISCORD_MESSAGE_CONTENT=false``
   * - ``/config`` denied
     - Your role lacks the permission set by ``CONFIG_PERMISSION``
   * - Bot cannot react/delete/assign/ban
     - Grant channel permissions; move the bot role above target roles
   * - Channel guard does nothing
     - Needs ``enabled``, a channel, ``Ban Members``, channel permissions; check logs for ``[channelGuard]``; uncached roles or unbannable targets are skipped
   * - GitHub webhook returns ``503``
     - Missing ``GITHUB_WEBHOOK_SECRET``, Discord client not ready yet, or notification send failed; resend from Recent Deliveries
   * - GitHub webhook returns ``401``/``400``
     - Secret mismatch or wrong content type / invalid payload / missing delivery ID; check ``Recent Deliveries``
   * - GitHub webhook ``200`` but no post
     - Duplicate delivery, repo/event disabled, or no matching guild; check logs
   * - ``pnpm migrate:chats`` fails
     - Script file is missing; see :doc:`/guides/migrations`
   * - ``Invalid legal document line``
     - Fix text format per :doc:`/guides/legal-guide`
