import type { Message } from "discord.js";
import type { MemeSettings, MemeRewardSettings } from "../../../core/types.js";
import type { MemeRepository } from "../../../data/types.js";
import {
  MAX_MEME_COOLDOWN_MINUTES,
  countMediaAttachments,
  formatMemeCooldownNotice,
  formatOneMemePerMessageNotice,
  hasMediaAttachment,
  judgeMemeCooldown,
  memeNoticeAction,
  resolveMemeCooldownMinutes,
  type MemeNoticeReason,
  type ShownMemeNotice,
  selectEmojis,
  hasReachedGoal,
  buildRewardMessage,
} from "../../../features/meme.js";

// Long enough to read it, short enough not to linger in the channel.
const NOTICE_LIFETIME_MS = 15 * 1000;

// Kept in memory: a restart lets every member post one meme at once, which is
// a small price for not touching the database on every message.
const lastMemeAt = new Map<string, number>();

// The notice each member has on screen, with a way to take it down early when
// a notice for another reason replaces it.
const shownNotices = new Map<string, ShownMemeNotice & { remove: () => void }>();

setInterval(() => {
  const now = Date.now();
  const oldest = now - MAX_MEME_COOLDOWN_MINUTES * 60 * 1000;
  for (const [key, at] of lastMemeAt) if (at <= oldest) lastMemeAt.delete(key);
  for (const [key, shown] of shownNotices) if (shown.until <= now) shownNotices.delete(key);
}, 60 * 1000).unref();

async function rejectMeme(
  message: Message,
  key: string,
  reason: MemeNoticeReason,
  notice: string
): Promise<void> {
  await message.delete().catch((err) => {
    console.error(`[memeFeature] could not delete a meme held back by the cooldown:`, err);
  });

  const now = Date.now();
  const shown = shownNotices.get(key);
  const action = memeNoticeAction(shown, reason, now);
  if (action === "skip" || !message.channel.isSendable()) return;
  if (action === "replace") shown?.remove();

  const entry = { reason, until: now + NOTICE_LIFETIME_MS, remove: () => {} };
  shownNotices.set(key, entry);

  // An interaction could answer ephemerally; a message cannot, so the notice
  // is public and short-lived.
  const sent = await message.channel
    .send({ content: notice, allowedMentions: { users: [message.author.id] } })
    .catch(() => null);
  if (!sent) return;

  // Both the replacement and the timer call this; only the first deletes.
  let removed = false;
  entry.remove = () => {
    if (removed) return;
    removed = true;
    sent.delete().catch(() => undefined);
  };
  setTimeout(entry.remove, NOTICE_LIFETIME_MS).unref();
}

async function passesCooldown(
  message: Message,
  minutes: number,
  mediaCount: number
): Promise<boolean> {
  if (minutes === 0 || !message.guildId) return true;

  const key = `${message.guildId}:${message.author.id}`;
  const now = Date.now();
  const verdict = judgeMemeCooldown(lastMemeAt.get(key), minutes, mediaCount, now);

  // Nothing is awaited between reading and recording the last meme, so two
  // memes arriving together cannot both get through.
  if (verdict.kind === "accept") {
    lastMemeAt.set(key, now);
    return true;
  }

  await rejectMeme(
    message,
    key,
    verdict.kind,
    verdict.kind === "cooldown"
      ? formatMemeCooldownNotice(message.author.id, verdict.readyAt)
      : formatOneMemePerMessageNotice(message.author.id)
  );
  return false;
}

// Returns false only when the cooldown held the meme back, so the reward does
// not count a meme that is no longer there.
export async function handleMeme(
  message: Message,
  config: MemeSettings
): Promise<boolean> {
  if (!config.channelId || message.channelId !== config.channelId) return true;

  const contentTypes = [...message.attachments.values()].map((a) => a.contentType);
  const mediaCount = countMediaAttachments(contentTypes);
  const hasMedia = mediaCount > 0;

  if (
    hasMedia &&
    !(await passesCooldown(message, resolveMemeCooldownMinutes(config.cooldownMinutes), mediaCount))
  ) {
    return false;
  }

  if (config.autoReact.enabled && hasMedia) {
    const toReact = selectEmojis(config.autoReact.emojis, config.autoReact.random);
    for (const emoji of toReact) {
      // One emoji Discord refuses must not cancel the ones after it.
      await message.react(emoji).catch((err) => {
        console.error(`[memeFeature] could not react with ${emoji}:`, err);
      });
    }
  }

  if (config.mediaOnly.enabled && !hasMedia) {
    // Requires "Manage Messages" permission in the meme channel
    await message.delete();
  }

  return true;
}

export async function handleMemeReward(
  message: Message,
  config: MemeRewardSettings,
  memeConfig: MemeSettings,
  memeRepository: MemeRepository
): Promise<void> {
  if (!config.enabled || !config.roleId || !message.guildId) return;
  if (!memeConfig.channelId || message.channelId !== memeConfig.channelId) return;

  const contentTypes = [...message.attachments.values()].map((a) => a.contentType);
  if (!hasMediaAttachment(contentTypes)) return;

  const { count } = await memeRepository.increment(message.guildId, message.author.id);
  if (!hasReachedGoal(count, config.goal)) return;

  const member = await message.guild?.members.fetch(message.author.id);
  if (!member) return;

  // Skip if member already has the role
  if (member.roles.cache.has(config.roleId)) return;

  await member.roles.add(config.roleId);

  const rewardMessage = buildRewardMessage(
    config.message,
    `<@${message.author.id}>`,
    `<@&${config.roleId}>`
  );
  if (message.channel.isTextBased() && !message.channel.isDMBased()) {
    await message.channel.send(rewardMessage);
  }
}
