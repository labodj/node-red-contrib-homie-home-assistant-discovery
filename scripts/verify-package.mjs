#!/usr/bin/env node
import { execFile } from "node:child_process";
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
const run = async (command, args, options = {}) => {
  try {
    return await execFileAsync(command, args, {
      cwd: root,
      maxBuffer: 1024 * 1024 * 16,
      ...options,
    });
  } catch (error) {
    const stderr = error.stderr ? `\n${error.stderr}` : "";
    const stdout = error.stdout ? `\n${error.stdout}` : "";
    throw new Error(`${command} ${args.join(" ")} failed.${stdout}${stderr}`, { cause: error });
  }
};

const pack = async (cwd, destination) => {
  const { stdout } = await run(npmBin, ["pack", "--json", "--pack-destination", destination], {
    cwd,
  });
  const packResult = JSON.parse(stdout);
  const [entry] = Array.isArray(packResult) ? packResult : Object.values(packResult);
  return join(destination, entry.filename);
};

const main = async () => {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 1 && args[0] === "--with-local-core")) {
    throw new Error("Usage: verify-package.mjs [--with-local-core]");
  }
  const tempRoot = await mkdtemp(join(tmpdir(), "node-red-homie-ha-discovery-package-"));
  try {
    const packagesDir = join(tempRoot, "packages");
    const consumerDir = join(tempRoot, "consumer");
    await mkdir(packagesDir);
    await mkdir(consumerDir);

    const wrapperTarball = await pack(root, packagesDir);
    const manifest = await run(
      process.execPath,
      ["scripts/verify-package-contents.mjs", "--with-doc-links"],
      {
        env: { ...process.env, LSH_PACKAGE_ARCHIVE: wrapperTarball },
      },
    );
    process.stdout.write(manifest.stdout);

    const tarballs = [wrapperTarball];
    if (args.includes("--with-local-core")) {
      const coreRoot = resolve(root, "../homie-home-assistant-discovery");
      const core = JSON.parse(await readFile(join(coreRoot, "package.json"), "utf8"));
      const wrapper = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
      if (core.version !== wrapper.dependencies["homie-home-assistant-discovery"]) {
        throw new Error("The sibling core version must match the wrapper dependency.");
      }
      await access(join(coreRoot, "dist", "index.js"));
      tarballs.push(await pack(coreRoot, packagesDir));
    }

    await writeFile(join(consumerDir, "package.json"), JSON.stringify({ private: true }, null, 2));
    await run(npmBin, ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...tarballs], {
      cwd: consumerDir,
    });

    await access(
      join(
        consumerDir,
        "node_modules",
        "node-red-contrib-homie-home-assistant-discovery",
        "dist",
        "homie-ha-discovery.html",
      ),
    );
    await run(
      process.execPath,
      [
        "--eval",
        `
          const register = require("node-red-contrib-homie-home-assistant-discovery");
          if (typeof register !== "function") throw new Error("missing Node-RED register export");
          if (typeof register.HomieHaDiscoveryNode !== "function") throw new Error("missing runtime export");
          if (process.argv[1] === "local" && Object.keys(require.cache).some(file => file.split(require("node:path").sep).includes("mqtt"))) {
            throw new Error("Computing subscriptions must not load MQTT.js");
          }
        `,
        args.includes("--with-local-core") ? "local" : "registry",
      ],
      { cwd: consumerDir },
    );

    if (process.env.LSH_PACKAGE_OUTPUT) {
      await mkdir(process.env.LSH_PACKAGE_OUTPUT, { recursive: true });
      await copyFile(
        wrapperTarball,
        join(process.env.LSH_PACKAGE_OUTPUT, basename(wrapperTarball)),
      );
    }
    console.log(`Verified local Node-RED package install from ${wrapperTarball}`);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
