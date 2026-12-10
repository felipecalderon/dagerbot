import {
  ButtonStyle,
  ComponentType,
  MessageFlags,
  type Guild,
  type MessageCreateOptions,
  type TextBasedChannel,
} from "discord.js";
import type { ChannelGuardRecord, ChannelGuardRepository } from "../../data/types.js";
import {
  formatLastChannelClear,
  formatMostRecentCucumberEater,
} from "../../features/channelGuard.js";

const THUMBNAIL_URL = "https://media.discordapp.net/attachments/399455020900417546/1568383332113195008/zd50j5b.png?ex=6aef9e4d&is=6aee4ccd&hm=edbe59ec44526025ec62e722b2e7f905609e38938e9e66cc69a4515df5d7c737&=&format=webp&quality=lossless";

const UNKNOWN_MESSAGE = 10008;

type PanelPayload = {
  flags: MessageFlags.IsComponentsV2;
  components: NonNullable<MessageCreateOptions["components"]>;
};

type PanelSync = {
  running: Promise<void>;
  queued: { channel: TextBasedChannel; run: Promise<void> } | null;
};

const panelSyncs = new Map<string, PanelSync>();

// Channels whose panel was retired, because the guard turned off or moved away.
// A sync already in flight, or one asked for by a ban or a sweep that read the
// settings just before the change, would otherwise post the panel back there,
// and nothing would remove it again. Blocking the old channel and not the whole
// guild lets the panel go up in the new channel at once.
const suppressedChannels = new Set<string>();

const panelKey = (guildId: string, channelId: string) => `${guildId}:${channelId}`;

export function activateCucumberPanel(guildId: string, channelId: string): void {
  suppressedChannels.delete(panelKey(guildId, channelId));
}

export function buildCucumberPanelPayload(
  record: ChannelGuardRecord | null
): PanelPayload {
  const cucumberEater =
    record && record.lastCucumberEaterAt > 0
      ? { name: record.lastCucumberEaterName, caughtAt: record.lastCucumberEaterAt }
      : null;

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      {
        type: ComponentType.Container,
        components: [
          {
            type: ComponentType.Section,
            components: [
              {
                type: ComponentType.TextDisplay,
                content: [
                  "## NO MANDES MENSAJE EN ESTE CANAL",
                  "",
                  "Este canal es para gente que quiera pepinos.",
                  "Los roles exentos pueden escribir acá; sus mensajes se borran solos a las 24 horas.",
                  "Todo aquel que envíe mensaje en este canal será baneado automaticamente y metido un pepino por el oscuro.",
                  "Excepto las honradas personas que ya tienen un pepino en el ojete",
                  "**Último en recibir un pepinazo:**",
                  formatMostRecentCucumberEater(cucumberEater),
                  "**Reset mensajes de personas con pepino en el culo:** " +
                    formatLastChannelClear(
                      record?.lastChannelClearedAt,
                      record?.lastChannelClearedCount
                    ),
                ].join("\n"),
              },
            ],
            accessory: {
              type: ComponentType.Thumbnail,
              media: { url: THUMBNAIL_URL },
            },
          },
          {
            type: ComponentType.ActionRow,
            components: [
              {
                type: ComponentType.Button,
                style: ButtonStyle.Secondary,
                customId: "channel-guard-bans",
                label: `Pepinazos: ${record?.banCount ?? 0}`,
                emoji: { name: "🥒" },
                disabled: true,
              },
            ],
          },
        ],
      },
    ],
  };
}

async function syncPanelNow(
  channel: TextBasedChannel,
  guildId: string,
  repository: ChannelGuardRepository
): Promise<void> {
  const key = panelKey(guildId, channel.id);
  if (suppressedChannels.has(key)) return;
  if (!channel.isSendable()) return;

  const record = await repository.get(guildId);
  const payload = buildCucumberPanelPayload(record);

  if (record?.panelMessageId) {
    try {
      const existing = await channel.messages.fetch(record.panelMessageId);
      if (existing.flags.has(MessageFlags.IsComponentsV2)) {
        await existing.edit(payload);
        return;
      }
      // A classic embed cannot hold a button inside it, so replace it once.
      await existing.delete();
    } catch (error) {
      // Only a deleted panel gets replaced; other errors are real failures.
      if ((error as { code?: number }).code !== UNKNOWN_MESSAGE) throw error;
    }
  }

  // The guard may have been retired while we waited on the database.
  if (suppressedChannels.has(key)) return;

  const message = await channel.send(payload);
  await repository.savePanelMessageId(guildId, message.id);
}

async function runPanelSync(
  sync: PanelSync,
  channel: TextBasedChannel,
  guildId: string,
  repository: ChannelGuardRepository
): Promise<void> {
  try {
    await syncPanelNow(channel, guildId, repository);
  } finally {
    if (!sync.queued) panelSyncs.delete(guildId);
  }
}

// A raid bans many users within seconds. A sync reads the record when it
// starts, so a single queued sync covers every request that arrives while one
// is running, and the panel is edited a few times instead of once per ban.
export function syncCucumberPanel(
  channel: TextBasedChannel,
  guildId: string,
  repository: ChannelGuardRepository
): Promise<void> {
  const sync = panelSyncs.get(guildId);

  if (!sync) {
    const fresh: PanelSync = { running: Promise.resolve(), queued: null };
    panelSyncs.set(guildId, fresh);
    fresh.running = runPanelSync(fresh, channel, guildId, repository);
    return fresh.running;
  }

  if (sync.queued) {
    sync.queued.channel = channel;
    return sync.queued.run;
  }

  const queued: NonNullable<PanelSync["queued"]> = { channel, run: Promise.resolve() };
  queued.run = sync.running
    .catch(() => undefined)
    .then(() => {
      sync.queued = null;
      sync.running = runPanelSync(sync, queued.channel, guildId, repository);
      return sync.running;
    });
  sync.queued = queued;
  return queued.run;
}

// Stats stay in the database, so re-enabling restores the counter.
export async function retireCucumberPanel(
  guild: Guild,
  channelId: string | null,
  repository: ChannelGuardRepository
): Promise<void> {
  // Set before the first await so a sync already in flight cannot re-post.
  if (channelId) suppressedChannels.add(panelKey(guild.id, channelId));

  const panelMessageId = (await repository.get(guild.id))?.panelMessageId;
  if (!panelMessageId) return;

  const channel = channelId
    ? await guild.channels.fetch(channelId).catch(() => null)
    : null;
  if (channel?.isTextBased()) {
    await channel.messages
      .fetch(panelMessageId)
      .then((message) => message.delete())
      .catch(() => undefined);
  }
  await repository.savePanelMessageId(guild.id, "");
}
