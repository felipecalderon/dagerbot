.. _doc-architecture-extension:

Adding a feature
================

This guide covers the modules that make the bot extensible: settings manager, command manager, event dispatcher, and data layer. It is for contributors adding a new feature.

Core modules
------------

.. code-block:: text

   New feature
     ├── reads config    -> Settings Manager   (src/config/settingsManager.ts)
     ├── adds a command  -> Command Manager    (src/bot/commands/commandManager.ts)
     ├── handles events  -> Event Dispatcher   (src/bot/events/eventDispatcher.ts)
     └── persists data   -> Data Layer         (src/data/)

The four core modules are never modified to add a feature. They are only extended by adding an entry.

1. Settings
-----------

Each guild configuration is one versioned JSON row in MongoDB, indexed by ``guildId``. See :doc:`/guides/settings` for the stored shape and merge rules.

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
-----------

``src/bot/commands/commandManager.ts`` is the central registry. It handles Discord registration and interaction routing. A ``BotCommand`` has ``name``, a ``SlashCommandBuilder``, and ``handle(interaction)``.

New top-level command
~~~~~~~~~~~~~~~~~~~~~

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
~~~~~~~~~~~~~~~~~~~~~~~~~~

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
---------

Two places handle events with business logic:

- ``src/bot/events/eventDispatcher.ts`` registers all ``client.on()`` calls with business logic and delegates to listeners.
- ``src/bot/events/listeners/`` has one file per feature and event.

Infrastructure events (``ClientReady``, ``Error``, ``InteractionCreate``) stay in ``discordBot.ts``.

Rule: never register a new ``client.on()`` with business logic outside ``eventDispatcher.ts``. That file is the index of active listeners.

To add to an existing event, create ``src/bot/events/listeners/yourFeatureListener.ts`` exporting ``handleYourFeature()``, then import and call it in ``eventDispatcher.ts`` with a ``.catch()`` that logs errors. The dispatcher loads guild settings once, calls feature handlers in a fixed order, and catches each separately. A handler may return a boolean to tell a later step whether to run; for example, the meme handler returns ``false`` only when the cooldown deleted the meme so the reward is not counted. For a new event, add a new ``client.on()`` block in ``eventDispatcher.ts`` and create the matching listener file.

Where code goes
~~~~~~~~~~~~~~~

- ``src/features/`` holds logic that does not depend on Discord: deciding what to delete, building ranking text, formatting panel lines. Nothing there imports ``discord.js``, so it can be tested without a connected bot.
- Whatever talks to Discord—embeds, buttons, Components V2 payloads, sending or editing messages—lives in ``src/bot/``. If one command or listener uses it, keep it next to that file; if several use it, move it to ``src/bot/views/``, as the channel guard panel does.
- Periodic work lives in ``src/bot/scheduled/``, such as the channel guard cleanup. Start it from the ``ClientReady`` block, use ``.unref()`` on timers, and guard against overlapping runs.

4. Data layer
-------------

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

4. Document the collection and contract in :doc:`/architecture/database`.

Provider strategy
-----------------

Each database provider has its own branch. Development branches hold files for every provider, but only the active provider is compiled and installed. Branches differ in four files: ``src/data/index.ts``, ``tsconfig.json`` (``exclude`` for inactive files), ``package.json`` (driver), and ``pnpm-lock.yaml``.

Inactive provider files are excluded from the build, so their driver is not needed in production. For editor support, install the driver as a ``devDependency``, removed in production (``pnpm prune --prod``). A driver requiring a native build is omitted entirely on branches that do not use it. The maintainer decides the default provider in ``main``.

To add a provider, create the provider file and repositories, optionally implement ``SessionRepository`` (any provider can use ``memorySessionRepository.ts``; persistent sessions are needed only to survive restarts), adjust the four files above, and enable ``git config rerere.enabled true`` before the first maintenance merge to reuse repeated conflict resolutions.

Every storage decision—data and chat—is made in ``src/data/index.ts``; the entry point never names a concrete implementation.

Permissions
-----------

Required Discord scopes and bot permissions are listed in :ref:`sec-discord-application`. If a new feature needs more permissions, update the bot role manually; new scopes require re-inviting the bot with an updated OAuth2 URL.

Related
-------

- Settings lifecycle: :doc:`/guides/settings`
- Data model: :doc:`/architecture/database`
