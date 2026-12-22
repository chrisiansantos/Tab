export type ChromeGroupColor =
  | 'grey'
  | 'blue'
  | 'red'
  | 'yellow'
  | 'green'
  | 'pink'
  | 'purple'
  | 'cyan'
  | 'orange';

export interface ClassifiableTab {
  id: number;
  url: string;
  title: string;
  index: number;
  pinned: boolean;
  groupId: number;
  active?: boolean;
}

export interface PlannedGroup {
  key: string;
  title: string;
  color: ChromeGroupColor;
  tabIds: number[];
  reason: 'platform' | 'theme' | 'domain' | 'semantic' | 'other';
}

export interface ClassificationResult {
  groups: PlannedGroup[];
  ungroupedTabIds: number[];
}

export interface TabSnapshotEntry {
  tabId: number;
  index: number;
  groupId: number;
}

export interface GroupSnapshotEntry {
  groupId: number;
  title: string;
  color: ChromeGroupColor;
  collapsed: boolean;
  managedByTab: boolean;
}

export interface WindowUndoSnapshot {
  windowId: number;
  createdAt: number;
  tabs: TabSnapshotEntry[];
  groups: GroupSnapshotEntry[];
  createdGroupIds: number[];
  previousManagedGroupIds: number[];
}

export interface ManagedGroupRecord {
  groupId: number;
  title: string;
  color: ChromeGroupColor;
  createdAt: number;
}

export interface TabSummaryItem {
  id: number;
  title: string;
  url: string;
  domain: string;
  favIconUrl: string;
  groupId: number;
  pinned: boolean;
  active: boolean;
}

export interface GroupSummaryItem {
  id: number;
  title: string;
  color: ChromeGroupColor;
  tabCount: number;
  tabIds: number[];
  collapsed: boolean;
  managedByTab: boolean;
  firstTabId: number | null;
}

export interface WindowStateResponse {
  windowId: number;
  enabled: boolean;
  totalTabs: number;
  pinnedTabs: number;
  ungroupedTabs: number;
  totalGroups: number;
  managedGroupsCount: number;
  manualGroupsCount: number;
  canUndo: boolean;
  hasOrganizedBefore: boolean;
  lastOrganizedAt: number | null;
  groups: GroupSummaryItem[];
  tabs: TabSummaryItem[];
}

export interface ActionResult {
  ok: boolean;
  message: string;
  groupsCreated?: number;
  tabsOrganized?: number;
  preservedManualGroups?: number;
  state: WindowStateResponse;
}

export type RuntimeRequest =
  | { type: 'GET_STATE'; windowId?: number }
  | { type: 'ORGANIZE_WINDOW'; windowId?: number }
  | { type: 'UNDO_LAST_ORGANIZE'; windowId?: number }
  | { type: 'FOCUS_GROUP'; groupId: number; windowId?: number }
  | { type: 'TOGGLE_GROUP_COLLAPSE'; groupId: number; collapsed: boolean; windowId?: number }
  | {
      type: 'CREATE_GROUP';
      title: string;
      color: ChromeGroupColor;
      tabIds: number[];
      collapsed?: boolean;
      windowId?: number;
    }
  | {
      type: 'UPDATE_GROUP';
      groupId: number;
      title: string;
      color: ChromeGroupColor;
      tabIds?: number[];
      collapsed?: boolean;
      windowId?: number;
    }
  | { type: 'DELETE_GROUP'; groupId: number; windowId?: number }
  | { type: 'SET_ENABLED'; enabled: boolean; windowId?: number };
