import { execFile, execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { active, app, findCodex, installed, links, linkState, owner } from "./mac-launcher.mjs";

async function preflight() {
  await findCodex();
  const exists = await installed();
  if (active()) throw Error("请先正常退出由 Dashi 启动的 Codex，再更新。");
  for (const [link, target] of links) {
    if (await linkState(link, target) === "foreign") {
      throw Error("保留已有安装，未覆盖 " + link + "。请确认需要使用哪个版本。");
    }
  }
  return exists;
}

// A request from a running Codex window may have to wait for a user restart.
// Exercise the actual staged HTTP service, web bundle and CLI before replacing anything.
async function verifyPackage(contents) {
  const code = path.join(contents, "Resources/app");
  const scratch = path.resolve(".install-check");
  const token = randomUUID();
  const { createTaskboardServer } = await import(pathToFileURL(path.join(code, "server/app.mjs")));
  const server = createTaskboardServer({
    dataDirectory: scratch, instanceToken: token, instanceSecret: randomBytes(32).toString("hex"),
    codexStatePath: path.join(scratch, "empty.json"), processEnv: {},
  });
  try {
    const { port } = await server.listen({ host: "127.0.0.1", port: 0 });
    const url = `http://127.0.0.1:${port}/${token}`;
    const page = await fetch(url + "/", { signal: AbortSignal.timeout(5000) });
    if (!page.ok || !(await page.text()).includes('id="root"')) throw Error("Packaged UI unavailable");
    const file = path.join(scratch, "launcher-runtime.json");
    await writeFile(file, JSON.stringify({ version: 1, pid: process.pid, url }), { mode: 0o600 });
    const { stdout } = await promisify(execFile)(path.join(contents, "MacOS/node"),
      [path.join(code, "cli/taskctl.mjs"), "--runtime-file", file, "--json", "project", "list"],
      { env: { HOME: scratch, PATH: "/usr/bin:/bin" }, timeout: 10000 });
    if (!Array.isArray(JSON.parse(stdout).projects)) throw Error("Packaged taskctl unavailable");
    console.log("package_verified · 临时服务、页面和 taskctl 检查通过");
  } finally {
    await server.close();
  }
}

async function stage(contents) {
  const bin = path.join(contents, "MacOS");
  const resources = path.join(contents, "Resources");
  await mkdir(bin, { recursive: true });
  await rename("src-tauri/resources", resources);
  await mkdir(path.join(resources, "bin"));
  await copyFile(process.execPath, path.join(bin, "node"));
  await copyFile("../node/LICENSE", path.join(resources, "Node-LICENSE"));
  await copyFile("LICENSE", path.join(resources, "LICENSE"));
  await copyFile("src-tauri/icons/icon.icns", path.join(resources, "icon.icns"));
  const version = JSON.parse(await readFile("package.json", "utf8")).version;
  await writeFile(path.join(resources, "dashi-install.json"), JSON.stringify({ owner, version }));
  await writeFile(path.join(contents, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Dashi</string>
<key>CFBundleIdentifier</key><string>com.zhangxin86.dashi-taskboard</string>
<key>CFBundleName</key><string>Dashi Taskboard</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
`);
  await writeFile(path.join(bin, "Dashi"), `#!/bin/sh
set -eu
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
exec "$here/node" "$here/../Resources/app/scripts/mac-launcher.mjs" "$@"
`, { mode: 0o755 });
  await writeFile(path.join(resources, "bin/taskctl"), `#!/bin/sh
set -eu
unset CODEX_TASKBOARD_URL CODEX_TASKBOARD_COMPANION_URL
export CODEX_TASKBOARD_RUNTIME_FILE="$HOME/Library/Application Support/Dashi Taskboard/launcher-runtime.json"
contents="$HOME/Applications/Dashi Taskboard.app/Contents"
exec "$contents/MacOS/node" "$contents/Resources/app/cli/taskctl.mjs" "$@"
`, { mode: 0o755 });
  execFileSync("/usr/bin/plutil", ["-lint", path.join(contents, "Info.plist")]);
  execFileSync(path.join(bin, "node"), ["--check", path.join(resources, "app/scripts/codex-injector.mjs")]);
}

async function install() {
  const exists = await preflight();
  if (process.argv[2] === "preflight") return;
  await mkdir(path.dirname(app), { recursive: true });
  const tmp = await mkdtemp(path.join(path.dirname(app), ".dashi-"));
  const next = path.join(tmp, "Dashi Taskboard.app");
  const backup = path.join(tmp, "previous.app");
  const created = [];
  let moved = false, replaced = false;
  try {
    await stage(path.join(next, "Contents"));
    await verifyPackage(path.join(next, "Contents"));
    if (exists !== await preflight()) throw Error("Installation changed during build");
    if (exists) {
      await rename(app, backup);
      moved = true;
    }
    await rename(next, app);
    replaced = true;
    for (const [link, target] of links) {
      if (await linkState(link, target) === "ours") continue;
      await mkdir(path.dirname(link), { recursive: true });
      await symlink(target, link);
      created.push(link);
    }
  } catch (error) {
    for (const link of created) await unlink(link);
    if (replaced) await rename(app, next);
    if (moved) await rename(backup, app);
    await rm(tmp, { recursive: true });
    throw error;
  }
  await rm(tmp, { recursive: true });
  console.log((exists ? "Updated " : "Installed ") + app);
  execFileSync(path.join(app, "Contents/MacOS/Dashi"), ["open"], { stdio: "inherit" });
}

install().catch(error => {
  if (!error.status) console.error(error.message);
  process.exitCode = error.status || 1;
});
