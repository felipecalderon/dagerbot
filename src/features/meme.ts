import type { MemeSettings, MemeRewardSettings } from "../core/types.js";

const MEDIA_MIME_PREFIXES = ["image/", "video/"] as const;

export const MAX_REACT_EMOJIS = 5;

export const MAX_MEME_COOLDOWN_MINUTES = 60;

export const REPOST_REACTION = "♻️";

export const DEFAULT_REWARD_MESSAGE =
  "🎉 Congratulations {user}! You’ve reached the goal and earned the {role} role.";

/**
 * Returns true if at least one attachment is an image or video.
 * Receives raw MIME types so this function stays pure and testable.
 */
export function hasMediaAttachment(contentTypes: (string | null)[]): boolean {
  return countMediaAttachments(contentTypes) > 0;
}

export function isMediaContentType(type: string | null): boolean {
  return (
    type !== null &&
    MEDIA_MIME_PREFIXES.some((prefix) => type.startsWith(prefix))
  );
}

export function countMediaAttachments(contentTypes: (string | null)[]): number {
  return contentTypes.filter(isMediaContentType).length;
}

/**
 * Minutes each member waits between memes; 0 turns the wait off.
 * Receives the raw stored value so this function stays pure and testable.
 */
export function resolveMemeCooldownMinutes(configured: unknown): number {
  if (typeof configured !== "number" || !Number.isFinite(configured)) return 0;
  return Math.min(Math.max(Math.trunc(configured), 0), MAX_MEME_COOLDOWN_MINUTES);
}

export type MemeVerdict =
  | { kind: "accept" }
  | { kind: "cooldown"; readyAt: number }
  | { kind: "batch" };

/**
 * Decides what the cooldown does with a meme. The wait is checked first, so a
 * batch posted during it gets the wait's notice. A batch outside the wait is
 * refused without starting it: the bot cannot remove attachments from someone
 * else's message, so the whole message goes and a single meme may follow.
 * Receives plain values so this function stays pure and testable.
 */
export function judgeMemeCooldown(
  lastMemeAt: number | undefined,
  minutes: number,
  mediaCount: number,
  now: number
): MemeVerdict {
  if (minutes <= 0) return { kind: "accept" };
  if (lastMemeAt !== undefined) {
    const readyAt = lastMemeAt + minutes * 60 * 1000;
    if (now < readyAt) return { kind: "cooldown", readyAt };
  }
  return mediaCount > 1 ? { kind: "batch" } : { kind: "accept" };
}

export type MemeNoticeReason = Exclude<MemeVerdict["kind"], "accept">;

export type ShownMemeNotice = { reason: MemeNoticeReason; until: number };

/**
 * The notice is a message in the channel too, so each member has at most one
 * on screen. The same reason is not repeated while its notice shows; another
 * reason replaces it, since the one showing would not explain this deletion.
 */
export function memeNoticeAction(
  shown: ShownMemeNotice | undefined,
  reason: MemeNoticeReason,
  now: number
): "show" | "replace" | "skip" {
  if (!shown || shown.until <= now) return "show";
  return shown.reason === reason ? "skip" : "replace";
}

export function formatOneMemePerMessageNotice(userId: string): string {
  return `🥒 De a uno, <@${userId}>, que esto no es una bolsa de pepinos. Mandá un meme por mensaje.`;
}

export function formatMemeCooldownNotice(userId: string, readyAt: number): string {
  return `🥒 Pará la mano, <@${userId}>, que te vas a atragantar con tanto pepino. El próximo meme lo mandás <t:${Math.floor(readyAt / 1000)}:R>.`;
}

export type PermissionCheckContext = {
  effectiveChannelId: string | null;
  activatingMediaOnly: boolean;
  activatingCooldown: boolean;
};

export type PermissionChecks = {
  checkViewChannel: boolean;
  checkAddReactions: boolean;
  checkManageMessages: boolean;
};

export function getRequiredPermissionChecks(
  ctx: PermissionCheckContext
): PermissionChecks {
  return {
    checkViewChannel: ctx.effectiveChannelId !== null,
    // Repost marking always reacts with the cycle emoji, even with auto-react off.
    checkAddReactions: ctx.effectiveChannelId !== null,
    checkManageMessages:
      (ctx.activatingMediaOnly || ctx.activatingCooldown) && ctx.effectiveChannelId !== null,
  };
}

// Discord custom emoji format <:name:id> / <a:name:id>. Capturing, so split()
// hands the token back as a chunk of its own instead of dropping it.
const CUSTOM_EMOJI = "(<a?:\\w+:\\d+>)";
const CUSTOM_EMOJI_SPLIT = new RegExp(CUSTOM_EMOJI, "u");
const CUSTOM_EMOJI_EXACT = new RegExp(`^${CUSTOM_EMOJI}$`, "u");

// Flags and keycaps carry no Extended_Pictographic code point of their own.
const EMOJI_GRAPHEME = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

// Matching per code point tears a skin tone, a flag or a ZWJ sequence into the
// pieces it is built from; each piece validates on its own, gets stored, and
// react() rejects it later. Graphemes keep the sequence whole.
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

function isValidEmoji(value: string): boolean {
  const token = value.trim();
  if (CUSTOM_EMOJI_EXACT.test(token)) return true;
  return [...graphemes.segment(token)].length === 1 && EMOJI_GRAPHEME.test(token);
}

/**
 * Extracts the id of a Discord custom emoji, or null for a unicode one.
 * Receives the raw token so this function stays pure and testable.
 */
export function customEmojiId(token: string): string | null {
  return /:(\d+)>$/u.exec(token)?.[1] ?? null;
}

/** Handles both space-separated and consecutive emojis from Discord's picker. */
export function parseEmojis(raw: string): string[] {
  return raw
    .split(CUSTOM_EMOJI_SPLIT)
    .flatMap((chunk) =>
      CUSTOM_EMOJI_EXACT.test(chunk)
        ? chunk
        : [...graphemes.segment(chunk)].map((g) => g.segment)
    )
    .filter(isValidEmoji);
}

export function selectEmojis(emojis: string[], random: boolean): string[] {
  if (emojis.length === 0) return [];

  if (random) {
    return [emojis[Math.floor(Math.random() * emojis.length)]];
  }
  return emojis;
}

export function hasReachedGoal(count: number, goal: number): boolean {
  return goal > 0 && count >= goal;
}

/**
 * Resolves the announcement template, falling back to the default when the
 * stored value cannot produce one. Discord refuses an empty send, and by then
 * the role has already been granted.
 * Receives the raw stored value so this function stays pure and testable.
 */
export function resolveRewardMessage(configured: unknown): string {
  if (typeof configured !== "string" || !configured.trim()) {
    return DEFAULT_REWARD_MESSAGE;
  }
  return configured;
}

export function buildRewardMessage(
  template: unknown,
  userMention: string,
  roleMention: string
): string {
  return resolveRewardMessage(template)
    .replace("{user}", userMention)
    .replace("{role}", roleMention);
}

export type MemeRepostDeps = {
  /** True when the hash was recorded now, false when it was already seen. */
  claimHash: (hash: string) => Promise<boolean>;
  react: () => Promise<void>;
  /*decrement: () => Promise<void>; commented to not reduce point to user atm. */
  onError: (message: string, err: unknown) => void;
};

/**
 * Records every attachment hash and, when any was already seen, marks the
 * message as a repost. Reaction and point failures are logged so a duplicate
 * still returns true and never earns a point.
 */
export async function checkMemeRepost(
  hashes: string[],
  deps: MemeRepostDeps
): Promise<boolean> {
  let duplicate = false;
  for (const hash of hashes) {
    try {
      if (!(await deps.claimHash(hash))) duplicate = true;
    } catch (err) {
      deps.onError("could not claim meme hash", err);
    }
  }
  if (!duplicate) return false;

  try {
    await deps.react();
  } catch (err) {
    deps.onError("could not react to repost", err);
  }
  try {
    /*nothing await deps.decrement();*/
  } catch (err) {
    deps.onError("could not subtract repost point", err);
  }
  return true;
}

export type RankEntry = {
  position: number;
  userId: string;
  count: number;
};

export function formatRankPage(
  entries: RankEntry[],
  page: number,
  totalPages: number
): string {
  const lines = entries.map((e) => {
    const pos = String(e.position).padStart(2, " ");
    return `\`${pos}.\` <@${e.userId}> — ${e.count}`;
  });
  return lines.join("\n") + `\n\nPage ${page}/${totalPages}`;
}

export function formatCooldownMinutes(minutes: number): string {
  return minutes === 0 ? "❌ off" : `${minutes} min per member`;
}

// The heading stays with the caller: /config meme titles a standalone reply,
// /config show titles a section inside a list.
export function formatMemeSettings(settings: MemeSettings): string[] {
  return [
    `  • channel: ${settings.channelId ? `<#${settings.channelId}>` : "not set"}`,
    `  • auto-react: ${settings.autoReact.enabled ? "✅ on" : "❌ off"}`,
    `  • random-react: ${settings.autoReact.random ? "✅ on" : "❌ off"}`,
    `  • emojis: ${settings.autoReact.emojis.join(" ")}`,
    `  • media-only: ${settings.mediaOnly.enabled ? "✅ on" : "❌ off"}`,
    `  • cooldown: ${formatCooldownMinutes(resolveMemeCooldownMinutes(settings.cooldownMinutes))}`,
  ];
}

export function formatMemeRewardSettings(settings: MemeRewardSettings): string[] {
  return [
    `  • enabled: ${settings.enabled ? "✅ on" : "❌ off"}`,
    `  • role: ${settings.roleId ? `<@&${settings.roleId}>` : "not set"}`,
    `  • goal: ${settings.goal} memes`,
    `  • message: ${resolveRewardMessage(settings.message)}`,
  ];
}
