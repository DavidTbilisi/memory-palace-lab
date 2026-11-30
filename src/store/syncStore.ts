import { create } from "zustand";
import {
  VAULT_DESCRIPTOR_PATH,
  type VaultProbe,
  type VaultRemote,
} from "../domain/repositories/vaultRemote";
import {
  createAccountVaultDescriptor,
  createVaultDescriptor,
  openAccountVault,
  parseVaultDescriptor,
  unlockVault,
} from "../domain/sync/vaultCrypto";
import {
  createVaultSyncEngine,
  type ConflictChoice,
  type GarbageReport,
  type SyncReport,
} from "../domain/sync/vaultSyncEngine";
import type { SyncAction } from "../domain/sync/syncPlan";
import {
  loadDeviceName,
  loadGoogleAccount,
  loadLastSyncedAt,
  loadOrCreateDeviceId,
  loadSyncConnection,
  saveDeviceName,
  saveLastSyncedAt,
  saveSyncConnection,
} from "../domain/services/syncPreferences";
import { loadAARRecords, saveAllAARRecords } from "../infrastructure/aarStorage";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { createTauriVaultRemote } from "../infrastructure/sync/tauriVaultRemote";
import {
  createGoogleDriveVaultRemote,
  GOOGLE_DRIVE_DIR,
  isGoogleDriveDir,
} from "../infrastructure/sync/googleDriveVaultRemote";
import { getGoogleAuth } from "../infrastructure/sync/googleAuth";
import { createTauriSyncStateStore } from "../infrastructure/sync/syncStateStore";
import { createTauriAssetStore } from "../infrastructure/sync/tauriAssetStore";
import { usePalaceStore } from "./palaceStore";

/**
 * Sync as the UI sees it. A separate store rather than a slice of palaceStore, which is
 * already ~2000 lines and has no business knowing the vault exists.
 *
 * The derived key is held in a module-level variable, never in the store's state: zustand
 * state is serialized by devtools, and a key that leaks there defeats the point of
 * encrypting the vault at all.
 */

let sessionKey: CryptoKey | null = null;

function defaultRemote(dir: string): VaultRemote {
  if (!isGoogleDriveDir(dir)) return createTauriVaultRemote();
  return createGoogleDriveVaultRemote({
    fetch: async (input, init) => (await import("@tauri-apps/plugin-http")).fetch(input, init),
    accessToken: (force) => getGoogleAuth().accessToken(force),
  });
}

/** Overridable so tests, and the Playwright spec, can drive a fake vault. */
let remoteFactory: (dir: string) => VaultRemote = defaultRemote;
export function setVaultRemoteFactory(factory: (dir: string) => VaultRemote) {
  remoteFactory = factory;
  sessionKey = null;
}

/** Bumped to abandon a sign-in the user cancelled; its late result is then ignored. */
let googleAttempt = 0;

/** Reads the key of the account vault in Google Drive. There is no passphrase to ask for. */
async function openDriveVault(dir: string): Promise<{ key: CryptoKey; vaultId: string } | null> {
  const text = await remoteFactory(dir).read(dir, VAULT_DESCRIPTOR_PATH);
  if (!text) return null;
  const descriptor = parseVaultDescriptor(text);
  const key = descriptor ? await openAccountVault(descriptor) : null;
  if (!descriptor || !key) throw new Error("The vault in your Google Drive could not be opened.");
  return { key, vaultId: descriptor.vaultId };
}

/** A Drive vault needs no unlock step: its key is fetched on first use. Throws to say why not. */
async function ensureDriveKey(dir: string): Promise<void> {
  if (sessionKey || !isGoogleDriveDir(dir)) return;
  const opened = await openDriveVault(dir);
  if (!opened) throw new Error("The vault is missing from your Google Drive. Disconnect and sign in again.");
  sessionKey = opened.key;
}

function googleState() {
  const account = loadGoogleAccount();
  return { googleSignedIn: !!account, googleEmail: account?.email ?? null };
}

export type SyncStatus = "disconnected" | "locked" | "ready" | "working" | "error";

/** What is in a folder the user is about to connect to, so the card can say which it is. */
export type FolderCheck =
  | { kind: "new"; probe: VaultProbe | null }
  | { kind: "existing"; probe: VaultProbe }
  | { kind: "unreadable"; message: string };

export type SyncStore = {
  status: SyncStatus;
  dir: string | null;
  /**
   * Whether the passphrase has been entered this session. Separate from `status`, which also
   * passes through "working" and "error": an error after a failed unlock must not read as
   * unlocked just because this device has synced before.
   */
  unlocked: boolean;
  /** Bumped to ask the Sync card to scroll into view and focus itself. */
  attention: number;
  deviceName: string;
  lastSyncedAt: string | null;
  /** The Google account behind a Drive vault, as far as this device knows. */
  googleSignedIn: boolean;
  googleEmail: string | null;
  /** Non-conflict work the last plan found, for the "N to push, M to pull" summary. */
  pending: SyncAction[];
  conflicts: Extract<SyncAction, { kind: "conflict" }>[];
  choices: Record<string, ConflictChoice>;
  report: SyncReport | null;
  /** Result of the last "reclaim space" run, shown until dismissed. */
  garbage: GarbageReport | null;
  error: string | null;

  /** Re-reads the stored connection; called once the durable settings file has loaded. */
  restore(): void;
  checkFolder(dir: string): Promise<FolderCheck>;
  connect(dir: string, passphrase: string): Promise<void>;
  unlock(passphrase: string): Promise<void>;
  /** Signs in with Google if needed, then joins or creates the vault in its app folder. */
  connectGoogle(): Promise<void>;
  cancelGoogleSignIn(): void;
  requestAttention(): void;
  disconnect(): void;
  setDeviceName(name: string): void;
  chooseConflict(palaceId: string, choice: ConflictChoice): void;
  syncNow(): Promise<void>;
  reclaimSpace(): Promise<void>;
  dismissReport(): void;
};

function engineFor(dir: string, key: CryptoKey) {
  return createVaultSyncEngine({
    remote: remoteFactory(dir),
    dir,
    key,
    repo: getPalaceRepository(),
    syncState: createTauriSyncStateStore(),
    assets: createTauriAssetStore(),
    aar: { load: loadAARRecords, saveAll: saveAllAARRecords },
    deviceId: loadOrCreateDeviceId(),
    deviceName: loadDeviceName(),
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const connection = loadSyncConnection();

export const useSyncStore = create<SyncStore>((set, get) => ({
  // A stored folder connection means "locked", never "ready": the passphrase is not
  // persisted, so every launch starts locked and the user types it once. A Drive vault has
  // no passphrase, so it starts ready.
  status: connection ? (isGoogleDriveDir(connection.dir) ? "ready" : "locked") : "disconnected",
  dir: connection?.dir ?? null,
  unlocked: isGoogleDriveDir(connection?.dir),
  ...googleState(),
  attention: 0,
  deviceName: loadDeviceName(),
  lastSyncedAt: loadLastSyncedAt(),
  pending: [],
  conflicts: [],
  choices: {},
  report: null,
  garbage: null,
  error: null,

  restore() {
    const state = get();
    if (state.unlocked || state.status === "working") return;
    const stored = loadSyncConnection();
    const drive = isGoogleDriveDir(stored?.dir);
    set({
      status: stored ? (drive ? "ready" : "locked") : "disconnected",
      dir: stored?.dir ?? null,
      unlocked: drive,
      ...googleState(),
      deviceName: loadDeviceName(),
      lastSyncedAt: loadLastSyncedAt(),
    });
  },

  async checkFolder(dir) {
    try {
      const probe = await remoteFactory(dir).probe(dir);
      if (probe.hasDescriptor) return { kind: "existing", probe };
      return { kind: "new", probe };
    } catch (error) {
      return { kind: "unreadable", message: messageOf(error) };
    }
  },

  requestAttention() {
    set((state) => ({ attention: state.attention + 1 }));
  },

  async connect(dir, passphrase) {
    set({ status: "working", error: null });
    try {
      const remote = remoteFactory(dir);
      const canonicalDir = await remote.init(dir);
      const existing = await remote.read(canonicalDir, VAULT_DESCRIPTOR_PATH);

      if (existing) {
        // Joining a vault that already exists. Adopt its descriptor rather than writing a
        // new one, which would replace the salt and make every existing file unreadable.
        const descriptor = parseVaultDescriptor(existing);
        if (!descriptor) throw new Error("That folder holds a vault this version cannot read.");
        const key = await unlockVault(passphrase, descriptor);
        if (!key) throw new Error("Wrong passphrase for the vault in that folder.");
        sessionKey = key;
        saveSyncConnection({ dir: canonicalDir, vaultId: descriptor.vaultId });
      } else {
        const { descriptor, key } = await createVaultDescriptor(passphrase);
        await remote.write(canonicalDir, VAULT_DESCRIPTOR_PATH, JSON.stringify(descriptor, null, 2));
        sessionKey = key;
        saveSyncConnection({ dir: canonicalDir, vaultId: descriptor.vaultId });
      }

      set({ status: "ready", dir: canonicalDir, unlocked: true, error: null });
    } catch (error) {
      sessionKey = null;
      set({ status: "error", unlocked: false, error: messageOf(error) });
    }
  },

  async unlock(passphrase) {
    const dir = get().dir;
    if (!dir) return;
    set({ status: "working", error: null });
    try {
      const text = await remoteFactory(dir).read(dir, VAULT_DESCRIPTOR_PATH);
      if (!text) throw new Error("The vault folder is missing or has not finished downloading.");
      const descriptor = parseVaultDescriptor(text);
      if (!descriptor) throw new Error("The vault descriptor is unreadable.");
      const key = await unlockVault(passphrase, descriptor);
      if (!key) throw new Error("Wrong passphrase.");
      sessionKey = key;
      set({ status: "ready", unlocked: true, error: null });
    } catch (error) {
      sessionKey = null;
      set({ status: "error", unlocked: false, error: messageOf(error) });
    }
  },

  async connectGoogle() {
    const attempt = ++googleAttempt;
    const stale = () => attempt !== googleAttempt;
    set({ status: "working", error: null });
    try {
      if (!loadGoogleAccount()) await getGoogleAuth().signIn();
      if (stale()) return;
      const dir = GOOGLE_DRIVE_DIR;
      let opened = await openDriveVault(dir);
      if (!opened) {
        // The first device. A second device that signs in a moment later finds this one.
        const { descriptor, key } = await createAccountVaultDescriptor();
        await remoteFactory(dir).write(dir, VAULT_DESCRIPTOR_PATH, JSON.stringify(descriptor, null, 2));
        opened = { key, vaultId: descriptor.vaultId };
      }
      if (stale()) return;
      sessionKey = opened.key;
      saveSyncConnection({ dir, vaultId: opened.vaultId });
      set({ status: "ready", dir, unlocked: true, error: null, ...googleState() });
    } catch (error) {
      if (stale()) return;
      set({ status: "error", error: messageOf(error), ...googleState() });
    }
  },

  cancelGoogleSignIn() {
    googleAttempt += 1;
    const dir = get().dir;
    set({ status: dir ? "ready" : "disconnected", error: null });
  },

  disconnect() {
    // Forgets the vault on this device only. The folder and everything in it is left alone,
    // and the local palaces are untouched — disconnecting is not a delete. A Drive vault also
    // forgets the Google sign-in, so the next connect can choose another account.
    if (isGoogleDriveDir(get().dir)) getGoogleAuth().signOut();
    sessionKey = null;
    saveSyncConnection(null);
    set({
      status: "disconnected",
      dir: null,
      unlocked: false,
      pending: [],
      conflicts: [],
      choices: {},
      report: null,
      garbage: null,
      error: null,
      lastSyncedAt: null,
      ...googleState(),
    });
  },

  setDeviceName(name) {
    saveDeviceName(name);
    set({ deviceName: loadDeviceName() });
  },

  chooseConflict(palaceId, choice) {
    set((state) => ({ choices: { ...state.choices, [palaceId]: choice } }));
  },

  async syncNow() {
    const { dir } = get();
    if (dir && isGoogleDriveDir(dir)) {
      set({ status: "working", error: null });
      try {
        await ensureDriveKey(dir);
      } catch (error) {
        set({ status: "error", error: messageOf(error), ...googleState() });
        return;
      }
    }
    if (!dir || !sessionKey) {
      set({ status: "locked", unlocked: false, error: "Enter your passphrase to sync." });
      return;
    }

    // Flush unsaved canvas work first, or the run pushes the last checkpoint and instantly
    // conflicts with the edit still sitting in the editor.
    const palaceStore = usePalaceStore.getState();
    if (palaceStore.persistenceState !== "clean" && palaceStore.currentPalace) {
      await palaceStore.saveCurrent();
    }

    set({ status: "working", error: null, report: null });
    try {
      const engine = engineFor(dir, sessionKey);
      const built = await engine.plan();
      const conflicts = built.plan.actions.filter(
        (action): action is Extract<SyncAction, { kind: "conflict" }> => action.kind === "conflict",
      );
      const choices = new Map(Object.entries(get().choices));
      const unresolved = conflicts.filter((conflict) => !choices.has(conflict.palaceId));

      // Stop and ask. Anything already decided still applies, so resolving conflicts one at
      // a time makes progress instead of blocking the whole run.
      if (unresolved.length > 0) {
        set({
          status: "ready",
          conflicts,
          pending: built.plan.actions.filter(
            (a) => a.kind !== "in-sync" && a.kind !== "conflict" && a.kind !== "unreadable",
          ),
        });
        return;
      }

      const report = await engine.apply(built, choices);
      const syncedAt = new Date().toISOString();
      saveLastSyncedAt(syncedAt);

      // Pulls landed behind the app's back, so refresh what the user is looking at.
      await usePalaceStore.getState().loadPalaces();
      if (report.pulled.length > 0) {
        const current = usePalaceStore.getState().currentPalace;
        if (current && report.pulled.includes(current.id)) {
          await usePalaceStore.getState().reloadCurrentPalaceFromDisk();
        }
      }

      set({
        status: "ready",
        report,
        conflicts: [],
        choices: {},
        pending: [],
        lastSyncedAt: syncedAt,
        error: null,
      });
    } catch (error) {
      set({ status: "error", error: messageOf(error), ...googleState() });
    }
  },

  /**
   * Deletes images in the vault that no palace refers to any more. Deliberately a separate
   * button rather than part of a sync: it deletes, it cannot be undone, and it sometimes
   * declines to run, none of which belongs in a routine "Sync now".
   */
  async reclaimSpace() {
    const { dir } = get();
    if (dir && isGoogleDriveDir(dir)) {
      try {
        await ensureDriveKey(dir);
      } catch (error) {
        set({ status: "error", error: messageOf(error), ...googleState() });
        return;
      }
    }
    if (!dir || !sessionKey) {
      set({ status: "locked", unlocked: false, error: "Enter your passphrase first." });
      return;
    }
    set({ status: "working", error: null, garbage: null });
    try {
      const garbage = await engineFor(dir, sessionKey).collectGarbage();
      set({ status: "ready", garbage, error: null });
    } catch (error) {
      set({ status: "error", error: messageOf(error) });
    }
  },

  dismissReport() {
    set({ report: null, garbage: null });
  },
}));

// Sync is driven from Settings by hand, which makes the two-device check in
// scripts/two-device-sync/ unrunnable without a handle on the store: the vault folder and
// passphrase have to be typed into a native dialog that no test can reach.
if (import.meta.env.DEV) {
  (window as { __mp_sync_store?: typeof useSyncStore }).__mp_sync_store = useSyncStore;
}
