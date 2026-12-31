// Data layer provider selection — the app entry point never names a concrete
// provider; it only calls createDataLayer(). The imports below are the single
// place where that choice is made, so swapping providers touches this file and
// nothing else.
//
// See docs/architecture/extension.rst for the provider strategy.

import type {
  SettingsRepository,
  MemeRepository,
  SessionRepository,
  ChannelGuardRepository,
  GithubDeliveryRepository,
} from "./types.js";
import { createMongoProvider } from "./providers/mongo.js";
import { createSettingsRepository } from "./repositories/mongoSettingsRepository.js";
import { createMemeRepository } from "./repositories/mongoMemeRepository.js";
import { createSessionRepository } from "./repositories/mongoSessionRepository.js";
import { createChannelGuardRepository } from "./repositories/mongoChannelGuardRepository.js";
import { createGithubDeliveryRepository } from "./repositories/mongoGithubDeliveryRepository.js";

export type DataLayer = {
  settingsRepository: SettingsRepository;
  memeRepository: MemeRepository;
  sessionRepository: SessionRepository;
  channelGuardRepository: ChannelGuardRepository;
  githubDeliveryRepository: GithubDeliveryRepository;
  // newRepository: NewRepository; <- next feature
};

export async function createDataLayer(): Promise<DataLayer> {
  const provider = createMongoProvider();
  await provider.initialize();
  console.log("[db] Using provider: mongo");

  return {
    settingsRepository: createSettingsRepository(provider),
    memeRepository: createMemeRepository(provider),
    sessionRepository: createSessionRepository(provider),
    channelGuardRepository: createChannelGuardRepository(provider),
    githubDeliveryRepository: createGithubDeliveryRepository(provider),
    // newRepository: createNewRepository(provider), <- next feature
  };
}
