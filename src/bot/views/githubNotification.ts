import {
  ButtonStyle,
  ComponentType,
  MessageFlags,
  type MessageCreateOptions,
} from "discord.js";
import type { GithubNotification } from "../../features/github.js";

type GithubPayload = {
  flags: MessageFlags.IsComponentsV2;
  allowedMentions: { parse: [] };
  components: NonNullable<MessageCreateOptions["components"]>;
};

export function buildGithubNotificationPayload(
  notification: GithubNotification
): GithubPayload {
  const content = [`## ${notification.title}`, ...notification.lines].join("\n");
  const footer = `${notification.actorName} · ${notification.repo}`;

  return {
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
    components: [
      {
        type: ComponentType.Container,
        accent_color: notification.color,
        components: [
          {
            type: ComponentType.Section,
            components: [
              {
                type: ComponentType.TextDisplay,
                content: `${content}\n-# ${footer}`,
              },
            ],
            ...(notification.actorAvatarUrl
              ? {
                  accessory: {
                    type: ComponentType.Thumbnail,
                    media: { url: notification.actorAvatarUrl },
                  },
                }
              : {}),
          },
          {
            type: ComponentType.ActionRow,
            components: [
              {
                type: ComponentType.Button,
                style: ButtonStyle.Link,
                label: notification.linkLabel.slice(0, 80),
                url: notification.url,
              },
            ],
          },
        ],
      },
    ],
  };
}
