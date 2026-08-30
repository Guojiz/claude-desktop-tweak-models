#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  access,
  mkdir,
  readFile,
  readdir,
  rename,
  writeFile,
} from "node:fs/promises";
import { constants as fsConstants, existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PATCH_REASON =
  "expected a gateway model route referencing an Anthropic model (e.g. claude-sonnet-4-5, anthropic/claude-*). Name routes to match the underlying model.";

const MANAGED_MARKER = ".claude-tweak-models.json";
const BLOCK_SIZE = 4 * 1024 * 1024;
const DEFAULT_SOURCE = "/Applications/Claude.app";
const DEFAULT_TARGET = path.join(homedir(), "Applications", "Claude Tweak Models.app");

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: options.capture === false ? "inherit" : ["ignore", "pipe", "pipe"],
    ...options,
  });
}

async function assertFile(filePath, description) {
  try {
    await access(filePath, fsConstants.R_OK);
  } catch {
    throw new Error(`${description} was not found or is not readable: ${filePath}`);
  }
}

async function listFiles(root, predicate = () => true) {
  const results = [];
  if (!existsSync(root)) return results;
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) results.push(...(await listFiles(fullPath, predicate)));
    else if (entry.isFile() && predicate(fullPath)) results.push(fullPath);
  }
  return results;
}

export function readAsarHeaderFromBuffer(archive) {
  if (archive.length < 16) throw new Error("ASAR archive is too small.");
  const headerSize = archive.readUInt32LE(4);
  if (headerSize < 8 || headerSize > archive.length - 8) {
    throw new Error(`Invalid ASAR header size: ${headerSize}`);
  }
  const headerPickle = archive.subarray(8, 8 + headerSize);
  const jsonLength = headerPickle.readInt32LE(4);
  if (jsonLength < 2 || jsonLength > headerPickle.length - 8) {
    throw new Error(`Invalid ASAR JSON header length: ${jsonLength}`);
  }
  const headerString = headerPickle.subarray(8, 8 + jsonLength).toString("utf8");
  return {
    header: JSON.parse(headerString),
    headerString,
    headerSize,
    jsonLength,
    jsonOffset: 16,
    dataOffset: 8 + headerSize,
  };
}

function walkAsarFiles(directory, callback, parent = "") {
  for (const [name, entry] of Object.entries(directory.files || {})) {
    const archivePath = parent ? `${parent}/${name}` : name;
    if (entry.files) walkAsarFiles(entry, callback, archivePath);
    else callback(entry, archivePath);
  }
}

function integrityForBuffer(data, blockSize = BLOCK_SIZE) {
  const blocks = [];
  for (let offset = 0; offset < data.length; offset += blockSize) {
    blocks.push(sha256(data.subarray(offset, Math.min(offset + blockSize, data.length))));
  }
  if (data.length === 0) blocks.push(sha256(data));
  return { algorithm: "SHA256", hash: sha256(data), blockSize, blocks };
}

export function asarHeaderHash(archive) {
  return sha256(Buffer.from(readAsarHeaderFromBuffer(archive).headerString, "utf8"));
}

function asarValidationRegex() {
  return new RegExp(
    `function\\s+([A-Za-z_$][\\w$]*)\\(([A-Za-z_$][\\w$]*)\\)\\{return\\s+` +
      `[A-Za-z_$][\\w$]*\\(\\2\\)\\?\\{ok:!0\\}:\\{ok:!1,reason:([\"\\x60])` +
      `${escapeRegex(PATCH_REASON)}\\3\\}\\}`,
    "g",
  );
}

function frontendValidationRegex() {
  return new RegExp(
    `case\"gateway\":case\"mantle\":return function\\(([A-Za-z_$][\\w$]*)\\)` +
      `\\{return [A-Za-z_$][\\w$]*\\(\\1\\)\\?\\{ok:!0\\}:\\{ok:!1,reason:\"` +
      `${escapeRegex(PATCH_REASON)}\"\\}\\}\\([A-Za-z_$][\\w$]*\\)`,
    "g",
  );
}

function countMatches(text, regex) {
  return [...text.matchAll(regex)].length;
}

export function patchAsarBuffer(originalArchive) {
  const before = readAsarHeaderFromBuffer(originalArchive);
  const originalText = originalArchive.toString("latin1");
  const regex = asarValidationRegex();
  const matches = [...originalText.matchAll(regex)];
  if (matches.length === 0) {
    throw new Error(
      originalText.includes(PATCH_REASON)
        ? "app.asar contains the validation text, but this Claude build uses an unknown function shape."
        : "No known Gateway / Mantle validation was found in app.asar.",
    );
  }

  const changedOffsets = [];
  let patchedText = originalText.replace(regex, (match, functionName, argumentName, _quote, offset) => {
    const replacement = `function ${functionName}(${argumentName}){return{ok:!0}}`;
    if (replacement.length > match.length) {
      throw new Error("The ASAR replacement is longer than the original validation function.");
    }
    changedOffsets.push(offset);
    return replacement.padEnd(match.length, " ");
  });
  let archive = Buffer.from(patchedText, "latin1");
  if (archive.length !== originalArchive.length) {
    throw new Error("ASAR patch changed the archive byte length; refusing to continue.");
  }

  const changedFiles = [];
  walkAsarFiles(before.header, (entry, archivePath) => {
    if (entry.offset === undefined || entry.unpacked) return;
    const start = before.dataOffset + Number(entry.offset);
    const end = start + Number(entry.size);
    if (!changedOffsets.some((offset) => offset >= start && offset < end)) return;
    const fileData = archive.subarray(start, end);
    entry.integrity = integrityForBuffer(fileData, entry.integrity?.blockSize || BLOCK_SIZE);
    changedFiles.push(archivePath);
  });

  if (changedFiles.length === 0) {
    throw new Error("Patched bytes could not be mapped to ASAR file entries.");
  }

  const newHeaderString = JSON.stringify(before.header);
  if (Buffer.byteLength(newHeaderString) !== before.jsonLength) {
    throw new Error("Updating ASAR file integrity changed the header size; refusing to corrupt the archive.");
  }
  Buffer.from(newHeaderString, "utf8").copy(archive, before.jsonOffset);

  return {
    archive,
    matchCount: matches.length,
    changedFiles,
    headerHash: asarHeaderHash(archive),
  };
}

export function verifyAsarBuffer(archive) {
  const parsed = readAsarHeaderFromBuffer(archive);
  const failures = [];
  let checkedFiles = 0;
  walkAsarFiles(parsed.header, (entry, archivePath) => {
    if (entry.offset === undefined || entry.unpacked || !entry.integrity) return;
    const start = parsed.dataOffset + Number(entry.offset);
    const end = start + Number(entry.size);
    const data = archive.subarray(start, end);
    const expected = integrityForBuffer(data, entry.integrity.blockSize || BLOCK_SIZE);
    checkedFiles += 1;
    if (
      expected.hash !== entry.integrity.hash ||
      expected.blocks.length !== entry.integrity.blocks?.length ||
      expected.blocks.some((hash, index) => hash !== entry.integrity.blocks[index])
    ) {
      failures.push(archivePath);
    }
  });
  return { checkedFiles, failures, headerHash: asarHeaderHash(archive) };
}

function plistValue(infoPath, keyPath) {
  return run("/usr/libexec/PlistBuddy", ["-c", `Print ${keyPath}`, infoPath]).trim();
}

function setPlistValue(infoPath, keyPath, value) {
  run("/usr/libexec/PlistBuddy", ["-c", `Set ${keyPath} ${value}`, infoPath]);
}

function appPaths(appPath) {
  const contents = path.join(appPath, "Contents");
  const resources = path.join(contents, "Resources");
  return {
    appPath,
    contents,
    resources,
    info: path.join(contents, "Info.plist"),
    asar: path.join(resources, "app.asar"),
    ionDist: path.join(resources, "ion-dist"),
    marker: path.join(resources, MANAGED_MARKER),
  };
}

async function assertClaudeApp(appPath) {
  const paths = appPaths(appPath);
  await assertFile(paths.info, "Claude Info.plist");
  await assertFile(paths.asar, "Claude app.asar");
  const bundleId = plistValue(paths.info, ":CFBundleIdentifier");
  if (bundleId !== "com.anthropic.claudefordesktop") {
    throw new Error(`Unexpected bundle identifier: ${bundleId}`);
  }
  return paths;
}

export async function inspectApp(appPath) {
  const paths = await assertClaudeApp(appPath);
  const archive = await readFile(paths.asar);
  const ionFiles = await listFiles(paths.ionDist, (filePath) => filePath.endsWith(".js"));
  let frontendMatches = 0;
  const frontendTargets = [];
  for (const filePath of ionFiles) {
    const text = await readFile(filePath, "utf8");
    const count = countMatches(text, frontendValidationRegex());
    if (count) {
      frontendMatches += count;
      frontendTargets.push(path.relative(appPath, filePath));
    }
  }
  const asarMatches = countMatches(archive.toString("latin1"), asarValidationRegex());
  const computedHeaderHash = asarHeaderHash(archive);
  const storedHeaderHash = plistValue(
    paths.info,
    ":ElectronAsarIntegrity:Resources/app.asar:hash",
  );
  let signatureValid = false;
  try {
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", appPath]);
    signatureValid = true;
  } catch {
    signatureValid = false;
  }
  return {
    appPath,
    version: plistValue(paths.info, ":CFBundleShortVersionString"),
    asarMatches,
    frontendMatches,
    frontendTargets,
    headerHashValid: computedHeaderHash === storedHeaderHash,
    signatureValid,
    managedCopy: existsSync(paths.marker),
  };
}

export async function patchAppBundle(appPath) {
  const paths = await assertClaudeApp(appPath);
  if (path.resolve(appPath) === path.resolve(DEFAULT_SOURCE)) {
    throw new Error("Refusing to modify /Applications/Claude.app. Use the managed-copy install command.");
  }

  const archive = await readFile(paths.asar);
  const patchedAsar = patchAsarBuffer(archive);
  await writeFile(paths.asar, patchedAsar.archive);

  const ionFiles = await listFiles(paths.ionDist, (filePath) => filePath.endsWith(".js"));
  const frontendTargets = [];
  let frontendMatches = 0;
  for (const filePath of ionFiles) {
    const text = await readFile(filePath, "utf8");
    const regex = frontendValidationRegex();
    const count = countMatches(text, regex);
    if (!count) continue;
    await writeFile(
      filePath,
      text.replace(regex, 'case"gateway":case"mantle":return{ok:!0}'),
      "utf8",
    );
    frontendMatches += count;
    frontendTargets.push(path.relative(appPath, filePath));
  }
  if (frontendMatches === 0) {
    throw new Error("No known Gateway / Mantle validation was found in ion-dist.");
  }

  setPlistValue(
    paths.info,
    ":ElectronAsarIntegrity:Resources/app.asar:hash",
    patchedAsar.headerHash,
  );
  const marker = {
    tool: "claude-desktop-tweak-models",
    platform: "darwin",
    patchedAt: new Date().toISOString(),
    asarMatches: patchedAsar.matchCount,
    asarFiles: patchedAsar.changedFiles,
    frontendMatches,
    frontendTargets,
  };
  await writeFile(paths.marker, `${JSON.stringify(marker, null, 2)}\n`, "utf8");
  return marker;
}

export async function verifyAppBundle(appPath, { verifySignature = true } = {}) {
  const paths = await assertClaudeApp(appPath);
  const archive = await readFile(paths.asar);
  const asar = verifyAsarBuffer(archive);
  const storedHeaderHash = plistValue(
    paths.info,
    ":ElectronAsarIntegrity:Resources/app.asar:hash",
  );
  const inspection = await inspectApp(appPath);
  let signatureValid = inspection.signatureValid;
  if (!verifySignature) signatureValid = null;
  const ok =
    asar.failures.length === 0 &&
    asar.headerHash === storedHeaderHash &&
    inspection.asarMatches === 0 &&
    inspection.frontendMatches === 0 &&
    (signatureValid === null || signatureValid);
  return {
    ok,
    appPath,
    checkedAsarFiles: asar.checkedFiles,
    asarIntegrityFailures: asar.failures,
    headerHashValid: asar.headerHash === storedHeaderHash,
    signatureValid,
    remainingAsarMatches: inspection.asarMatches,
    remainingFrontendMatches: inspection.frontendMatches,
    managedCopy: inspection.managedCopy,
  };
}

async function collectSignableCode(root) {
  const binaries = [];
  const bundles = [];
  async function visit(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (/\.(?:app|framework|xpc|appex|bundle)$/.test(entry.name)) bundles.push(fullPath);
        await visit(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const handle = await import("node:fs/promises").then(({ open }) => open(fullPath, "r"));
      try {
        const magic = Buffer.alloc(4);
        const { bytesRead } = await handle.read(magic, 0, 4, 0);
        if (bytesRead !== 4) continue;
        const value = magic.readUInt32BE(0);
        if (
          new Set([
            0xfeedface,
            0xfeedfacf,
            0xcefaedfe,
            0xcffaedfe,
            0xcafebabe,
            0xbebafeca,
            0xcafebabf,
            0xbfbafeca,
          ]).has(value)
        ) {
          binaries.push(fullPath);
        }
      } finally {
        await handle.close();
      }
    }
  }
  await visit(root);
  return {
    binaries: binaries.sort((a, b) => b.length - a.length),
    bundles: bundles.filter((bundle) => bundle !== root).sort((a, b) => b.length - a.length),
  };
}

function signOne(target, entitlementsPath) {
  run("/usr/bin/codesign", [
    "--force",
    "--sign",
    "-",
    "--entitlements",
    entitlementsPath,
    // Do not preserve the original designated requirement or entitlements.
    // Anthropic's Team ID, application identifier, shared Keychain groups,
    // and restricted capabilities cannot be satisfied by an ad-hoc signature.
    // Keep only the Electron runtime entitlements from the local plist.
    "--preserve-metadata=identifier,flags,runtime",
    target,
  ]);
}

export async function signApp(appPath) {
  const entitlementsPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "adhoc-entitlements.plist",
  );
  await assertFile(entitlementsPath, "macOS ad-hoc entitlements plist");
  const { binaries, bundles } = await collectSignableCode(appPath);
  for (const binary of binaries) signOne(binary, entitlementsPath);
  for (const bundle of bundles) signOne(bundle, entitlementsPath);
  signOne(appPath, entitlementsPath);
  return { binaries: binaries.length, bundles: bundles.length };
}

export async function installManagedCopy(source, target) {
  await assertClaudeApp(source);
  if (existsSync(target)) {
    throw new Error(`Target already exists; it was not replaced: ${target}`);
  }
  await mkdir(path.dirname(target), { recursive: true });
  const staging = `${target}.installing-${process.pid}`;
  if (existsSync(staging)) {
    throw new Error(`Staging path already exists: ${staging}`);
  }
  console.log(`Copying Claude to managed app: ${target}`);
  // macOS framework bundles rely on relative symlinks. fs.cp() resolves those
  // links to absolute source paths unless configured very carefully, which can
  // make codesign treat framework contents as unsealed. ditto preserves the
  // bundle layout used by the installed application.
  run("/usr/bin/ditto", [source, staging], { capture: false });
  const marker = await patchAppBundle(staging);
  await signApp(staging);
  const verification = await verifyAppBundle(staging);
  if (!verification.ok) {
    throw new Error(`Managed app verification failed. Staging copy was kept at: ${staging}`);
  }
  await rename(staging, target);
  return { marker, verification: { ...verification, appPath: target } };
}

function parseArgs(argv) {
  const command = argv[0] && !argv[0].startsWith("-") ? argv.shift() : "detect";
  const options = { command, source: DEFAULT_SOURCE, target: DEFAULT_TARGET, json: false };
  while (argv.length) {
    const arg = argv.shift();
    if (arg === "--source") options.source = path.resolve(argv.shift());
    else if (arg === "--target" || arg === "--app") options.target = path.resolve(argv.shift());
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function printHelp() {
  console.log(`Claude Desktop Tweak Models for macOS

Usage:
  node macos/claude-tweak-models.mjs detect [--app /Applications/Claude.app]
  node macos/claude-tweak-models.mjs install [--source /Applications/Claude.app] [--target ~/Applications/Claude\\ Tweak\\ Models.app]
  node macos/claude-tweak-models.mjs verify [--app ~/Applications/Claude\\ Tweak\\ Models.app]

The install command never modifies /Applications/Claude.app. It creates and ad-hoc signs a managed copy.
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  let result;
  if (options.command === "detect") {
    const app = process.argv.includes("--app") || process.argv.includes("--target")
      ? options.target
      : options.source;
    result = await inspectApp(app);
  } else if (options.command === "install") {
    result = await installManagedCopy(options.source, options.target);
  } else if (options.command === "verify") {
    result = await verifyAppBundle(options.target);
  } else {
    throw new Error(`Unknown command: ${options.command}`);
  }
  console.log(options.json ? JSON.stringify(result) : JSON.stringify(result, null, 2));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  main().catch((error) => {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  });
}
