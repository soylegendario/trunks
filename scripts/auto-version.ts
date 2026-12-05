import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

export function calculateReleaseVersion(
  configuredMajor: number,
  currentVersion: string,
  latestTag: string | null,
): { version: string; baseline: boolean } {
  const current = parseVersion(currentVersion);
  if (!current) throw new Error(`Invalid current version: ${currentVersion}`);
  if (!Number.isSafeInteger(configuredMajor) || configuredMajor < 0) {
    throw new Error("release-major must contain a non-negative integer");
  }

  if (!latestTag) {
    if (configuredMajor < current.major) {
      throw new Error("release-major cannot be lower than the current version before the first tag");
    }
    if (configuredMajor > current.major) {
      return { version: `${configuredMajor}.0.0`, baseline: false };
    }
    return { version: current.value, baseline: true };
  }

  const latest = parseVersion(latestTag.replace(/^v/, ""));
  if (!latest) throw new Error(`Invalid latest version tag: ${latestTag}`);
  if (current.value !== latest.value) {
    throw new Error(`Manifest version ${current.value} does not match latest tag ${latestTag}`);
  }
  if (configuredMajor < latest.major) {
    throw new Error("release-major cannot be lower than the latest tagged major version");
  }

  if (configuredMajor > latest.major) {
    return { version: `${configuredMajor}.0.0`, baseline: false };
  }
  return { version: `${latest.major}.${latest.minor + 1}.0`, baseline: false };
}

async function getCurrentVersion(): Promise<string> {
  const [packageJsonText, packageLockText, cargoText, tauriText] = await Promise.all([
    readFile(path.join(root, "package.json"), "utf8"),
    readFile(path.join(root, "package-lock.json"), "utf8"),
    readFile(path.join(root, "src-tauri/Cargo.toml"), "utf8"),
    readFile(path.join(root, "src-tauri/tauri.conf.json"), "utf8"),
  ]);
  const packageJson = JSON.parse(packageJsonText) as { version?: string };
  const packageLock = JSON.parse(packageLockText) as {
    version?: string;
    packages?: { ""?: { version?: string } };
  };
  const cargoVersion = /^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(cargoText)?.[1];
  const tauriVersion = (JSON.parse(tauriText) as { version?: string }).version;
  const versions = [
    packageJson.version,
    packageLock.version,
    packageLock.packages?.[""]?.version,
    cargoVersion,
    tauriVersion,
  ];
  if (versions.some((version) => !version) || new Set(versions).size !== 1) {
    throw new Error("Version manifests are missing a version or are out of sync");
  }
  return versions[0]!;
}

async function calculate(): Promise<void> {
  const configuredMajorText = (await readFile(path.join(root, "release-major"), "utf8")).trim();
  if (!/^(0|[1-9]\d*)$/.test(configuredMajorText)) {
    throw new Error("release-major must contain only a non-negative integer");
  }
  const configuredMajor = Number(configuredMajorText);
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
  const result = calculateReleaseVersion(configuredMajor, currentVersion, latestTag?.slice(1) ?? null);
  const alreadyTagged = latestTag !== null && execFileSync("git", ["rev-parse", `${latestTag}^{commit}`], {
    cwd: root,
    encoding: "utf8",
  }).trim() === execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

  process.stdout.write(`version=${result.version}\nbaseline=${result.baseline}\nskip=${alreadyTagged}\n`);
}

async function applyVersion(version: string): Promise<void> {
  if (!parseVersion(version)) throw new Error(`Invalid version: ${version}`);
  const configuredMajor = Number((await readFile(path.join(root, "release-major"), "utf8")).trim());
  if (parseVersion(version)!.major !== configuredMajor) {
    throw new Error("The requested version major does not match release-major");
  }

  const packageJsonPath = path.join(root, "package.json");
  const packageLockPath = path.join(root, "package-lock.json");
  const cargoPath = path.join(root, "src-tauri/Cargo.toml");
  const tauriPath = path.join(root, "src-tauri/tauri.conf.json");
  const [packageJsonText, packageLockText, cargoText, tauriText] = await Promise.all([
    readFile(packageJsonPath, "utf8"),
    readFile(packageLockPath, "utf8"),
    readFile(cargoPath, "utf8"),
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
    writeFile(tauriPath, `${JSON.stringify(tauriConfig, null, 2)}\n`),
  ]);
}

async function main(): Promise<void> {
  const [command, version] = process.argv.slice(2);
  if (command === "calculate") return calculate();
  if (command === "apply" && version) return applyVersion(version);
  throw new Error("Usage: auto-version.ts calculate | apply <version>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}