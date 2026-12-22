import { classifyTabs } from '../core/classifier.js';
import type {
  ActionResult,
  ChromeGroupColor,
  ClassifiableTab,
  GroupSnapshotEntry,
  GroupSummaryItem,
  ManagedGroupRecord,
  TabSnapshotEntry,
  TabSummaryItem,
  WindowStateResponse,
  WindowUndoSnapshot,
} from '../shared/types.js';
import type { StorageAdapter } from './storage.js';

export const TAB_GROUP_ID_NONE = -1;

export interface ChromeBrowserAdapter {
  getLastFocusedWindowId(): Promise<number>;
  queryTabs(windowId: number): Promise<chrome.tabs.Tab[]>;
  queryTabGroups(windowId: number): Promise<chrome.tabGroups.TabGroup[]>;
  groupTabs(tabIds: number[], options: { windowId?: number; groupId?: number }): Promise<number>;
  ungroupTabs(tabIds: number[]): Promise<void>;
  updateTabGroup(
    groupId: number,
    props: { title?: string; color?: ChromeGroupColor; collapsed?: boolean }
  ): Promise<chrome.tabGroups.TabGroup | undefined>;
  moveTab(tabId: number, index: number): Promise<void>;
  activateTab(tabId: number): Promise<void>;
  setActionBadge?(enabled: boolean): Promise<void>;
}

export function createChromeBrowserAdapter(): ChromeBrowserAdapter {
  return {
    async getLastFocusedWindowId(): Promise<number> {
      const win = await chrome.windows.getLastFocused({ populate: false });
      if (win.id === undefined) {
        throw new Error('No se encontró una ventana activa de Chrome.');
      }
      return win.id;
    },

    async queryTabs(windowId: number): Promise<chrome.tabs.Tab[]> {
      return chrome.tabs.query({ windowId });
    },

    async queryTabGroups(windowId: number): Promise<chrome.tabGroups.TabGroup[]> {
      return chrome.tabGroups.query({ windowId });
    },

    async groupTabs(tabIds: number[], options: { windowId?: number; groupId?: number }): Promise<number> {
      const normalizedIds = tabIds as [number, ...number[]];
      if (options.groupId !== undefined) {
        return chrome.tabs.group({
          tabIds: normalizedIds,
          groupId: options.groupId,
        });
      }
      return chrome.tabs.group({
        tabIds: normalizedIds,
        createProperties: options.windowId !== undefined ? { windowId: options.windowId } : undefined,
      });
    },

    async ungroupTabs(tabIds: number[]): Promise<void> {
      if (tabIds.length === 0) return;
      await chrome.tabs.ungroup(tabIds as [number, ...number[]]);
    },

    async updateTabGroup(
      groupId: number,
      props: { title?: string; color?: ChromeGroupColor; collapsed?: boolean }
    ): Promise<chrome.tabGroups.TabGroup | undefined> {
      return chrome.tabGroups.update(groupId, props);
    },

    async moveTab(tabId: number, index: number): Promise<void> {
      await chrome.tabs.move(tabId, { index });
    },

    async activateTab(tabId: number): Promise<void> {
      await chrome.tabs.update(tabId, { active: true });
    },

    async setActionBadge(enabled: boolean): Promise<void> {
      if (enabled) {
        await chrome.action.setBadgeText({ text: '' });
      } else {
        await chrome.action.setBadgeBackgroundColor({ color: '#334155' });
        await chrome.action.setBadgeText({ text: 'OFF' });
      }
    },
  };
}

function isValidChromeColor(color: string | undefined): color is ChromeGroupColor {
  return (
    color === 'grey' ||
    color === 'blue' ||
    color === 'red' ||
    color === 'yellow' ||
    color === 'green' ||
    color === 'pink' ||
    color === 'purple' ||
    color === 'cyan' ||
    color === 'orange'
  );
}

function toSafeColor(color: string | undefined): ChromeGroupColor {
  return isValidChromeColor(color) ? color : 'grey';
}

function extractDomainLabel(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'chrome:' || parsed.protocol === 'edge:' || parsed.protocol === 'about:') {
      return parsed.protocol.replace(':', '');
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export interface CreateGroupInput {
  title: string;
  color: ChromeGroupColor;
  tabIds: number[];
  collapsed?: boolean;
  windowId?: number;
}

export interface UpdateGroupInput {
  groupId: number;
  title: string;
  color: ChromeGroupColor;
  tabIds?: number[];
  collapsed?: boolean;
  windowId?: number;
}

export class TabOrganizer {
  private readonly browser: ChromeBrowserAdapter;
  private readonly storage: StorageAdapter;

  constructor(browser: ChromeBrowserAdapter, storage: StorageAdapter) {
    this.browser = browser;
    this.storage = storage;
  }

  private async resolveWindowId(windowId?: number): Promise<number> {
    if (windowId !== undefined) return windowId;
    return this.browser.getLastFocusedWindowId();
  }

  /**
   * Reconciles stored Tab-managed group IDs with live Chrome tabGroups.
   * If a group was deleted or manually renamed by the user, it is no longer treated as Tab-managed.
   */
  private async getActiveManagedGroupIds(
    windowId: number,
    liveGroups: chrome.tabGroups.TabGroup[]
  ): Promise<Set<number>> {
    const stored = await this.storage.getManagedGroups(windowId);
    const liveById = new Map(liveGroups.map((g) => [g.id, g]));
    const activeRecords: ManagedGroupRecord[] = [];
    const managedIds = new Set<number>();

    for (const record of stored) {
      const live = liveById.get(record.groupId);
      if (!live) continue;
      // If user explicitly renamed a Tab-managed group, honor it as a manual user group.
      const liveTitle = (live.title ?? '').trim();
      if (liveTitle !== record.title.trim()) {
        continue;
      }
      activeRecords.push(record);
      managedIds.add(record.groupId);
    }

    if (activeRecords.length !== stored.length) {
      await this.storage.setManagedGroups(windowId, activeRecords);
    }

    return managedIds;
  }

  async getWindowState(windowIdInput?: number): Promise<WindowStateResponse> {
    const windowId = await this.resolveWindowId(windowIdInput);
    const [enabled, tabs, liveGroups, undoSnapshot, lastOrganizedAt] = await Promise.all([
      this.storage.getEnabled(),
      this.browser.queryTabs(windowId),
      this.browser.queryTabGroups(windowId),
      this.storage.getUndoSnapshot(windowId),
      this.storage.getLastOrganizedAt(windowId),
    ]);

    const managedIds = await this.getActiveManagedGroupIds(windowId, liveGroups);
    const sortedTabs = [...tabs].sort((a, b) => a.index - b.index);

    const tabCountByGroup = new Map<number, number>();
    const tabIdsByGroup = new Map<number, number[]>();
    const firstTabByGroup = new Map<number, number>();
    const tabSummaries: TabSummaryItem[] = [];
    let pinnedTabs = 0;
    let ungroupedTabs = 0;

    for (const tab of sortedTabs) {
      const gId = tab.groupId ?? TAB_GROUP_ID_NONE;
      const url = tab.url ?? tab.pendingUrl ?? '';
      if (tab.id !== undefined) {
        tabSummaries.push({
          id: tab.id,
          title: (tab.title ?? '').trim() || extractDomainLabel(url) || 'Sin título',
          url,
          domain: extractDomainLabel(url),
          favIconUrl: tab.favIconUrl ?? '',
          groupId: gId,
          pinned: Boolean(tab.pinned),
          active: Boolean(tab.active),
        });
      }

      if (tab.pinned) {
        pinnedTabs += 1;
        continue;
      }
      if (gId === TAB_GROUP_ID_NONE) {
        ungroupedTabs += 1;
      } else {
        tabCountByGroup.set(gId, (tabCountByGroup.get(gId) ?? 0) + 1);
        if (tab.id !== undefined) {
          const list = tabIdsByGroup.get(gId) ?? [];
          list.push(tab.id);
          tabIdsByGroup.set(gId, list);
          if (!firstTabByGroup.has(gId)) {
            firstTabByGroup.set(gId, tab.id);
          }
        }
      }
    }

    const groupSummaries: GroupSummaryItem[] = liveGroups
      .filter((g) => (tabCountByGroup.get(g.id) ?? 0) > 0)
      .map((g) => ({
        id: g.id,
        title: (g.title ?? '').trim() || 'Sin nombre',
        color: toSafeColor(g.color),
        tabCount: tabCountByGroup.get(g.id) ?? 0,
        tabIds: tabIdsByGroup.get(g.id) ?? [],
        collapsed: Boolean(g.collapsed),
        managedByTab: managedIds.has(g.id),
        firstTabId: firstTabByGroup.get(g.id) ?? null,
      }))
      .sort((a, b) => {
        const idxA = sortedTabs.find((t) => t.id === a.firstTabId)?.index ?? 9999;
        const idxB = sortedTabs.find((t) => t.id === b.firstTabId)?.index ?? 9999;
        return idxA - idxB;
      });

    const managedGroupsCount = groupSummaries.filter((g) => g.managedByTab).length;
    const manualGroupsCount = groupSummaries.length - managedGroupsCount;

    return {
      windowId,
      enabled,
      totalTabs: tabs.length,
      pinnedTabs,
      ungroupedTabs,
      totalGroups: groupSummaries.length,
      managedGroupsCount,
      manualGroupsCount,
      canUndo: undoSnapshot !== null,
      hasOrganizedBefore: lastOrganizedAt !== null || managedGroupsCount > 0,
      lastOrganizedAt,
      groups: groupSummaries,
      tabs: tabSummaries,
    };
  }

  async organizeWindow(windowIdInput?: number): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(windowIdInput);
    const enabled = await this.storage.getEnabled();
    if (!enabled) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'Tab está desactivada. Actívala para organizar tus pestañas.',
        groupsCreated: 0,
        tabsOrganized: 0,
        state,
      };
    }

    const [tabs, liveGroups] = await Promise.all([
      this.browser.queryTabs(windowId),
      this.browser.queryTabGroups(windowId),
    ]);

    const managedIds = await this.getActiveManagedGroupIds(windowId, liveGroups);
    const manualGroups = liveGroups.filter((g) => !managedIds.has(g.id));
    const manualGroupIds = new Set(manualGroups.map((g) => g.id));
    const reservedManualColors: ChromeGroupColor[] = manualGroups.map((g) => toSafeColor(g.color));

    // Only eligible tabs: never pinned, never inside user-created manual groups.
    const eligibleTabs: ClassifiableTab[] = [];
    const managedTabIdsToReset: number[] = [];

    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      if (tab.pinned) continue;
      const groupId = tab.groupId ?? TAB_GROUP_ID_NONE;
      if (groupId !== TAB_GROUP_ID_NONE && manualGroupIds.has(groupId)) {
        // Strictly preserve manual groups!
        continue;
      }
      if (groupId !== TAB_GROUP_ID_NONE && managedIds.has(groupId)) {
        managedTabIdsToReset.push(tab.id);
      }
      eligibleTabs.push({
        id: tab.id,
        url: tab.url ?? tab.pendingUrl ?? '',
        title: tab.title ?? '',
        index: tab.index,
        pinned: Boolean(tab.pinned),
        groupId,
        active: Boolean(tab.active),
      });
    }

    if (eligibleTabs.length < 2) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message:
          manualGroupIds.size > 0
            ? 'No hay suficientes pestañas libres para agrupar; tus grupos manuales se mantienen intactos.'
            : 'Abre al menos 2 pestañas relacionadas para organizarlas en grupos.',
        groupsCreated: 0,
        tabsOrganized: 0,
        preservedManualGroups: manualGroupIds.size,
        state,
      };
    }

    const plan = classifyTabs(eligibleTabs, {
      reservedColors: reservedManualColors,
    });

    if (plan.groups.length === 0) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'Tus pestañas actuales son muy diversas; no se crearon grupos innecesarios.',
        groupsCreated: 0,
        tabsOrganized: 0,
        preservedManualGroups: manualGroupIds.size,
        state,
      };
    }

    // Snapshot BEFORE mutating anything for reliable Undo.
    const tabSnapshots: TabSnapshotEntry[] = [...tabs]
      .filter((t): t is chrome.tabs.Tab & { id: number } => t.id !== undefined)
      .sort((a, b) => a.index - b.index)
      .map((t) => ({
        tabId: t.id,
        index: t.index,
        groupId: t.groupId ?? TAB_GROUP_ID_NONE,
      }));

    const groupSnapshots: GroupSnapshotEntry[] = liveGroups.map((g) => ({
      groupId: g.id,
      title: (g.title ?? '').trim(),
      color: toSafeColor(g.color),
      collapsed: Boolean(g.collapsed),
      managedByTab: managedIds.has(g.id),
    }));

    // Re-organization step: release tabs from previous Tab-managed groups ONLY.
    if (managedTabIdsToReset.length > 0) {
      await this.browser.ungroupTabs(managedTabIdsToReset);
    }

    const now = Date.now();
    const newManagedRecords: ManagedGroupRecord[] = [];
    const createdGroupIds: number[] = [];
    let tabsOrganized = 0;

    for (const planned of plan.groups) {
      if (planned.tabIds.length === 0) continue;
      const newGroupId = await this.browser.groupTabs(planned.tabIds, { windowId });
      await this.browser.updateTabGroup(newGroupId, {
        title: planned.title,
        color: planned.color,
        collapsed: true,
      });

      createdGroupIds.push(newGroupId);
      newManagedRecords.push({
        groupId: newGroupId,
        title: planned.title,
        color: planned.color,
        createdAt: now,
      });
      tabsOrganized += planned.tabIds.length;
    }

    const snapshot: WindowUndoSnapshot = {
      windowId,
      createdAt: now,
      tabs: tabSnapshots,
      groups: groupSnapshots,
      createdGroupIds,
      previousManagedGroupIds: Array.from(managedIds),
    };

    await Promise.all([
      this.storage.setManagedGroups(windowId, newManagedRecords),
      this.storage.setUndoSnapshot(windowId, snapshot),
      this.storage.setLastOrganizedAt(windowId, now),
    ]);

    const state = await this.getWindowState(windowId);
    const groupWord = createdGroupIds.length === 1 ? 'grupo' : 'grupos';
    const tabWord = tabsOrganized === 1 ? 'pestaña' : 'pestañas';
    return {
      ok: true,
      message: `${createdGroupIds.length} ${groupWord} creados · ${tabsOrganized} ${tabWord} organizadas`,
      groupsCreated: createdGroupIds.length,
      tabsOrganized,
      preservedManualGroups: manualGroupIds.size,
      state,
    };
  }

  async undoLastOrganize(windowIdInput?: number): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(windowIdInput);
    const snapshot = await this.storage.getUndoSnapshot(windowId);

    if (!snapshot) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'No hay ninguna organización reciente para deshacer.',
        state,
      };
    }

    const [currentTabs, currentGroups] = await Promise.all([
      this.browser.queryTabs(windowId),
      this.browser.queryTabGroups(windowId),
    ]);

    const liveTabMap = new Map<number, chrome.tabs.Tab>();
    for (const tab of currentTabs) {
      if (tab.id !== undefined) {
        liveTabMap.set(tab.id, tab);
      }
    }
    const liveGroupIds = new Set(currentGroups.map((g) => g.id));
    const snapshotGroupMap = new Map(snapshot.groups.map((g) => [g.groupId, g]));

    // 1. Ungroup tabs that were previously ungrouped (never touching pinned tabs)
    const tabsToUngroup: number[] = [];
    for (const entry of snapshot.tabs) {
      const liveTab = liveTabMap.get(entry.tabId);
      if (!liveTab || liveTab.pinned) continue;
      const currentGroupId = liveTab.groupId ?? TAB_GROUP_ID_NONE;
      if (entry.groupId === TAB_GROUP_ID_NONE && currentGroupId !== TAB_GROUP_ID_NONE) {
        tabsToUngroup.push(entry.tabId);
      }
    }
    if (tabsToUngroup.length > 0) {
      await this.browser.ungroupTabs(tabsToUngroup);
    }

    // 2. Restore tabs that belonged to prior groups (including prior Tab-managed groups before a re-organize)
    const tabsByOldGroup = new Map<number, number[]>();
    for (const entry of snapshot.tabs) {
      if (entry.groupId === TAB_GROUP_ID_NONE) continue;
      const liveTab = liveTabMap.get(entry.tabId);
      if (!liveTab || liveTab.pinned) continue;
      const list = tabsByOldGroup.get(entry.groupId) ?? [];
      list.push(entry.tabId);
      tabsByOldGroup.set(entry.groupId, list);
    }

    const restoredManagedRecords: ManagedGroupRecord[] = [];
    for (const [oldGroupId, tabIds] of tabsByOldGroup.entries()) {
      if (tabIds.length === 0) continue;
      const groupMeta = snapshotGroupMap.get(oldGroupId);

      // Check if tabs are already in that intact live group
      const alreadyIntact =
        liveGroupIds.has(oldGroupId) &&
        tabIds.every((id) => liveTabMap.get(id)?.groupId === oldGroupId);

      let targetGroupId = oldGroupId;
      if (!alreadyIntact) {
        if (liveGroupIds.has(oldGroupId)) {
          targetGroupId = await this.browser.groupTabs(tabIds, { groupId: oldGroupId });
        } else {
          targetGroupId = await this.browser.groupTabs(tabIds, { windowId });
        }
        if (groupMeta) {
          await this.browser.updateTabGroup(targetGroupId, {
            title: groupMeta.title,
            color: groupMeta.color,
            collapsed: groupMeta.collapsed,
          });
        }
      }

      if (groupMeta?.managedByTab) {
        restoredManagedRecords.push({
          groupId: targetGroupId,
          title: groupMeta.title,
          color: groupMeta.color,
          createdAt: snapshot.createdAt,
        });
      }
    }

    // 3. Best-effort restore original tab order for unpinned tabs
    const pinnedCount = currentTabs.filter((t) => t.pinned).length;
    const unpinnedSnapshots = snapshot.tabs
      .filter((entry) => {
        const live = liveTabMap.get(entry.tabId);
        return live !== undefined && !live.pinned;
      })
      .sort((a, b) => a.index - b.index);

    for (let i = 0; i < unpinnedSnapshots.length; i += 1) {
      const entry = unpinnedSnapshots[i];
      if (!entry) continue;
      const targetIndex = Math.max(pinnedCount, Math.min(entry.index, currentTabs.length - 1));
      try {
        await this.browser.moveTab(entry.tabId, targetIndex);
      } catch {
        // Moving across group boundaries can be adjusted by Chrome; safely ignore non-fatal move errors.
      }
    }

    await Promise.all([
      this.storage.setManagedGroups(windowId, restoredManagedRecords),
      this.storage.setUndoSnapshot(windowId, null),
    ]);

    const state = await this.getWindowState(windowId);
    return {
      ok: true,
      message: 'Última organización deshecha correctamente.',
      state,
    };
  }

  async focusGroup(groupId: number, windowIdInput?: number): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(windowIdInput);
    const tabs = await this.browser.queryTabs(windowId);
    const groupTabs = tabs
      .filter((t) => t.groupId === groupId && t.id !== undefined)
      .sort((a, b) => a.index - b.index);

    const firstTab = groupTabs[0];
    if (firstTab?.id !== undefined) {
      try {
        await this.browser.updateTabGroup(groupId, { collapsed: false });
      } catch {
        // Group may already be expanded or removed.
      }
      await this.browser.activateTab(firstTab.id);
    }

    const state = await this.getWindowState(windowId);
    return {
      ok: true,
      message: 'Grupo enfocado.',
      state,
    };
  }

  async toggleGroupCollapse(
    groupId: number,
    collapsed: boolean,
    windowIdInput?: number
  ): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(windowIdInput);
    try {
      await this.browser.updateTabGroup(groupId, { collapsed });
    } catch {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'No se pudo cambiar el estado de la carpeta.',
        state,
      };
    }

    const state = await this.getWindowState(windowId);
    return {
      ok: true,
      message: collapsed ? 'Carpeta cerrada.' : 'Carpeta abierta.',
      state,
    };
  }

  private async promoteToManualGroup(windowId: number, groupId: number): Promise<void> {
    const stored = await this.storage.getManagedGroups(windowId);
    const filtered = stored.filter((r) => r.groupId !== groupId);
    if (filtered.length !== stored.length) {
      await this.storage.setManagedGroups(windowId, filtered);
    }
  }

  async createGroup(input: CreateGroupInput): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(input.windowId);
    const title = input.title.trim().slice(0, 32);
    const color = toSafeColor(input.color);

    if (!title) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'Escribe un nombre para la carpeta.',
        state,
      };
    }

    const tabs = await this.browser.queryTabs(windowId);
    const eligibleIds = new Set(
      tabs
        .filter((t): t is chrome.tabs.Tab & { id: number } => t.id !== undefined && !t.pinned)
        .map((t) => t.id)
    );
    const validTabIds = Array.from(new Set(input.tabIds)).filter((id) => eligibleIds.has(id));

    if (validTabIds.length === 0) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'Selecciona al menos una pestaña para crear la carpeta.',
        state,
      };
    }

    const newGroupId = await this.browser.groupTabs(validTabIds, { windowId });
    await this.browser.updateTabGroup(newGroupId, {
      title,
      color,
      collapsed: input.collapsed ?? false,
    });

    // Created manually by user -> NOT added to managedGroups so it stays protected.
    const state = await this.getWindowState(windowId);
    const tabWord = validTabIds.length === 1 ? 'pestaña' : 'pestañas';
    return {
      ok: true,
      message: `Carpeta «${title}» creada con ${validTabIds.length} ${tabWord}.`,
      groupsCreated: 1,
      tabsOrganized: validTabIds.length,
      state,
    };
  }

  async updateGroup(input: UpdateGroupInput): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(input.windowId);
    const title = input.title.trim().slice(0, 32);
    const color = toSafeColor(input.color);

    if (!title) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'El nombre de la carpeta no puede estar vacío.',
        state,
      };
    }

    const [tabs, liveGroups] = await Promise.all([
      this.browser.queryTabs(windowId),
      this.browser.queryTabGroups(windowId),
    ]);

    const targetGroup = liveGroups.find((g) => g.id === input.groupId);
    if (!targetGroup) {
      const state = await this.getWindowState(windowId);
      return {
        ok: false,
        message: 'La carpeta ya no existe en esta ventana.',
        state,
      };
    }

    // Handle tab membership updates if explicitly provided
    let removedAllTabs = false;
    if (input.tabIds !== undefined) {
      const unpinnedMap = new Map<number, chrome.tabs.Tab>();
      for (const tab of tabs) {
        if (tab.id !== undefined && !tab.pinned) {
          unpinnedMap.set(tab.id, tab);
        }
      }

      const desiredIds = new Set(input.tabIds.filter((id) => unpinnedMap.has(id)));
      const currentIds = new Set(
        Array.from(unpinnedMap.values())
          .filter((t) => t.groupId === input.groupId && t.id !== undefined)
          .map((t) => t.id as number)
      );

      const toRemove = Array.from(currentIds).filter((id) => !desiredIds.has(id));
      const toAdd = Array.from(desiredIds).filter((id) => !currentIds.has(id));

      if (desiredIds.size === 0) {
        removedAllTabs = true;
        if (currentIds.size > 0) {
          await this.browser.ungroupTabs(Array.from(currentIds));
        }
      } else {
        if (toAdd.length > 0) {
          await this.browser.groupTabs(toAdd, { groupId: input.groupId });
        }
        if (toRemove.length > 0) {
          await this.browser.ungroupTabs(toRemove);
        }
      }
    }

    if (removedAllTabs) {
      await this.promoteToManualGroup(windowId, input.groupId);
      const state = await this.getWindowState(windowId);
      return {
        ok: true,
        message: `Carpeta «${title}» desagrupada (pestañas liberadas).`,
        state,
      };
    }

    const updateProps: { title: string; color: ChromeGroupColor; collapsed?: boolean } = {
      title,
      color,
    };
    if (input.collapsed !== undefined) {
      updateProps.collapsed = input.collapsed;
    }

    await this.browser.updateTabGroup(input.groupId, updateProps);
    // Any user edit promotes the group to Manual so auto-reorganize respects it.
    await this.promoteToManualGroup(windowId, input.groupId);

    const state = await this.getWindowState(windowId);
    return {
      ok: true,
      message: `Carpeta «${title}» actualizada.`,
      state,
    };
  }

  async deleteGroup(groupId: number, windowIdInput?: number): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(windowIdInput);
    const [tabs, liveGroups] = await Promise.all([
      this.browser.queryTabs(windowId),
      this.browser.queryTabGroups(windowId),
    ]);

    const targetGroup = liveGroups.find((g) => g.id === groupId);
    const label = (targetGroup?.title ?? '').trim() || 'carpeta';

    const tabIdsToRelease = tabs
      .filter(
        (t): t is chrome.tabs.Tab & { id: number } =>
          t.id !== undefined && !t.pinned && t.groupId === groupId
      )
      .map((t) => t.id);

    if (tabIdsToRelease.length > 0) {
      await this.browser.ungroupTabs(tabIdsToRelease);
    }

    await this.promoteToManualGroup(windowId, groupId);
    const state = await this.getWindowState(windowId);
    const tabWord = tabIdsToRelease.length === 1 ? 'pestaña liberada' : 'pestañas liberadas';
    return {
      ok: true,
      message: `«${label}» desagrupada · ${tabIdsToRelease.length} ${tabWord}.`,
      state,
    };
  }

  async syncBadge(): Promise<void> {
    const enabled = await this.storage.getEnabled();
    await this.browser.setActionBadge?.(enabled);
  }

  async setEnabled(enabled: boolean, windowIdInput?: number): Promise<ActionResult> {
    const windowId = await this.resolveWindowId(windowIdInput);
    await this.storage.setEnabled(enabled);
    await this.browser.setActionBadge?.(enabled);

    if (!enabled) {
      const trackedWindowIds = new Set<number>(await this.storage.getAllManagedWindowIds());
      trackedWindowIds.add(windowId);

      let removedGroupsCount = 0;
      let ungroupedTabsCount = 0;

      for (const targetWinId of trackedWindowIds) {
        try {
          const [tabs, liveGroups] = await Promise.all([
            this.browser.queryTabs(targetWinId),
            this.browser.queryTabGroups(targetWinId),
          ]);
          const managedIds = await this.getActiveManagedGroupIds(targetWinId, liveGroups);
          if (managedIds.size > 0) {
            const tabIdsToUngroup = tabs
              .filter(
                (t): t is chrome.tabs.Tab & { id: number } =>
                  t.id !== undefined &&
                  !t.pinned &&
                  t.groupId !== undefined &&
                  managedIds.has(t.groupId)
              )
              .map((t) => t.id);

            if (tabIdsToUngroup.length > 0) {
              await this.browser.ungroupTabs(tabIdsToUngroup);
              removedGroupsCount += managedIds.size;
              ungroupedTabsCount += tabIdsToUngroup.length;
            }
          }
          await Promise.all([
            this.storage.setManagedGroups(targetWinId, []),
            this.storage.setUndoSnapshot(targetWinId, null),
          ]);
        } catch {
          // A previously tracked window may have been closed; clean up its storage safely.
          await this.storage.clearWindow(targetWinId);
        }
      }

      const state = await this.getWindowState(windowId);
      const message =
        removedGroupsCount > 0
          ? `Tab desactivada · ${removedGroupsCount} ${removedGroupsCount === 1 ? 'grupo quitado' : 'grupos quitados'} (${ungroupedTabsCount} pestañas liberadas)`
          : 'Tab desactivada · Los grupos automáticos están apagados.';

      return {
        ok: true,
        message,
        state,
      };
    }

    // When re-enabled, organize the current window automatically if possible.
    const organizeResult = await this.organizeWindow(windowId);
    if (organizeResult.ok) {
      return {
        ...organizeResult,
        message: `Tab activada · ${organizeResult.message}`,
      };
    }

    const state = await this.getWindowState(windowId);
    return {
      ok: true,
      message: 'Tab activada · Lista para organizar tus pestañas.',
      state,
    };
  }
}
