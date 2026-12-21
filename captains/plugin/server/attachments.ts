import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  appendFile,
  constants,
  copyFile,
  mkdir,
  readFile,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  decodeUpload,
  imageTypeOf,
  MAX_ATTACHMENT_BYTES,
  shortAttachmentName,
  tooLargeMessage,
} from "../shared/attachments";

const run = promisify(execFile);
const NAME_LIMIT = 100;
const CAPTAIN_ID = /^[a-z0-9][a-z0-9-]*$/;

export interface SavedAttachment {
  path: string;
  name: string;
  size: number;
}

/** A file name that cannot leave its folder: no separators, no leading dots, bounded length. */
export function sanitizeName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[.-]+/, "")
    .replace(/-+$/, "");
  if (!cleaned) return "archivo";
  if (cleaned.length <= NAME_LIMIT) return cleaned;
  const ext = path.extname(cleaned).slice(0, 12);
  return cleaned.slice(0, NAME_LIMIT - ext.length) + ext;
}

function stamp(now: Date) {
  return now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "")
    .replace("T", "-");
}

// New uploads live inside the Capitán's repo, where its workspace can open them: Paseo's file
// panel reads only inside the workspace. The old folder under the harness root is still read.
const REPO_FOLDER = path.join(".captains", "attachments");
const EXCLUDED = ".captains/";

function repoFolder(repo: string, captainId: string) {
  return path.join(repo, REPO_FOLDER, captainId);
}

const excluded = new Map<string, Promise<void>>();

/** Adds `.captains/` to the repo's local `.git/info/exclude`, once, so uploads never show in git
 * status and the repo's own .gitignore stays as it is. The exclude file is asked of git: in a
 * worktree `.git` is a file and the exclude lives in the main repo. */
export function excludeCaptainsFolder(repo: string): Promise<void> {
  let done = excluded.get(repo);
  if (!done) {
    done = addExclude(repo);
    excluded.set(repo, done);
    // A failure is not remembered: the next upload tries again.
    done.catch(() => excluded.delete(repo));
  }
  return done;
}

async function addExclude(repo: string) {
  const { stdout } = await run("git", [
    "-C",
    repo,
    "rev-parse",
    "--git-path",
    "info/exclude",
  ]).catch(() => ({ stdout: "" }));
  if (!stdout.trim()) return; // Not a git repo: nothing to keep clean.
  const file = path.resolve(repo, stdout.trim());
  const current = await readFile(file, "utf8").catch(() => "");
  const listed = current.split(/\r?\n/).some((line) => /^\/?\.captains\/?$/.test(line.trim()));
  if (listed) return;
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${current === "" || current.endsWith("\n") ? "" : "\n"}${EXCLUDED}\n`);
}

/** Saves an upload under the Capitán's `<repo>/.captains/attachments/<captainId>/` (or, for a
 * Capitán without a repo, `<root>/attachments/<captainId>/`) and returns where it landed. */
export async function saveAttachment(
  root: string,
  repoOf: (captainId: string) => string | null,
  frame: Uint8Array,
  now: Date = new Date(),
  salt: () => string = () => randomBytes(3).toString("hex"),
): Promise<SavedAttachment> {
  const { header, bytes } = decodeUpload(frame);
  if (!CAPTAIN_ID.test(header.captainId)) throw new Error("El Capitán de la subida no es válido.");
  const name = sanitizeName(header.name);
  if (bytes.byteLength === 0) throw new Error(`«${name}» está vacío.`);
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error(tooLargeMessage(name, bytes.byteLength));
  }
  const repo = repoOf(header.captainId);
  const folder = repo
    ? repoFolder(repo, header.captainId)
    : path.join(root, "attachments", header.captainId);
  const file = path.join(folder, `${stamp(now)}-${salt()}-${name}`);
  // The name is already clean; this stays as the last line of defence against leaving the folder.
  if (path.dirname(file) !== folder) throw new Error("Nombre de archivo no permitido.");
  if (repo) await excludeCaptainsFolder(repo);
  await mkdir(folder, { recursive: true });
  await writeFile(file, bytes, { flag: "wx" });
  return { path: file, name, size: bytes.byteLength };
}

export interface ReadAttachment {
  name: string;
  mimeType: string;
  data: string;
}

const OUTSIDE = "Ese archivo no es un adjunto.";

async function realFolder(folder: string) {
  return realpath(folder).catch(() => null);
}

/** The real path of a saved attachment and the folder that holds it: the legacy one under `root`
 * or a Capitán's repo folder. `..` and symlinks that lead out resolve to their target first, so
 * they fail the check. */
async function locate(root: string, requested: string, repos: readonly string[]) {
  if (!path.isAbsolute(requested)) throw new Error(OUTSIDE);
  const real = await realpath(requested).catch(() => {
    throw new Error(OUTSIDE);
  });
  const folders = [path.join(root, "attachments"), ...repos.map((r) => path.join(r, REPO_FOLDER))];
  for (const folder of folders) {
    const base = await realFolder(folder);
    if (base && real.startsWith(base + path.sep)) {
      const info = await stat(real);
      if (!info.isFile()) throw new Error(OUTSIDE);
      if (info.size > MAX_ATTACHMENT_BYTES)
        throw new Error(tooLargeMessage(path.basename(real), info.size));
      return { real, base, folder };
    }
  }
  throw new Error(OUTSIDE);
}

/** Reads a saved attachment, from the legacy folder or from any Capitán's repo folder. */
export async function readAttachment(
  root: string,
  requested: string,
  repos: readonly string[] = [],
): Promise<ReadAttachment> {
  const { real } = await locate(root, requested, repos);
  const name = shortAttachmentName(real);
  return {
    name,
    mimeType: imageTypeOf(name) ?? "application/octet-stream",
    data: (await readFile(real)).toString("base64"),
  };
}

/** Where a saved attachment can be opened from the Capitán's workspace. One already in the repo
 * folder is answered as it is; one from the legacy folder is copied there first. */
export async function openAttachment(
  root: string,
  repo: string,
  captainId: string,
  requested: string,
): Promise<{ path: string }> {
  if (!CAPTAIN_ID.test(captainId)) throw new Error("El Capitán del adjunto no es válido.");
  const { real, base, folder } = await locate(root, requested, [repo]);
  // `folder` is the repo's when the file already lives there; its path is the one to hand back.
  if (folder !== path.join(root, "attachments")) {
    return { path: path.join(folder, path.relative(base, real)) };
  }
  const dest = path.join(repoFolder(repo, captainId), path.basename(real));
  await excludeCaptainsFolder(repo);
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(real, dest, constants.COPYFILE_EXCL).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
  return { path: dest };
}
