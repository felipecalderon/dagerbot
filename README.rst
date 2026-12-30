Dagerbot
========

A Discord bot written in TypeScript for the antro, personalized chatbot with
OpenAI, fun, and moderation tools.

Quick Start
-----------

* Report a bug: https://github.com/felipecalderon/dagerbot/issues/new?template=bug_report.yml
* Suggest a feature: https://github.com/felipecalderon/dagerbot/issues/new?template=feature_request.yaml
* Documentation: ``docs/index.rst`` (reStructuredText sources, built to HTML with ``pnpm docs:build``)
* Code of conduct: ``code_of_conduct.rst``
* Join the Discord community: https://discord.gg/PzZyyVf22r
* System requirements: Node.js 22.13 or newer and pnpm 11.

.. code-block:: bash

   pnpm install
   cp .env.example .env
   # Fill in the values in .env
   pnpm dev

The bot needs ``OPENAI_API_KEY``, ``MONGODB_URI``, and ``DISCORD_TOKEN`` to start
its main features. The full setup checklist, Discord permissions, and deployment
notes live in ``docs/guides/setup.rst``.

AI Coding Assistant
-------------------

CRITICAL: We do not endorse the blind use of AI, though we encourage it as a
supportive tool. AI usage is permitted under specific circumstances, provided
you are familiar with the docs:

* Read ``docs/project/ai-policy.rst`` before using an AI tool on this repository.

This documentation contains essential requirements about licensing, attribution,
and the Developer Certificate of Origin that all AI tools must comply with.

Communication, Support, and Awareness
-------------------------------------

* Discord community: https://discord.gg/PzZyyVf22r
* Development discussion: the "Dagerbot desarrollo petero" (from general) thread
  in the community server.
* This project is licensed under the `MIT License <https://github.com/felipecalderon/dagerbot/blob/main/LICENSE>`_.
* Legal and privacy pages are under ``docs/legal/``; code of conduct: ``code_of_conduct.rst``.
