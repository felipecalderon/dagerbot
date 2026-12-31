import { Schema, type Model } from "mongoose";
import type { GithubDeliveryRepository } from "../types.js";
import type { MongoProvider } from "../providers/mongo.js";
import { createStructureGuard } from "../mongoStructure.js";

type GithubDeliveryStatus = "processing" | "done" | "failed";

type GithubDeliveryDocument = {
  deliveryId: string;
  createdAt: Date;
  status: GithubDeliveryStatus;
  deliveredGuildIds: string[];
};

const COLLECTION = "github_deliveries";
const DELIVERY_TTL_SECONDS = 7 * 24 * 60 * 60;

const githubDeliverySchema = new Schema<GithubDeliveryDocument>(
  {
    deliveryId: { type: String, required: true },
    createdAt: { type: Date, required: true },
    status: { type: String, required: true },
    deliveredGuildIds: { type: [String], required: true },
  },
  {
    collection: COLLECTION,
    versionKey: false,
  }
);

githubDeliverySchema.index({ deliveryId: 1 }, { unique: true });
githubDeliverySchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: DELIVERY_TTL_SECONDS }
);

const validator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["deliveryId", "createdAt", "status", "deliveredGuildIds"],
    properties: {
      deliveryId: { bsonType: "string" },
      createdAt: { bsonType: "date" },
      status: { bsonType: "string", enum: ["processing", "done", "failed"] },
      deliveredGuildIds: { bsonType: "array", items: { bsonType: "string" } },
    },
  },
};

const DUPLICATE_KEY = 11000;
const MODEL_NAME = "GithubDelivery";

export function createGithubDeliveryRepository(
  provider: MongoProvider
): GithubDeliveryRepository {
  const { connection } = provider;

  const GithubDeliveryModel: Model<GithubDeliveryDocument> =
    (connection.models[MODEL_NAME] as Model<GithubDeliveryDocument> | undefined) ??
    connection.model<GithubDeliveryDocument>(MODEL_NAME, githubDeliverySchema);

  const ready = createStructureGuard({
    connection,
    model: GithubDeliveryModel,
    collection: COLLECTION,
    validator,
  });

  return {
    claim: async (deliveryId) => {
      await ready();
      try {
        await GithubDeliveryModel.create({
          deliveryId,
          createdAt: new Date(),
          status: "processing",
          deliveredGuildIds: [],
        });
        return { deliveredGuildIds: [] };
      } catch (error) {
        if ((error as { code?: number }).code !== DUPLICATE_KEY) throw error;
      }

      // A failed delivery can be retried by hand without re-notifying guilds
      // that already received it. In-flight or finished deliveries are ignored.
      const retried = (await GithubDeliveryModel.findOneAndUpdate(
        { deliveryId, status: "failed" },
        { $set: { status: "processing" } },
        { returnDocument: "after" }
      ).lean()) as GithubDeliveryDocument | null;
      if (!retried) return null;
      return { deliveredGuildIds: retried.deliveredGuildIds ?? [] };
    },

    markDelivered: async (deliveryId, guildId) => {
      await ready();
      await GithubDeliveryModel.updateOne(
        { deliveryId },
        { $addToSet: { deliveredGuildIds: guildId } }
      );
    },

    finish: async (deliveryId, complete) => {
      await ready();
      await GithubDeliveryModel.updateOne(
        { deliveryId },
        { $set: { status: complete ? "done" : "failed" } }
      );
    },
  };
}
