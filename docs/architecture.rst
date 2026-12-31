.. _doc-architecture-overview:

Architecture
============

Dagerbot runs one Node.js process with two entry surfaces: a Discord client and a Fastify HTTP server. Both share the same settings manager, data layer, and chat service.

Boot flow
---------

1. ``src/main.ts`` checks ``OPENAI_API_KEY``, loads config from ``src/config/env.ts``, and creates the OpenAI client.
2. ``createDataLayer()`` connects MongoDB and creates every repository. See :ref:`doc-architecture-database`.
3. ``createSettingsManager()`` repairs stored guild settings before serving traffic. See :doc:`/settings`.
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

- **Commands:** ``src/bot/commands/commandManager.ts`` builds ``/config`` and ``/rank``, registers them on ``ClientReady`` (guild if ``DISCORD_GUILD_ID`` is set, otherwise global), and routes interactions. Handler errors are logged and answered with a fixed ephemeral message. See :ref:`doc-architecture-extension`.
- **Events:** ``src/bot/events/eventDispatcher.ts`` registers ``MessageCreate`` and ``ClientReady``. Guild settings load once; channel guard runs first, then meme, meme reward, and AI chat if ``DISCORD_AI_CHAT_ENABLED`` is not ``false``. Each feature has its own error catch. On first ready, channel-guard panels resync and cleanup starts.
- **Chat:** Replies trigger on DMs, mentions, prefix, or replies to the bot. Details are in :doc:`/features/chat-ai`.
- **HTTP:** ``GET /health`` returns ``{ "ok": true }``; legal routes serve HTML or JSON (see :doc:`/legal/legal-guide`); ``POST /webhooks/github`` keeps the raw body for signature verification (see :doc:`/features/github`).
- **Startup behavior:** Discord is disabled when ``DISCORD_BOT_ENABLED=false`` or ``DISCORD_TOKEN`` is missing. Slash commands register only when ``DISCORD_CLIENT_ID`` is present. Without ``GITHUB_WEBHOOK_SECRET``, the webhook returns ``503``.

.. _doc-architecture-database:

Database
--------

Dagerbot stores all persistent state in MongoDB through a repository layer. No feature talks to MongoDB directly.

Connection
~~~~~~~~~~

``src/data/providers/mongo.ts`` reads the first defined variable: ``MONGODB_URI``, ``MONGO_URL``, or ``DATABASE_URL``. If none is set, startup throws ``MONGODB_URI is required.``.

.. code-block:: text

   MONGODB_URI=mongodb://localhost:27017/dagerbot

- The provider uses ``mongoose.createConnection()`` instead of the global singleton, so repositories receive the connection explicitly.
- Connection pool size is capped at 10 sockets to stay small when deployments overlap during a restart.
- ``initialize()`` waits for the connection handshake before any repository is created.
- ``createDataLayer()`` creates the provider and returns all repositories; the rest of the app never names MongoDB directly.

Collections
~~~~~~~~~~~

Five collections are created on first use.

.. list-table::
   :header-rows: 1

   * - Collection
     - Repository
     - Retention
   * - ``guild_settings``
     - ``mongoSettingsRepository``
     - One row per guild
   * - ``meme_counts``
     - ``mongoMemeRepository``
     - One row per guild and user
   * - ``chats``
     - ``mongoSessionRepository``
     - Expires after ``SESSION_TTL_SECONDS`` of inactivity by TTL index
   * - ``channel_guard_stats``
     - ``mongoChannelGuardRepository``
     - One row per guild
   * - ``github_deliveries``
     - ``mongoGithubDeliveryRepository``
     - TTL index removes rows after 7 days

Fields and indexes:

- ``guild_settings``: ``guildId`` (unique string), ``settings`` (JSON string with ``{ version, data }``), ``updatedAt`` (epoch ms number).
- ``meme_counts``: ``guildId``, ``userId``, ``count``, ``startedAt``, ``updatedAt``; unique ``(guildId, userId)`` and leaderboard index ``(guildId, count: -1, userId: 1)``.
- ``chats``: ``sessionId`` (unique), ``history`` (``[{ role, content }]``), ``expiresAt`` (date, TTL ``expireAfterSeconds: 0``). History trims to ``HISTORY_LIMIT``; ``0`` skips history without creating the collection.
- ``channel_guard_stats``: ``guildId`` (unique), ``panelMessageId``, ``lastCucumberEaterName``, ``lastCucumberEaterAt``, ``banCount``, ``lastChannelClearedAt``, ``lastChannelClearedCount``. The last two are optional in the validator for old rows and read as ``0``.
- ``github_deliveries``: ``deliveryId`` (unique), ``createdAt`` (date, TTL 7 days), ``status`` (``processing``, ``done``, or ``failed``), ``deliveredGuildIds`` (guilds already notified). Failed rows stay so a manual redelivery can retry only the missing guilds.

Structure guard and validation
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Every repository creates its collection and indexes through ``createStructureGuard()`` in ``src/data/mongoStructure.ts``. On first use it:

1. Creates the collection with a strict ``$jsonSchema`` validator and ``validationAction: "error"``.
2. If the collection exists, tries ``collMod`` to attach or update the validator. Without ``dbAdmin`` permission it logs a warning and continues because indexes still protect integrity.
3. Runs and awaits ``model.syncIndexes()``, so unique indexes are active before the first write and stale indexes are removed.

The guard caches the in-flight promise; a failed setup clears the cache so the next operation retries. Validators require the key fields listed above; counts are non-negative and timestamps are numbers. ``chats`` requires each history item to have string ``role`` and ``content``. Keep Mongoose schemas and explicit validators in sync.

Repositories and atomic updates
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Contracts live in ``src/data/types.ts``; implementations live in ``src/data/repositories/``. ``src/data/index.ts`` wires the active provider and exposes ``DataLayer``.

.. list-table::
   :header-rows: 1

   * - Contract
     - Used by
   * - ``SettingsRepository`` (``findById``, ``save``, ``repairAll``)
     - Settings manager
   * - ``MemeRepository`` (``increment``, ``getCount``, ``getTopCounts``, ``getTotalUsers``)
     - Meme listener, ``/rank meme``
   * - ``SessionRepository`` (``getHistory``, ``append``)
     - Chat service
   * - ``ChannelGuardRepository`` (``get``, ``recordCatch``, ``savePanelMessageId``, ``markChannelCleared``)
     - Channel guard
   * - ``GithubDeliveryRepository`` (``claim``, ``release``)
     - GitHub webhook controller

Updates avoid read-modify-write where possible: meme counts use ``$inc`` upsert with one retry on a duplicate-key race; chat history uses ``$push`` with ``$slice`` and refreshes ``expiresAt``; panel IDs and counters use atomic operators; GitHub delivery claims rely on the unique index (insert fails as duplicate for repeats).

``src/data/repositories/memorySessionRepository.ts`` implements ``SessionRepository`` in memory with a 60-second cleanup timer. The default data layer does not use it; it can serve a provider without persistent sessions and loses sessions on restart.

See :doc:`/settings`, :ref:`doc-architecture-extension`, and :doc:`/migrations`.

.. _doc-architecture-extension:

Adding a feature
----------------

This guide covers the modules that make the bot extensible: settings manager, command manager, event dispatcher, and data layer. It is for contributors adding a new feature.

Core modules
~~~~~~~~~~~~

.. code-block:: text

   New feature
     ├── reads config    -> Settings Manager   (src/config/settingsManager.ts)
     ├── adds a command  -> Command Manager    (src/bot/commands/commandManager.ts)
     ├── handles events  -> Event Dispatcher   (src/bot/events/eventDispatcher.ts)
     └── persists data   -> Data Layer         (src/data/)

The four core modules are never modified to add a feature. They are only extended by adding an entry.

1. Settings
~~~~~~~~~~~

Each guild configuration is one versioned JSON row in MongoDB, indexed by ``guildId``. See :doc:`/settings` for the stored shape and merge rules.

To add a feature's settings:

1. Add its types to ``src/core/types.ts`` and include the block in ``AppSettings``.
2. Add defaults to ``defaultSettings()`` in ``src/config/settingsManager.ts``. Example:

.. code-block:: typescript

   export type WelcomeSettings = {
     enabled: boolean;
     channelId: string;
     message: string;
   };

   // inside defaultSettings():
   welcome: {
     enabled: false,
     channelId: "",
     message: "Welcome {user}!",
   },

3. Read settings through ``settingsManager.getSettings(guildId)`` and clone before editing:

.. code-block:: typescript

   const current = await settingsManager.getSettings(guildId);
   const updated: AppSettings = JSON.parse(JSON.stringify(current));
   updated.welcome.enabled = true;
   await settingsManager.saveSettings(guildId, updated);

4. Put display formatting helpers in ``src/features/<feature>.ts`` so ``/config show`` and the feature command share one output. Auto-merge fills missing fields for existing guilds on the next startup; no manual migration is needed for new fields.

2. Commands
~~~~~~~~~~~

``src/bot/commands/commandManager.ts`` is the central registry. It handles Discord registration and interaction routing. A ``BotCommand`` has ``name``, a ``SlashCommandBuilder``, and ``handle(interaction)``.

New top-level command
^^^^^^^^^^^^^^^^^^^^^

1. Create ``src/bot/commands/poll/index.ts`` exporting ``createPollCommand()``.
2. Add the import and catalog entry in ``commandManager.ts``:

.. code-block:: typescript

   import { createPollCommand } from "./poll/index.js";

   [
     createConfigCommand({
       settingsManager: deps.settingsManager,
       channelGuardRepository: deps.dataLayer.channelGuardRepository,
     }),
     createRankCommand({ memeRepository: deps.dataLayer.memeRepository }),
     createPollCommand(deps.settingsManager),
   ].forEach((cmd) => commands.set(cmd.name, cmd));

``discordBot.ts`` is never changed when adding a command. Registration sends every builder to Discord on ``ClientReady`` (guild if ``DISCORD_GUILD_ID`` is set, otherwise global). Unknown command names are ignored; handler errors are logged and answered with a fixed ephemeral message.

New ``/config`` subcommand
^^^^^^^^^^^^^^^^^^^^^^^^^^

The ``config`` command is in ``src/bot/commands/config/index.ts`` and uses ``CONFIG_PERMISSION`` (default ``Administrator``) as its default member permission. Each file under ``subcommands/`` exports a function taking ``(builder, handlers)``:

.. code-block:: typescript

   // src/bot/commands/config/subcommands/yourFeature.ts
   export function yourFeatureSubcommand(
     builder: SlashCommandBuilder,
     handlers: SubcommandMap
   ): void {
     builder.addSubcommand(/* options */);
     handlers.set("your-feature", handleYourFeature);
   }

Add one call in ``src/bot/commands/config/index.ts``:

.. code-block:: typescript

   yourFeatureSubcommand(builder, subcommands);

Use ``deferReply({ flags: MessageFlags.Ephemeral })`` for handlers that may do database, permission, or panel work and exceed Discord's three-second interaction window. Button interactions from ``awaitMessageComponent()`` (channel guard confirmation, 60 seconds) and ``createMessageComponentCollector()`` (``/rank meme``, 5 minutes) stay with the command that created them and do not go through command routing.

3. Events
~~~~~~~~~

Two places handle events with business logic:

- ``src/bot/events/eventDispatcher.ts`` registers all ``client.on()`` calls with business logic and delegates to listeners.
- ``src/bot/events/listeners/`` has one file per feature and event.

Infrastructure events (``ClientReady``, ``Error``, ``InteractionCreate``) stay in ``discordBot.ts``.

Rule: never register a new ``client.on()`` with business logic outside ``eventDispatcher.ts``. That file is the index of active listeners.

To add to an existing event, create ``src/bot/events/listeners/yourFeatureListener.ts`` exporting ``handleYourFeature()``, then import and call it in ``eventDispatcher.ts`` with a ``.catch()`` that logs errors. The dispatcher loads guild settings once, calls feature handlers in a fixed order, and catches each separately. A handler may return a boolean to tell a later step whether to run; for example, the meme handler returns ``false`` only when the cooldown deleted the meme so the reward is not counted. For a new event, add a new ``client.on()`` block in ``eventDispatcher.ts`` and create the matching listener file.

Where code goes
^^^^^^^^^^^^^^^

- ``src/features/`` holds logic that does not depend on Discord: deciding what to delete, building ranking text, formatting panel lines. Nothing there imports ``discord.js``, so it can be tested without a connected bot.
- Whatever talks to Discord—embeds, buttons, Components V2 payloads, sending or editing messages—lives in ``src/bot/``. If one command or listener uses it, keep it next to that file; if several use it, move it to ``src/bot/views/``, as the channel guard panel does.
- Periodic work lives in ``src/bot/scheduled/``, such as the channel guard cleanup. Start it from the ``ClientReady`` block, use ``.unref()`` on timers, and guard against overlapping runs.

4. Data layer
~~~~~~~~~~~~~

Any feature that stores data goes through ``src/data/``, never MongoDB directly.

1. Add the repository contract to ``src/data/types.ts``:

.. code-block:: typescript

   export type WelcomeRepository = {
     findByGuild: (guildId: string) => Promise<WelcomeRecord | null>;
     save: (guildId: string, data: WelcomeRecord) => Promise<void>;
   };

2. Implement it in ``src/data/repositories/mongoYourFeatureRepository.ts`` using ``createStructureGuard()``, following ``mongoSettingsRepository.ts``. Use atomic operators for counters and appends, put unique constraints in indexes, handle duplicate-key races, use TTL indexes for fixed lifetimes, and default missing optional fields on read for old rows.
3. Add it to ``DataLayer`` and ``createDataLayer()`` in ``src/data/index.ts``:

.. code-block:: typescript

   export type DataLayer = {
     settingsRepository: SettingsRepository;
     welcomeRepository: WelcomeRepository;
   };

   export async function createDataLayer(): Promise<DataLayer> {
     const provider = createMongoProvider();
     await provider.initialize();
     return {
       settingsRepository: createSettingsRepository(provider),
       welcomeRepository: createWelcomeRepository(provider),
     };
   }

4. Document the collection and contract in :ref:`doc-architecture-database`.

Provider strategy
~~~~~~~~~~~~~~~~~

Each database provider has its own branch. Development branches hold files for every provider, but only the active provider is compiled and installed. Branches differ in four files: ``src/data/index.ts``, ``tsconfig.json`` (``exclude`` for inactive files), ``package.json`` (driver), and ``pnpm-lock.yaml``.

Inactive provider files are excluded from the build, so their driver is not needed in production. For editor support, install the driver as a ``devDependency``, removed in production (``pnpm prune --prod``). A driver requiring a native build is omitted entirely on branches that do not use it. The maintainer decides the default provider in ``main``.

To add a provider, create the provider file and repositories, optionally implement ``SessionRepository`` (any provider can use ``memorySessionRepository.ts``; persistent sessions are needed only to survive restarts), adjust the four files above, and enable ``git config rerere.enabled true`` before the first maintenance merge to reuse repeated conflict resolutions.

Every storage decision—data and chat—is made in ``src/data/index.ts``; the entry point never names a concrete implementation.

Permissions
~~~~~~~~~~~

Required Discord scopes and bot permissions are listed in :ref:`sec-discord-application`. If a new feature needs more permissions, update the bot role manually; new scopes require re-inviting the bot with an updated OAuth2 URL.

Related
~~~~~~~

- Settings lifecycle: :doc:`/settings`
- Data model: :ref:`doc-architecture-database`
