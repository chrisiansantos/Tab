import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TAB_GROUP_ID_NONE,
  TabOrganizer,
  type ChromeBrowserAdapter,
} from '../src/background/organizer.js';
import { createChromeStorageAdapter } from '../src/background/storage.js';
import type { ChromeGroupColor } from '../src/shared/types.js';

interface MockTab {
  id: number;
  windowId: number;
  url: string;
  title: string;
  index: number;
  pinned: boolean;
  groupId: number;
  active: boolean;
}

interface MockGroup {
  id: number;
  windowId: number;
  title: string;
  color: ChromeGroupColor;
  collapsed: boolean;
}

function createMockEnv(initialTabs: MockTab[], initialGroups: MockGroup[] = []) {
  const tabs: MockTab[] = initialTabs.map((t) => ({ ...t }));
  const groups = new Map<number, MockGroup>(initialGroups.map((g) => [g.id, { ...g }]));
  let nextGroupId = 100;
  const store: Record<string, unknown> = {};

  const memoryStorage = createChromeStorageAdapter({
    async get(key: string) {
      return { [key]: store[key] };
    },
    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },
  });

  function cleanupEmptyGroups() {
    for (const groupId of Array.from(groups.keys())) {
      const hasTab = tabs.some((t) => t.groupId === groupId);
      if (!hasTab) groups.delete(groupId);
    }
  }

  const badgeStates: boolean[] = [];

  const browser: ChromeBrowserAdapter = {
    async setActionBadge(enabled: boolean) {
      badgeStates.push(enabled);
    },
    async getLastFocusedWindowId() {
      return 1;
    },
    async queryTabs(windowId: number) {
      return tabs
        .filter((t) => t.windowId === windowId)
        .sort((a, b) => a.index - b.index)
        .map((t) => ({ ...t }) as unknown as chrome.tabs.Tab);
    },
    async queryTabGroups(windowId: number) {
      return Array.from(groups.values())
        .filter((g) => g.windowId === windowId)
        .map((g) => ({ ...g }) as unknown as chrome.tabGroups.TabGroup);
    },
    async groupTabs(tabIds: number[], options: { windowId?: number; groupId?: number }) {
      let targetGroupId = options.groupId;
      if (targetGroupId === undefined) {
        targetGroupId = nextGroupId;
        nextGroupId += 1;
        groups.set(targetGroupId, {
          id: targetGroupId,
          windowId: options.windowId ?? 1,
          title: '',
          color: 'grey',
          collapsed: false,
        });
      }
      for (const id of tabIds) {
        const tab = tabs.find((t) => t.id === id);
        if (!tab) throw new Error(`Missing tab ${id}`);
        if (tab.pinned) throw new Error(`Cannot group pinned tab ${id}`);
        tab.groupId = targetGroupId;
      }
      cleanupEmptyGroups();
      return targetGroupId;
    },
    async ungroupTabs(tabIds: number[]) {
      for (const id of tabIds) {
        const tab = tabs.find((t) => t.id === id);
        if (tab) tab.groupId = TAB_GROUP_ID_NONE;
      }
      cleanupEmptyGroups();
    },
    async updateTabGroup(groupId: number, props) {
      const group = groups.get(groupId);
      if (!group) throw new Error(`Missing group ${groupId}`);
      if (props.title !== undefined) group.title = props.title;
      if (props.color !== undefined) group.color = props.color;
      if (props.collapsed !== undefined) group.collapsed = props.collapsed;
      return { ...group } as unknown as chrome.tabGroups.TabGroup;
    },
    async moveTab(tabId: number, index: number) {
      const idx = tabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return;
      const [tab] = tabs.splice(idx, 1);
      if (!tab) return;
      tabs.splice(Math.max(0, Math.min(index, tabs.length)), 0, tab);
      tabs.forEach((t, i) => {
        t.index = i;
      });
    },
    async activateTab(tabId: number) {
      for (const t of tabs) t.active = t.id === tabId;
    },
  };

  return {
    tabs,
    groups,
    badgeStates,
    organizer: new TabOrganizer(browser, memoryStorage),
  };
}

test('organizes tabs, preserves manual groups, supports re-organize and undo, and never closes tabs', async () => {
  const initialTabs: MockTab[] = [
    // Existing manual group (id=50)
    { id: 1, windowId: 1, url: 'https://docs.google.com/document/d/1', title: 'Tesis Capitulo 1', index: 0, pinned: false, groupId: 50, active: false },
    { id: 2, windowId: 1, url: 'https://github.com/my/thesis', title: 'Thesis Repo', index: 1, pinned: false, groupId: 50, active: false },
    // Pinned tab
    { id: 3, windowId: 1, url: 'https://mail.google.com', title: 'Gmail', index: 2, pinned: true, groupId: -1, active: false },
    // Ungrouped tabs
    { id: 4, windowId: 1, url: 'https://www.youtube.com/watch?v=1', title: 'Video 1 - YouTube', index: 3, pinned: false, groupId: -1, active: true },
    { id: 5, windowId: 1, url: 'https://www.youtube.com/watch?v=2', title: 'Video 2 - YouTube', index: 4, pinned: false, groupId: -1, active: false },
    { id: 6, windowId: 1, url: 'https://chatgpt.com', title: 'ChatGPT', index: 5, pinned: false, groupId: -1, active: false },
    { id: 7, windowId: 1, url: 'https://gemini.google.com', title: 'Gemini', index: 6, pinned: false, groupId: -1, active: false },
  ];

  const manualGroup: MockGroup = {
    id: 50,
    windowId: 1,
    title: 'Mi Proyecto',
    color: 'purple',
    collapsed: false,
  };

  const { tabs, groups, organizer } = createMockEnv(initialTabs, [manualGroup]);
  const originalTabIds = tabs.map((t) => t.id).sort((a, b) => a - b);

  // 1. Organize
  const orgResult = await organizer.organizeWindow(1);
  assert.equal(orgResult.ok, true);
  assert.equal(orgResult.groupsCreated, 2);
  assert.equal(orgResult.tabsOrganized, 4);
  assert.equal(orgResult.preservedManualGroups, 1);

  // Manual group untouched
  assert.equal(tabs.find((t) => t.id === 1)?.groupId, 50);
  assert.equal(tabs.find((t) => t.id === 2)?.groupId, 50);
  assert.equal(groups.get(50)?.title, 'Mi Proyecto');

  // Pinned tab untouched
  assert.equal(tabs.find((t) => t.id === 3)?.groupId, -1);

  // AI group avoided purple because manual group uses purple!
  const aiGroup = Array.from(groups.values()).find((g) => g.title === 'AI');
  const ytGroup = Array.from(groups.values()).find((g) => g.title === 'YT');
  assert.ok(aiGroup);
  assert.ok(ytGroup);
  assert.notEqual(aiGroup!.color, 'purple');
  assert.equal(ytGroup!.color, 'red');
  assert.equal(aiGroup!.collapsed, true);
  assert.equal(ytGroup!.collapsed, true);

  // Add two new DEV tabs and re-organize
  tabs.push(
    { id: 8, windowId: 1, url: 'https://github.com/org/repo', title: 'GitHub Repo', index: 7, pinned: false, groupId: -1, active: false },
    { id: 9, windowId: 1, url: 'https://stackoverflow.com/questions/99', title: 'Stack Overflow TS', index: 8, pinned: false, groupId: -1, active: false }
  );

  const reorgResult = await organizer.organizeWindow(1);
  assert.equal(reorgResult.ok, true);
  assert.equal(reorgResult.groupsCreated, 3); // YT, AI, DEV
  assert.equal(tabs.find((t) => t.id === 1)?.groupId, 50); // Manual group STILL untouched

  // Undo re-organization: DEV tabs should return to ungrouped, previous YT & AI restored
  const undoResult = await organizer.undoLastOrganize(1);
  assert.equal(undoResult.ok, true);
  assert.equal(tabs.find((t) => t.id === 8)?.groupId, -1);
  assert.equal(tabs.find((t) => t.id === 9)?.groupId, -1);
  assert.equal(tabs.find((t) => t.id === 1)?.groupId, 50);
  assert.equal(undoResult.state.canUndo, false);

  // Verify no original tab was ever closed or lost
  const currentIds = tabs.map((t) => t.id);
  for (const id of originalTabIds) {
    assert.ok(currentIds.includes(id));
  }
});

test('treats a Tab-created group as manual once the user renames it', async () => {
  const initialTabs: MockTab[] = [
    { id: 1, windowId: 1, url: 'https://www.youtube.com/watch?v=1', title: 'A - YouTube', index: 0, pinned: false, groupId: -1, active: true },
    { id: 2, windowId: 1, url: 'https://www.youtube.com/watch?v=2', title: 'B - YouTube', index: 1, pinned: false, groupId: -1, active: false },
    { id: 3, windowId: 1, url: 'https://github.com/a/b', title: 'GitHub A', index: 2, pinned: false, groupId: -1, active: false },
    { id: 4, windowId: 1, url: 'https://stackoverflow.com/questions/2', title: 'SO B', index: 3, pinned: false, groupId: -1, active: false },
  ];

  const { tabs, groups, organizer } = createMockEnv(initialTabs);
  await organizer.organizeWindow(1);

  const ytGroup = Array.from(groups.values()).find((g) => g.title === 'YT');
  assert.ok(ytGroup);
  if (!ytGroup) throw new Error('Expected YT group');

  // Simulate user renaming the YT group manually
  ytGroup.title = 'Música';

  const second = await organizer.organizeWindow(1);
  assert.equal(second.ok, true);
  assert.equal(second.preservedManualGroups, 1);
  assert.equal(groups.get(ytGroup.id)?.title, 'Música');
  assert.equal(tabs.find((t) => t.id === 1)?.groupId, ytGroup.id);
});

test('disabling Tab removes Tab-created groups, keeps manual groups and tabs intact, and re-enabling restores grouping', async () => {
  const initialTabs: MockTab[] = [
    { id: 1, windowId: 1, url: 'https://docs.google.com/document/d/1', title: 'Manual Doc', index: 0, pinned: false, groupId: 77, active: false },
    { id: 2, windowId: 1, url: 'https://www.youtube.com/watch?v=1', title: 'Video 1 - YouTube', index: 1, pinned: false, groupId: -1, active: true },
    { id: 3, windowId: 1, url: 'https://www.youtube.com/watch?v=2', title: 'Video 2 - YouTube', index: 2, pinned: false, groupId: -1, active: false },
    { id: 4, windowId: 1, url: 'https://chatgpt.com', title: 'ChatGPT', index: 3, pinned: false, groupId: -1, active: false },
    { id: 5, windowId: 1, url: 'https://gemini.google.com', title: 'Gemini', index: 4, pinned: false, groupId: -1, active: false },
  ];
  const manualGroup: MockGroup = {
    id: 77,
    windowId: 1,
    title: 'Personal',
    color: 'green',
    collapsed: false,
  };

  const { tabs, groups, badgeStates, organizer } = createMockEnv(initialTabs, [manualGroup]);

  // Organize while enabled
  const orgRes = await organizer.organizeWindow(1);
  assert.equal(orgRes.ok, true);
  assert.equal(orgRes.state.enabled, true);
  assert.equal(orgRes.state.managedGroupsCount, 2);
  assert.equal(orgRes.state.manualGroupsCount, 1);

  // Disable Tab -> Tab groups removed, manual group preserved, zero tabs closed
  const offRes = await organizer.setEnabled(false, 1);
  assert.equal(offRes.ok, true);
  assert.equal(offRes.state.enabled, false);
  assert.equal(offRes.state.managedGroupsCount, 0);
  assert.equal(offRes.state.manualGroupsCount, 1);
  assert.equal(tabs.length, 5);
  assert.equal(tabs.find((t) => t.id === 1)?.groupId, 77);
  assert.equal(groups.get(77)?.title, 'Personal');
  assert.equal(tabs.find((t) => t.id === 2)?.groupId, -1);
  assert.equal(tabs.find((t) => t.id === 4)?.groupId, -1);
  assert.equal(badgeStates.at(-1), false);

  // Organizing while disabled must be blocked safely
  const blocked = await organizer.organizeWindow(1);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.state.managedGroupsCount, 0);

  // Re-enable Tab -> groups are created again automatically and collapsed
  const onRes = await organizer.setEnabled(true, 1);
  assert.equal(onRes.ok, true);
  assert.equal(onRes.state.enabled, true);
  assert.equal(onRes.state.managedGroupsCount, 2);
  assert.equal(onRes.state.manualGroupsCount, 1);
  assert.equal(tabs.length, 5);
  assert.equal(badgeStates.at(-1), true);
  for (const g of onRes.state.groups) {
    if (g.managedByTab) {
      assert.equal(g.collapsed, true);
    }
  }
});

test('creates, edits, collapses, and ungroups custom folders while preserving manual protection and tabs', async () => {
  const initialTabs: MockTab[] = [
    { id: 1, windowId: 1, url: 'https://www.youtube.com/watch?v=1', title: 'YT 1', index: 0, pinned: false, groupId: -1, active: true },
    { id: 2, windowId: 1, url: 'https://www.youtube.com/watch?v=2', title: 'YT 2', index: 1, pinned: false, groupId: -1, active: false },
    { id: 3, windowId: 1, url: 'https://example.com/a', title: 'Nota A', index: 2, pinned: false, groupId: -1, active: false },
    { id: 4, windowId: 1, url: 'https://example.com/b', title: 'Nota B', index: 3, pinned: false, groupId: -1, active: false },
    { id: 5, windowId: 1, url: 'https://mail.google.com', title: 'Correo', index: 4, pinned: true, groupId: -1, active: false },
  ];

  const { tabs, groups, organizer } = createMockEnv(initialTabs);

  // 1. Create a custom manual folder (ignoring pinned tab 5 even if passed)
  const createRes = await organizer.createGroup({
    title: 'Investigación',
    color: 'cyan',
    tabIds: [3, 5],
    collapsed: true,
    windowId: 1,
  });
  assert.equal(createRes.ok, true);
  assert.equal(createRes.state.manualGroupsCount, 1);
  assert.equal(createRes.state.tabs.length, 5);
  assert.equal(tabs.find((t) => t.id === 5)?.groupId, -1); // pinned untouched

  const customGroup = createRes.state.groups.find((g) => g.title === 'Investigación');
  assert.ok(customGroup);
  if (!customGroup) throw new Error('Expected custom group');
  assert.equal(customGroup.color, 'cyan');
  assert.equal(customGroup.collapsed, true);
  assert.equal(customGroup.managedByTab, false);
  assert.deepEqual(customGroup.tabIds, [3]);

  // 2. Toggle collapse / expand directly
  const expandRes = await organizer.toggleGroupCollapse(customGroup.id, false, 1);
  assert.equal(expandRes.ok, true);
  assert.equal(groups.get(customGroup.id)?.collapsed, false);

  // 3. Auto-organize should preserve custom manual folder and only group remaining free tabs
  const orgRes = await organizer.organizeWindow(1);
  assert.equal(orgRes.ok, true);
  assert.equal(orgRes.preservedManualGroups, 1);
  const autoYt = orgRes.state.groups.find((g) => g.title === 'YT');
  assert.ok(autoYt);
  if (!autoYt) throw new Error('Expected auto YT group');
  assert.equal(autoYt.managedByTab, true);

  // 4. Editing an auto group promotes it to Manual and updates title, color, and tab membership
  const editRes = await organizer.updateGroup({
    groupId: autoYt.id,
    title: 'Videos Fav',
    color: 'pink',
    tabIds: [1, 2, 4],
    collapsed: true,
    windowId: 1,
  });
  assert.equal(editRes.ok, true);
  const edited = editRes.state.groups.find((g) => g.id === autoYt.id);
  assert.ok(edited);
  if (!edited) throw new Error('Expected edited group');
  assert.equal(edited.title, 'Videos Fav');
  assert.equal(edited.color, 'pink');
  assert.equal(edited.collapsed, true);
  assert.equal(edited.managedByTab, false); // promoted to manual!
  assert.deepEqual(edited.tabIds.sort((a, b) => a - b), [1, 2, 4]);

  // 5. Turning Tab OFF must preserve both manual folders and never close any tab
  const offRes = await organizer.setEnabled(false, 1);
  assert.equal(offRes.ok, true);
  assert.equal(offRes.state.manualGroupsCount, 2);
  assert.equal(tabs.length, 5);

  // 6. Deleting (ungrouping) a folder releases its tabs without closing any
  const delRes = await organizer.deleteGroup(customGroup.id, 1);
  assert.equal(delRes.ok, true);
  assert.equal(tabs.length, 5);
  assert.equal(tabs.find((t) => t.id === 3)?.groupId, -1);
  assert.equal(groups.has(customGroup.id), false);
});
