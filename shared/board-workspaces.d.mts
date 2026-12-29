export function resolveBoardParent(
  child: string | null | undefined,
  projects: ReadonlyArray<{ id: string; projectKind?: string; hostId?: string; workspacePath?: string | null }>,
  roots: Readonly<Record<string, string>>,
): { id: string; root: string } | null | undefined;
