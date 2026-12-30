import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type SlashCommandBuilder,
} from "discord.js";
import type {
  GithubEventKey,
  GithubSettings,
  SettingsManager,
} from "../../../../core/types.js";
import {
  formatGithubSettings,
  normalizeRepo,
  parseEventTokens,
} from "../../../../features/github.js";

type SubcommandMap = Map<
  string,
  (i: ChatInputCommandInteraction, s: SettingsManager) => Promise<void>
>;

async function validateGithubChannel(
  interaction: ChatInputCommandInteraction,
  channelId: string
): Promise<string | null> {
  const botMember = await interaction.guild?.members.fetchMe();
  if (!botMember) return "❌ Could not verify bot permissions.";

  const channel = await interaction.guild?.channels
    .fetch(channelId)
    .catch(() => null);
  if (!channel?.isTextBased() || !channel.isSendable()) {
    return "❌ The bot cannot access that channel or thread, or send messages there.";
  }

  const permissions = channel.permissionsFor(botMember);
  if (!permissions) return "❌ Could not verify bot permissions.";

  const sendPermission = channel.isThread()
    ? PermissionFlagsBits.SendMessagesInThreads
    : PermissionFlagsBits.SendMessages;
  if (
    !permissions.has(PermissionFlagsBits.ViewChannel) ||
    !permissions.has(sendPermission)
  ) {
    return "❌ The bot needs View Channel and Send Messages in that channel or thread.";
  }

  return null;
}

function eventsConfigFromKeys(keys: GithubEventKey[]) {
  const events: Record<GithubEventKey, boolean> = {
    push: false,
    pullRequest: false,
    issues: false,
    issueComment: false,
  };
  for (const key of keys) events[key] = true;
  return events;
}

export function githubSubcommand(
  builder: SlashCommandBuilder,
  handlers: SubcommandMap
): void {
  builder.addSubcommand((sub) =>
    sub
      .setName("github")
      .setDescription("Watch a GitHub repo and post its events to a channel")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Discord channel or thread for GitHub notifications")
          .setRequired(false)
          .addChannelTypes(
            ChannelType.GuildText,
            ChannelType.GuildAnnouncement,
            ChannelType.AnnouncementThread,
            ChannelType.PublicThread,
            ChannelType.PrivateThread
          )
      )
      .addStringOption((opt) =>
        opt
          .setName("repo")
          .setDescription("GitHub repository as owner/name (case-insensitive)")
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName("status")
          .setDescription("Enable or disable GitHub notifications")
          .setRequired(false)
          .addChoices({ name: "on", value: "on" }, { name: "off", value: "off" })
      )
      .addStringOption((opt) =>
        opt
          .setName("events")
          .setDescription(
            "Events to post, comma/space separated: push pull_request issues issue_comment"
          )
          .setRequired(false)
      )
  );

  handlers.set("github", handleGithub);
}

export async function handleGithub(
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
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const channel = interaction.options.getChannel("channel");
  const repoRaw = interaction.options.getString("repo");
  const status = interaction.options.getString("status");
  const eventsRaw = interaction.options.getString("events");

  const current = await settingsManager.getSettings(guildId);
  const updated: GithubSettings = {
    ...current.github,
    events: { ...current.github.events },
  };
  const changes: string[] = [];
  const errors: string[] = [];
  let hasChanges = false;

  if (!channel && repoRaw === null && status === null && eventsRaw === null) {
    await interaction.editReply({
      content: [
        "🐙 **github** — watch a repo and post its events",
        ...formatGithubSettings(current.github),
      ].join("\n"),
    });
    return;
  }

  if (channel) {
    updated.channelId = channel.id;
    changes.push(`Channel set to <#${channel.id}>`);
    hasChanges = true;
  }

  if (repoRaw !== null) {
    const repo = normalizeRepo(repoRaw);
    if (!repo) {
      errors.push("❌ Repo must look like owner/name (for example felipecalderon/dagerbot).");
    } else {
      updated.repo = repo;
      changes.push(`Repo set to \`${repo}\``);
      hasChanges = true;
    }
  }

  if (eventsRaw !== null) {
    const { keys, invalid } = parseEventTokens(eventsRaw);
    if (invalid.length > 0) {
      errors.push(
        `❌ Unknown event(s): ${invalid.join(", ")}. Use: push, pull_request, issues, issue_comment`
      );
    } else if (keys.length === 0) {
      errors.push(
        "❌ No events given. List at least one of: push, pull_request, issues, issue_comment."
      );
    } else {
      updated.events = eventsConfigFromKeys(keys);
      changes.push(`Events set to: ${eventsRaw.trim()}`);
      hasChanges = true;
    }
  }

  if (status !== null) {
    updated.enabled = status === "on";
    changes.push(`GitHub notifications set to **${status}**`);
    hasChanges = true;
  }

  if (errors.length > 0) {
    await interaction.editReply({ content: errors.join("\n") });
    return;
  }

  if (updated.enabled) {
    if (!updated.repo || !updated.channelId) {
      await interaction.editReply({
        content: "❌ Set both a repo and a channel before enabling GitHub notifications.",
      });
      return;
    }

    if (!process.env.GITHUB_WEBHOOK_SECRET?.trim()) {
      await interaction.editReply({
        content: "❌ Set GITHUB_WEBHOOK_SECRET before enabling GitHub notifications.",
      });
      return;
    }

    const channelError = await validateGithubChannel(interaction, updated.channelId);
    if (channelError) {
      await interaction.editReply({ content: channelError });
      return;
    }
  }

  if (!hasChanges) {
    await interaction.editReply({
      content: [
        "🐙 **github** — watch a repo and post its events",
        ...formatGithubSettings(updated),
      ].join("\n"),
    });
    return;
  }

  await settingsManager.saveSettings(guildId, {
    ...current,
    github: updated,
  });

  await interaction.editReply({
    content: [
      "**Updated GitHub Settings:**",
      ...changes.map((change) => `• ${change}`),
      "",
      ...formatGithubSettings(updated),
    ].join("\n"),
  });
}
