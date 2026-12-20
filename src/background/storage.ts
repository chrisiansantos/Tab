import type { ManagedGroupRecord, WindowUndoSnapshot } from '../shared/types.js';

export interface StorageSchema {
  managedGroupsByWindow: Record<string, ManagedGroupRecord[]>;
  undoSnapshotsByWindow: Record<string, WindowUndoSnapshot>;
  lastOrganizedAtByWindow: Record<string, number>;
}

const STORAGE_KEYS = {
  managedGroupsByWindow: 'tab_managed_groups_v1',
  undoSnapshotsByWindow: 'tab_undo_snapshots_v1',
  lastOrganizedAtByWindow: 'tab_last_organized_v1',
  enabled: 'tab_enabled_v1',
} as const;

export interface StorageAdapter {
  getEnabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
  getAllManagedWindowIds(): Promise<number[]>;
  getManagedGroups(windowId: number): Promise<ManagedGroupRecord[]>;
  setManagedGroups(windowId: number, records: ManagedGroupRecord[]): Promise<void>;
  removeManagedGroupById(groupId: number): Promise<void>;
  getUndoSnapshot(windowId: number): Promise<WindowUndoSnapshot | null>;
  setUndoSnapshot(windowId: number, snapshot: WindowUndoSnapshot | null): Promise<void>;
  getLastOrganizedAt(windowId: number): Promise<number | null>;
  setLastOrganizedAt(windowId: number, timestamp: number | null): Promise<void>;
  clearWindow(windowId: number): Promise<void>;
}

export interface KeyValueArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function createChromeStorageAdapter(
  area: KeyValueArea = chrome.storage.local as unknown as KeyValueArea
): StorageAdapter {
  async function readMap<T>(key: string): Promise<Record<string, T>> {
    const result = await area.get(key);
    const value = result[key];
    if (value && typeof value === 'object') {
      return { ...(value as Record<string, T>) };
    }
    return {};
  }

  async function writeMap<T>(key: string, map: Record<string, T>): Promise<void> {
    await area.set({ [key]: map });
  }

  return {
    async getEnabled(): Promise<boolean> {
      const result = await area.get(STORAGE_KEYS.enabled);
      const value = result[STORAGE_KEYS.enabled];
      return typeof value === 'boolean' ? value : true;
    },

    async setEnabled(enabled: boolean): Promise<void> {
      await area.set({ [STORAGE_KEYS.enabled]: enabled });
    },

    async getAllManagedWindowIds(): Promise<number[]> {
      const map = await readMap<ManagedGroupRecord[]>(STORAGE_KEYS.managedGroupsByWindow);
      return Object.keys(map)
        .map((k) => Number(k))
        .filter((id) => Number.isFinite(id));
    },

    async getManagedGroups(windowId: number): Promise<ManagedGroupRecord[]> {
      const map = await readMap<ManagedGroupRecord[]>(STORAGE_KEYS.managedGroupsByWindow);
      return map[String(windowId)] ?? [];
    },

    async setManagedGroups(windowId: number, records: ManagedGroupRecord[]): Promise<void> {
      const map = await readMap<ManagedGroupRecord[]>(STORAGE_KEYS.managedGroupsByWindow);
      if (records.length === 0) {
        delete map[String(windowId)];
      } else {
        map[String(windowId)] = records;
      }
      await writeMap(STORAGE_KEYS.managedGroupsByWindow, map);
    },

    async removeManagedGroupById(groupId: number): Promise<void> {
      const map = await readMap<ManagedGroupRecord[]>(STORAGE_KEYS.managedGroupsByWindow);
      let changed = false;
      for (const [winKey, records] of Object.entries(map)) {
        const filtered = records.filter((r) => r.groupId !== groupId);
        if (filtered.length !== records.length) {
          changed = true;
          if (filtered.length === 0) {
            delete map[winKey];
          } else {
            map[winKey] = filtered;
          }
        }
      }
      if (changed) {
        await writeMap(STORAGE_KEYS.managedGroupsByWindow, map);
      }
    },

    async getUndoSnapshot(windowId: number): Promise<WindowUndoSnapshot | null> {
      const map = await readMap<WindowUndoSnapshot>(STORAGE_KEYS.undoSnapshotsByWindow);
      return map[String(windowId)] ?? null;
    },

    async setUndoSnapshot(windowId: number, snapshot: WindowUndoSnapshot | null): Promise<void> {
      const map = await readMap<WindowUndoSnapshot>(STORAGE_KEYS.undoSnapshotsByWindow);
      if (snapshot === null) {
        delete map[String(windowId)];
      } else {
        map[String(windowId)] = snapshot;
      }
      await writeMap(STORAGE_KEYS.undoSnapshotsByWindow, map);
    },

    async getLastOrganizedAt(windowId: number): Promise<number | null> {
      const map = await readMap<number>(STORAGE_KEYS.lastOrganizedAtByWindow);
      return map[String(windowId)] ?? null;
    },

    async setLastOrganizedAt(windowId: number, timestamp: number | null): Promise<void> {
      const map = await readMap<number>(STORAGE_KEYS.lastOrganizedAtByWindow);
      if (timestamp === null) {
        delete map[String(windowId)];
      } else {
        map[String(windowId)] = timestamp;
      }
      await writeMap(STORAGE_KEYS.lastOrganizedAtByWindow, map);
    },

    async clearWindow(windowId: number): Promise<void> {
      const key = String(windowId);
      const [managed, undo, last] = await Promise.all([
        readMap<ManagedGroupRecord[]>(STORAGE_KEYS.managedGroupsByWindow),
        readMap<WindowUndoSnapshot>(STORAGE_KEYS.undoSnapshotsByWindow),
        readMap<number>(STORAGE_KEYS.lastOrganizedAtByWindow),
      ]);
      delete managed[key];
      delete undo[key];
      delete last[key];
      await Promise.all([
        writeMap(STORAGE_KEYS.managedGroupsByWindow, managed),
        writeMap(STORAGE_KEYS.undoSnapshotsByWindow, undo),
        writeMap(STORAGE_KEYS.lastOrganizedAtByWindow, last),
      ]);
    },
  };
}
