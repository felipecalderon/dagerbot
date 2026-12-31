import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
} from "discord.js";
import type { BotCommand } from "../../core/types.js";
import type {
  ChannelGuardBanRecord,
  ChannelGuardRepository,
} from "../../data/types.js";
import {
  channelGuardBanReason,
  formatChannelGuardBanLog,
  parseUserId,
} from "../../features/channelGuard.js";

const CONFIRM_TIMEOUT_MS = 60 * 1000;
const CONFIRM_BUTTON_ID = "channel-guard-revoke-confirm";
const CANCEL_BUTTON_ID = "channel-guard-revoke-cancel";
const UNKNOWN_BAN = 10026;
const NO_MENTIONS = { parse: [] } as const;

function isUnknownBan(error: unknown): boolean {
  return (error as { code?: number }).code === UNKNOWN_BAN;
}

type BanState = "ok" | "not-banned" | "different-ban";

async function checkGuardBan(
  guild: Guild,
  userId: string,
  messageId: string
): Promise<BanState> {
  try {
    const ban = await guild.bans.fetch(userId);
    return ban.reason === channelGuardBanReason(messageId) ? "ok" : "different-ban";
  } catch (error) {
    if (isUnknownBan(error)) return "not-banned";
    throw error;
  }
}

function banStateMessage(state: Exclude<BanState, "ok">, userId: string): string {
  return state === "not-banned"
    ? `❌ <@${userId}> is not currently banned. Nothing was changed.`
    : `❌ The current ban on <@${userId}> was not placed by channel guard for this case, so it was left alone.`;
}

async function confirmRevoke(
  interaction: ChatInputCommandInteraction,
  ban: ChannelGuardBanRecord
): Promise<boolean> {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(CONFIRM_BUTTON_ID)
      .setLabel("Revoke ban")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(CANCEL_BUTTON_ID)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary)
  );

  const prompt = await interaction.editReply({
    content: [
      "⚠️ **Revoke this channel-guard ban?**",
      "",
      formatChannelGuardBanLog(ban),
      "",
      "The Discord ban is removed. Deleted messages are not restored.",
    ].join("\n"),
    components: [row],
    allowedMentions: NO_MENTIONS,
  });

  const press = await prompt
    .awaitMessageComponent({
      componentType: ComponentType.Button,
      filter: (i) => i.user.id === interaction.user.id,
      time: CONFIRM_TIMEOUT_MS,
    })
    .catch(() => null);

  if (!press) {
    await interaction.editReply({
      content: "⌛ No answer in time. Nothing was changed.",
      components: [],
      allowedMentions: NO_MENTIONS,
    });
    return false;
  }

  if (press.customId !== CONFIRM_BUTTON_ID) {
    await press.update({ content: "Cancelled. Nothing was changed.", components: [] });
    return false;
  }

  await press.update({ components: [] });
  return true;
}

export function createRevokeCommand(deps: {
  channelGuardRepository: ChannelGuardRepository;
}): BotCommand {
  const { channelGuardRepository } = deps;

  const builder = new SlashCommandBuilder()
    .setName("revoke")
    .setDescription("Revoke a channel-guard ban")
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption((opt) =>
      opt
        .setName("user")
        .setDescription("User ID or mention of a user banned by channel guard")
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName("reason")
        .setDescription("Why the ban is being revoked (shown in the log)")
        .setRequired(false)
        .setMaxLength(300)
    );

  return {
    name: "revoke",
    builder,
    handle: async (interaction) => {
      if (
        !interaction.guild ||
        !interaction.memberPermissions?.has(PermissionFlagsBits.BanMembers)
      ) {
        await interaction.reply({
          content: "❌ You need the Ban Members permission to revoke a ban.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const guild = interaction.guild;
      const userId = parseUserId(interaction.options.getString("user", true));
      if (!userId) {
        await interaction.reply({
          content: "❌ Enter a valid user ID or mention.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const ban = await channelGuardRepository.getActiveBan(guild.id, userId);
      if (!ban) {
        await interaction.editReply({
          content: `❌ <@${userId}> has no active ban recorded by channel guard.`,
          allowedMentions: NO_MENTIONS,
        });
        return;
      }

      const initialCheck = await checkGuardBan(guild, userId, ban.messageId);
      if (initialCheck !== "ok") {
        await interaction.editReply({
          content: banStateMessage(initialCheck, userId),
          allowedMentions: NO_MENTIONS,
        });
        return;
      }

      if (!(await confirmRevoke(interaction, ban))) return;

      // Read again after the prompt: another admin may have revoked or replaced the ban.
      const active = await channelGuardRepository.getActiveBan(guild.id, userId);
      if (!active || active.messageId !== ban.messageId) {
        await interaction.editReply({
          content: "⚠️ This ban was already revoked by someone else. Nothing was changed.",
          components: [],
          allowedMentions: NO_MENTIONS,
        });
        return;
      }

      const finalCheck = await checkGuardBan(guild, userId, ban.messageId);
      if (finalCheck !== "ok") {
        await interaction.editReply({
          content: banStateMessage(finalCheck, userId),
          components: [],
          allowedMentions: NO_MENTIONS,
        });
        return;
      }

      const reason = interaction.options.getString("reason")?.trim() ?? "";
      const auditReason = reason
        ? `Revoked by ${interaction.user.username}: ${reason}`
        : `Revoked by ${interaction.user.username}`;

      try {
        await guild.members.unban(userId, auditReason);
      } catch (error) {
        if (!isUnknownBan(error)) throw error;
        await interaction.editReply({
          content: `❌ <@${userId}> is no longer banned. Nothing was changed.`,
          components: [],
          allowedMentions: NO_MENTIONS,
        });
        return;
      }

      const revocation = {
        at: Date.now(),
        byId: interaction.user.id,
        byName: interaction.user.username,
        reason,
      };

      try {
        const saved = await channelGuardRepository.markBanRevoked(
          guild.id,
          userId,
          ban.messageId,
          revocation
        );
        if (!saved) {
          await interaction.editReply({
            content:
              "⚠️ The user was unbanned, but the log had already been closed by another action. This unban was not added.",
            components: [],
            allowedMentions: NO_MENTIONS,
          });
          return;
        }
      } catch (error) {
        console.error("[revoke] Failed to save unban log:", error);
        await interaction.editReply({
          content:
            "⚠️ The user was unbanned, but the unban log could not be saved. Do not run the command again.",
          components: [],
          allowedMentions: NO_MENTIONS,
        });
        return;
      }

      const revoked = {
        ...ban,
        unbannedAt: revocation.at,
        unbannedById: revocation.byId,
        unbannedByName: revocation.byName,
        unbanReason: revocation.reason,
      };

      await interaction.editReply({
        content: ["✅ **Ban revoked**", "", formatChannelGuardBanLog(revoked)].join("\n"),
        components: [],
        allowedMentions: NO_MENTIONS,
      });
    },
  };
}
