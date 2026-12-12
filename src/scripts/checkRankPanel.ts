// Note: self-check for the /rank meme Components V2 payload; runs via `pnpm test`.

import assert from "node:assert/strict";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
} from "discord.js";
import { buildPanel } from "../bot/commands/rank/subcommands/meme.js";

function container(payload: ReturnType<typeof buildPanel>) {
  return payload.components[0].toJSON();
}

async function main(): Promise<void> {
  const empty = buildPanel("No memes registered in this server yet. Be the first!");

  assert.equal(empty.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(empty.allowedMentions, { parse: [] });
  assert.equal("content" in empty, false, "components v2 cannot carry content");
  assert.equal("embeds" in empty, false, "components v2 cannot carry embeds");

  const plain = container(empty);
  assert.equal(plain.type, ComponentType.Container);
  assert.equal(plain.accent_color, 0x5865f2);
  assert.deepEqual(
    plain.components.map((c) => c.type),
    [ComponentType.TextDisplay],
    "no ActionRow without a row"
  );

  const text = plain.components[0];
  assert.equal(text.type, ComponentType.TextDisplay);
  if (text.type === ComponentType.TextDisplay) {
    assert.match(text.content, /^\*\*🏆 Meme Ranking\*\*\n/);
    assert.match(text.content, /No memes registered/);
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("rank_prev")
      .setLabel("◀ Prev")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId("rank_next")
      .setLabel("Next ▶")
      .setStyle(ButtonStyle.Secondary)
  );

  const paged = container(buildPanel("line\n\nPage 1/2", row));
  assert.deepEqual(
    paged.components.map((c) => c.type),
    [ComponentType.TextDisplay, ComponentType.ActionRow],
    "the row is nested inside the container"
  );

  const buttons = paged.components[1];
  assert.equal(buttons.type, ComponentType.ActionRow);
  if (buttons.type === ComponentType.ActionRow) {
    assert.equal(buttons.components.length, 2);

    const prev = buttons.components[0];
    if (prev.type !== ComponentType.Button || !("custom_id" in prev)) {
      throw new Error("rank_prev must be a custom-id button");
    }
    assert.equal(prev.custom_id, "rank_prev");
    assert.equal(prev.disabled, true);

    const next = buttons.components[1];
    if (next.type !== ComponentType.Button || !("custom_id" in next)) {
      throw new Error("rank_next must be a custom-id button");
    }
    assert.equal(next.custom_id, "rank_next");
  }

  console.log("rank panel checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
