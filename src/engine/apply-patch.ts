/** Parses a Codex `apply_patch` tool input into added file lines. */
export function parseApplyPatch(text: string): Array<[file: string, line: string]> {
  const added: Array<[file: string, line: string]> = [];
  let currentFile: string | null = null;
  let inPatch = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\n$/, "");
    if (line.startsWith("*** Begin Patch")) {
      inPatch = true;
      currentFile = null;
      continue;
    }
    if (line.startsWith("*** End Patch")) {
      inPatch = false;
      currentFile = null;
      continue;
    }
    if (!inPatch) continue;
    if (line.startsWith("*** Add File: ") || line.startsWith("*** Update File: ")) {
      currentFile = line.split(":").slice(1).join(":").trim();
      continue;
    }
    if (line.startsWith("*** Delete File: ")) {
      currentFile = null;
      continue;
    }
    if (line.startsWith("*** Move to: ")) {
      currentFile = line.split(":").slice(1).join(":").trim();
      continue;
    }
    if (line.startsWith("@@")) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) {
      if (currentFile !== null) added.push([currentFile, line.slice(1)]);
    }
  }

  return added;
}
