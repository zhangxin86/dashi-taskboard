import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { access, lstat, mkdir, readFile, readlink, rm, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const home = homedir();
export const app = path.join(home, "Applications/Dashi Taskboard.app");
const contents = path.join(app, "Contents");
const resources = path.join(contents, "Resources");
const node = path.join(contents, "MacOS/node");
const injector = path.join(resources, "app/scripts/codex-injector.mjs");
const data = path.join(home, "Library/Application Support/Dashi Taskboard");
const runtime = path.join(data, "launcher-runtime.json");
const ready = path.join(data, "sidebar-ready.json");
const ctl = path.join(resources, "bin/taskctl");
export const owner = "zhangxin86/dashi-taskboard/mac-v1";
export const links = [
  [path.join(home, ".local/bin/taskctl"), ctl],
  ...["manage-taskboard", "track-project-progress"].map(name => [
    path.join(home, ".agents/skills", name), path.join(resources, "app/skills", name),
  ]),
];

async function optional(promise) {
  try { return await promise; } catch (e) { if (e.code !== "ENOENT") throw e; }
}

export async function installed() {
  const info = await optional(lstat(app));
  if (!info) return false;
  const manifest = await optional(readFile(path.join(resources, "dashi-install.json"), "utf8"));
  if (!info.isDirectory() || !manifest || JSON.parse(manifest).owner !== owner) {
    throw Error("Another application owns " + app);
  }
  return true;
}

export async function linkState(link, target) {
  const info = await optional(lstat(link));
  if (!info) return "missing";
  return info.isSymbolicLink() && await readlink(link) === target ? "ours" : "foreign";
}

export async function findCodex() {
  const candidates = process.env.DASHI_CODEX_APP ? [process.env.DASHI_CODEX_APP] :
    ["/Applications", path.join(home, "Applications")].flatMap(dir =>
      ["ChatGPT.app", "Codex.app"].map(name => path.join(dir, name)));
  for (const candidate of candidates) {
    const executable = path.join(candidate, "Contents/MacOS", path.basename(candidate, ".app"));
    if (await optional(lstat(executable))) return { candidate, executable };
  }
  throw Error("请先安装 Codex 桌面应用，找不到 ChatGPT.app 或 Codex.app。");
}

function processes() {
  let output;
  try {
    output = execFileSync("/bin/ps", ["-ww", "-axo", "pid=,command="],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  } catch {
    throw Error("无法核对现有进程。请在允许检查本机进程的终端运行，避免重复启动。");
  }
  return output.split("\n")
    .map(line => line.match(/^\s*(\d+)\s+(.+)$/)).filter(Boolean)
    .map(([, pid, command]) => ({ pid: Number(pid), command }));
}

export function active(list = processes()) {
  return list.find(p => p.command.startsWith(node + " " + injector + " --launch "));
}

async function freePort() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return String(port);
}

async function checkFiles() {
  if (!await installed()) throw Error("No Dashi Taskboard installation");
  for (const [link, target] of links) {
    if (await linkState(link, target) !== "ours") throw Error("Check " + link);
    await access(target === ctl ? target : path.join(target, "SKILL.md"));
  }
  await Promise.all([node, injector, path.join(resources, "app/dist/web/index.html"),
    path.join(resources, "app/inject/codex-taskboard.user.js")].map(f => access(f)));
}

async function checkRuntime(pid) {
  const descriptor = JSON.parse(await optional(readFile(runtime, "utf8")) || "null");
  if (!descriptor || descriptor.pid !== pid) return "starting";
  const url = new URL(descriptor.url);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1") throw Error("Unexpected launcher origin");
  const health = await fetch(url.origin + "/health", {
    headers: { "x-codex-taskboard-challenge": randomBytes(32).toString("hex") },
    signal: AbortSignal.timeout(2500),
  });
  const body = await health.json();
  if (body.status !== "ok" || body.product !== "codex-taskboard") throw Error("Health check failed");
  const result = execFileSync(ctl, ["project", "list", "--json"],
    { encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"] });
  if (!Array.isArray(JSON.parse(result).projects)) throw Error("taskctl project list failed");
  const status = JSON.parse(await optional(readFile(ready, "utf8")) || "null");
  return status?.pid === pid && status.frameReady && status.entryMounted && status.frameLoaded
    ? "sidebar_verified" : "service_only";
}

async function main(action) {
  if (action === "uninstall") {
    if (!await installed()) return;
    if (active()) throw Error("请先正常退出由 Dashi 启动的 Codex，卸载不会强制退出。");
    for (const [link, target] of links) {
      if (await linkState(link, target) === "ours") await unlink(link);
    }
    await rm(app, { recursive: true });
    console.log("已卸载。保留看板数据和附件于 " + data);
    return;
  }
  await checkFiles();
  const { candidate, executable } = await findCodex();
  const list = processes();
  const running = active(list);
  if (action === "doctor") {
    const status = running ? await checkRuntime(running.pid) : "installed_not_running";
    console.log(JSON.stringify({ status, files: true, codex: candidate, app }));
    if (status !== "sidebar_verified") process.exitCode = 2;
    return;
  }
  if (action !== "open") throw Error("Expected open, doctor or uninstall");
  if (running) {
    if (await checkRuntime(running.pid) === "starting") {
      throw Error("Dashi 正在启动或退出，请稍后再打开。");
    }
    process.kill(running.pid, "SIGUSR2");
    console.log("Reused Dashi Taskboard");
    return;
  }
  if (list.some(p => p.command === executable || p.command.startsWith(executable + " "))) {
    console.log("restart_required · 已安装。请保存工作，正常退出 Codex 后打开 " + app);
    return;
  }

  await mkdir(data, { recursive: true, mode: 0o700 });
  await optional(unlink(ready));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !key.startsWith("CODEX_TASKBOARD_") && key !== "NODE_OPTIONS" && key !== "NODE_PATH"));
  const child = spawn(node, [injector, "--launch", "--watch", "--open", "--cdp-pipe", "--app-path", candidate], {
    cwd: resources, detached: true, stdio: "ignore",
    env: {
      ...env,
      CODEX_TASKBOARD_PORT: await freePort(),
      CODEX_TASKBOARD_HOST: "127.0.0.1",
      CODEX_TASKBOARD_DATA_DIR: data,
      CODEX_TASKBOARD_RUNTIME_FILE: runtime,
      CODEX_TASKBOARD_CODEX_PROFILE: path.join(data, "Codex Profile"),
      CODEX_TASKBOARD_SIDEBAR_STATUS: ready,
    },
  });
  await once(child, "spawn");
  child.unref();
  // A fresh profile can take more than a minute to initialize.
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode) throw Error("Launcher exited before the panel opened");
    if (await optional(lstat(ready)) && await checkRuntime(child.pid) === "sidebar_verified") {
      console.log("sidebar_verified · 已验证本机服务、taskctl、侧栏入口和内嵌看板");
      return;
    }
    await sleep(400);
  }
  console.log("sidebar_unverified · 请检查 Codex 登录和侧栏，再运行 bash install.sh doctor");
  process.exitCode = 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv[2] || "open").catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
