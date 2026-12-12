import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// AUTO_VERSION_ROOT lets CI verify a checkout other than the one holding this script (release dry runs).
const root = process.env.AUTO_VERSION_ROOT
  ? path.resolve(process.env.AUTO_VERSION_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface Version {
  major: number;
  minor: number;
  patch: number;
  value: string;
}

export function parseVersion(value: string): Version | null {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match) return null;

  const [, major, minor, patch] = match;
  const parsed = [Number(major), Number(minor), Number(patch)];
  if (parsed.some((part) => !Number.isSafeInteger(part))) return null;
  return {
    major: parsed[0],
    minor: parsed[1],
    patch: parsed[2],
    value,
  };
}

export type Bump = "major" | "minor" | "patch" | null;

const bumpRank: Record<Exclude<Bump, null>, number> = { patch: 1, minor: 2, major: 3 };

/** Highest bump implied by Conventional Commit messages; null when none is releasable. */
export function determineBump(messages: string[]): Bump {
  let result: Bump = null;
  for (const message of messages) {
    const subject = message.trim().split("\n", 1)[0] ?? "";
    const header = /^(\w+)(?:\([^)]*\))?(!)?:\s/.exec(subject);
    if (!header) continue;
    const [, type, bang] = header;
    let bump: Bump = null;
    if (bang || /^BREAKING[ -]CHANGE:/m.test(message)) bump = "major";
    else if (type === "feat") bump = "minor";
    else if (type === "fix" || type === "perf" || type === "refactor") bump = "patch";
    if (bump && (!result || bumpRank[bump] > bumpRank[result])) result = bump;
  }
  return result;
}

export function nextVersion(current: Version, bump: Exclude<Bump, null>): string {
  if (bump === "major") return `${current.major + 1}.0.0`;
  if (bump === "minor") return `${current.major}.${current.minor + 1}.0`;
  return `${current.major}.${current.minor}.${current.patch + 1}`;
}

export function calculateReleaseVersion(
  currentVersion: string,
  latestTag: string | null,
  commitMessages: string[],
): { version: string; baseline: boolean; skip: boolean } {
  const current = parseVersion(currentVersion);
  if (!current) throw new Error(`Invalid current version: ${currentVersion}`);

  if (!latestTag) return { version: current.value, baseline: true, skip: false };

  const latest = parseVersion(latestTag.replace(/^v/, ""));
  if (!latest) throw new Error(`Invalid latest version tag: ${latestTag}`);
  if (current.value !== latest.value) {
    throw new Error(`Manifest version ${current.value} does not match latest tag ${latestTag}`);
  }

  const bump = determineBump(commitMessages);
  if (!bump) return { version: latest.value, baseline: false, skip: true };
  return { version: nextVersion(latest, bump), baseline: false, skip: false };
}

/** Returns the version a release tag stands for, or throws when it is malformed or differs from the manifests. */
export function verifyTag(tag: string, manifestVersion: string): string {
  if (!tag.startsWith("v") || !parseVersion(tag.slice(1))) {
    throw new Error(`Invalid release tag: ${tag}`);
  }
  const version = tag.slice(1);
  if (version !== manifestVersion) {
    throw new Error(`Release tag ${tag} does not match manifest version ${manifestVersion}`);
  }
  return version;
}

const cargoLockEntry = /(\[\[package\]\]\r?\nname = "trunks"\r?\nversion = ")([^"]+)(")/;

export function replaceCargoLockVersion(cargoLockText: string, version: string): string {
  if (!cargoLockEntry.test(cargoLockText)) {
    throw new Error("Could not find the trunks package in Cargo.lock");
  }
  return cargoLockText.replace(cargoLockEntry, `$1${version}$3`);
}

async function getCurrentVersion(): Promise<string> {
  const [packageJsonText, packageLockText, cargoText, cargoLockText, tauriText] = await Promise.all([
    readFile(path.join(root, "package.json"), "utf8"),
    readFile(path.join(root, "package-lock.json"), "utf8"),
    readFile(path.join(root, "src-tauri/Cargo.toml"), "utf8"),
    readFile(path.join(root, "src-tauri/Cargo.lock"), "utf8"),
    readFile(path.join(root, "src-tauri/tauri.conf.json"), "utf8"),
  ]);
  const packageJson = JSON.parse(packageJsonText) as { version?: string };
  const packageLock = JSON.parse(packageLockText) as {
    version?: string;
    packages?: { ""?: { version?: string } };
  };
  const cargoVersion = /^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(cargoText)?.[1];
  const cargoLockVersion = cargoLockEntry.exec(cargoLockText)?.[2];
  const tauriVersion = (JSON.parse(tauriText) as { version?: string }).version;
  const versions = [
    packageJson.version,
    packageLock.version,
    packageLock.packages?.[""]?.version,
    cargoVersion,
    cargoLockVersion,
    tauriVersion,
  ];
  if (versions.some((version) => !version) || new Set(versions).size !== 1) {
    throw new Error("Version manifests are missing a version or are out of sync");
  }
  return versions[0]!;
}

async function calculate(): Promise<void> {
  const currentVersion = await getCurrentVersion();
  const tags = execFileSync("git", ["tag", "--list", "v*"], { cwd: root, encoding: "utf8" })
    .trim()
    .split("\n")
    .filter((tag) => parseVersion(tag.replace(/^v/, "")) !== null);
  const latestTag = tags.sort((left, right) => {
    const a = parseVersion(left.replace(/^v/, ""))!;
    const b = parseVersion(right.replace(/^v/, ""))!;
    return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
  }).at(-1) ?? null;
  const messages = latestTag
    ? execFileSync("git", ["log", `${latestTag}..HEAD`, "--format=%B%x1e"], { cwd: root, encoding: "utf8" })
        .split("\x1e")
        .map((message) => message.trim())
        .filter(Boolean)
    : [];
  const result = calculateReleaseVersion(currentVersion, latestTag?.slice(1) ?? null, messages);

  process.stdout.write(`version=${result.version}\nbaseline=${result.baseline}\nskip=${result.skip}\n`);
}

async function applyVersion(version: string): Promise<void> {
  if (!parseVersion(version)) throw new Error(`Invalid version: ${version}`);
  const packageJsonPath = path.join(root, "package.json");
  const packageLockPath = path.join(root, "package-lock.json");
  const cargoPath = path.join(root, "src-tauri/Cargo.toml");
  const cargoLockPath = path.join(root, "src-tauri/Cargo.lock");
  const tauriPath = path.join(root, "src-tauri/tauri.conf.json");
  const [packageJsonText, packageLockText, cargoText, cargoLockText, tauriText] = await Promise.all([
    readFile(packageJsonPath, "utf8"),
    readFile(packageLockPath, "utf8"),
    readFile(cargoPath, "utf8"),
    readFile(cargoLockPath, "utf8"),
    readFile(tauriPath, "utf8"),
  ]);
  const packageJson = JSON.parse(packageJsonText) as { version: string };
  const packageLock = JSON.parse(packageLockText) as {
    version: string;
    packages: { "": { version: string } };
  };
  const tauriConfig = JSON.parse(tauriText) as { version: string };
  packageJson.version = version;
  packageLock.version = version;
  packageLock.packages[""].version = version;
  tauriConfig.version = version;
  const updatedCargo = cargoText.replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`);
  if (updatedCargo === cargoText) throw new Error("Could not find the Cargo package version");

  await Promise.all([
    writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`),
    writeFile(packageLockPath, `${JSON.stringify(packageLock, null, 2)}\n`),
    writeFile(cargoPath, updatedCargo),
    writeFile(cargoLockPath, replaceCargoLockVersion(cargoLockText, version)),
    writeFile(tauriPath, `${JSON.stringify(tauriConfig, null, 2)}\n`),
  ]);
}

async function main(): Promise<void> {
  const [command, version] = process.argv.slice(2);
  if (command === "calculate") return calculate();
  if (command === "verify" && version) {
    verifyTag(version, await getCurrentVersion());
    return;
  }
  if (command === "apply" && version) return applyVersion(version);
  throw new Error("Usage: auto-version.ts calculate | apply <version> | verify <tag>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}