import type { ChannelGuardSettings } from "../core/types.js";
import type { ChannelGuardBanRecord } from "../data/types.js";

// Discord's own cap for deleteMessageSeconds on a ban.
export const MAX_PURGE_SECONDS = 604800;

export const DEFAULT_PURGE_SECONDS = 3600;

export const CHANNEL_GUARD_RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Resolves how much of the banned user's recent history to purge, in seconds.
 * Receives the raw stored value so this function stays pure and testable.
 */
export function resolvePurgeSeconds(configured: unknown): number {
  if (typeof configured !== "number" || !Number.isFinite(configured)) {
    return DEFAULT_PURGE_SECONDS;
  }
  return Math.min(Math.max(Math.trunc(configured), 0), MAX_PURGE_SECONDS);
}

const ROLE_TOKEN = /^(?:<@&(\d+)>|(\d+))$/;

/**
 * Splits a free-text list of role mentions or IDs. Anything that is neither comes
 * back untouched, so the caller can name it and refuse the whole input: a whitelist
 * that is applied halfway leaves people unprotected without saying so.
 */
export function parseRoleTokens(raw: string): { ids: string[]; invalid: string[] } {
  const ids: string[] = [];
  const invalid: string[] = [];

  for (const token of raw.split(/[\s,]+/).filter(Boolean)) {
    const match = ROLE_TOKEN.exec(token);
    if (match) ids.push(match[1] ?? match[2]);
    else invalid.push(token);
  }

  return { ids, invalid };
}

/**
 * Renders the guard's state, shared by `/config show` and `/config channel-guard`
 * so the two screens cannot drift apart. Callers supply their own heading.
 */
export function formatChannelGuardSettings(settings: ChannelGuardSettings): string[] {
  const purge = resolvePurgeSeconds(settings.deleteMessageSeconds);

  return [
    `  • status: ${settings.enabled ? "✅ on" : "❌ off"}`,
    `  • channel: ${settings.channelId ? `<#${settings.channelId}>` : "not set"}`,
    `  • purge: ${purge === 0 ? "nothing" : `${purge}s of the banned user's messages, server-wide`}`,
    `  • ignored-roles: ${
      settings.ignoredRoleIds.length > 0
        ? settings.ignoredRoleIds.map((id) => `<@&${id}>`).join(", ")
        : "none configured"
    }`,
    `  • always exempt: staff (admin · manage-server · ban · kick · timeout)`,
  ];
}

export type ArmingChange = "turn-on" | "move";

// Only arming puts a channel at risk: the guard turning on, or moving while on.
// Exempt roles and the purge window change nothing about which channel bans.
export function armingChange(
  previous: ChannelGuardSettings,
  next: ChannelGuardSettings
): ArmingChange | null {
  if (!next.enabled || !next.channelId) return null;
  if (previous.enabled && previous.channelId) {
    return previous.channelId === next.channelId ? null : "move";
  }
  return "turn-on";
}

const DURATION_UNITS = [
  ["day", 24 * 60 * 60],
  ["hour", 60 * 60],
  ["minute", 60],
  ["second", 1],
] as const;

const countOf = (count: number, unit: string) => (count === 1 ? unit : `${count} ${unit}s`);

// "hour", "58 minutes and 20 seconds", "7 days": a count of seconds reads like a
// count of messages next to "their messages". Two units at most, the second
// rounded, which is as precise as anyone reads a purge window.
export function describeDuration(seconds: number): string {
  const index = DURATION_UNITS.findIndex(([, size]) => seconds >= size);
  if (index === -1) return "0 seconds";
  const [major, majorSize] = DURATION_UNITS[index];
  if (index === DURATION_UNITS.length - 1) return countOf(seconds, major);

  const [minor, minorSize] = DURATION_UNITS[index + 1];
  const minorTotal = Math.round(seconds / minorSize);
  const perMajor = majorSize / minorSize;
  const majorCount = Math.floor(minorTotal / perMajor);
  const minorCount = minorTotal % perMajor;
  const head = countOf(majorCount, major);
  const tail = `${minorCount} ${minorCount === 1 ? minor : `${minor}s`}`;
  return minorCount === 0 ? head : `${head} and ${tail}`;
}

// A wrong pick in /config would ban the most active members and wipe the
// channel's history, so the prompt states both before anything is saved. The
// last message says more about an active channel than any warning.
export function formatArmingConfirmation(
  settings: ChannelGuardSettings,
  change: ArmingChange,
  lastMessageAt: number | null
): string {
  const channel = `<#${settings.channelId}>`;
  const purge = resolvePurgeSeconds(settings.deleteMessageSeconds);
  const mentions = settings.ignoredRoleIds.map((id) => `<@&${id}>`);
  const roles =
    mentions.length > 1
      ? `${mentions.slice(0, -1).join(", ")} or ${mentions[mentions.length - 1]}`
      : (mentions[0] ?? "");
  const retentionHours = CHANNEL_GUARD_RETENTION_MS / (60 * 60 * 1000);

  return [
    change === "move"
      ? `⚠️ **Move channel-guard to ${channel}?**`
      : `⚠️ **Turn on channel-guard in ${channel}?**`,
    `• Anyone who posts there will be **banned**${
      purge > 0 ? `, and their messages from the **last ${describeDuration(purge)}** will be deleted across the server` : ""
    }.${roles ? ` Members with ${roles} can still post there.` : ""}`,
    `• Everything posted there more than **${retentionHours} hours** ago will be deleted, including what's already there. Pinned messages are kept. **This can't be undone.**`,
    lastMessageAt === null
      ? "• Nothing has been posted there yet."
      : `• Last message there: <t:${Math.floor(lastMessageAt / 1000)}:R>.`,
  ].join("\n");
}

export function formatArmingButtonLabel(change: ArmingChange, channelName: string): string {
  const label = change === "move" ? `Move to #${channelName}` : `Turn on in #${channelName}`;
  // Discord rejects button labels over 80 characters.
  return label.slice(0, 80);
}

export type CucumberEater = {
  name: string;
  caughtAt: number;
};

// Backticks would close the inline-code span in the panel.
export function sanitizeCucumberEaterName(name: string): string {
  return name.replace(/`/g, "'").trim() || "unknown";
}

export function formatMostRecentCucumberEater(eater: CucumberEater | null): string {
  if (!eater) return "Nadie recibio hasta ahora.";
  const seconds = Math.floor(eater.caughtAt / 1000);
  return `\`${sanitizeCucumberEaterName(eater.name)}\` <t:${seconds}:R>`;
}

export function formatLastChannelClear(
  at: number | undefined,
  count: number | undefined
): string {
  if (!at) return "Todavía no.";
  const messages = count === 1 ? "1 mensaje" : `${count ?? 0} mensajes`;
  return `<t:${Math.floor(at / 1000)}:R> (${messages})`;
}

// The message id ties the Discord ban to one stored case, so /revoke never
// removes a later manual ban that happens to target the same user.
export function channelGuardBanReason(messageId: string): string {
  return `Channel guard: message ${messageId}`;
}

const USER_TOKEN = /^(?:<@!?(\d{17,20})>|(\d{17,20}))$/;

export function parseUserId(raw: string): string | null {
  const match = USER_TOKEN.exec(raw.trim());
  return match ? (match[1] ?? match[2] ?? null) : null;
}

const MAX_LOGGED_CONTENT_CHARS = 400;
const MAX_LOGGED_ATTACHMENT_NAMES = 3;

// Keeps the log inside Discord's 2000-character message limit even when the
// banned message used its full length or carried many attachments.
export function formatChannelGuardBanLog(ban: ChannelGuardBanRecord): string {
  const seconds = (at: number) => Math.floor(at / 1000);
  const content = ban.messageContent.trim();
  const clipped =
    content.length > MAX_LOGGED_CONTENT_CHARS
      ? `${content.slice(0, MAX_LOGGED_CONTENT_CHARS)}…`
      : content;
  const contentLines =
    clipped.length > 0
      ? clipped.split(/\r?\n/).map((line) => `> ${line}`)
      : ["> _(no text)_"];

  const attachmentNames = ban.attachmentNames
    .slice(0, MAX_LOGGED_ATTACHMENT_NAMES)
    .map((name) => (name.length > 60 ? `${name.slice(0, 57)}...` : name));
  const extraAttachments = ban.attachmentNames.length - attachmentNames.length;

  const lines = [
    `• User: ${ban.userName} (<@${ban.userId}> / ${ban.userId})`,
    `• Banned by channel guard: <t:${seconds(ban.bannedAt)}:F> (<t:${seconds(ban.bannedAt)}:R>)`,
    `• Channel: <#${ban.channelId}>`,
    `• Last message sent: <t:${seconds(ban.messageCreatedAt)}:F>`,
    ...contentLines,
  ];

  if (attachmentNames.length > 0) {
    lines.push(
      `• Attachments: ${attachmentNames.join(", ")}${
        extraAttachments > 0 ? ` (+${extraAttachments} more)` : ""
      }`
    );
  }

  if (ban.unbannedAt === 0) {
    lines.push("", "**Unban**", "• Not revoked.");
  } else {
    lines.push(
      "",
      "**Unban**",
      `• Revoked: <t:${seconds(ban.unbannedAt)}:F> (<t:${seconds(ban.unbannedAt)}:R>)`,
      `• By: <@${ban.unbannedById}> (${ban.unbannedByName})`,
      `• Reason: ${ban.unbanReason || "No reason given."}`
    );
  }

  return lines.join("\n");
}

// Note: Discord bulk-deletes only messages under 14 days old.
// shortcut: older messages go one by one, revisit if the bot stays offline for weeks.
export const BULK_DELETE_MAX_AGE_MS = 13 * 24 * 60 * 60 * 1000;

type ClearableMessage = {
  id: string;
  createdTimestamp: number;
  pinned: boolean;
  author: { bot: boolean };
};

// Note: skips the panel, pinned messages and bot posts; splits the rest by the
// 14-day bulk-delete limit.
export function bulkDeleteTargets<T extends ClearableMessage>(
  messages: Iterable<T>,
  panelMessageId: string,
  now: number
): { bulk: T[]; single: T[] } {
  const bulk: T[] = [];
  const single: T[] = [];

  for (const message of messages) {
    if (message.id === panelMessageId || message.pinned || message.author.bot) continue;
    if (now - message.createdTimestamp < BULK_DELETE_MAX_AGE_MS) bulk.push(message);
    else single.push(message);
  }

  return { bulk, single };
}
