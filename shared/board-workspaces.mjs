// Match a local board's configured directory to a *unique* live parent.
// Exact matches stay on the existing path. Never infer from the board name.
export function resolveBoardParent(child, projects, roots) {
  if (!child?.startsWith("/") || child.slice(1).split("/").some(p => !p || p === ".." || p === ".")) {
    return undefined;
  }
  const entries = Object.entries(roots);
  if (entries.some(([, root]) => child === root)) return undefined;
  const candidates = entries.filter(([, root]) => typeof root === "string" &&
    root.startsWith("/") && root !== "/" && child.startsWith(root + "/"));
  if (!candidates.length) return undefined;
  // A registered direct parent takes precedence over more general roots.
  // Two registrations for that same parent remain ambiguous.
  const parent = child.slice(0, child.lastIndexOf("/"));
  const direct = candidates.filter(([, root]) => root === parent);
  const matches = direct.length ? direct : candidates;
  if (matches.length !== 1) return null;
  const [id, root] = matches[0];
  const project = projects.find(p => p.id === id);
  if (!project || project.projectKind === "remote" || (project.hostId && project.hostId !== "local")
      || (project.workspacePath && project.workspacePath !== root)) return null;
  return { id, root };
}
