#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  PATCH_REASON,
  asarHeaderHash,
  inspectApp,
  patchAppBundle,
  verifyAppBundle,
  verifyAsarBuffer,
} from "./claude-tweak-models.mjs";

const sourceApp = process.env.CLAUDE_APP || "/Applications/Claude.app";
const sourceResources = path.join(sourceApp, "Contents", "Resources");
const tempRoot = await mkdtemp(path.join(tmpdir(), "claude-tweak-models-test-"));
const fixtureApp = path.join(tempRoot, "Claude Fixture.app");

try {
  const detected = await inspectApp(sourceApp);
  assert.equal(detected.headerHashValid, true, "official app ASAR header hash should be valid");
  assert.ok(detected.asarMatches > 0, "installed Claude should contain the known ASAR validation");
  assert.ok(detected.frontendMatches > 0, "installed Claude should contain the known frontend validation");

  await mkdir(path.join(fixtureApp, "Contents", "Resources"), { recursive: true });
  await cp(
    path.join(sourceApp, "Contents", "Info.plist"),
    path.join(fixtureApp, "Contents", "Info.plist"),
  );
  await cp(
    path.join(sourceResources, "app.asar"),
    path.join(fixtureApp, "Contents", "Resources", "app.asar"),
  );
  await cp(
    path.join(sourceResources, "ion-dist"),
    path.join(fixtureApp, "Contents", "Resources", "ion-dist"),
    { recursive: true },
  );

  const marker = await patchAppBundle(fixtureApp);
  assert.ok(marker.asarMatches > 0);
  assert.ok(marker.frontendMatches > 0);

  const verified = await verifyAppBundle(fixtureApp, { verifySignature: false });
  assert.equal(verified.headerHashValid, true);
  assert.equal(verified.remainingAsarMatches, 0);
  assert.equal(verified.remainingFrontendMatches, 0);
  assert.deepEqual(verified.asarIntegrityFailures, []);

  const patchedArchive = await readFile(
    path.join(fixtureApp, "Contents", "Resources", "app.asar"),
  );
  assert.equal(patchedArchive.toString("latin1").includes(PATCH_REASON), false);
  assert.equal(verifyAsarBuffer(patchedArchive).failures.length, 0);
  assert.match(asarHeaderHash(patchedArchive), /^[a-f0-9]{64}$/);

  await writeFile(path.join(tempRoot, "result.txt"), "ok\n");
  console.log(
    JSON.stringify(
      {
        ok: true,
        claudeVersion: detected.version,
        detectedAsarMatches: detected.asarMatches,
        detectedFrontendMatches: detected.frontendMatches,
        patchedAsarFiles: marker.asarFiles,
        checkedAsarFiles: verified.checkedAsarFiles,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}

