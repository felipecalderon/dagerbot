import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { ConfigPermission } from "../../../config/env.js";
import { VALID_CONFIG_PERMISSIONS } from "../../../config/env.js";
import type { BotCommand, SettingsManager } from "../../../core/types.js";
import type { ChannelGuardRepository } from "../../../data/types.js";
import { showSubcommand } from "./subcommands/show.js";
import { memeSubcommand } from "./subcommands/meme.js";
import { memeRewardSubcommand } from "./subcommands/memeReward.js";
import { channelGuardSubcommand } from "./subcommands/channelGuard.js";
import { githubSubcommand } from "./subcommands/github.js";

type SubcommandHandler = (
  interaction: ChatInputCommandInteraction,
  settingsManager: SettingsManager
) => Promise<void>;

const PERMISSION_MAP: Record<ConfigPermission, bigint> = {
  Administrator: PermissionFlagsBits.Administrator,
  ManageGuild: PermissionFlagsBits.ManageGuild,
  BanMembers: PermissionFlagsBits.BanMembers,
  KickMembers: PermissionFlagsBits.KickMembers,
  ModerateMembers: PermissionFlagsBits.ModerateMembers,
  ManageChannels: PermissionFlagsBits.ManageChannels,
};

function resolveConfigPermission(): ConfigPermission {
  const raw = process.env.CONFIG_PERMISSION;
  if (raw && (VALID_CONFIG_PERMISSIONS as readonly string[]).includes(raw)) {
    return raw as ConfigPermission;
  }
  // Invalid, empty or missing value defaults to Administrator
  return "Administrator";
}

export function createConfigCommand(deps: {
  settingsManager: SettingsManager;
  channelGuardRepository: ChannelGuardRepository;
}): BotCommand {
  const { settingsManager, channelGuardRepository } = deps;

  const builder = new SlashCommandBuilder()
    .setName("config")
    .setDescription("Manage bot settings")
    .setDefaultMemberPermissions(PERMISSION_MAP[resolveConfigPermission()]);

  // Each feature registers its builder portion and handler here.
  // Adding a new feature: call its subcommand function below — nothing else changes.
  const subcommands = new Map<string, SubcommandHandler>();

  showSubcommand(builder, subcommands);
  memeSubcommand(builder, subcommands);
  memeRewardSubcommand(builder, subcommands);
  channelGuardSubcommand(builder, subcommands, channelGuardRepository);
  githubSubcommand(builder, subcommands);

  return {
    name: "config",
    builder,
    handle: async (interaction) => {
      const sub = interaction.options.getSubcommand();
      const handler = subcommands.get(sub);

      if (!handler) {
        await interaction.reply({
          content: "Unknown subcommand.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await handler(interaction, settingsManager);
    },
  };
}
