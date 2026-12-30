.. _doc-project-ai-policy:

Attention using LLM
===================

Canonical policy and working guide for AI coding assistants and LLM tools on this repository.

Position
--------

We do not endorse blind use of AI, though we encourage it as a supportive tool. AI usage is permitted under specific circumstances, provided you are familiar with the documentation and review what the tool produces. The human contributor remains responsible for every line submitted, including code, docs, comments, commit messages, and configuration.

Requirements
------------

1. **Understand the change.** Read the relevant docs under :doc:`../index` and the code you are changing before editing. Do not submit generated code you cannot explain.
2. **Verify before submitting.** Run ``pnpm build``, the relevant ``src/scripts/check*.ts`` scripts, and ``pnpm docs:check`` when docs change. See :doc:`../dev-tools/checks`.
3. **Follow repository rules.** Respect :doc:`../architecture/extension`, :doc:`../architecture/overview`, and :ref:`sec-changes`. Keep changes small and scoped.
4. **Keep docs true.** Update documentation alongside behavior changes. Do not invent file paths, env vars, or features.
5. **Protect secrets and private data.** Never send ``.env``, tokens, webhook secrets, database URLs, or user message content to an external AI service. Do not commit secrets or echo them in logs.
6. **No hidden tool signatures.** Do not add ``Co-authored-by`` or tool attribution lines to commits or docs unless the contributor explicitly requests it.

Licensing, attribution, and Developer Certificate of Origin
-----------------------------------------------------------

AI tools must comply with :doc:`licensing`:

- Keep the project ``LICENSE`` and copyright notice intact in copies and substantial portions.
- Generated or copied third-party code must have a known source and compatible license; record it in the pull request.
- A contributor submitting AI-assisted work certifies they have the right to submit it under the project license (Developer Certificate of Origin). Do not forge sign-off lines or claim authorship the contributor cannot certify.
- AI output is not a license grant. If output resembles an existing licensed work, verify before committing.

Repository map
--------------

.. list-table::
   :header-rows: 1

   * - Change area
     - Look in
     - Docs
   * - Startup and wiring
     - ``src/main.ts``, ``src/app.ts``
     - :doc:`../architecture/overview`
   * - Env parsing and defaults
     - ``src/config/env.ts``, ``.env.example``
     - :doc:`../guides/setup`
   * - Guild settings
     - ``src/core/types.ts``, ``src/config/settingsManager.ts``
     - :doc:`../guides/settings`
   * - Commands and ``/config``
     - ``src/bot/commands/``
     - :doc:`../architecture/extension`
   * - Events
     - ``src/bot/events/eventDispatcher.ts``, ``listeners/``
     - :doc:`../architecture/overview`
   * - Chat, meme, channel guard, GitHub
     - ``src/features/``, ``src/bot/``, ``src/http/``
     - :doc:`../index`
   * - MongoDB and repositories
     - ``src/data/``
     - :doc:`../architecture/database`
   * - Legal text format and routes
     - ``src/http/views/legalPages.ts``, ``docs/legal/*.txt``
     - :doc:`../guides/legal-guide`
   * - Self-checks and command cleanup
     - ``src/scripts/``
     - :doc:`../dev-tools/checks`

Workflow
--------

- Read the docs for the area and check ``git status`` before changing files. Preserve unrelated local edits.
- Build and check with ``pnpm build``, the matching ``check*.ts`` scripts, and ``pnpm docs:check``. ``pnpm test`` is a placeholder and fails; ``pnpm migrate:chats`` points to a missing script. See :doc:`../dev-tools/checks` and :doc:`../guides/migrations`.
- Require confirmation before running ``pnpm commands:clear`` (global or guild), MongoDB cleanup/index edits against a real database, live Discord/webhook tests, or force pushing/rewriting shared history.
- For docs, link new pages from ``docs/index.rst``, use reST document references, and run ``pnpm docs:check``.

Guardrails
----------

- Never print or commit ``.env`` values, tokens, secrets, or credentials.
- Webhook signatures use ``timingSafeEqual`` on the raw string body; do not verify parsed JSON instead.
- Chat replies show ``ChatError`` messages only; never expose OpenAI SDK or dependency errors in Discord. Bot replies disable mention parsing; GitHub notifications are escaped with mentions disabled.
- ``src/data/`` is the only place that touches MongoDB. Keep atomic updates atomic (``$inc``, ``$push``/``$slice``, unique-index claims), keep TTL indexes, and preserve old-row defaults. Do not run destructive database operations without human approval.
- ``docs/legal/privacy.txt`` and ``docs/legal/terms.txt`` are read from ``docs/legal/`` relative to ``process.cwd()``. Do not move them or change the path without updating code and ``checkLegalPages.ts``. Legal text format is strict; see :doc:`../guides/legal-guide`.
- Channel guard: ignored roles and staff permissions always win; skip when member data is missing, roles are uncached, or target is unbannable; turning on/moving requires confirmation and a settings re-read; panel retirement blocks stale syncs.
- ``src/features/`` must not import ``discord.js``; business ``client.on()`` handlers stay in ``eventDispatcher.ts``; commands are added in ``commandManager.ts``; ``/config`` subcommands in ``config/index.ts``.
- Update docs with behavior changes and run ``pnpm docs:check``.

Known gaps
----------

- ``pnpm test`` is a placeholder.
- ``pnpm migrate:chats`` references a missing file (``src/scripts/migrateChatsToMongo.ts``).
- ``package.json`` declares ``ISC`` while ``LICENSE`` is MIT text; see :doc:`licensing`.
