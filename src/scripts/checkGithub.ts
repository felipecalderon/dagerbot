// Note: self-check for GitHub webhooks, event filtering and the Components V2 message.

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fastify from "fastify";
import {
  ChannelType,
  ComponentType,
  MessageFlags,
  SlashCommandBuilder,
  type Client,
} from "discord.js";
import {
  eventKeyFromHeader,
  formatGithubSettings,
  normalizeRepo,
  parseEventTokens,
  repoFromPayload,
  shouldNotify,
  toNotification,
  verifyGithubSignature,
} from "../features/github.js";
import { buildGithubNotificationPayload } from "../bot/views/githubNotification.js";
import { registerGithubWebhookRoutes } from "../http/routes/githubWebhookRoutes.js";
import { createGithubWebhookController } from "../http/controllers/githubWebhookController.js";
import { githubSubcommand } from "../bot/commands/config/subcommands/github.js";
import type { GithubSettings, SettingsManager } from "../core/types.js";

const REPO = "felipecalderon/dagerbot";

function webhookPayload(
  fields: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    sender: {
      login: "alice",
      avatar_url: "https://avatars.githubusercontent.com/u/1",
    },
    repository: { full_name: "FelipeCalderon/DagerBot" },
    ...fields,
  };
}

function sign(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

const secret = "super-secret";
const body = JSON.stringify({ zen: "Keep it logically awesome." });
const goodSignature = sign(body, secret);

assert.equal(verifyGithubSignature(body, goodSignature, secret), true);
assert.equal(verifyGithubSignature(body + " ", goodSignature, secret), false);
assert.equal(verifyGithubSignature(body, sign(body, "wrong"), secret), false);
assert.equal(verifyGithubSignature(body, undefined, secret), false);
assert.equal(verifyGithubSignature(body, goodSignature, ""), false);
assert.equal(
  verifyGithubSignature(body, goodSignature.replace("sha256=", ""), secret),
  false
);

assert.equal(normalizeRepo("  FelipeCalderon/DagerBot "), REPO);
assert.equal(normalizeRepo("owner/repo.name"), "owner/repo.name");
assert.equal(normalizeRepo("no-slash"), null);
assert.equal(normalizeRepo("a/b/c"), null);
assert.equal(normalizeRepo("a/.."), null);
assert.equal(normalizeRepo("../x"), null);

assert.equal(repoFromPayload(webhookPayload()), REPO);
assert.equal(repoFromPayload({}), null);

const parsedEvents = parseEventTokens("push, pull_request issues push");
assert.deepEqual(parsedEvents.keys, ["push", "pullRequest", "issues"]);
assert.deepEqual(parsedEvents.invalid, []);
assert.deepEqual(parseEventTokens("push pull").invalid, ["pull"]);
assert.deepEqual(parseEventTokens("  ").keys, []);

assert.equal(eventKeyFromHeader("push"), "push");
assert.equal(eventKeyFromHeader("pull_request"), "pullRequest");
assert.equal(eventKeyFromHeader("issues"), "issues");
assert.equal(eventKeyFromHeader("issue_comment"), "issueComment");
assert.equal(eventKeyFromHeader("ping"), null);
assert.equal(eventKeyFromHeader("watch"), null);

const settings: GithubSettings = {
  enabled: true,
  channelId: "chan-1",
  repo: REPO,
  events: { push: true, pullRequest: true, issues: false, issueComment: true },
};
assert.equal(shouldNotify(settings, "push", "FelipeCalderon/DagerBot"), true);
assert.equal(shouldNotify(settings, "issues", REPO), false, "event toggle off");
assert.equal(shouldNotify(settings, "push", "someone/else"), false, "wrong repo");
assert.equal(shouldNotify({ ...settings, enabled: false }, "push", REPO), false);
assert.equal(shouldNotify({ ...settings, channelId: "" }, "push", REPO), false);

const createdPush = toNotification(
  "push",
  webhookPayload({
    ref: "refs/heads/feature/x",
    created: true,
    deleted: false,
    commits: [],
  }),
  REPO
)!;
assert.match(createdPush.title, /Branch created/);
assert.match(createdPush.lines[0], /created branch `feature\/x`/);
assert.equal(createdPush.linkLabel, "View branch");
assert.match(createdPush.url, /\/tree\/feature\/x$/);
assert.equal(createdPush.actorName, "alice");

const deletedPush = toNotification(
  "push",
  webhookPayload({
    ref: "refs/heads/old",
    created: false,
    deleted: true,
    commits: [],
  }),
  REPO
)!;
assert.match(deletedPush.title, /Branch deleted/);
assert.equal(deletedPush.url, `https://github.com/${REPO}`);

const commits = Array.from({ length: 7 }, (_, i) => ({
  message: `Fix thing ${i}\n\nLong body`,
}));
const normalPush = toNotification(
  "push",
  webhookPayload({
    ref: "refs/heads/master",
    before: "aaa",
    after: "bbb",
    size: 7,
    commits,
    compare: `https://github.com/${REPO}/compare/aaa...bbb`,
  }),
  REPO
)!;
assert.match(normalPush.lines[0], /pushed \*\*7 commits\*\* to `master`/);
assert.equal(
  normalPush.lines.filter((line) => line.startsWith("• ")).length,
  6,
  "five commit lines plus the 'and 2 more' line"
);
assert.match(normalPush.lines[6], /…and 2 more/);
assert.equal(normalPush.url, `https://github.com/${REPO}/compare/aaa...bbb`);

const mergedPr = toNotification(
  "pull_request",
  webhookPayload({
    action: "closed",
    number: 12,
    pull_request: {
      title: "Add thing",
      merged: true,
      html_url: "https://github.com/x/y/pull/12",
    },
  }),
  REPO
)!;
assert.match(mergedPr.title, /Pull request merged/);
assert.match(mergedPr.lines[0], /merged pull request #12: Add thing/);
assert.equal(mergedPr.url, "https://github.com/x/y/pull/12");

const closedPr = toNotification(
  "pull_request",
  webhookPayload({
    action: "closed",
    number: 13,
    pull_request: { title: "Drop thing", merged: false },
  }),
  REPO
)!;
assert.match(closedPr.title, /Pull request closed/);
assert.equal(closedPr.url, `https://github.com/${REPO}`);

assert.equal(
  toNotification(
    "pull_request",
    webhookPayload({
      action: "synchronize",
      number: 13,
      pull_request: { title: "Drop thing" },
    }),
    REPO
  ),
  null,
  "noisy PR actions are skipped"
);

const openedIssue = toNotification(
  "issues",
  webhookPayload({
    action: "opened",
    issue: {
      number: 4,
      title: "Bug",
      html_url: "https://github.com/x/y/issues/4",
    },
  }),
  REPO
)!;
assert.match(openedIssue.title, /Issue opened/);
assert.match(openedIssue.lines[0], /opened issue #4: Bug/);

const commentEvent = toNotification(
  "issue_comment",
  webhookPayload({
    action: "created",
    issue: { number: 4, title: "Bug", html_url: "https://github.com/x/y/issues/4" },
    comment: {
      body: "Line one\n\nLine two " + "x".repeat(300),
      html_url: "https://github.com/x/y/issues/4#c1",
    },
  }),
  REPO
)!;
assert.match(commentEvent.lines[0], /commented on issue #4: Bug/);
assert.match(commentEvent.lines[1], /^> Line one Line two/);
assert.ok(commentEvent.lines[1].length <= 162, "comment excerpt is capped");
assert.equal(commentEvent.url, "https://github.com/x/y/issues/4#c1");

assert.equal(
  toNotification(
    "issue_comment",
    webhookPayload({
      action: "edited",
      issue: { number: 4, title: "Bug" },
      comment: { body: "changed" },
    }),
    REPO
  ),
  null,
  "comment edits are skipped"
);
assert.equal(toNotification("ping", webhookPayload(), REPO), null);
assert.equal(toNotification("watch", webhookPayload(), REPO), null);

const maliciousIssue = toNotification(
  "issues",
  webhookPayload({
    action: "opened",
    issue: {
      number: 5,
      title: "[Free Nitro](https://evil.example) *bold* `x`",
    },
  }),
  REPO
)!;
assert.ok(
  maliciousIssue.lines[0].includes(
    "\\[Free Nitro\\]\\(https://evil.example\\) \\*bold\\* \\`x\\`"
  ),
  "issue titles cannot inject Discord markdown or links"
);

const maliciousComment = toNotification(
  "issue_comment",
  webhookPayload({
    action: "created",
    issue: { number: 5, title: "Hi" },
    comment: { body: "[click](https://evil.example) **big**" },
  }),
  REPO
)!;
assert.ok(
  maliciousComment.lines[1].includes(
    "\\[click\\]\\(https://evil.example\\) \\*\\*big\\*\\*"
  ),
  "comment bodies cannot inject Discord markdown or links"
);

const weirdBranch = toNotification(
  "push",
  webhookPayload({
    ref: "refs/heads/we`ird",
    created: true,
    commits: [],
  }),
  REPO
)!;
assert.match(weirdBranch.lines[0], /`we'ird`/);

const payload = buildGithubNotificationPayload(mergedPr);
const raw = JSON.parse(JSON.stringify(payload));
const container = raw.components[0];

assert.equal(payload.flags, MessageFlags.IsComponentsV2);
assert.deepEqual(payload.allowedMentions, { parse: [] });
assert.equal("content" in payload, false, "components v2 cannot carry content");
assert.equal("embeds" in payload, false, "components v2 cannot carry embeds");
assert.equal(container.type, ComponentType.Container);
assert.equal(container.accent_color, mergedPr.color);

const section = container.components[0];
assert.equal(section.type, ComponentType.Section);
assert.equal(section.components[0].type, ComponentType.TextDisplay);
assert.match(section.components[0].content, /^## 🔀 Pull request merged\n/);
assert.match(section.components[0].content, /felipecalderon\/dagerbot/);
assert.equal(section.accessory.type, ComponentType.Thumbnail);
assert.equal(section.accessory.media.url, mergedPr.actorAvatarUrl);

const row = container.components[1];
assert.equal(row.type, ComponentType.ActionRow);
assert.equal(row.components[0].style, 5, "link button");
assert.equal(row.components[0].url, mergedPr.url);

assert.ok(formatGithubSettings({ ...settings }).join("\n").includes("pull_request"));

const configBuilder = new SlashCommandBuilder()
  .setName("config")
  .setDescription("test");
githubSubcommand(configBuilder, new Map());
const githubOptions = configBuilder.toJSON().options ?? [];
const githubSub = githubOptions.find((option) => option.name === "github");
const channelOption =
  githubSub && "options" in githubSub
    ? githubSub.options?.find((option) => option.name === "channel")
    : undefined;
assert.ok(
  channelOption && "channel_types" in channelOption,
  "github subcommand exposes a channel option"
);
assert.deepEqual(
  [...(channelOption.channel_types ?? [])].sort((a, b) => a - b),
  [
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
    ChannelType.AnnouncementThread,
    ChannelType.PublicThread,
    ChannelType.PrivateThread,
  ].sort((a, b) => a - b),
  "thread channels are valid notification targets"
);

async function checkRawBodyRoute(): Promise<void> {
  const app = fastify({ logger: false });
  let received: unknown;
  registerGithubWebhookRoutes({
    app,
    controller: {
      handleWebhook: async (request, reply) => {
        received = request.body;
        reply.send({ ok: true });
      },
    },
  });

  const rawBody = '{"zen":"hi","n":1}';
  const response = await app.inject({
    method: "POST",
    url: "/webhooks/github",
    headers: { "content-type": "application/json" },
    payload: rawBody,
  });
  await app.close();

  assert.equal(response.statusCode, 200);
  assert.equal(received, rawBody, "signature check needs the exact raw body");
}

async function checkController(): Promise<void> {
  const secret = "controller-secret";
  let resolveSent!: () => void;
  const sentOnce = new Promise<void>((resolve) => {
    resolveSent = resolve;
  });
  const sent: unknown[] = [];

  const fakeChannel = {
    isTextBased: () => true,
    isSendable: () => true,
    send: async (payload: unknown) => {
      sent.push(payload);
      resolveSent();
    },
  };
  const fakeGuild = {
    id: "g1",
    channels: { cache: new Map([["c1", fakeChannel]]) },
  };
  const fakeClient = {
    guilds: { cache: new Map([["g1", fakeGuild]]) },
  } as unknown as Client;
  const settingsManager = {
    getSettings: async () => ({
      github: {
        enabled: true,
        channelId: "c1",
        repo: REPO,
        events: { push: true, pullRequest: true, issues: true, issueComment: true },
      },
    }),
  } as unknown as SettingsManager;

  const claimedDeliveries = new Set<string>();
  const githubDeliveryRepository = {
    claim: async (deliveryId: string) => {
      if (claimedDeliveries.has(deliveryId)) return false;
      claimedDeliveries.add(deliveryId);
      return true;
    },
  };

  const app = fastify({ logger: false });
  registerGithubWebhookRoutes({
    app,
    controller: createGithubWebhookController({
      getClient: () => fakeClient,
      settingsManager,
      githubDeliveryRepository,
      secret,
    }),
  });

  const post = (
    event: string,
    body: string,
    signature?: string,
    deliveryId: string | null = "delivery-1"
  ) =>
    app.inject({
      method: "POST",
      url: "/webhooks/github",
      headers: {
        "content-type": "application/json",
        "x-github-event": event,
        ...(deliveryId ? { "x-github-delivery": deliveryId } : {}),
        ...(signature ? { "x-hub-signature-256": signature } : {}),
      },
      payload: body,
    });

  const pingBody = '{"zen":"hi"}';
  assert.equal((await post("ping", pingBody, sign(pingBody, secret))).statusCode, 200);
  assert.equal((await post("issues", pingBody, "sha256=deadbeef")).statusCode, 401);
  assert.equal((await post("issues", pingBody)).statusCode, 401);
  assert.equal(
    (await post("issues", pingBody, sign(pingBody, secret), null)).statusCode,
    400
  );

  const pushBody = JSON.stringify(
    webhookPayload({
      ref: "refs/heads/main",
      before: "aaa",
      after: "bbb",
      size: 1,
      commits: [{ message: "hello" }],
      compare: `https://github.com/${REPO}/compare/aaa...bbb`,
    })
  );
  assert.equal((await post("push", pushBody, sign(pushBody, secret))).statusCode, 200);
  await Promise.race([
    sentOnce,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("timed out waiting for Discord send")), 1000)
    ),
  ]);
  assert.equal(sent.length, 1);
  assert.equal((sent[0] as { flags?: number }).flags, MessageFlags.IsComponentsV2);

  assert.equal((await post("push", pushBody, sign(pushBody, secret))).statusCode, 200);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sent.length, 1, "a replayed delivery is ignored");
  await app.close();

  const disabled = fastify({ logger: false });
  registerGithubWebhookRoutes({
    app: disabled,
    controller: createGithubWebhookController({
      getClient: () => fakeClient,
      settingsManager,
      githubDeliveryRepository,
      secret: "",
    }),
  });
  const disabledResponse = await disabled.inject({
    method: "POST",
    url: "/webhooks/github",
    headers: { "content-type": "application/json" },
    payload: pingBody,
  });
  assert.equal(disabledResponse.statusCode, 503);
  await disabled.close();
}

async function main(): Promise<void> {
  await checkRawBodyRoute();
  await checkController();
  console.log("github checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
