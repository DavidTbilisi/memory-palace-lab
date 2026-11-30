import { describe, expect, it } from "vitest";
import type { PalaceSnapshot } from "../../domain/entities/types";
import { VAULT_DESCRIPTOR_PATH, vaultPaths } from "../../domain/repositories/vaultRemote";
import { createAccountVaultDescriptor } from "../../domain/sync/vaultCrypto";
import { createVaultSyncEngine, type SyncStateStore } from "../../domain/sync/vaultSyncEngine";
import { createInMemoryPalaceRepository } from "../memory/inMemoryPalaceRepository";
import { createGoogleDriveVaultRemote, GOOGLE_DRIVE_DIR } from "./googleDriveVaultRemote";
import { createMemoryAssetStore } from "./memoryAssetStore";

/**
 * A fake of the slice of the Drive v3 REST API the remote uses: list with paging, media
 * download, resumable create/update, delete, and bearer-token checks. It keeps Drive's real
 * quirk that two files may share a name.
 */
type FakeFile = {
  id: string;
  name: string;
  content: string;
  description?: string;
  createdTime: string;
  modifiedTime: string;
};

function createFakeDrive() {
  const files = new Map<string, FakeFile>();
  const sessions = new Map<string, { id?: string; meta: Record<string, unknown> }>();
  let seq = 0;
  let tick = 0;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + tick++ * 1000).toISOString();
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    });
  const notFound = () => json({ error: { message: "File not found" } }, 404);

  const drive = {
    files,
    validToken: "token-1",
    pageSize: 2,
    uploads: 0,
    failNextList: false,

    seed(name: string, content: string, description?: string) {
      const id = `f${++seq}`;
      const time = stamp();
      files.set(id, { id, name, content, description, createdTime: time, modifiedTime: time });
      return id;
    },
    named(name: string) {
      return [...files.values()].filter((file) => file.name === name);
    },

    fetch: (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const method = init.method ?? "GET";
      if (new Headers(init.headers).get("Authorization") !== `Bearer ${drive.validToken}`) {
        return json({ error: { message: "Invalid Credentials" } }, 401);
      }
      const path = url.pathname;
      const idMatch = /\/files\/([^/]+)$/.exec(path);

      if (path === "/drive/v3/files" && method === "GET") {
        if (drive.failNextList) {
          drive.failNextList = false;
          return json({ error: { message: "Backend Error" } }, 500);
        }
        expect(url.searchParams.get("spaces")).toBe("appDataFolder");
        const all = [...files.values()];
        const offset = Number(url.searchParams.get("pageToken") ?? 0);
        const page = all.slice(offset, offset + drive.pageSize);
        const next = offset + drive.pageSize < all.length ? String(offset + drive.pageSize) : undefined;
        return json({
          files: page.map((file) => ({
            id: file.id,
            name: file.name,
            size: String(file.content.length),
            createdTime: file.createdTime,
            modifiedTime: file.modifiedTime,
            ...(file.description !== undefined ? { description: file.description } : {}),
          })),
          ...(next ? { nextPageToken: next } : {}),
        });
      }
      if (idMatch && path.startsWith("/drive/v3/") && method === "GET") {
        const file = files.get(idMatch[1]);
        if (!file || url.searchParams.get("alt") !== "media") return notFound();
        return new Response(file.content, { status: 200 });
      }
      if (idMatch && path.startsWith("/drive/v3/") && method === "DELETE") {
        if (!files.delete(idMatch[1])) return notFound();
        return new Response(null, { status: 204 });
      }
      if (path.startsWith("/upload/drive/v3/files") && url.searchParams.has("upload_id")) {
        const session = sessions.get(url.searchParams.get("upload_id")!);
        if (!session || method !== "PUT") return notFound();
        const content = String(init.body);
        drive.uploads += 1;
        const description = session.meta.description as string | undefined;
        if (session.id) {
          const file = files.get(session.id);
          if (!file) return notFound();
          Object.assign(file, { content, description, modifiedTime: stamp() });
          return json({ id: file.id, name: file.name, createdTime: file.createdTime });
        }
        expect(session.meta.parents).toEqual(["appDataFolder"]);
        const id = drive.seed(session.meta.name as string, content, description);
        const file = files.get(id)!;
        return json({ id, name: file.name, createdTime: file.createdTime });
      }
      if (path.startsWith("/upload/drive/v3/files") && url.searchParams.get("uploadType") === "resumable") {
        expect(new Headers(init.headers).get("X-Upload-Content-Type")).toBe("text/plain");
        const meta = JSON.parse(String(init.body)) as Record<string, unknown>;
        if (method === "PATCH") {
          if (!idMatch || !files.has(idMatch[1])) return notFound();
        } else if (method !== "POST") {
          return notFound();
        }
        const uploadId = `u${++seq}`;
        sessions.set(uploadId, { id: method === "PATCH" ? idMatch![1] : undefined, meta });
        return new Response(null, {
          status: 200,
          headers: {
            Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${uploadId}`,
          },
        });
      }
      return notFound();
    }) as typeof fetch,
  };
  return drive;
}

type FakeDrive = ReturnType<typeof createFakeDrive>;

function remoteOn(drive: FakeDrive) {
  let cached = drive.validToken;
  let refreshes = 0;
  const remote = createGoogleDriveVaultRemote({
    fetch: drive.fetch,
    async accessToken(force) {
      if (force) {
        refreshes += 1;
        cached = drive.validToken;
      }
      return cached;
    },
  });
  return { remote, refreshes: () => refreshes };
}

const DIR = GOOGLE_DRIVE_DIR;
const header = (rev: number) => `{"magic":"mpvault","format":1,"header":{"rev":${rev}}}`;
const mpv = (rev: number) => `${header(rev)}\nQUJD\n`;

describe("Google Drive vault remote", () => {
  it("writes, reads, and scans by header without downloading", async () => {
    const drive = createFakeDrive();
    const { remote } = remoteOn(drive);
    await remote.write(DIR, VAULT_DESCRIPTOR_PATH, '{\n  "vaultId": "v"\n}');
    await remote.write(DIR, vaultPaths.palace("p1"), mpv(1));

    expect(await remote.read(DIR, vaultPaths.palace("p1"))).toBe(mpv(1));
    const scan = await remoteOn(drive).remote.scan(DIR);
    expect(scan).toEqual([
      expect.objectContaining({ relPath: "palaces/p1.mpv", headerLine: header(1), size: mpv(1).length }),
    ]);
    expect((await remote.probe(DIR)).hasDescriptor).toBe(true);
  });

  it("overwrites in place rather than adding a second file", async () => {
    const drive = createFakeDrive();
    const { remote } = remoteOn(drive);
    await remote.write(DIR, vaultPaths.palace("p1"), mpv(1));
    await remote.write(DIR, vaultPaths.palace("p1"), mpv(2));
    // A fresh remote, as the next sync run would be, sees the same single file.
    const again = remoteOn(drive).remote;
    await again.write(DIR, vaultPaths.palace("p1"), mpv(3));

    expect(drive.named("palaces/p1.mpv")).toHaveLength(1);
    expect((await again.scan(DIR))[0].headerLine).toBe(header(3));
  });

  it("treats a missing file as absent and its removal as done", async () => {
    const { remote } = remoteOn(createFakeDrive());
    expect(await remote.read(DIR, vaultPaths.palace("nope"))).toBeNull();
    await expect(remote.remove(DIR, vaultPaths.palace("nope"))).resolves.toBeUndefined();
  });

  it("reads every page of a long listing", async () => {
    const drive = createFakeDrive();
    for (let i = 0; i < 5; i += 1) drive.seed(vaultPaths.palace(`p${i}`), mpv(i), header(i));
    const scan = await remoteOn(drive).remote.scan(DIR);
    expect(scan.map((entry) => entry.relPath)).toHaveLength(5);
  });

  it("counts files that are not vault files, and never scans them", async () => {
    const drive = createFakeDrive();
    drive.seed("notes.txt", "hello");
    drive.seed(vaultPaths.palace("p1"), mpv(1), header(1));
    const { remote } = remoteOn(drive);
    expect((await remote.probe(DIR)).ignoredFiles).toBe(1);
    expect((await remote.scan(DIR)).map((entry) => entry.relPath)).toEqual(["palaces/p1.mpv"]);
  });

  it("reads the earliest of two same-named files, and removes both", async () => {
    const drive = createFakeDrive();
    drive.seed(vaultPaths.palace("p1"), mpv(1), header(1));
    drive.seed(vaultPaths.palace("p1"), mpv(9), header(9));
    const { remote } = remoteOn(drive);

    expect(await remote.read(DIR, vaultPaths.palace("p1"))).toBe(mpv(1));
    expect((await remote.scan(DIR))[0].headerLine).toBe(header(1));
    await remote.remove(DIR, vaultPaths.palace("p1"));
    // Leaving the second would quietly bring back what was just deleted.
    expect(drive.named("palaces/p1.mpv")).toHaveLength(0);
  });

  it("refreshes an access token Google rejects, once", async () => {
    const drive = createFakeDrive();
    const { remote, refreshes } = remoteOn(drive);
    drive.validToken = "token-2";
    await remote.write(DIR, vaultPaths.palace("p1"), mpv(1));
    expect(refreshes()).toBe(1);
    expect(await remote.read(DIR, vaultPaths.palace("p1"))).toBe(mpv(1));
  });

  it("says what failed when Drive errors", async () => {
    const drive = createFakeDrive();
    drive.failNextList = true;
    await expect(remoteOn(drive).remote.scan(DIR)).rejects.toThrow(
      "Google Drive listing failed (500): Backend Error",
    );
  });

  it("recreates a file another device deleted since the listing", async () => {
    const drive = createFakeDrive();
    const { remote } = remoteOn(drive);
    await remote.write(DIR, vaultPaths.palace("p1"), mpv(1));
    const [file] = drive.named("palaces/p1.mpv");
    drive.files.delete(file.id);
    await remote.write(DIR, vaultPaths.palace("p1"), mpv(2));
    expect(drive.named("palaces/p1.mpv").map((f) => f.content)).toEqual([mpv(2)]);
  });
});

function memorySyncState(): SyncStateStore {
  let state: Awaited<ReturnType<SyncStateStore["load"]>> = {
    states: [],
    tombstones: [],
    foreignAnalyticsIds: [],
    foreignAarIds: [],
  };
  return {
    async load() {
      return state;
    },
    async apply(patch) {
      const merge = <T extends { palaceId: string }>(a: T[], b: T[] = []) => [
        ...new Map([...a, ...b].map((item) => [item.palaceId, item])).values(),
      ];
      const cleared = new Set(patch.clearedTombstones ?? []);
      state = {
        states: merge(state.states, patch.states),
        tombstones: merge(state.tombstones, patch.tombstones).filter((t) => !cleared.has(t.palaceId)),
        foreignAnalyticsIds: [...new Set([...state.foreignAnalyticsIds, ...(patch.foreignAnalyticsIds ?? [])])],
        foreignAarIds: [...new Set([...state.foreignAarIds, ...(patch.foreignAarIds ?? [])])],
      };
    },
  };
}

function device(name: string, drive: FakeDrive, key: CryptoKey) {
  const repo = createInMemoryPalaceRepository();
  let aar: never[] = [];
  const engine = createVaultSyncEngine({
    remote: remoteOn(drive).remote,
    dir: DIR,
    key,
    repo,
    syncState: memorySyncState(),
    assets: createMemoryAssetStore(`/${name}/backgrounds`),
    aar: { load: () => aar, saveAll: (records) => void (aar = records as never[]) },
    deviceId: `device-${name}`,
    deviceName: name,
  });
  return {
    repo,
    async sync() {
      return engine.apply(await engine.plan());
    },
  };
}

describe("the sync engine over Google Drive", () => {
  it("carries a palace and its review schedule to a second device, then goes quiet", async () => {
    const drive = createFakeDrive();
    drive.pageSize = 100;
    const { descriptor, key } = await createAccountVaultDescriptor();
    await remoteOn(drive).remote.write(DIR, VAULT_DESCRIPTOR_PATH, JSON.stringify(descriptor));

    const laptop = device("laptop", drive, key);
    const phone = device("phone", drive, key);
    const palace = await laptop.repo.createPalace("Sound");
    const snapshot: PalaceSnapshot = {
      palace: { ...palace, editorSnapshot: JSON.stringify({ store: {}, schema: {} }) },
      canvasObjects: [],
      nodes: [],
      edges: [],
      routes: [{ id: `route-${palace.id}`, palaceId: palace.id, name: "Sound 10–19" }],
      loci: [
        {
          id: `locus-${palace.id}`,
          routeId: `route-${palace.id}`,
          nodeId: `node-${palace.id}`,
          orderIndex: 0,
          label: "first",
          interval: 6,
          easeFactor: 2.6,
          nextReviewAt: "2026-12-01T00:00:00.000Z",
          repetitions: 3,
          lastReviewedAt: "2026-11-25T00:00:00.000Z",
        },
      ],
    };
    await laptop.repo.savePalace(snapshot);

    expect((await laptop.sync()).pushed).toEqual([palace.id]);
    expect((await phone.sync()).pulled).toEqual([palace.id]);
    const arrived = await phone.repo.loadPalace(palace.id);
    expect(arrived?.routes[0].name).toBe("Sound 10–19");
    expect(arrived?.loci[0]).toMatchObject({ interval: 6, nextReviewAt: "2026-12-01T00:00:00.000Z" });

    const uploads = drive.uploads;
    await laptop.sync();
    await phone.sync();
    expect(drive.uploads).toBe(uploads);
    // Nothing readable about the palace reached Google.
    for (const file of drive.files.values()) expect(file.content).not.toContain("Sound 10–19");
  });
});
