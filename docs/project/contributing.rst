.. _doc-project-contributing:

Contributing to Dagerbot
========================

Thank you for your interest in contributing to Dagerbot.

Before you start
----------------

Read the relevant documentation:

- :doc:`../index`
- :doc:`../guides/setup`
- :doc:`../architecture/overview`
- :doc:`../architecture/extension`
- :doc:`../dev-tools/checks`
- ``code_of_conduct`` at the repository root

AI coding assistants
--------------------

We do not endorse blind use of AI, though we encourage it as a supportive tool. AI usage is permitted under specific circumstances, provided you are familiar with the docs:

- :doc:`ai-policy`

This documentation contains essential requirements about licensing, attribution, and the Developer Certificate of Origin that all AI tools must comply with.

Getting started
---------------

1. Install Node.js 22.13 or newer and pnpm 11.
2. ``pnpm install``
3. Copy ``.env.example`` to ``.env`` and set the required values. See :doc:`../guides/setup`.
4. Run ``pnpm dev`` or build with ``pnpm build``.
5. Configure MongoDB. Collections and indexes are created on first use. See :doc:`../architecture/database`.

Where things go
---------------

- Feature logic without Discord imports goes in ``src/features/``.
- Discord-facing code goes in ``src/bot/``, with shared UI payloads in ``src/bot/views/`` and periodic work in ``src/bot/scheduled/``.
- Data contracts and implementations go in ``src/data/``.
- HTTP routes and controllers go in ``src/http/``.
- Command-line helpers and self-checks go in ``src/scripts/``.
- Documentation goes under ``docs/``; update the matching page with your code change.

See :doc:`../architecture/extension`.

Database and commands
---------------------

- Settings auto-merge on startup; see :doc:`../guides/settings`.
- Chat migration notes are in :doc:`../guides/migrations`.
- To refresh slash commands, restart the bot (registration runs on ``ClientReady``). To remove stale global or guild commands, use ``pnpm commands:clear``; see :ref:`sec-clear-slash-commands`.

Make a change
-------------

1. Keep each change focused.
2. Update code, tests/self-checks, and docs together.
3. Run ``pnpm build`` and the relevant ``src/scripts/check*.ts`` scripts.
4. Run ``pnpm docs:check`` if you touched documentation files.
5. Follow :ref:`sec-changes` for commit and pull request style.

There is no full test runner yet; ``pnpm test`` is a placeholder. Do not rely on it. Run the self-checks directly as shown in :doc:`../dev-tools/checks`.

.. _sec-changes:

Changes
-------

Conventions for commits and pull requests:

- Use a short type prefix and an imperative description:

.. code-block:: text

   <type>[optional scope]: <Description>

   - <what changed>
   - <what changed>

Common types: ``feat``, ``fix``, ``refactor``, ``perf``, ``docs``, ``style``, ``test``, ``build``, ``ci``, ``ops``, ``chore``, ``revert``.

- Capitalize the description after the colon. No period at the end.
- Keep the title short; put details in short bullets. Explain why when it is not obvious.
- One topic per commit. Split unrelated changes.
- Do not add tool signatures or generated co-author lines.
- In pull requests, describe what changed and why, list checks run, call out env/permission/index/destructive changes, and update matching docs.
- For docs changes, keep one canonical source per topic, link instead of copying, update links, and run ``pnpm docs:check``.

Language and conduct
--------------------

Use either English or Spanish consistently in commits, pull requests, issues, and other project communications. Do not mix both languages in the same contribution.

Community expectations, unacceptable behavior, enforcement guidelines, and scope are in ``code_of_conduct`` at the repository root. Reports can be sent through the `Discord community <https://discord.gg/PzZyyVf22r>`_.
