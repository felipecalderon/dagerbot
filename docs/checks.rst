.. _doc-dev-tools-checks:

Checks
======

The repository uses small ``node:assert`` self-check scripts instead of a test runner. Run them with ``tsx``.

Self-checks
-----------

.. list-table::
   :header-rows: 1

   * - Script
     - Covers
   * - ``pnpm tsx src/scripts/checkLegalPages.ts``
     - Legal text parsing and HTML rendering with the real ``docs/legal/*.txt`` files
   * - ``pnpm tsx src/scripts/checkRankPanel.ts``
     - ``/rank meme`` Components V2 payload and buttons
   * - ``pnpm tsx src/scripts/checkChannelGuardCleanup.ts``
     - Channel guard bulk/single delete split, paging, panel retirement
   * - ``pnpm tsx src/scripts/checkGithub.ts``
     - GitHub signature check, repo/event parsing, notification text and payload, raw body route
   * - ``pnpm tsx src/scripts/checkGithubWebhook.ts``
     - GitHub webhook idempotency, failure release, and status codes
   * - ``pnpm tsx src/scripts/checkDocs.ts`` or ``pnpm docs:check``
     - Documentation structure, references, and required docs and legal files
   * - ``pnpm docs:build``
     - HTML documentation build with Sphinx

Run any changed self-check directly, or all of them in a shell. ``pnpm test`` is currently a placeholder that exits with an error.

.. _sec-clear-slash-commands:

Clear slash commands
--------------------

Global and guild command sets are separate in Discord and are not deduplicated by name. ``pnpm commands:clear`` removes leftovers without touching startup registration.

.. code-block:: bash

   pnpm commands:clear -- --global
   pnpm commands:clear -- --guild 123 456
   pnpm commands:clear -- --guild 123,456
   pnpm commands:clear -- --global --guild 123

Requires ``DISCORD_TOKEN`` and ``DISCORD_CLIENT_ID``. With no arguments it prints help and exits. Client-side cache may still show old commands until Discord refreshes; guild commands update immediately, global commands can take time.

Before opening a change
-----------------------

1. ``pnpm build``
2. Relevant ``check*.ts`` scripts
3. ``pnpm docs:check`` if links or docs changed
4. Update the matching documentation page
