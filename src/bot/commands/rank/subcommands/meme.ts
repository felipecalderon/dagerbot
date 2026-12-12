import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  ContainerBuilder,
  MessageFlags,
  TextDisplayBuilder,
  type ChatInputCommandInteraction,
  type SlashCommandBuilder,
} from "discord.js";
import type { MemeRepository } from "../../../../data/types.js";
import { formatRankPage } from "../../../../features/meme.js";
import { createCooldown } from "../../../../core/rateLimit.js";

const PAGE_SIZE = 10;
const COLLECTOR_TIMEOUT_MS = 5 * 60 * 1000;

const allowRankMeme = createCooldown(5);

type SubcommandHandler = (
  interaction: ChatInputCommandInteraction,
  memeRepository: MemeRepository
) => Promise<void>;

const ACCENT_COLOR = 0x5865f2;

export const buildPanel = (
  description: string,
  row?: ActionRowBuilder<ButtonBuilder>
) => {
  const container = new ContainerBuilder()
    .setAccentColor(ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`**🏆 Meme Ranking**\n${description}`)
    );
  if (row) container.addActionRowComponents(row);

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
    // Embeds never pinged; a TextDisplay would, so keep the old behavior.
    allowedMentions: { parse: [] },
  };
};

const buildRow = (page: number, totalPages: number) =>
  new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("rank_prev")
      .setLabel("◀ Prev")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 1),
    new ButtonBuilder()
      .setCustomId("rank_next")
      .setLabel("Next ▶")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === totalPages)
  );

const fetchPage = async (
  memeRepository: MemeRepository,
  guildId: string,
  page: number
) => {
  const offset = (page - 1) * PAGE_SIZE;
  const counts = await memeRepository.getTopCounts(guildId, PAGE_SIZE, offset);
  return counts.map((entry, i) => ({
    position: offset + i + 1,
    userId: entry.userId,
    count: entry.count,
  }));
};

const handler: SubcommandHandler = async (interaction, memeRepository) => {
  const guildId = interaction.guildId!;
  const userId = interaction.user.id;

  if (!allowRankMeme(`${guildId}:${userId}`)) {
    await interaction.reply({
      content: "⏳ Wait 5 seconds before checking the ranking again.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const totalUsers = await memeRepository.getTotalUsers(guildId);

  if (totalUsers === 0) {
    await interaction.reply(
      buildPanel("No memes registered in this server yet. Be the first!")
    );
    return;
  }

  const totalPages = Math.ceil(totalUsers / PAGE_SIZE);
  let page = 1;

  let entries = await fetchPage(memeRepository, guildId, page);

  const response = await interaction.reply(
    buildPanel(
      formatRankPage(entries, page, totalPages),
      totalPages > 1 ? buildRow(page, totalPages) : undefined
    )
  );

  if (totalPages <= 1) return;

  const collector = response.createMessageComponentCollector({
    componentType: ComponentType.Button,
    time: COLLECTOR_TIMEOUT_MS,
  });

  // A collector callback is an async listener like any other: a rejection here
  // has nowhere to go and takes the process down. Turning a page must not.
  collector.on("collect", async (btn) => {
    try {
      await btn.deferUpdate();

      const newPage = btn.customId === "rank_next" ? page + 1 : page - 1;

      if (newPage < 1 || newPage > totalPages) return;

      // Advanced only once the page is in hand, so a failed read leaves the
      // counter agreeing with the message still on screen.
      const pageEntries = await fetchPage(memeRepository, guildId, newPage);
      page = newPage;
      entries = pageEntries;

      await btn.editReply(
        buildPanel(
          formatRankPage(entries, page, totalPages),
          buildRow(page, totalPages)
        )
      );
    } catch (err) {
      console.error(`[rank] guild=${guildId}: could not turn the page:`, err);
    }
  });

  // Keep the text on screen and drop only the buttons. The message may already
  // be gone, which must not become an unhandled rejection.
  collector.on("end", async () => {
    await interaction
      .editReply(buildPanel(formatRankPage(entries, page, totalPages)))
      .catch(() => null);
  });
};

export function rankMemeSubcommand(
  builder: SlashCommandBuilder,
  subcommands: Map<string, SubcommandHandler>
): void {
  builder.addSubcommand((sub) =>
    sub.setName("meme").setDescription("Top meme posters in this server")
  );
  subcommands.set("meme", handler);
}

