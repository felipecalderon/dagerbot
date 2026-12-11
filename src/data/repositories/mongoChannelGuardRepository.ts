import { Schema, type Model } from "mongoose";
import type { ChannelGuardRecord, ChannelGuardRepository } from "../types.js";
import type { MongoProvider } from "../providers/mongo.js";
import { createStructureGuard } from "../mongoStructure.js";

const COLLECTION = "channel_guard_stats";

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

const MODEL_NAME = "GuildChannelGuard";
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
