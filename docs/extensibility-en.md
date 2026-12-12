# Extensibility Guide

This document covers the three core modules introduced to make the bot extensible.
It is intended for contributors who want to add new features.

---

## Core modules overview

```
New feature
  ├── reads config    →  Settings Manager   (src/config/settingsManager.ts)
  ├── adds a command  →  Command Manager    (src/bot/commands/commandManager.ts)
  ├── handles events  →  Event Dispatcher   (src/bot/events/eventDispatcher.ts)
  └── persists data   →  Data Layer         (src/data/)
```

> [!IMPORTANT]
> The four core modules are never modified when adding a new feature.
> They are only **extended** — a new entry is added, nothing existing is changed.

---

## Core 1 — Settings Manager

Stores each guild's configuration as a versioned JSON row in MongoDB, indexed by `guildId`.
One row per server — each row holds the complete configuration for that server,
plus a `version` number for future migration support.

**When adding a new feature, only two things change:**

1. Add the feature's defaults inside `defaultSettings()` in `settingsManager.ts`.
2. Add its types to `src/core/types.ts`.

Auto-merge handles the rest: on the next restart, every existing guild receives
the new fields automatically — no manual migration needed.

---

## Core 2 — Command Manager

Central registry for all slash commands. Handles Discord API registration and
interaction routing from a single place.

**Adding a new top-level command (e.g. `/poll`):**

1. Create `src/bot/commands/poll/index.ts` — export `createPollCommand(settingsManager)`.
2. Add the import and the catalog entry in `src/bot/commands/commandManager.ts`:

```typescript
// at the top of commandManager.ts
import { createPollCommand } from "./poll/index.js"; // <- add here

// --- Command catalog: add new commands here only ---
[
  createConfigCommand({
    settingsManager: deps.settingsManager,
    channelGuardRepository: deps.dataLayer.channelGuardRepository,
  }),
  createRankCommand({ memeRepository: deps.dataLayer.memeRepository }),
  createPollCommand(deps.settingsManager), // <- add here
].forEach((cmd) => commands.set(cmd.name, cmd));
```

`discordBot.ts` is never modified when adding a new command.

**Adding a subcommand to `/config`:**

Each feature defines one file that registers both the builder definition and the handler:

```typescript
// src/bot/commands/config/subcommands/yourFeature.ts
export function yourFeatureSubcommand(
  builder: SlashCommandBuilder,
  handlers: SubcommandMap
): void {
  builder.addSubcommand(/* define options */);
  handlers.set("your-feature", handleYourFeature);
}
```

Then add one line in `src/bot/commands/config/index.ts`:

```typescript
yourFeatureSubcommand(builder, subcommands);
```

---

## Core 3 — Event Dispatcher

Two files handle all events with business logic:

- `src/bot/events/eventDispatcher.ts` — registers all `client.on()` calls with business logic and delegates to listeners
- `src/bot/events/listeners/` — one file per feature, per event

Infrastructure events (`ClientReady`, `Error`, `InteractionCreate`) stay in `discordBot.ts` — they are pure bot setup with no business logic and will never grow.

**Rule: never register a new `client.on()` with business logic outside `eventDispatcher.ts`.**

Because of that rule, the active listeners are exactly the ones `eventDispatcher.ts` calls: that file is the index, and it cannot fall out of date.

**Adding a feature to an existing event:**

1. Create `src/bot/events/listeners/yourFeatureListener.ts`:

```typescript
import type { Message } from "discord.js";
import type { YourFeatureSettings } from "../../../core/types.js";

export async function handleYourFeature(
  message: Message,
  config: YourFeatureSettings
): Promise<void> {
  if (!config.enabled) return;
  // ...your logic here
}
```

2. Import and call it in `eventDispatcher.ts`:

```typescript
import { handleYourFeature } from "./listeners/yourFeatureListener.js";

// inside the MessageCreate listener:
await handleYourFeature(message, settings.yourFeature).catch((err) => {
  console.error("[yourFeature] Error:", err);
});
```

`discordBot.ts` is never modified when adding a new feature to an existing event.

**Adding a feature that needs a new event:**

Add a new `client.on()` block inside `eventDispatcher.ts` and create the corresponding listener file. Example — greeting new members on join:

```typescript
// src/bot/events/listeners/welcomeListener.ts
import type { GuildMember } from "discord.js";
import type { WelcomeSettings } from "../../../core/types.js";

export async function handleWelcome(
  member: GuildMember,
  config: WelcomeSettings
): Promise<void> {
  if (!config.enabled || !config.channelId) return;
  const channel = member.guild.channels.cache.get(config.channelId);
  if (!channel?.isTextBased()) return;
  await channel.send(config.message.replace("{user}", member.displayName));
}
```

```typescript
// src/bot/events/eventDispatcher.ts — add a new client.on() block
import { handleWelcome } from "./listeners/welcomeListener.js";

client.on(Events.GuildMemberAdd, async (member) => {
  const settings = await settingsManager.getSettings(member.guild.id);
  await handleWelcome(member, settings.welcome).catch((err) => {
    console.error("[welcomeFeature] Error:", err);
  });
});
```

`discordBot.ts` is never modified.

**Where displayed things go.** `src/features/` holds the logic that does not depend on
Discord: deciding which messages to delete, preparing the text of each ranking page or the
panel's line about the latest ban. Nothing in there imports `discord.js`, so it can be tested
without a connected bot.

Whatever talks to Discord (building an embed, adding buttons, putting together a Components V2
message, sending or editing it) lives in `src/bot/`. If only one command or listener uses it,
it stays next to that file, like the `/rank meme` ranking. If several use it, it moves to
`src/bot/views/`, so none of them has to import from another's folder. That is the case of the
channel guard panel, which the `/config` subcommand, the ban listener, the cleanup and the
bot's startup all post or update.

Periodic work, like the channel guard cleanup, also lives under `src/bot/` next to its feature
for now; when a second one appears, both move to their own folder.

---

## Core 4 — Data Layer

Centralized data persistence layer. Any feature that needs to store data
uses this layer instead of connecting to the database directly.

**Key files:**
- `src/data/types.ts` — contracts for providers and repositories
- `src/data/index.ts` — assembles and injects all repositories
- `src/data/providers/` — one file per database provider
- `src/data/repositories/` — one file per feature, per provider

**When adding a feature that needs to persist data:**

1. Add its repository contract to `src/data/types.ts`:
```typescript
export type WelcomeRepository = {
  findByGuild: (guildId: string) => Promise<WelcomeRecord | null>;
  save: (guildId: string, data: WelcomeRecord) => Promise<void>;
};
```

2. Create its implementation in `src/data/repositories/mongoWelcomeRepository.ts`
following the same pattern as `mongoSettingsRepository.ts`.

3. Add it to `src/data/index.ts`:
```typescript
export type DataLayer = {
  settingsRepository: SettingsRepository;
  welcomeRepository: WelcomeRepository; // <- add here
};

export async function createDataLayer(): Promise<DataLayer> {
  const provider = createMongoProvider();
  await provider.initialize();
  return {
    settingsRepository: createSettingsRepository(provider),
    welcomeRepository: createWelcomeRepository(provider), // <- add here
  };
}
```

**Provider strategy:**

Each database provider has its own branch. Development branches hold the files of
every provider, but only the active provider is compiled and installed. The
difference between branches is limited to four files:

- `src/data/index.ts` — which provider wires the data layer, chat session
  repository included
- `tsconfig.json` — `exclude` for the inactive provider's files
- `package.json` — the driver that gets installed
- `pnpm-lock.yaml` — regenerated on install, but tracked and different

The inactive provider's files are excluded from the build, so its driver is not
needed in production. To get editor support while editing them, install it as a
`devDependency`, which is stripped in production (`pnpm prune --prod`). Exception:
a driver requiring a native build is omitted entirely on branches that don't use
it, to avoid risking the build on constrained hosting.

The maintainer decides which provider is the default in `main`.

**Adding a new provider:**

1. Create a file in `src/data/providers/` implementing the `DbProvider` contract
   from `types.ts`, plus the matching repository implementations in
   `src/data/repositories/`. See `mongoSettingsRepository` as reference.
2. Optional: create its session repository in `src/data/repositories/`
   implementing the `SessionRepository` contract from `types.ts`. It is optional
   because **any provider can keep using `memorySessionRepository`**, which
   depends on no database and is available to all of them. Write your own only
   when the context should survive restarts, storing it in the same engine as the
   provider. See `mongoSessionRepository.ts` as reference. Either way the history
   is ephemeral: trimmed to `historyLimit` and expiring after `sessionTtlSeconds`,
   both received per call in the `SessionPolicy`.
3. Create the provider branch and adjust the files listed above (the lockfile
   regenerates itself when you run `pnpm install`).
4. Enable `rerere` before the first maintenance merge:

```bash
git config rerere.enabled true
```

Merges from the main branch into a provider branch always repeat the same
conflicts (the four configuration files). With `rerere`, Git records how each
conflict was resolved and re-applies that resolution automatically on subsequent
merges. It is clone-local configuration: each machine enables it once.

Every storage decision — data and chat alike — is made in `src/data/index.ts`:
the entry point never names a concrete implementation.

## Required Discord permissions

**Scopes:**
- `bot`
- `applications.commands`

| Permission | Required for |
|---|---|
| `Send Messages` | AI chat responses |
| `Add Reactions` | Meme module — auto-react |
| `Manage Messages` | Meme module — media-only mode and the cooldown; channel guard — delete stale messages |
| `Manage Roles` | Meme reward — assign role when goal is reached |
| `Ban Members` | Channel guard — ban anyone who writes in the trap channel |
| `Embed Links` | Channel guard — post and update the trap-channel panel |
| `Read Message History` | Channel guard — find the existing panel to edit instead of duplicating it; scan history for messages older than 24h |
| `applications.commands` | Slash command registration |

> [!WARNING]
> If a new feature requires additional permissions:
> - **Bot permissions** (`Send Messages`, `Add Reactions`, etc.) can be updated manually
>   from Server Settings → Roles → bot role.
> - **New scopes** (`applications.commands`, etc.) require re-inviting the bot
>   with an updated OAuth2 URL.
