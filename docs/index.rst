Dagerbot documentation
======================

Entry point for all Dagerbot documentation. Each area keeps only its essential pages.
This page is the single index for the documentation set.

.. toctree::
   :caption: Guides
   :maxdepth: 1

   setup
   deployment
   settings
   migrations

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

   architecture

.. toctree::
   :caption: Legal
   :maxdepth: 1

   legal/legal-guide

.. toctree::
   :caption: Development tools
   :maxdepth: 1

   checks

.. toctree::
   :caption: Project
   :maxdepth: 1

   contributing
   licensing
   ai-policy

Task index
----------

.. list-table::
   :header-rows: 1

   * - I want to...
     - Read
   * - Run the bot locally
     - :doc:`/setup`
   * - Invite the bot to a server
     - :ref:`sec-discord-application`
   * - Configure a feature
     - :doc:`/features/chat-ai`
   * - Set up the GitHub webhook
     - :ref:`sec-github-webhook-setup`
   * - Understand the data model
     - :ref:`doc-architecture-database`
   * - Add a new feature
     - :ref:`doc-architecture-extension`
   * - Run checks
     - :doc:`/checks`
   * - Deploy to production
     - :doc:`/deployment`
   * - Edit the legal texts
     - :doc:`/legal/legal-guide`
   * - Use an AI coding tool
     - :doc:`/ai-policy`
