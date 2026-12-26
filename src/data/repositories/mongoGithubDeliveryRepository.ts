import { Schema, type Model } from "mongoose";
import type { GithubDeliveryRepository } from "../types.js";
import type { MongoProvider } from "../providers/mongo.js";
import { createStructureGuard } from "../mongoStructure.js";

type GithubDeliveryDocument = {
  deliveryId: string;
  createdAt: Date;
};

const COLLECTION = "github_deliveries";
const DELIVERY_TTL_SECONDS = 7 * 24 * 60 * 60;

const githubDeliverySchema = new Schema<GithubDeliveryDocument>(
  {
    deliveryId: { type: String, required: true },
    createdAt: { type: Date, required: true },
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
    required: ["deliveryId", "createdAt"],
    properties: {
      deliveryId: { bsonType: "string" },
      createdAt: { bsonType: "date" },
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
        await GithubDeliveryModel.create({ deliveryId, createdAt: new Date() });
        return true;
      } catch (error) {
        if ((error as { code?: number }).code === DUPLICATE_KEY) return false;
        throw error;
      }
    },
    release: async (deliveryId) => {
      await ready();
      await GithubDeliveryModel.deleteOne({ deliveryId });
    },
  };
}
