// Note: self-check for meme repost handling; runs via `pnpm tsx src/scripts/checkMemeRepost.ts`.

import assert from "node:assert/strict";
import { checkMemeRepost } from "../features/meme.js";

type Calls = {
  claims: string[];
  reacts: number;
  decrements: number;
  errors: string[];
};

function newCalls(): Calls {
  return { claims: [], reacts: 0, decrements: 0, errors: [] };
}

async function checkNewHashes(): Promise<void> {
  const calls = newCalls();
  const repost = await checkMemeRepost(["a", "b"], {
    claimHash: async (hash) => {
      calls.claims.push(hash);
      return true;
    },
    react: async () => {
      calls.reacts += 1;
    },
    onError: (message) => {
      calls.errors.push(message);
    },
  });

  assert.equal(repost, false);
  assert.deepEqual(calls.claims, ["a", "b"]);
  assert.equal(calls.reacts, 0);
  assert.equal(calls.decrements, 0);
  assert.deepEqual(calls.errors, []);
}

async function checkMixedRepost(): Promise<void> {
  const calls = newCalls();
  const seen = new Set(["dup"]);
  const repost = await checkMemeRepost(["new", "dup"], {
    claimHash: async (hash) => {
      calls.claims.push(hash);
      return !seen.has(hash);
    },
    react: async () => {
      calls.reacts += 1;
    },
    onError: (message) => {
      calls.errors.push(message);
    },
  });

  assert.equal(repost, true);
  assert.deepEqual(calls.claims, ["new", "dup"], "new hashes are still recorded");
  assert.equal(calls.reacts, 1);
  assert.equal(calls.decrements, 0, "repost does not reduce points atm");
  assert.deepEqual(calls.errors, []);
}

async function checkClaimErrorFailsOpen(): Promise<void> {
  const calls = newCalls();
  const repost = await checkMemeRepost(["boom"], {
    claimHash: async () => {
      throw new Error("db down");
    },
    react: async () => {
      calls.reacts += 1;
    },
    onError: (message) => {
      calls.errors.push(message);
    },
  });

  assert.equal(repost, false);
  assert.equal(calls.reacts, 0);
  assert.equal(calls.decrements, 0);
  assert.equal(calls.errors.length, 1);
}

async function checkRepostStillRejectedOnSideEffectFailure(): Promise<void> {
  const calls = newCalls();
  const repost = await checkMemeRepost(["dup"], {
    claimHash: async () => false,
    react: async () => {
      throw new Error("missing permission");
    },
    onError: (message) => {
      calls.errors.push(message);
    },
  });

  assert.equal(repost, true, "a failed reaction still blocks the point");
  assert.equal(calls.decrements, 0);
  assert.equal(calls.errors.length, 1);
}

async function main(): Promise<void> {
  await checkNewHashes();
  await checkMixedRepost();
  await checkClaimErrorFailsOpen();
  await checkRepostStillRejectedOnSideEffectFailure();
  console.log("meme repost checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
