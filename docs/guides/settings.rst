.. _doc-guides-settings:

Settings
========

``src/config/settingsManager.ts`` owns per-guild configuration. Each guild has one JSON document in the ``guild_settings`` collection, keyed by ``guildId``.

Stored format
-------------

The ``settings`` field in MongoDB is a string containing:

.. code-block:: json

   {
     "version": 1,
     "data": {
       "meme": { "...": "..." },
       "memeReward": { "...": "..." },
       "channelGuard": { "...": "..." },
       "github": { "...": "..." }
     }
   }

``CURRENT_SETTINGS_VERSION`` is currently ``1``.

Defaults
--------

``defaultSettings()`` is the source of truth for new fields:

- ``meme``: empty channel; auto-react off, random off, emojis ``["🔥", "😂", "👍"]``; media-only off; cooldown ``0``.
- ``memeReward``: off; empty role; goal ``50``; default reward message.
- ``channelGuard``: off; empty channel; empty ignored roles; purge ``3600`` seconds.
- ``github``: off; empty channel and repo; all four events enabled.

Merge and repair rules
----------------------

``mergeDefaults()`` fills missing fields from defaults without overwriting existing values.

- Arrays are treated as complete preferences. A non-empty stored array is kept as is. An empty or non-array value falls back to the default array.
- Objects merge recursively by key.
- Missing or ``null`` scalar values fall back to defaults.

On startup, ``createSettingsManager()`` calls ``repairAll()``. It accepts both legacy rows that stored ``AppSettings`` directly and the versioned ``{ version, data }`` shape, then rewrites every row in the versioned shape. A row that cannot be parsed is logged and skipped; startup continues.

Reads and writes
----------------

- ``getSettings(guildId)`` returns a merged ``Readonly<AppSettings>``. If no row exists, it saves defaults immediately and returns them (lazy initialization).
- ``saveSettings(guildId, updated)`` writes the whole ``AppSettings`` object back as the versioned format.
- Saves replace the full guild object. Commands re-read current settings and copy them before editing, but two concurrent admins can still overwrite each other's unrelated fields; channel guard handles this with a re-read and comparison around its confirmation prompt.

Failure behavior
----------------

If loading guild settings fails in the message listener, the error is logged and guild features are skipped for that message. AI chat can still run in DMs and guilds. See :doc:`/architecture/overview`.

To add a new settings block, follow :doc:`/architecture/extension`.
