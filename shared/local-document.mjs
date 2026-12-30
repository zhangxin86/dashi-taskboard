import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { withoutTaskboardLauncherEnvironment } from "./codex-environment.mjs";

const run = promisify(execFile);
const documentTypes = new Set([".md", ".markdown", ".txt", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp"]);

export async function resolveLocalDocument(href, workspace, roots) {
  let filename;
  try {
    filename = decodeURIComponent(href.split(/[?#]/, 1)[0]).replace(/:\d+(?::\d+)?$/, "");
  } catch {
    throw new Error("文档链接的路径编码无效。");
  }
  if (!filename.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(filename)
      || filename.slice(1).split("/").some(part => !part || part.startsWith("."))) {
    throw new Error("文档链接需要使用项目内的完整文件路径。");
  }
  if (!documentTypes.has(path.extname(filename).toLowerCase())) {
    throw new Error("仅支持打开项目内的 Markdown、文本、PDF 和常用图片。");
  }
  // Derive the allowed directory from local registrations, never from the link.
  // A board in a child folder can share its registered parent's docs and output.
  if (!workspace || !path.isAbsolute(workspace)) throw new Error("此看板未关联本机项目。");
  const root = [workspace, path.dirname(workspace)].find(dir => dir !== "/" && roots.includes(dir));
  if (!root || !filename.startsWith(root + "/")) throw new Error("文档不在当前看板关联的 Codex 项目中。");
  const resolved = await realpath(filename).catch(() => null);
  if (!resolved) throw new Error("找不到文档，请检查文件是否已移动或删除。");
  if (resolved !== filename || await realpath(workspace) !== workspace || !(await stat(resolved)).isFile()) {
    throw new Error("只能打开当前项目内的普通文件，不支持目录和符号链接。");
  }
  return resolved;
}

export async function openLocalDocument({ href, projectId }, request) {
  if (process.platform !== "darwin" || (await request("/api/meta")).mode === "cloud") {
    throw new Error("此链接需要在本机 Mac 的本地看板中打开。");
  }
  const [{ projects }, { workspaces }] = await Promise.all([
    request("/api/projects"), request("/api/device-workspaces"),
  ]);
  const project = projects.find(p => p.id === projectId && p.source === "local");
  const filename = await resolveLocalDocument(href, project?.workspacePath, Object.values(workspaces));
  try {
    await run("/usr/bin/open", [filename], {
      env: withoutTaskboardLauncherEnvironment(process.env), timeout: 8_000,
    });
  } catch {
    throw new Error("Mac 无法打开此文档，请检查文件权限和默认打开应用。");
  }
  return { opened: true };
}
