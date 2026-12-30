Dagerbot documentation
======================

Entry point for all Dagerbot documentation. Each area keeps only its essential pages.
This page is the single index for the documentation set.

.. toctree::
   :caption: Guides
   :maxdepth: 1

   guides/setup
   guides/deployment
   guides/settings
   guides/migrations
   guides/legal-guide

.. toctree::
   :caption: Features
   :maxdepth: 1

   features/chat-ai
   features/meme
   features/channel-guard
   features/github

.. toctree::
   :caption: Architecture
   :maxdepth: 1

   architecture/overview
   architecture/database
   architecture/extension

.. toctree::
   :caption: Development tools
   :maxdepth: 1

   dev-tools/checks

.. toctree::
   :caption: Project
   :maxdepth: 1

   project/contributing
   project/licensing
   project/ai-policy

Task index
----------

.. list-table::
   :header-rows: 1

   * - I want to...
     - Read
   * - Run the bot locally
     - :doc:`/guides/setup`
   * - Invite the bot to a server
     - :ref:`sec-discord-application`
   * - Configure a feature
     - :doc:`/features/chat-ai`
   * - Set up the GitHub webhook
     - :ref:`sec-github-webhook-setup`
   * - Understand the data model
     - :doc:`/architecture/database`
   * - Add a new feature
     - :doc:`/architecture/extension`
   * - Run checks
     - :doc:`/dev-tools/checks`
   * - Deploy to production
     - :doc:`/guides/deployment`
   * - Edit the legal texts
     - :doc:`/guides/legal-guide`
   * - Use an AI coding tool
     - :doc:`/project/ai-policy`
