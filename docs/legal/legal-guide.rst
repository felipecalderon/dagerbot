.. _doc-guides-legal-guide:

Legal guide
===========

Dagerbot serves privacy and terms pages from plain text files kept in ``docs/legal/``.

Source files
------------

- ``docs/legal/privacy.txt`` — privacy policy
- ``docs/legal/terms.txt`` — terms of service

These files are read on every request by ``src/http/views/legalPages.ts`` from ``docs/legal/`` relative to the process working directory. Do not move them without updating the code.

HTTP routes
-----------

.. list-table::
   :header-rows: 1

   * - Path
     - Rendered page
   * - ``/privacy`` and ``/privacy-policy``
     - Privacy policy
   * - ``/terms`` and ``/terms-of-service``
     - Terms of service

Responses are HTML by default. JSON is returned when the query string contains ``format=json``, or when the ``Accept`` header includes ``application/json`` and not ``text/html``. JSON shape: ``{ title, lastUpdated, summary, sections: [{ title, paragraphs }] }``.

Text format
-----------

Each file must follow this structure:

.. code-block:: text

   title: Page title
   updated: YYYY-MM-DD
   summary: Short summary shown at the top.

   ## Section title
   A paragraph line.
   Another line of the same paragraph.

   Another paragraph after a blank line.

Rules enforced by ``parseLegalDocument()``:

- Before the first ``##`` section, lines must be ``title:``, ``updated:``, or ``summary:`` (case-insensitive keys, non-empty values).
- At least one ``##`` section is required.
- Lines inside a section belong to one paragraph until a blank line.
- Other metadata lines before the first section throw ``Invalid legal document line``.
- CRLF and LF line endings both work.

Updating the texts
------------------

1. Edit ``docs/legal/privacy.txt`` or ``docs/legal/terms.txt``.
2. Update the ``updated:`` date.
3. Keep the section headings stable; self-checks assert specific titles and section counts.
4. Run ``pnpm tsx src/scripts/checkLegalPages.ts``.

The legal texts are Spanish originals. See :ref:`sec-discord-application` for permissions and :doc:`/index` for documentation navigation.
