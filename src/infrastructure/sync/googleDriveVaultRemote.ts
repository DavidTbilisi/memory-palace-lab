import {
  classifyVaultPath,
  VAULT_DESCRIPTOR_PATH,
  type VaultProbe,
  type VaultRemote,
  type VaultScanEntry,
} from "../../domain/repositories/vaultRemote";

/**
 * The vault in Google Drive's hidden app folder (`appDataFolder`), as a second VaultRemote
 * beside the folder one. The sync engine, the file format and the conflict rules are
 * unchanged; only where the files live differs.
 *
 * Drive has ids, not paths, so a vault path is stored as the file's *name*
 * ("palaces/<id>.mpv") in one flat folder. Drive also has no "first line" read, so every
 * write copies the `.mpv` header line into the file's description, and a whole-vault scan
 * stays one listing call instead of one download per file.
 */

export const GOOGLE_DRIVE_DIR = "google-drive:appDataFolder";

export function isGoogleDriveDir(dir: string | null | undefined): boolean {
  return !!dir && dir.startsWith("google-drive:");
}

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const LIST_FIELDS = "nextPageToken,files(id,name,size,modifiedTime,createdTime,description)";
const UPLOAD_FIELDS = "id,name,createdTime";

type DriveFile = {
  id: string;
  name: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  description?: string;
};

export type GoogleDriveRemoteDeps = {
  fetch: typeof fetch;
  accessToken(force?: boolean): Promise<string>;
};

/**
 * Drive allows two files with one name, which two devices creating the same path at once can
 * produce. Every device must then read the same one, so the earliest created wins — a choice
 * that is the same everywhere and never changes. The others are only ever deleted.
 */
function pickWinner(files: DriveFile[]): DriveFile {
  return [...files].sort(
    (a, b) =>
      (a.createdTime ?? "").localeCompare(b.createdTime ?? "") || a.id.localeCompare(b.id),
  )[0];
}

function firstLine(contents: string): string {
  const newline = contents.indexOf("\n");
  return newline < 0 ? contents : contents.slice(0, newline);
}

export function createGoogleDriveVaultRemote(deps: GoogleDriveRemoteDeps): VaultRemote {
  // name -> every Drive file of that name. Loaded once per remote, which the store creates
  // per sync run, and kept current by this remote's own writes and deletes.
  let index: Map<string, DriveFile[]> | null = null;

  async function call(url: string, init: RequestInit = {}, retried = false): Promise<Response> {
    const token = await deps.accessToken(retried);
    const response = await deps.fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
    });
    // An access token can die early (revoked, clock skew). One forced refresh, then report.
    if (response.status === 401 && !retried) return call(url, init, true);
    return response;
  }

  async function ensureOk(response: Response, what: string): Promise<void> {
    if (response.ok) return;
    let detail = "";
    try {
      detail = ((await response.json()) as { error?: { message?: string } }).error?.message ?? "";
    } catch {
      // Not JSON; the status says enough.
    }
    throw new Error(`Google Drive ${what} failed (${response.status})${detail ? `: ${detail}` : ""}`);
  }

  async function listAll(): Promise<Map<string, DriveFile[]>> {
    const byName = new Map<string, DriveFile[]>();
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        spaces: "appDataFolder",
        pageSize: "1000",
        fields: LIST_FIELDS,
      });
      if (pageToken) params.set("pageToken", pageToken);
      const response = await call(`${API}/files?${params}`);
      await ensureOk(response, "listing");
      const body = (await response.json()) as { files?: DriveFile[]; nextPageToken?: string };
      for (const file of body.files ?? []) {
        byName.set(file.name, [...(byName.get(file.name) ?? []), file]);
      }
      pageToken = body.nextPageToken;
    } while (pageToken);
    index = byName;
    return byName;
  }

  async function find(relPath: string): Promise<DriveFile | null> {
    const files = (index ?? (await listAll())).get(relPath);
    return files?.length ? pickWinner(files) : null;
  }

  async function upload(relPath: string, contents: string, existing: DriveFile | null) {
    // Resumable even for small files: a palace with pictures can pass the 5 MB that a
    // single-request upload is meant for, and one path is simpler than two.
    const description = firstLine(contents);
    const start = await call(
      existing
        ? `${UPLOAD}/files/${existing.id}?uploadType=resumable&fields=${UPLOAD_FIELDS}`
        : `${UPLOAD}/files?uploadType=resumable&fields=${UPLOAD_FIELDS}`,
      {
        method: existing ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": "text/plain",
        },
        body: JSON.stringify(
          existing ? { description } : { name: relPath, parents: ["appDataFolder"], description },
        ),
      },
    );
    return start;
  }

  return {
    async init(dir) {
      return dir;
    },

    async probe(): Promise<VaultProbe> {
      const byName = await listAll();
      let ignoredFiles = 0;
      for (const name of byName.keys()) {
        if (name !== VAULT_DESCRIPTOR_PATH && !classifyVaultPath(name)) ignoredFiles += 1;
      }
      return {
        exists: true,
        writable: true,
        hasDescriptor: byName.has(VAULT_DESCRIPTOR_PATH),
        ignoredFiles,
        undownloadedFiles: 0,
      };
    },

    async scan(): Promise<VaultScanEntry[]> {
      const entries: VaultScanEntry[] = [];
      for (const [name, files] of await listAll()) {
        if (!classifyVaultPath(name)) continue;
        const file = pickWinner(files);
        const modifiedMs = file.modifiedTime ? Date.parse(file.modifiedTime) : NaN;
        entries.push({
          relPath: name,
          size: Number(file.size ?? 0),
          headerLine: file.description ?? null,
          modifiedMs: Number.isFinite(modifiedMs) ? modifiedMs : null,
        });
      }
      return entries.sort((a, b) => a.relPath.localeCompare(b.relPath));
    },

    async read(_dir, relPath) {
      const file = await find(relPath);
      if (!file) return null;
      const response = await call(`${API}/files/${file.id}?alt=media`);
      if (response.status === 404) {
        index?.delete(relPath);
        return null;
      }
      await ensureOk(response, "download");
      return response.text();
    },

    async write(_dir, relPath, contents) {
      let existing = await find(relPath);
      let start = await upload(relPath, contents, existing);
      if (start.status === 404 && existing) {
        // Deleted on another device since the listing; create it afresh.
        index?.delete(relPath);
        existing = null;
        start = await upload(relPath, contents, null);
      }
      await ensureOk(start, "upload");
      const session = start.headers.get("Location");
      if (!session) throw new Error("Google Drive did not start the upload.");
      const done = await call(session, {
        method: "PUT",
        headers: { "Content-Type": "text/plain; charset=UTF-8" },
        body: contents,
      });
      await ensureOk(done, "upload");
      if (!existing) {
        const created = (await done.json()) as DriveFile;
        index?.set(relPath, [...(index.get(relPath) ?? []), created]);
      }
    },

    async remove(_dir, relPath) {
      // Every file of this name, not just the winner: a leftover duplicate would otherwise
      // step up and bring back whatever was just deleted.
      const files = (index ?? (await listAll())).get(relPath) ?? [];
      for (const file of files) {
        const response = await call(`${API}/files/${file.id}`, { method: "DELETE" });
        if (response.status !== 404) await ensureOk(response, "delete");
      }
      index?.delete(relPath);
    },
  };
}
