import {
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type SlashCommandBuilder,
  ChannelType,
} from "discord.js";
import type { AppSettings, SettingsManager } from "../../../../core/types.js";
import {
  MAX_MEME_COOLDOWN_MINUTES,
  MAX_REACT_EMOJIS,
  customEmojiId,
  formatCooldownMinutes,
  formatMemeSettings,
  getRequiredPermissionChecks,
  parseEmojis,
} from "../../../../features/meme.js";

type SubcommandMap = Map<
  string,
  (i: ChatInputCommandInteraction, s: SettingsManager) => Promise<void>
>;

export function memeSubcommand(
  builder: SlashCommandBuilder,
  handlers: SubcommandMap
): void {
  builder.addSubcommand((sub) =>
    sub
      .setName("meme")
      .setDescription("View or update meme module settings")
      .addChannelOption((opt) =>
        opt
      .setName("channel")
      .setDescription("Meme channel")
      .setRequired(false)
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      )
      .addStringOption((opt) =>
        opt
          .setName("auto-react")
          .setDescription("Toggle auto reactions on images and videos")
          .setRequired(false)
          .addChoices({ name: "on", value: "on" }, { name: "off", value: "off" })
      )
      .addStringOption((opt) =>
        opt
          .setName("random-react")
          .setDescription("React with one random emoji instead of all")
          .setRequired(false)
          .addChoices({ name: "on", value: "on" }, { name: "off", value: "off" })
      )
      .addStringOption((opt) =>
        opt
          .setName("emojis")
          .setDescription(`Reaction emojis, space-separated (max ${MAX_REACT_EMOJIS})`)
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName("media-only")
          .setDescription("Delete non-media messages in the meme channel")
          .setRequired(false)
          .addChoices({ name: "on", value: "on" }, { name: "off", value: "off" })
      )
      .addIntegerOption((opt) =>
        opt
          .setName("cooldown-minutes")
          .setDescription("Minutes each member waits between memes (0 = off)")
          .setRequired(false)
          .setMinValue(0)
          .setMaxValue(MAX_MEME_COOLDOWN_MINUTES)
      )
  );

  handlers.set("meme", handleMeme);
}

async function validateBotChannelPermissions(
  interaction: ChatInputCommandInteraction,
  channelId: string,
  checks: { checkViewChannel: boolean; checkAddReactions: boolean; checkManageMessages: boolean }
): Promise<string | null> {
  const botMember = await interaction.guild?.members.fetchMe();
  if (!botMember) return "Could not verify bot permissions.";

  if (checks.checkViewChannel) {
    if (!botMember.permissionsIn(channelId).has(PermissionFlagsBits.ViewChannel)) {
      return "❌ The bot cannot see that channel. Check its permissions.";
    }
  }

  if (checks.checkAddReactions) {
    if (!botMember.permissionsIn(channelId).has(PermissionFlagsBits.AddReactions)) {
      return "❌ The bot cannot add reactions in that channel. Auto-react won't work.";
    }
  }

  if (checks.checkManageMessages) {
    if (!botMember.permissionsIn(channelId).has(PermissionFlagsBits.ManageMessages)) {
      return "❌ The bot cannot delete messages in that channel. Media-only and the cooldown need it.";
    }
  }

  return null;
}

async function handleMeme(
  interaction: ChatInputCommandInteraction,
  settingsManager: SettingsManager
): Promise<void> {
  if (!interaction.guildId) {
    await interaction.reply({
      content: "This command only works in a server.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const guildId = interaction.guildId;
  const channel = interaction.options.getChannel<ChannelType.GuildText>("channel");
  const autoReact = interaction.options.getString("auto-react");
  const randomReact = interaction.options.getString("random-react");
  const emojisRaw = interaction.options.getString("emojis");
  const mediaOnly = interaction.options.getString("media-only");
  const cooldownMinutes = interaction.options.getInteger("cooldown-minutes");
  const nothingProvided =
    !channel && !autoReact && !emojisRaw && !mediaOnly && !randomReact && cooldownMinutes === null;

  if (channel && !interaction.guild?.channels.cache.has(channel.id)) {
    await interaction.reply({
      content: "❌ That channel does not belong to this server.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // No options — show current config
  if (nothingProvided) {
    const { meme } = await settingsManager.getSettings(guildId);
    await interaction.reply({
      content: [
        "**Meme Module Settings**",
        ...formatMemeSettings(meme),
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Validate emojis before anything else
  if (emojisRaw) {
    const emojis = parseEmojis(emojisRaw);

    if (emojis.length === 0) {
      await interaction.reply({
        content: "❌ No valid emojis found. Use unicode emojis or server custom emojis.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (emojis.length > MAX_REACT_EMOJIS) {
      await interaction.reply({
        content: `❌ Maximum ${MAX_REACT_EMOJIS} emojis allowed.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // The bot can only react with custom emojis of the server it is reacting in.
    const foreign = emojis.filter((e) => {
      const id = customEmojiId(e);
      return id !== null && !interaction.guild?.emojis.cache.has(id);
    });
    if (foreign.length > 0) {
      await interaction.reply({
        content: `❌ Not from this server: ${foreign.join(" ")}. Custom emojis must belong to this server.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  // Read current settings to determine effective channel
  const current = await settingsManager.getSettings(guildId);

  // Effective channel: the new one if provided, otherwise the already saved one
  const effectiveChannelId = channel?.id ?? (current.meme.channelId || null);

  // Determine which permission checks are needed based on the effective state
  const autoReactEnabled =
    autoReact === "on" ||
    (autoReact === null && current.meme.autoReact.enabled);
  const checks = getRequiredPermissionChecks({
    effectiveChannelId,
    activatingAutoReact: autoReactEnabled,
    activatingMediaOnly: mediaOnly === "on",
    activatingCooldown: (cooldownMinutes ?? 0) > 0,
  });

  // Run bot permission checks if there's a channel to validate against
  if (effectiveChannelId) {
    const permissionError = await validateBotChannelPermissions(
      interaction,
      effectiveChannelId,
      checks
    );
    if (permissionError) {
      await interaction.reply({
        content: permissionError,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  // Apply changes
  const updated: AppSettings = JSON.parse(JSON.stringify(current));
  const changes: string[] = [];
  const warnings: string[] = [];

  if (channel) {
    updated.meme.channelId = channel.id;
    changes.push(`Channel → <#${channel.id}>`);
  }
  if (autoReact) {
    updated.meme.autoReact.enabled = autoReact === "on";
    changes.push(`Auto-react → ${autoReact === "on" ? "✅ on" : "❌ off"}`);
    if (autoReact === "on" && !effectiveChannelId) {
      warnings.push("⚠️ No channel configured yet. Set a channel for auto-react to work.");
    }
  }
  if (randomReact) {
    updated.meme.autoReact.random = randomReact === "on";
    changes.push(`Random-react → ${randomReact === "on" ? "✅ on" : "❌ off"}`);
  }
  if (emojisRaw) {
    const emojis = parseEmojis(emojisRaw);
    updated.meme.autoReact.emojis = emojis;
    changes.push(`Emojis → ${emojis.join(" ")}`);
  }
  if (mediaOnly) {
    updated.meme.mediaOnly.enabled = mediaOnly === "on";
    changes.push(`Media-only → ${mediaOnly === "on" ? "✅ on" : "❌ off"}`);
    if (mediaOnly === "on" && !effectiveChannelId) {
      warnings.push("⚠️ No channel configured yet. Set a channel for media-only to work.");
    }
  }
  if (cooldownMinutes !== null) {
    updated.meme.cooldownMinutes = cooldownMinutes;
    changes.push(`Cooldown → ${formatCooldownMinutes(cooldownMinutes)}`);
    if (cooldownMinutes > 0 && !effectiveChannelId) {
      warnings.push("⚠️ No channel configured yet. Set a channel for the cooldown to work.");
    }
  }

  await settingsManager.saveSettings(guildId, updated);

  const lines = [`✅ Meme settings updated:\n${changes.join("\n")}`];
  if (warnings.length > 0) lines.push("", ...warnings);

  await interaction.reply({
    content: lines.join("\n"),
    flags: MessageFlags.Ephemeral,
  });
}
