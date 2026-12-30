.. _doc-features-chat-ai:

Chat AI
=======

The bot replies to Discord messages using OpenAI. This feature has no ``/config`` subcommand; it is controlled by environment variables. Full env reference: :doc:`../guides/setup`.

When it replies
---------------

In direct messages, every non-empty message from a human triggers a reply.

In a guild, a message triggers a reply when it:

- mentions the bot (``<@id>`` or ``<@!id>``),
- starts with ``DISCORD_PREFIX`` (default ``!``),
- replies to a message sent by the bot.

Bot accounts are ignored. The sender name uses nickname, global name, or username where available. If the message replies to another message, the replied author and text are included in the prompt. Session ID format is ``<guildId or dm>:<channelId>:<authorId>``; the limiter key is ``discord:<authorId>``. The bot shows a typing indicator when possible and replies to the triggering message.

Chat service steps
------------------

``createChatService()`` in ``src/features/chat.ts`` runs:

1. Reject input longer than ``MAX_INPUT_CHARS``.
2. Check the per-user fixed-window limit (``RATE_LIMIT_IP_PER_MIN``).
3. Check the per-session fixed-window limit (``RATE_LIMIT_SESSION_PER_MIN``).
4. Load history using ``HISTORY_LIMIT`` and ``SESSION_TTL_SECONDS``.
5. Send system prompt, history, and the new user message to OpenAI with ``OPENAI_MODEL``.
6. Reject an empty response.
7. Append user message and assistant reply to history.

``OPENAI_SYSTEM_PROMPT`` overrides the default prompt in ``src/config/systemPrompt.ts``.

Environment variables
---------------------

.. list-table::
   :header-rows: 1

   * - Variable
     - Default
     - Purpose
   * - ``OPENAI_API_KEY``
     - required
     - OpenAI key; startup fails without it
   * - ``OPENAI_MODEL``
     - ``gpt-4.1-mini``
     - Model used for replies
   * - ``OPENAI_SYSTEM_PROMPT``
     - ``src/config/systemPrompt.ts``
     - Persona and reply rules
   * - ``DISCORD_AI_CHAT_ENABLED``
     - enabled
     - Set to ``false`` to disable chat replies
   * - ``MAX_INPUT_CHARS``
     - ``4096``
     - Maximum prompt text length
   * - ``HISTORY_LIMIT``
     - ``10``
     - Messages kept per session; ``0`` disables history
   * - ``SESSION_TTL_SECONDS``
     - ``3600``
     - Inactivity lifetime for a session
   * - ``RATE_LIMIT_IP_PER_MIN``
     - ``60``
     - Per-Discord-user request limit per minute
   * - ``RATE_LIMIT_SESSION_PER_MIN``
     - ``100``
     - Per-session request limit per minute

``DISCORD_MESSAGE_CONTENT=false`` or ``DISCORD_DISABLE_MESSAGE_CONTENT=true`` removes the privileged Message Content intent. Without it, the bot cannot read normal message text.

Errors, safety, and storage
---------------------------

``ChatError`` marks errors meant for users: too much text, rate limit, or empty model reply. The listener shows those messages. Other errors, such as OpenAI SDK failures, are logged and replaced with a generic message so billing or endpoint details do not leak into chat. Replies disable all mention parsing with ``allowedMentions: { parse: [], repliedUser: true }``.

``src/core/rateLimit.ts`` provides ``createFixedWindowLimiter()`` for per-minute limits and ``createCooldown()`` for one-off cooldowns; expired buckets are swept every minute. Sessions live in the MongoDB ``chats`` collection with a TTL index on ``expiresAt``; when ``HISTORY_LIMIT`` is ``0``, history reads and writes are skipped. A memory implementation also exists in ``src/data/repositories/memorySessionRepository.ts``. See :doc:`../architecture/database`.
