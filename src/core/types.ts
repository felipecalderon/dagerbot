export type ChatMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

// --- Bot command type (used by commandManager) ---

import type {
  ChatInputCommandInteraction,
  SlashCommandBuilder,
} from "discord.js";

export type BotCommand = {
  name: string;
  // Also accepts option-only builders, which have no subcommands to add.
  builder: Pick<SlashCommandBuilder, "toJSON">;
  handle: (interaction: ChatInputCommandInteraction) => Promise<void>;
};

// --- Settings types ---

export type AutoReactConfig = {
  enabled: boolean;
  random: boolean;
  emojis: string[];
};

export type MediaOnlyConfig = {
  enabled: boolean;
};

export type MemeSettings = {
  channelId: string;
  autoReact: AutoReactConfig;
  mediaOnly: MediaOnlyConfig;
  cooldownMinutes: number;
};

export type MemeRewardSettings = {
  enabled: boolean;
  roleId: string;
  goal: number;
  message: string;
};

export type ChannelGuardSettings = {
  enabled: boolean;
  channelId: string;
  ignoredRoleIds: string[];
  deleteMessageSeconds: number;
};

export type GithubEventKey = "push" | "pullRequest" | "issues" | "issueComment";

export type GithubEventsConfig = Record<GithubEventKey, boolean>;

export type GithubSettings = {
  enabled: boolean;
  channelId: string;
  repo: string;
  events: GithubEventsConfig;
};

// AppSettings grows here — one block per feature
export type AppSettings = {
  meme: MemeSettings;
  memeReward: MemeRewardSettings;
  channelGuard: ChannelGuardSettings;
  github: GithubSettings;
};

// Async — receives guildId (multi-server)
export type SettingsManager = {
  getSettings: (guildId: string) => Promise<Readonly<AppSettings>>;
  saveSettings: (guildId: string, updated: AppSettings) => Promise<void>;
};
