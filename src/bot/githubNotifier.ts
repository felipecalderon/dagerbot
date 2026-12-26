import type { Client, Guild } from "discord.js";
import type { SettingsManager } from "../core/types.js";
import {
  repoFromPayload,
  shouldNotify,
  toNotification,
} from "../features/github.js";
import { buildGithubNotificationPayload } from "./views/githubNotification.js";

async function resolveSendableChannel(guild: Guild, channelId: string) {
  const cached = guild.channels.cache.get(channelId);
  const channel = cached ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased() || !channel.isSendable()) return null;
  return channel;
}

export async function notifyGithubWebhook(params: {
  client: Client;
  settingsManager: SettingsManager;
  eventName: string;
  payload: Record<string, unknown>;
  deliveryId: string | null;
}): Promise<boolean> {
  const { client, settingsManager, eventName, payload, deliveryId } = params;

  const repo = repoFromPayload(payload);
  if (!repo) return true;

  const notification = toNotification(eventName, payload, repo);
  if (!notification) return true;

  const message = buildGithubNotificationPayload(notification);
  let complete = true;

  for (const guild of client.guilds.cache.values()) {
    try {
      const settings = await settingsManager.getSettings(guild.id);
      if (!shouldNotify(settings.github, notification.eventKey, repo)) continue;

      const channel = await resolveSendableChannel(guild, settings.github.channelId);
      if (!channel) {
        complete = false;
        continue;
      }

      await channel.send(message);
    } catch (err) {
      complete = false;
      console.error(
        `[github] delivery=${deliveryId ?? "none"} guild=${guild.id}:`,
        err
      );
    }
  }

  return complete;
}
