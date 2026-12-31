// Note: self-check for the channel-guard rules; runs via `pnpm test`.

import assert from "node:assert/strict";
import type { Guild, GuildTextBasedChannel } from "discord.js";
import { purgeStaleMessages } from "../bot/scheduled/channelGuardCleanup.js";
import { retireCucumberPanel } from "../bot/views/channelGuardPanel.js";
import type { ChannelGuardRepository } from "../data/types.js";
import {
  BULK_DELETE_MAX_AGE_MS,
  bulkDeleteTargets,
  channelGuardBanReason,
  formatChannelGuardBanLog,
  formatLastChannelClear,
  parseUserId,
} from "../features/channelGuard.js";
import type { ChannelGuardBanRecord } from "../data/types.js";

const NOW = Date.UTC(2026, 10, 17);
const DAY = 24 * 60 * 60 * 1000;

function message(
  id: string,
  ageDays: number,
  flags: { pinned?: boolean; bot?: boolean } = {}
) {
  return {
    id,
    createdTimestamp: NOW - ageDays * DAY,
    pinned: flags.pinned ?? false,
    author: { bot: flags.bot ?? false },
  };
}

const page = [
  message("panel", 30),
  message("pinned", 30, { pinned: true }),
  message("bot", 30, { bot: true }),
  message("ancient", 20),
  message("recent", 2),
];

const { bulk, single } = bulkDeleteTargets(page, "panel", NOW);

assert.deepEqual(
  bulk.map((m) => m.id),
  ["recent"],
  "messages inside the bulk window go through bulk delete"
);
assert.deepEqual(
  single.map((m) => m.id),
  ["ancient"],
  "messages past the bulk limit are deleted one by one"
);

assert.equal(BULK_DELETE_MAX_AGE_MS, 13 * DAY);

const stamp = `<t:${Math.floor(NOW / 1000)}:R>`;
assert.equal(formatLastChannelClear(0, 0), "Todavía no.");
assert.equal(formatLastChannelClear(undefined, undefined), "Todavía no.");
assert.equal(formatLastChannelClear(NOW, 1), `${stamp} (1 mensaje)`);
assert.equal(formatLastChannelClear(NOW, 7), `${stamp} (7 mensajes)`);

const USER_ID = "123456789012345678";
assert.equal(parseUserId(`<@${USER_ID}>`), USER_ID);
assert.equal(parseUserId(`<@!${USER_ID}>`), USER_ID);
assert.equal(parseUserId(USER_ID), USER_ID);
assert.equal(parseUserId("not-a-user"), null);
assert.equal(channelGuardBanReason("message-1"), "Channel guard: message message-1");

const activeBan: ChannelGuardBanRecord = {
  guildId: "guild-1",
  userId: USER_ID,
  userName: "someone",
  channelId: "channel-1",
  messageId: "message-1",
  messageContent: "hello\nthere",
  messageCreatedAt: NOW,
  attachmentNames: ["image.png"],
  bannedAt: NOW,
  unbannedAt: 0,
  unbannedById: "",
  unbannedByName: "",
  unbanReason: "",
};
const activeLog = formatChannelGuardBanLog(activeBan);
assert.ok(activeLog.includes("> hello\n> there"));
assert.ok(activeLog.includes("Attachments: image.png"));
assert.ok(activeLog.includes("Not revoked."));

const revokedLog = formatChannelGuardBanLog({
  ...activeBan,
  messageContent: "x".repeat(500),
  attachmentNames: Array.from({ length: 10 }, () => "a".repeat(100)),
  unbannedAt: NOW,
  unbannedById: "actor-1",
  unbannedByName: "moderator",
  unbanReason: "r".repeat(300),
});
assert.ok(revokedLog.includes("x".repeat(400) + "…"));
assert.ok(revokedLog.includes("(+7 more)"));
assert.ok(revokedLog.includes("Revoked:"));
assert.ok(revokedLog.length < 2000, "the revoke log fits in one Discord message");

// Note: must walk past exempt messages and stop at the start of the channel.
const BASE_ID = 10_000_000_000_000_000n;

function fakeMessage(index: number, ageDays: number, flags: { pinned?: boolean } = {}) {
  return {
    id: String(BASE_ID + BigInt(index)),
    createdTimestamp: NOW - ageDays * DAY,
    pinned: flags.pinned ?? false,
    author: { bot: false },
    deleted: false,
    async delete() {
      this.deleted = true;
    },
  };
}

async function checkPaging(): Promise<void> {
  const panel = fakeMessage(0, 30);
  const all = [
    panel,
    fakeMessage(1, 30, { pinned: true }),
    ...Array.from({ length: 250 }, (_, i) => fakeMessage(i + 2, 2)),
  ];

  const fakeChannel = {
    messages: {
      fetch: async ({ before, limit }: { before: string; limit: number }) => {
        const page = all
          .filter((m) => !m.deleted && BigInt(m.id) < BigInt(before))
          .sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1))
          .slice(0, limit);
        return {
          size: page.length,
          values: () => page.values(),
          last: () => page[page.length - 1],
        };
      },
    },
    bulkDelete: async (batch: typeof all) => {
      for (const message of batch) message.deleted = true;
      return { size: batch.length };
    },
  } as unknown as GuildTextBasedChannel;

  const removed = await purgeStaleMessages(fakeChannel, panel.id, NOW);

  assert.equal(removed, 250, "every stale chat message is deleted exactly once");
  assert.equal(panel.deleted, false, "the panel survives");
  assert.equal(all[1].deleted, false, "pinned messages survive");
}

async function checkRetirePanel(): Promise<void> {
  let savedPanelId: string | null = null;
  let deleted = false;

  const repository = {
    get: async () => ({ panelMessageId: "panel-1" }),
    savePanelMessageId: async (_guildId: string, messageId: string) => {
      savedPanelId = messageId;
    },
  } as unknown as ChannelGuardRepository;

  // Note: a read-only channel is not sendable, but Manage Messages is enough to delete.
  const staleChannel = {
    isTextBased: () => true,
    isSendable: () => false,
    messages: {
      fetch: async () => ({
        delete: async () => {
          deleted = true;
        },
      }),
    },
  };
  const guild = {
    id: "guild-1",
    channels: { fetch: async () => staleChannel },
  } as unknown as Guild;

  await retireCucumberPanel(guild, "old-channel", repository);

  assert.equal(deleted, true, "the old panel is deleted even in a read-only channel");
  assert.equal(savedPanelId, "", "the stored panel id is cleared");
}

async function checkRetireMissingChannel(): Promise<void> {
  let savedPanelId: string | null = null;

  const repository = {
    get: async () => ({ panelMessageId: "panel-1" }),
    savePanelMessageId: async (_guildId: string, messageId: string) => {
      savedPanelId = messageId;
    },
  } as unknown as ChannelGuardRepository;

  const guild = {
    id: "guild-1",
    channels: { fetch: async () => null },
  } as unknown as Guild;

  await retireCucumberPanel(guild, "old-channel", repository);

  assert.equal(savedPanelId, "", "the stored panel id is cleared even when the channel is gone");
}

async function main(): Promise<void> {
  await checkPaging();
  await checkRetirePanel();
  await checkRetireMissingChannel();
  console.log("channel-guard checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
