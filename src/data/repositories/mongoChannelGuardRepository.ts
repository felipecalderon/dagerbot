import { Schema, type Model } from "mongoose";
import type {
  ChannelGuardBanRecord,
  ChannelGuardRecord,
  ChannelGuardRepository,
} from "../types.js";
import type { MongoProvider } from "../providers/mongo.js";
import { createStructureGuard } from "../mongoStructure.js";

const COLLECTION = "channel_guard_stats";
const BAN_COLLECTION = "channel_guard_bans";

const channelGuardSchema = new Schema<ChannelGuardRecord>(
  {
    // unique already declares the index; adding index: true would duplicate it.
    guildId: { type: String, required: true, unique: true },
    panelMessageId: { type: String, required: true, default: "" },
    lastCucumberEaterName: { type: String, required: true, default: "" },
    lastCucumberEaterAt: { type: Number, required: true, default: 0 },
    banCount: { type: Number, required: true, default: 0 },
    lastChannelClearedAt: { type: Number, required: true, default: 0 },
    lastChannelClearedCount: { type: Number, required: true, default: 0 },
  },
  {
    collection: COLLECTION,
    versionKey: false,
  }
);

// Carries the NOT NULL and type guarantees to the server, so they hold even for
// writes that do not go through Mongoose.
const validator = {
  $jsonSchema: {
    bsonType: "object",
    required: [
      "guildId",
      "panelMessageId",
      "lastCucumberEaterName",
      "lastCucumberEaterAt",
      "banCount",
    ],
    properties: {
      guildId: { bsonType: "string" },
      panelMessageId: { bsonType: "string" },
      lastCucumberEaterName: { bsonType: "string" },
      lastCucumberEaterAt: { bsonType: ["int", "long", "double"], minimum: 0 },
      banCount: { bsonType: ["int", "long", "double"], minimum: 0 },
      // Note: older rows lack these fields, so they stay out of required;
      // validationLevel "strict" would reject their updates. Missing reads as 0.
      lastChannelClearedAt: { bsonType: ["int", "long", "double"], minimum: 0 },
      lastChannelClearedCount: { bsonType: ["int", "long", "double"], minimum: 0 },
    },
  },
};

const channelGuardBanSchema = new Schema<ChannelGuardBanRecord>(
  {
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    channelId: { type: String, required: true },
    messageId: { type: String, required: true },
    messageContent: { type: String, required: true },
    messageCreatedAt: { type: Number, required: true },
    attachmentNames: { type: [String], required: true, default: [] },
    bannedAt: { type: Number, required: true },
    unbannedAt: { type: Number, required: true, default: 0 },
    unbannedById: { type: String, required: true, default: "" },
    unbannedByName: { type: String, required: true, default: "" },
    unbanReason: { type: String, required: true, default: "" },
  },
  {
    collection: BAN_COLLECTION,
    versionKey: false,
  }
);

channelGuardBanSchema.index({ guildId: 1, userId: 1, unbannedAt: 1, bannedAt: -1 });
channelGuardBanSchema.index({ guildId: 1, messageId: 1 }, { unique: true });

const banValidator = {
  $jsonSchema: {
    bsonType: "object",
    required: [
      "guildId",
      "userId",
      "userName",
      "channelId",
      "messageId",
      "messageContent",
      "messageCreatedAt",
      "attachmentNames",
      "bannedAt",
      "unbannedAt",
      "unbannedById",
      "unbannedByName",
      "unbanReason",
    ],
    properties: {
      guildId: { bsonType: "string" },
      userId: { bsonType: "string" },
      userName: { bsonType: "string" },
      channelId: { bsonType: "string" },
      messageId: { bsonType: "string" },
      messageContent: { bsonType: "string" },
      messageCreatedAt: { bsonType: ["int", "long", "double"], minimum: 0 },
      attachmentNames: { bsonType: "array", items: { bsonType: "string" } },
      bannedAt: { bsonType: ["int", "long", "double"], minimum: 0 },
      unbannedAt: { bsonType: ["int", "long", "double"], minimum: 0 },
      unbannedById: { bsonType: "string" },
      unbannedByName: { bsonType: "string" },
      unbanReason: { bsonType: "string" },
    },
  },
};

function rowToBanRecord(row: ChannelGuardBanRecord): ChannelGuardBanRecord {
  return {
    guildId: row.guildId,
    userId: row.userId,
    userName: row.userName,
    channelId: row.channelId,
    messageId: row.messageId,
    messageContent: row.messageContent,
    messageCreatedAt: row.messageCreatedAt,
    attachmentNames: row.attachmentNames,
    bannedAt: row.bannedAt,
    unbannedAt: row.unbannedAt,
    unbannedById: row.unbannedById,
    unbannedByName: row.unbannedByName,
    unbanReason: row.unbanReason,
  };
}

const MODEL_NAME = "GuildChannelGuard";
const BAN_MODEL_NAME = "GuildChannelGuardBan";
const DUPLICATE_KEY = 11000;

// Rows written before the clear stats existed lack those two fields.
type StoredChannelGuard = Omit<
  ChannelGuardRecord,
  "lastChannelClearedAt" | "lastChannelClearedCount"
> &
  Partial<Pick<ChannelGuardRecord, "lastChannelClearedAt" | "lastChannelClearedCount">>;

// The contract promises numbers, so a missing field reads as 0, the same as a
// channel that was never cleared, and Mongo's own _id stays out.
function rowToRecord(row: StoredChannelGuard): ChannelGuardRecord {
  return {
    guildId: row.guildId,
    panelMessageId: row.panelMessageId,
    lastCucumberEaterName: row.lastCucumberEaterName,
    lastCucumberEaterAt: row.lastCucumberEaterAt,
    banCount: row.banCount,
    lastChannelClearedAt: row.lastChannelClearedAt ?? 0,
    lastChannelClearedCount: row.lastChannelClearedCount ?? 0,
  };
}

async function retryOnDuplicate<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if ((error as { code?: number }).code !== DUPLICATE_KEY) throw error;
    return run();
  }
}

export function createChannelGuardRepository(
  provider: MongoProvider
): ChannelGuardRepository {
  const { connection } = provider;

  const ChannelGuardModel: Model<ChannelGuardRecord> =
    (connection.models[MODEL_NAME] as Model<ChannelGuardRecord> | undefined) ??
    connection.model<ChannelGuardRecord>(MODEL_NAME, channelGuardSchema);

  const ready = createStructureGuard({
    connection,
    model: ChannelGuardModel,
    collection: COLLECTION,
    validator,
  });

  const ChannelGuardBanModel: Model<ChannelGuardBanRecord> =
    (connection.models[BAN_MODEL_NAME] as Model<ChannelGuardBanRecord> | undefined) ??
    connection.model<ChannelGuardBanRecord>(BAN_MODEL_NAME, channelGuardBanSchema);

  const bansReady = createStructureGuard({
    connection,
    model: ChannelGuardBanModel,
    collection: BAN_COLLECTION,
    validator: banValidator,
  });

  return {
    get: async (guildId) => {
      await ready();
      const row = await ChannelGuardModel.findOne({ guildId }).lean<StoredChannelGuard>();
      return row ? rowToRecord(row) : null;
    },

    recordCatch: async (guildId, userName, at) => {
      await ready();
      // The equality filter puts guildId into the inserted document; $inc starts
      // from 0 on an upsert, so the remaining fields only need defaults.
      await retryOnDuplicate(() =>
        ChannelGuardModel.updateOne(
          { guildId },
          {
            $inc: { banCount: 1 },
            $set: {
              lastCucumberEaterName: userName,
              lastCucumberEaterAt: at,
            },
            $setOnInsert: {
              panelMessageId: "",
              lastChannelClearedAt: 0,
              lastChannelClearedCount: 0,
            },
          },
          { upsert: true }
        )
      );
    },

    recordBan: async (ban) => {
      await bansReady();
      await retryOnDuplicate(() =>
        ChannelGuardBanModel.updateOne(
          { guildId: ban.guildId, messageId: ban.messageId },
          {
            $setOnInsert: {
              ...ban,
              unbannedAt: 0,
              unbannedById: "",
              unbannedByName: "",
              unbanReason: "",
            },
          },
          { upsert: true }
        )
      );
    },

    getActiveBan: async (guildId, userId) => {
      await bansReady();
      const row = await ChannelGuardBanModel.findOne({
        guildId,
        userId,
        unbannedAt: 0,
      })
        .sort({ bannedAt: -1, messageId: -1 })
        .lean<ChannelGuardBanRecord>();
      return row ? rowToBanRecord(row) : null;
    },

    markBanRevoked: async (guildId, userId, messageId, revocation) => {
      await bansReady();
      const result = await ChannelGuardBanModel.updateOne(
        { guildId, userId, messageId, unbannedAt: 0 },
        {
          $set: {
            unbannedAt: revocation.at,
            unbannedById: revocation.byId,
            unbannedByName: revocation.byName,
            unbanReason: revocation.reason,
          },
        }
      );
      return result.modifiedCount === 1;
    },

    savePanelMessageId: async (guildId, messageId) => {
      await ready();
      await retryOnDuplicate(() =>
        ChannelGuardModel.updateOne(
          { guildId },
          {
            $set: { panelMessageId: messageId },
            // The remaining required fields need values on first insert.
            $setOnInsert: {
              lastCucumberEaterName: "",
              lastCucumberEaterAt: 0,
              banCount: 0,
              lastChannelClearedAt: 0,
              lastChannelClearedCount: 0,
            },
          },
          { upsert: true }
        )
      );
    },

    markChannelCleared: async (guildId, at, count) => {
      await ready();
      await retryOnDuplicate(() =>
        ChannelGuardModel.updateOne(
          { guildId },
          {
            $set: { lastChannelClearedAt: at, lastChannelClearedCount: count },
            // Note: remaining required fields need values on first insert.
            $setOnInsert: {
              panelMessageId: "",
              lastCucumberEaterName: "",
              lastCucumberEaterAt: 0,
              banCount: 0,
            },
          },
          { upsert: true }
        )
      );
    },
  };
}
