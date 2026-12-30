.. _doc-guides-migrations:

Migrations
==========

Dagerbot tries to avoid manual data migrations by repairing and merging settings on startup and creating indexes automatically.

Settings migration
------------------

``createSettingsManager()`` calls ``repository.repairAll()`` before the bot serves requests. It handles:

- legacy rows that stored ``AppSettings`` directly,
- current rows stored as ``{ version: 1, data: AppSettings }``.

Every row is rewritten in the current shape with missing fields filled from ``defaultSettings()``. New feature fields therefore appear for existing guilds on the next restart. See :doc:`/guides/settings`.

If a row fails to parse, it is logged and skipped; the rest of the guilds still load.

Schema and index changes
------------------------

``createStructureGuard()`` runs ``model.syncIndexes()`` on first use. New indexes are built and indexes no longer declared in the schema are dropped. Existing validators are updated through ``collMod`` when permissions allow. See :doc:`/architecture/database`.

Chat migration
--------------

``package.json`` defines ``pnpm migrate:chats`` pointing to ``src/scripts/migrateChatsToMongo.ts``. That file is not present in this repository at the time of writing, so the script currently fails until it is restored. The intended behavior described by the old readme was to copy legacy histories into the MongoDB ``chats`` collection with ``--dry-run`` and optional ``--delete-source`` flags. Do not rely on the command until the script exists.

Current chat history is stored in ``chats`` with a TTL index on ``expiresAt``. See :doc:`/architecture/database`.

Legacy meme hashes
------------------

The removed repost feature stored attachment hashes in the ``meme_hashes`` collection. Current code no longer reads or writes it. After confirming you do not need the old hashes, drop the collection once in MongoDB (for example ``db.meme_hashes.drop()``). Dagerbot does not drop it automatically.

Other data tools
----------------

- ``pnpm commands:clear`` clears old slash command registrations. See :doc:`/dev-tools/checks`.
- The repository has self-check scripts but no general database migration runner.
