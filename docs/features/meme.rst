.. _doc-features-meme:

Meme
====

The meme feature covers channel rules, automatic reactions, per-member cooldown, role rewards, and a server ranking. All parts live in ``src/features/meme.ts``, ``src/bot/events/listeners/memeListener.ts``, the ``/config`` subcommands, and ``src/data/repositories/mongoMemeRepository.ts``.

Channel settings: ``/config meme``
----------------------------------

Run with no options to view current values. Options:

.. list-table::
   :header-rows: 1

   * - Option
     - Meaning
   * - ``channel``
     - Text or announcement channel treated as the meme channel
   * - ``auto-react``
     - ``on``/``off``; react to image and video attachments
   * - ``random-react``
     - ``on``/``off``; react with one random emoji instead of all
   * - ``emojis``
     - Space-separated Unicode or server custom emojis, max 5
   * - ``media-only``
     - ``on``/``off``; delete non-media messages in the meme channel
   * - ``cooldown-minutes``
     - ``0`` to ``60``; wait per member between memes, ``0`` turns it off

Validation before saving:

- Custom emojis must belong to the same server.
- When a channel is involved, the command checks the bot can view it.
- Enabling auto-react checks ``Add Reactions``.
- Enabling media-only or a non-zero cooldown checks ``Manage Messages``.

Defaults: no channel, auto-react off with emojis ``🔥 😂 👍``, media-only off, cooldown ``0``.

Message behavior
----------------

Only messages in the configured meme channel are handled.

Media means an attachment whose content type starts with ``image/`` or ``video/``.

1. When cooldown is above zero, a media message is checked against the member's last accepted meme. The cooldown is kept in process memory, so a restart resets it.
2. During the cooldown, the message is deleted and a 15-second public notice is posted or replaced. The same notice is not repeated while visible.
3. With cooldown enabled, a message with more than one media attachment is rejected and deleted; one meme per message is allowed.
4. Auto-react uses all configured emojis or one random emoji. A failed reaction for one emoji does not stop the others.
5. When media-only is on, a message with no media attachment is deleted.

A failed delete or reaction is logged and does not crash the listener.

Reward: ``/config meme-reward``
-------------------------------

.. list-table::
   :header-rows: 1

   * - Option
     - Meaning
   * - ``enabled``
     - ``on``/``off``
   * - ``role``
     - Role assigned when the goal is reached
   * - ``goal``
     - Number of memes needed, minimum 1, default 50
   * - ``message``
     - Announcement template; ``{user}`` and ``{role}`` are replaced

The reward only counts messages with a media attachment in the meme channel while the reward is enabled and a role is set. Each counted meme increments the member's count in MongoDB. Reaching the goal adds the role once and posts the reward message in the meme channel.

Before saving, the command checks ``Manage Roles``, that the bot's highest role is above the reward role, and ``Send Messages`` in the meme channel. A missing template falls back to the default message.

Ranking: ``/rank meme``
-----------------------

``/rank meme`` shows the top 10 meme counters for the server and supports Prev/Next buttons for multiple pages. Buttons work for five minutes. Each user has a 5-second cooldown between rank commands. Pages show positions, user mentions, and counts.

Counters only grow after ``/config meme-reward`` is enabled, because that is the only path that increments the ``meme_counts`` collection.
