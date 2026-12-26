import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  GithubEventKey,
  GithubSettings,
} from "../core/types.js";

export const GITHUB_EVENT_KEYS: GithubEventKey[] = [
  "push",
  "pullRequest",
  "issues",
  "issueComment",
];

const EVENT_LABELS: Record<GithubEventKey, string> = {
  push: "push",
  pullRequest: "pull_request",
  issues: "issues",
  issueComment: "issue_comment",
};

const HEADER_TO_KEY: Record<string, GithubEventKey> = {
  push: "push",
  pull_request: "pullRequest",
  issues: "issues",
  issue_comment: "issueComment",
};

const EVENT_COLORS: Record<GithubEventKey, number> = {
  push: 0x2da44e,
  pullRequest: 0x8957e5,
  issues: 0xd29922,
  issueComment: 0x0969da,
};

export type GithubNotification = {
  eventKey: GithubEventKey;
  repo: string;
  title: string;
  lines: string[];
  url: string;
  linkLabel: string;
  color: number;
  actorName: string;
  actorAvatarUrl: string | null;
};

export function normalizeRepo(raw: string): string | null {
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(raw.trim());
  if (!match) return null;
  const [, owner, name] = match;
  if (owner === "." || owner === ".." || name === "." || name === "..") return null;
  return `${owner}/${name}`.toLowerCase();
}

export function parseEventTokens(
  raw: string
): { keys: GithubEventKey[]; invalid: string[] } {
  const keys: GithubEventKey[] = [];
  const invalid: string[] = [];

  for (const token of raw.split(/[\s,]+/).filter(Boolean)) {
    const key = GITHUB_EVENT_KEYS.find((k) => EVENT_LABELS[k] === token.toLowerCase());
    if (!key) {
      invalid.push(token);
      continue;
    }
    if (!keys.includes(key)) keys.push(key);
  }

  return { keys, invalid };
}

export function formatGithubSettings(settings: GithubSettings): string[] {
  const enabled = GITHUB_EVENT_KEYS.filter((key) => settings.events[key]).map(
    (key) => EVENT_LABELS[key]
  );

  return [
    `  • status: ${settings.enabled ? "✅ on" : "❌ off"}`,
    `  • repo: ${settings.repo ? `\`${settings.repo}\`` : "not set"}`,
    `  • channel: ${settings.channelId ? `<#${settings.channelId}>` : "not set"}`,
    `  • events: ${enabled.length > 0 ? enabled.join(", ") : "none"}`,
  ];
}

export function verifyGithubSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signatureHeader.trim(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function eventKeyFromHeader(eventName: string): GithubEventKey | null {
  return HEADER_TO_KEY[eventName.trim().toLowerCase()] ?? null;
}

export function repoFromPayload(payload: Record<string, unknown>): string | null {
  const repository = asRecord(payload.repository);
  const fullName = asString(repository?.full_name);
  return fullName ? normalizeRepo(fullName) : null;
}

export function shouldNotify(
  settings: GithubSettings,
  eventKey: GithubEventKey,
  repo: string
): boolean {
  if (!settings.enabled || !settings.channelId) return false;
  const watched = normalizeRepo(settings.repo);
  const target = normalizeRepo(repo);
  if (!watched || !target || watched !== target) return false;
  return settings.events[eventKey] === true;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function summarize(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1)}…`;
}

function escapeDiscordMarkdown(text: string): string {
  return text.replace(/([\\*_`~|>#\[\]()])/g, "\\$1");
}

function sanitizeCodeSpan(text: string): string {
  return text.replace(/`/g, "'");
}

function encodePath(value: string): string {
  return value.split("/").map(encodeURIComponent).join("/");
}

function issueReference(issue: Record<string, unknown>): string {
  const number = asNumber(issue.number);
  const title = asString(issue.title);
  const safeTitle = escapeDiscordMarkdown(title);
  return `${number !== null ? `#${number}` : "issue"}${safeTitle ? `: ${safeTitle}` : ""}`;
}

function normalizePush(
  payload: Record<string, unknown>,
  repo: string,
  actor: string
): Pick<GithubNotification, "title" | "lines" | "url" | "linkLabel"> {
  const ref = asString(payload.ref);
  const refMatch = /^refs\/(heads|tags)\/(.+)$/.exec(ref);
  const refKind = refMatch?.[1] === "tags" ? "tags" : "heads";
  const refName = refMatch?.[2] ?? (ref || "unknown ref");
  const safeRefName = sanitizeCodeSpan(refName);
  const refWord = refKind === "tags" ? "tag" : "branch";
  const repoUrl = `https://github.com/${repo}`;
  const refUrl = `${repoUrl}/${refKind === "tags" ? "releases/tag" : "tree"}/${encodePath(refName)}`;
  const created = payload.created === true;
  const deleted = payload.deleted === true;

  if (created) {
    return {
      title: `🌿 ${refWord[0].toUpperCase()}${refWord.slice(1)} created`,
      lines: [`**${actor}** created ${refWord} \`${safeRefName}\``],
      url: refUrl,
      linkLabel: `View ${refWord}`,
    };
  }

  if (deleted) {
    return {
      title: `🗑️ ${refWord[0].toUpperCase()}${refWord.slice(1)} deleted`,
      lines: [`**${actor}** deleted ${refWord} \`${safeRefName}\``],
      url: repoUrl,
      linkLabel: "View repository",
    };
  }

  const commits = Array.isArray(payload.commits)
    ? payload.commits
        .map((entry) => asString(asRecord(entry)?.message))
        .filter(Boolean)
    : [];
  const total = Math.max(asNumber(payload.size) ?? 0, commits.length);
  const compare = asString(payload.compare);
  const before = asString(payload.before);
  const after = asString(payload.after);
  const canCompare = Boolean(before && after && !/^0+$/.test(before) && !/^0+$/.test(after));
  const url =
    compare.startsWith("https://github.com/")
      ? compare
      : canCompare
        ? `${repoUrl}/compare/${before}...${after}`
        : refUrl;

  const lines = [
    `**${actor}** pushed **${total} ${total === 1 ? "commit" : "commits"}** to \`${safeRefName}\``,
  ];
  for (const message of commits.slice(0, 5)) {
    lines.push(`• ${escapeDiscordMarkdown(summarize(message, 100))}`);
  }
  if (total > 5) lines.push(`• …and ${total - 5} more`);

  return {
    title: "🚀 New push",
    lines,
    url,
    linkLabel: "View changes",
  };
}

export function toNotification(
  eventName: string,
  payload: Record<string, unknown>,
  repo: string
): GithubNotification | null {
  const eventKey = eventKeyFromHeader(eventName);
  if (!eventKey) return null;

  const repoUrl = `https://github.com/${repo}`;
  const sender = asRecord(payload.sender);
  const actor = escapeDiscordMarkdown(asString(sender?.login) || "unknown");
  const actorAvatarUrl = asString(sender?.avatar_url) || null;
  let content: Pick<GithubNotification, "title" | "lines" | "url" | "linkLabel"> | null = null;

  if (eventKey === "push") {
    content = normalizePush(payload, repo, actor);
  } else if (eventKey === "pullRequest") {
    const pr = asRecord(payload.pull_request) ?? {};
    const action = asString(payload.action);
    const merged = pr.merged === true;
    const verb =
      action === "opened"
        ? "opened"
        : action === "reopened"
          ? "reopened"
          : action === "ready_for_review"
            ? "marked ready for review"
            : action === "closed"
              ? merged
                ? "merged"
                : "closed"
              : null;
    if (!verb) return null;

    const number = asNumber(payload.number) ?? asNumber(pr.number);
    const title = escapeDiscordMarkdown(asString(pr.title));
    const heading =
      action === "opened"
        ? "Pull request opened"
        : action === "reopened"
          ? "Pull request reopened"
          : action === "ready_for_review"
            ? "Pull request ready for review"
            : merged
              ? "Pull request merged"
              : "Pull request closed";
    content = {
      title: `🔀 ${heading}`,
      lines: [
        `**${actor}** ${verb} pull request${number !== null ? ` #${number}` : ""}${title ? `: ${title}` : ""}`,
      ],
      url: asString(pr.html_url) || repoUrl,
      linkLabel: "View pull request",
    };
  } else if (eventKey === "issues") {
    const issue = asRecord(payload.issue) ?? {};
    const action = asString(payload.action);
    if (action !== "opened" && action !== "closed" && action !== "reopened") return null;

    content = {
      title: `🐛 Issue ${action}`,
      lines: [`**${actor}** ${action} issue ${issueReference(issue)}`],
      url: asString(issue.html_url) || repoUrl,
      linkLabel: "View issue",
    };
  } else if (eventKey === "issueComment") {
    if (asString(payload.action) !== "created") return null;
    const issue = asRecord(payload.issue) ?? {};
    const comment = asRecord(payload.comment) ?? {};
    const excerpt = escapeDiscordMarkdown(summarize(asString(comment.body), 160));

    content = {
      title: "💬 New issue comment",
      lines: [
        `**${actor}** commented on issue ${issueReference(issue)}`,
        ...(excerpt ? [`> ${excerpt}`] : []),
      ],
      url: asString(comment.html_url) || asString(issue.html_url) || repoUrl,
      linkLabel: "View comment",
    };
  }

  if (!content) return null;

  return {
    eventKey,
    repo,
    ...content,
    color: EVENT_COLORS[eventKey],
    actorName: actor,
    actorAvatarUrl,
  };
}
