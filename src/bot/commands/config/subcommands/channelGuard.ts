import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ComponentType,
  MessageFlags,
  PermissionFlagsBits,
  SnowflakeUtil,
  type ChatInputCommandInteraction,
  type SlashCommandBuilder,
} from "discord.js";
import type { ChannelGuardSettings, SettingsManager } from "../../../../core/types.js";
import type { ChannelGuardRepository } from "../../../../data/types.js";
import {
  activateCucumberPanel,
  retireCucumberPanel,
  syncCucumberPanel,
} from "../../../views/channelGuardPanel.js";
import {
  MAX_PURGE_SECONDS,
  armingChange,
  formatArmingButtonLabel,
  formatArmingConfirmation,
  formatChannelGuardSettings,
  parseRoleTokens,
  type ArmingChange,
} from "../../../../features/channelGuard.js";

// One click is all it takes, and a long wait lets the settings change underneath.
const CONFIRM_TIMEOUT_MS = 60 * 1000;

const ARM_BUTTON_ID = "channel-guard-arm";
const CANCEL_BUTTON_ID = "channel-guard-cancel";

type SubcommandMap = Map<
  string,
  (i: ChatInputCommandInteraction, s: SettingsManager) => Promise<void>
>;

async function validateChannelGuardPermissions(
  interaction: ChatInputCommandInteraction,
  channelId: string
): Promise<string | null> {
  const botMember = await interaction.guild?.members.fetchMe();
  if (!botMember) return "❌ Could not verify bot permissions.";

  const errors: string[] = [];

  if (!botMember.permissions.has(PermissionFlagsBits.BanMembers)) {
    errors.push("❌ The bot cannot ban members, so the trap would never act.");
  }

  if (channelId) {
    if (!botMember.permissionsIn(channelId).has(PermissionFlagsBits.ViewChannel)) {
      errors.push("❌ The bot cannot see the trap channel, so it never sees what is posted there.");
    }
    if (!botMember.permissionsIn(channelId).has(PermissionFlagsBits.ManageMessages)) {
      errors.push("❌ The bot cannot delete messages in the trap channel.");
    }
    if (!botMember.permissionsIn(channelId).has(PermissionFlagsBits.ReadMessageHistory)) {
      errors.push("❌ The bot cannot read the trap channel's history, so it cannot clear old messages.");
    }
  }

  return errors.length > 0 ? errors.join("\n") : null;
}

async function confirmArming(
  interaction: ChatInputCommandInteraction,
  guard: ChannelGuardSettings,
  change: ArmingChange
): Promise<boolean> {
  const channel = await interaction.guild?.channels
    .fetch(guard.channelId)
    .catch(() => null);
  const lastMessageId = channel?.isTextBased() ? channel.lastMessageId : null;

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(ARM_BUTTON_ID)
      .setLabel(formatArmingButtonLabel(change, channel?.name ?? "channel"))
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(CANCEL_BUTTON_ID)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary)
  );

  const prompt = await interaction.editReply({
    content: formatArmingConfirmation(
      guard,
      change,
      lastMessageId ? SnowflakeUtil.timestampFrom(lastMessageId) : null
    ),
    components: [row],
    // The exempt roles are named so the admin can check them, not to notify them.
    allowedMentions: { parse: [] },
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
    });
    return false;
  }

  if (press.customId !== ARM_BUTTON_ID) {
    await press.update({ content: "Cancelled. Nothing was changed.", components: [] });
    return false;
  }

  // Without the buttons a second click cannot land on a prompt nobody listens to.
  await press.update({ components: [] });
  return true;
}

export function channelGuardSubcommand(
  builder: SlashCommandBuilder,
  handlers: SubcommandMap,
  channelGuardRepository: ChannelGuardRepository
): void {
  builder.addSubcommand((sub) =>
    sub
      .setName("channel-guard")
      .setDescription("Exempt roles chat here; everyone else who posts is banned")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel to watch: exempt roles may chat, everyone else is banned")
          .setRequired(false)
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      )
      .addStringOption((opt) =>
        opt
          .setName("status")
          .setDescription("Enable or disable channel guard")
          .setRequired(false)
          .addChoices({ name: "on", value: "on" }, { name: "off", value: "off" })
      )
      .addRoleOption((opt) =>
        opt
          .setName("add-ignored-role")
          .setDescription("Role to whitelist from channel guard")
          .setRequired(false)
      )
      .addRoleOption((opt) =>
        opt
          .setName("add-ignored-role-2")
          .setDescription("Second role to whitelist from channel guard")
          .setRequired(false)
      )
      .addRoleOption((opt) =>
        opt
          .setName("add-ignored-role-3")
          .setDescription("Third role to whitelist from channel guard")
          .setRequired(false)
      )
      .addRoleOption((opt) =>
        opt
          .setName("remove-ignored-role")
          .setDescription("Role to remove from channel guard whitelist")
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName("ignored-roles")
          .setDescription("Space or comma-separated role mentions/IDs to add (e.g. @Role1 @Role2)")
          .setRequired(false)
      )
      .addIntegerOption((opt) =>
        opt
          .setName("purge-seconds")
          .setDescription("Seconds of the banned user's history to delete, server-wide (0-604800)")
          .setRequired(false)
          .setMinValue(0)
          .setMaxValue(MAX_PURGE_SECONDS)
      )
  );

  handlers.set("channel-guard", async (interaction, settingsManager) => {
    if (!interaction.guildId) return;
    const guildId = interaction.guildId;

    // Saving, checking permissions and syncing the panel can pass Discord's
    // three seconds, and past them the interaction can no longer be answered.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const channel = interaction.options.getChannel("channel");
    const statusStr = interaction.options.getString("status");
    const addRoles = [
      interaction.options.getRole("add-ignored-role"),
      interaction.options.getRole("add-ignored-role-2"),
      interaction.options.getRole("add-ignored-role-3"),
    ].filter((r): r is NonNullable<typeof r> => r !== null);

    const removeRole = interaction.options.getRole("remove-ignored-role");
    const rawRolesStr = interaction.options.getString("ignored-roles");
    const purgeSeconds = interaction.options.getInteger("purge-seconds");

    const current = await settingsManager.getSettings(guildId);
    const previousChannelId = current.channelGuard.channelId;
    let updatedGuard = { ...current.channelGuard };
    let hasChanges = false;
    const changes: string[] = [];
    const warnings: string[] = [];

    if (channel) {
      updatedGuard.channelId = channel.id;
      changes.push(`Channel set to <#${channel.id}>`);
      hasChanges = true;
    }

    if (statusStr) {
      updatedGuard.enabled = statusStr === "on";
      changes.push(`Channel guard set to **${statusStr}**`);
      hasChanges = true;
    }

    if (purgeSeconds !== null) {
      updatedGuard.deleteMessageSeconds = purgeSeconds;
      changes.push(`Purge window set to ${purgeSeconds}s`);
      hasChanges = true;
    }

    const idsToAdd = addRoles.map((role) => role.id);
    const rejected: string[] = [];

    if (rawRolesStr) {
      const { ids, invalid } = parseRoleTokens(rawRolesStr);
      if (invalid.length > 0) rejected.push(`❌ Not a role mention or ID: ${invalid.join(", ")}`);
      idsToAdd.push(...ids);
    }

    for (const id of idsToAdd) {
      if (id === interaction.guildId) {
        rejected.push("❌ @everyone would exempt the whole server and leave the trap inert.");
      } else if (!interaction.guild?.roles.cache.has(id)) {
        rejected.push(`❌ There is no role with id ${id} in this server.`);
      }
    }

    // All or nothing: a whitelist applied halfway leaves people unprotected in silence.
    if (rejected.length > 0) {
      await interaction.editReply({ content: [...new Set(rejected)].join("\n") });
      return;
    }

    for (const id of idsToAdd) {
      if (!updatedGuard.ignoredRoleIds.includes(id)) {
        updatedGuard.ignoredRoleIds = [...updatedGuard.ignoredRoleIds, id];
        changes.push(`Added <@&${id}> to ignored roles`);
        hasChanges = true;
      }
    }

    if (removeRole) {
      if (updatedGuard.ignoredRoleIds.includes(removeRole.id)) {
        updatedGuard.ignoredRoleIds = updatedGuard.ignoredRoleIds.filter(
          (id) => id !== removeRole.id
        );
        changes.push(`Removed <@&${removeRole.id}> from ignored roles`);
        hasChanges = true;
      } else {
        changes.push(`Role <@&${removeRole.id}> was not in the ignored list`);
      }
    }

    if (!hasChanges && changes.length === 0) {
      await interaction.editReply({
        content: [
          "🛡️ **channel-guard** — exempt roles chat here; everyone else who posts is banned",
          ...formatChannelGuardSettings(updatedGuard),
        ].join("\n"),
      });
      return;
    }

    // Arming a ban trap on a bot that cannot ban leaves it firing and failing in silence.
    if (updatedGuard.enabled) {
      const permissionError = await validateChannelGuardPermissions(
        interaction,
        updatedGuard.channelId
      );
      if (permissionError) {
        await interaction.editReply({ content: permissionError });
        return;
      }
    }

    if (updatedGuard.enabled && !updatedGuard.channelId) {
      warnings.push("⚠️ No trap channel configured. The guard does nothing until you set one.");
    }

    let base = current;
    const change = armingChange(current.channelGuard, updatedGuard);
    if (change) {
      if (!(await confirmArming(interaction, updatedGuard, change))) return;

      // Saving the snapshot read before the prompt would undo whatever another
      // admin changed while it waited.
      base = await settingsManager.getSettings(guildId);
      if (JSON.stringify(base.channelGuard) !== JSON.stringify(current.channelGuard)) {
        await interaction.editReply({
          content: "⚠️ The channel guard settings changed while waiting. Nothing was saved; run the command again.",
        });
        return;
      }
    }

    if (hasChanges) {
      await settingsManager.saveSettings(guildId, {
        ...base,
        channelGuard: updatedGuard,
      });

      const guild = interaction.guild;
      if (guild) {
        try {
          // Drop the old sign when the guard moves or turns off.
          if (previousChannelId !== updatedGuard.channelId || !updatedGuard.enabled) {
            await retireCucumberPanel(guild, previousChannelId, channelGuardRepository);
          }

          if (updatedGuard.enabled) {
            // Clear the retirement block before the panel is allowed back.
            activateCucumberPanel(guildId, updatedGuard.channelId);

            if (updatedGuard.channelId) {
              const target = await guild.channels
                .fetch(updatedGuard.channelId)
                .catch(() => null);
              if (!target?.isTextBased() || !target.isSendable()) {
                changes.push("⚠️ Panel not posted: the channel could not be accessed.");
              } else {
                await syncCucumberPanel(target, guildId, channelGuardRepository);
              }
            }
          }
        } catch (err) {
          console.error("[channelGuard] Failed to sync panel:", err);
          changes.push(
            "⚠️ Settings saved, but the panel could not be updated. Check the bot's channel permissions."
          );
        } finally {
          // A failed retire must not leave the guarded channel blocked.
          if (updatedGuard.enabled) activateCucumberPanel(guildId, updatedGuard.channelId);
        }
      }
    }

    const lines = [
      `**Updated Channel Guard Settings:**\n${changes.map((c) => `• ${c}`).join("\n")}`,
    ];
    if (warnings.length > 0) lines.push("", ...warnings);

    await interaction.editReply({ content: lines.join("\n") });
  });
}
