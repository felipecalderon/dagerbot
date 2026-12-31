// Core data layer contracts.
// DbProvider: infrastructure contract — any database must implement this.
// Repository<T>: data operations contract — typed per feature.

import type { ChatMessage } from "../core/types.js";

export type DbProvider = {
  name: "sqlite" | "mongo";
  initialize: () => Promise<void>;
};

export type SettingsRepository = {
  findById: (guildId: string) => Promise<string | null>;
  save: (guildId: string, raw: string) => Promise<void>;
  repairAll: (repairFn: (raw: string) => string) => Promise<void>;
};

export type MemeCount = {
  guildId: string;
  userId: string;
  count: number;
  startedAt: number;
  updatedAt: number;
};

export type MemeRepository = {
  increment: (guildId: string, userId: string) => Promise<MemeCount>;
  getCount: (guildId: string, userId: string) => Promise<number>;
  getTopCounts: (guildId: string, limit: number, offset: number) => Promise<MemeCount[]>;
  getTotalUsers: (guildId: string) => Promise<number>;
};

export type GithubDeliveryClaim = {
  /** Guilds that already received this delivery in a failed attempt. */
  deliveredGuildIds: string[];
};

export type GithubDeliveryRepository = {
  /** Returns claim data for a new or failed delivery, null for a duplicate. */
  claim: (deliveryId: string) => Promise<GithubDeliveryClaim | null>;
  markDelivered: (deliveryId: string, guildId: string) => Promise<void>;
  finish: (deliveryId: string, complete: boolean) => Promise<void>;
};

// The name is snapshotted because a banned member can no longer be resolved.
export type ChannelGuardRecord = {
  guildId: string;
  panelMessageId: string;
  lastCucumberEaterName: string;
  lastCucumberEaterAt: number;
  banCount: number;
  // 0 means the channel was never cleared.
  lastChannelClearedAt: number;
  lastChannelClearedCount: number;
};

export type ChannelGuardRepository = {
  get: (guildId: string) => Promise<ChannelGuardRecord | null>;
  recordCatch: (
    guildId: string,
    userName: string,
    at: number
  ) => Promise<void>;
  // An empty messageId means the guild has no panel posted.
  savePanelMessageId: (guildId: string, messageId: string) => Promise<void>;
  markChannelCleared: (
    guildId: string,
    at: number,
    count: number
  ) => Promise<void>;
};

// Not persisted forever: the policy caps how much history is kept and for how
// long, the same way limit/offset shape a MemeRepository query. The caller
// decides the policy per call, same as any other repository — a session
// repository is not special because its data happens to be short-lived.
export type SessionPolicy = {
  historyLimit: number;
  sessionTtlSeconds: number;
};

export type SessionRepository = {
  getHistory: (sessionId: string, policy: SessionPolicy) => Promise<ChatMessage[]>;
  append: (sessionId: string, message: ChatMessage, policy: SessionPolicy) => Promise<void>;
};
