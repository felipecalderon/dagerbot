.. _doc-features-github:

GitHub notifications
====================

Each Discord server can watch one GitHub repository and post selected events to one channel or thread. Events arrive by webhook at ``POST /webhooks/github``.

Discord setup: ``/config github``
---------------------------------

.. list-table::
   :header-rows: 1

   * - Option
     - Meaning
   * - ``channel``
     - Text, announcement, or thread channel for notifications
   * - ``repo``
     - Repository as ``owner/name``; stored lowercase
   * - ``status``
     - ``on``/``off``
   * - ``events``
     - Space or comma separated event names: ``push``, ``pull_request``, ``issues``, ``issue_comment``

Enable requires a repo, a channel, and ``GITHUB_WEBHOOK_SECRET`` in the environment. The command checks the bot can view and send messages in the channel, using thread permissions for threads. Enable also validates the target channel; missing permission or missing secret rejects the change.

.. _sec-github-webhook-setup:

Webhook setup on GitHub
-----------------------

1. Set ``GITHUB_WEBHOOK_SECRET`` to a shared secret and restart the bot.
2. In the repository: Settings → Webhooks → Add webhook.
3. Payload URL: ``https://<your-domain>/webhooks/github``.
4. Content type: ``application/json``.
5. Secret: the same value as ``GITHUB_WEBHOOK_SECRET``.
6. Events: at least Push, Pull requests, Issues, and Issue comments.

If ``GITHUB_WEBHOOK_SECRET`` is missing, the endpoint returns ``503`` and the bot logs a warning on startup. If the bot is down, GitHub marks the delivery failed and Recent Deliveries can resend it.

Event mapping
-------------

.. list-table::
   :header-rows: 1

   * - GitHub event
     - Discord notification
   * - ``push``
     - New push, branch/tag created, or branch/tag deleted; lists up to 5 commits
   * - ``pull_request``
     - Opened, reopened, ready for review, merged, or closed
   * - ``issues``
     - Opened, closed, or reopened
   * - ``issue_comment``
     - New comment on an issue, with a 160-character excerpt

Other actions and event types are ignored. Issue and comment text is escaped and truncated before display.

Delivery safety and HTTP behavior
---------------------------------

``src/http/routes/githubWebhookRoutes.ts`` keeps the raw request body as a string because the HMAC signature needs the exact bytes GitHub signed.

The controller checks, in order:

1. Secret configured, else ``503`` (``GitHub webhook disabled``).
2. Discord client ready, else ``503`` (``Discord bot not ready``). HTTP starts before Discord login finishes, so retry shortly after boot.
3. Raw body is a string and signature matches ``X-Hub-Signature-256`` using HMAC SHA-256, else ``401``.
4. Body is a valid JSON object, else ``400``.
5. ``X-GitHub-Event: ping`` returns ``200`` without notifying.
6. ``X-GitHub-Delivery`` exists, else ``400``.
7. Delivery ID is claimed in the ``github_deliveries`` collection, else ``503`` on storage errors. Duplicate deliveries return ``200`` without sending again; a previously failed delivery can be claimed again.

After a valid new delivery, the route sends notifications to every matching guild before replying. Progress is saved per guild. If any send fails or its channel is unavailable, the route returns ``503`` and marks the delivery failed, so a manual redelivery from Recent Deliveries retries only guilds that have not received it yet. GitHub does not retry failed deliveries automatically. Claim records expire after 7 days. Mentions are disabled, and each message uses a link button to open GitHub.

See :doc:`../architecture/database` and :doc:`../architecture/overview`.
