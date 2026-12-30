import { readFile, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveBoardParent } from "./board-workspaces.mjs";

// Check the local registry again before scheduling, including restored policies.
export async function checkBoardWorkspace(request) {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  const state = JSON.parse(await readFile(path.join(home, ".codex-global-state.json"), "utf8"));
  const entries = Object.entries(state["local-projects"] ?? {});
  const roots = Object.fromEntries(entries.map(([id, p]) => [id, p?.rootPaths?.[0]]));
  const child = request.workspacePath;
  const match = resolveBoardParent(child, entries.map(([id]) => ({ id })), roots);
  if (!match || match.id !== request.codexProjectId || match.root !== request.workspaceRoot
      || request.codexHostId !== "local" || request.codexProjectKind !== "local"
      || await realpath(child) !== child || !(await stat(child)).isDirectory()) {
    throw new Error("看板目录与本机 Codex 父项目不匹配，已停止自动认领。");
  }
}
