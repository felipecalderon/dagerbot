.. _doc-features-channel-guard:

Channel guard
=============

Channel guard turns one channel into a trap. Exempt roles and staff may talk there. Anyone else who posts is banned and their recent messages can be purged across the server.

Configuration: ``/config channel-guard``
----------------------------------------

.. list-table::
   :header-rows: 1

   * - Option
     - Meaning
   * - ``channel``
     - Text or announcement channel to guard
   * - ``status``
     - ``on``/``off``
   * - ``add-ignored-role``, ``add-ignored-role-2``, ``add-ignored-role-3``
     - Roles exempt from the ban
   * - ``remove-ignored-role``
     - Remove one role from the exempt list
   * - ``ignored-roles``
     - Free-text list of role mentions or IDs, space or comma separated
   * - ``purge-seconds``
     - Seconds of the banned user's message history to delete server-wide, ``0`` to ``604800``; default ``3600``

Run with no options to view current settings. Invalid role tokens reject the whole change. ``@everyone`` cannot be added.

Confirmation
------------

Turning the guard on or moving it to a different channel asks for confirmation with a button. The prompt states the ban rule, purge window, 24-hour cleanup, and last message time. The confirmation expires after 60 seconds. While the prompt waits, settings are re-read before saving; if another admin changed them, nothing is saved.

Who is exempt
-------------

A member is not banned when they:

- have one of the configured ignored roles, or
- have any moderation permission: ``Administrator``, ``ManageGuild``, ``BanMembers``, ``KickMembers``, or ``ModerateMembers``.

For safety, the listener skips the message when member data is missing, when any of the member's roles are not cached (permissions cannot be verified), or when the member or bot cannot be banned. This avoids accidental bans of staff.

Ban flow
--------

For a non-exempt member posting in the guarded channel:

1. Save the triggering message's text, creation time, and attachment names.
2. Delete the triggering message if possible.
3. Ban the member with reason ``Channel guard: message <id>`` and ``deleteMessageSeconds`` set to the purge window.
4. Store the ban in the ``channel_guard_bans`` collection, including the saved message details.
5. Record the catch in the ``channel_guard_stats`` collection by guild.
6. Update the panel message with the latest catch, total bans, and last cleanup stats.

Bursts from one account are collapsed while a ban call is in flight.

Revoking a ban
--------------

``/revoke`` removes a ban that channel guard placed. It requires the ``Ban Members`` permission and takes:

- ``user``: the banned user's ID or mention (the user is no longer in the server, so the picker cannot find them)
- ``reason``: optional reason for revoking, up to 300 characters

The confirmation shows the ban log and the last message the user sent in the guarded channel. After confirmation, the Discord ban is removed and the unban is saved on the same record with the time, staff member, and reason.

The command checks that the current Discord ban still carries the reason tied to the stored message. If the user was unbanned and then banned again by hand, the newer ban is left alone. A user can still be unbanned in Discord directly; the next ``/revoke`` then reports that they are not currently banned and leaves the record alone. Revoking does not restore deleted messages or attachments.

Panel
-----

The guard posts one Components V2 panel in the guarded channel. It is edited in place when possible and recreated if missing. Turning the guard off or moving it deletes the old panel. Panel updates for a guild are queued so a raid causes a few edits instead of one per ban.

24-hour cleanup
---------------

An hourly job deletes messages in the guarded channel older than 24 hours. It skips the panel, pinned messages, and bot messages. Messages under 13 days old use Discord bulk delete; older ones are deleted one by one. Each pass records the time and count on the panel. A guard with missing ``Manage Messages`` or ``Read Message History`` permissions is skipped quietly.

Required bot permissions
------------------------

- ``Ban Members``
- ``View Channel``, ``Manage Messages``, ``Read Message History`` in the guarded channel
- ``Send Messages`` and ``Embed Links`` to post and update the panel
- The bot's role must be above the roles it bans
