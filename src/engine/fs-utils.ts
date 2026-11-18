import { realpath } from "node:fs/promises";
import { resolve } from "node:path";

/** Resolves symlinks when possible, like `Path.resolve()` in the Python engine. */
export async function canonicalPath(path: string): Promise<string> {
  return realpath(path).catch(() => resolve(path));
}
