.. _doc-architecture-database:

Database overview
=================

Dagerbot stores all persistent state in MongoDB through a repository layer. No feature talks to MongoDB directly.

Connection
----------

``src/data/providers/mongo.ts`` reads the first defined variable: ``MONGODB_URI``, ``MONGO_URL``, or ``DATABASE_URL``. If none is set, startup throws ``MONGODB_URI is required.``.

.. code-block:: text

   MONGODB_URI=mongodb://localhost:27017/dagerbot

- The provider uses ``mongoose.createConnection()`` instead of the global singleton, so repositories receive the connection explicitly.
- Connection pool size is capped at 10 sockets to stay small when deployments overlap during a restart.
- ``initialize()`` waits for the connection handshake before any repository is created.
- ``createDataLayer()`` creates the provider and returns all repositories; the rest of the app never names MongoDB directly.

Collections
-----------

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
------------------------------

Every repository creates its collection and indexes through ``createStructureGuard()`` in ``src/data/mongoStructure.ts``. On first use it:

1. Creates the collection with a strict ``$jsonSchema`` validator and ``validationAction: "error"``.
2. If the collection exists, tries ``collMod`` to attach or update the validator. Without ``dbAdmin`` permission it logs a warning and continues because indexes still protect integrity.
3. Runs and awaits ``model.syncIndexes()``, so unique indexes are active before the first write and stale indexes are removed.

The guard caches the in-flight promise; a failed setup clears the cache so the next operation retries. Validators require the key fields listed above; counts are non-negative and timestamps are numbers. ``chats`` requires each history item to have string ``role`` and ``content``. Keep Mongoose schemas and explicit validators in sync.

Repositories and atomic updates
-------------------------------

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

See :doc:`/guides/settings`, :doc:`/architecture/extension`, and :doc:`/guides/migrations`.
