import type { RuntimeRequest } from '../shared/types.js';
import { createChromeBrowserAdapter, TabOrganizer } from './organizer.js';
import { createChromeStorageAdapter } from './storage.js';

const storage = createChromeStorageAdapter();
const browser = createChromeBrowserAdapter();
const organizer = new TabOrganizer(browser, storage);

chrome.runtime.onMessage.addListener((message: RuntimeRequest, _sender, sendResponse) => {
  if (!message || typeof message !== 'object' || !('type' in message)) {
    return false;
  }

  const handle = async () => {
    switch (message.type) {
      case 'GET_STATE':
        return organizer.getWindowState(message.windowId);
      case 'ORGANIZE_WINDOW':
        return organizer.organizeWindow(message.windowId);
      case 'UNDO_LAST_ORGANIZE':
        return organizer.undoLastOrganize(message.windowId);
      case 'FOCUS_GROUP':
        return organizer.focusGroup(message.groupId, message.windowId);
      case 'TOGGLE_GROUP_COLLAPSE':
        return organizer.toggleGroupCollapse(message.groupId, message.collapsed, message.windowId);
      case 'CREATE_GROUP':
        return organizer.createGroup({
          title: message.title,
          color: message.color,
          tabIds: message.tabIds,
          collapsed: message.collapsed,
          windowId: message.windowId,
        });
      case 'UPDATE_GROUP':
        return organizer.updateGroup({
          groupId: message.groupId,
          title: message.title,
          color: message.color,
          tabIds: message.tabIds,
          collapsed: message.collapsed,
          windowId: message.windowId,
        });
      case 'DELETE_GROUP':
        return organizer.deleteGroup(message.groupId, message.windowId);
      case 'SET_ENABLED':
        return organizer.setEnabled(message.enabled, message.windowId);
      default:
        return { ok: false, message: 'Acción no reconocida.' };
    }
  };

  handle()
    .then((result) => sendResponse(result))
    .catch((err: unknown) => {
      const errorMessage = err instanceof Error ? err.message : 'Error inesperado en Tab.';
      sendResponse({ ok: false, message: errorMessage });
    });

  return true;
});

// Keep storage clean when Chrome tab groups or windows are closed by the user.
chrome.tabGroups.onRemoved.addListener((group) => {
  void storage.removeManagedGroupById(group.id);
});

chrome.windows.onRemoved.addListener((windowId) => {
  void storage.clearWindow(windowId);
});

chrome.runtime.onInstalled.addListener(() => {
  void organizer.syncBadge();
});

chrome.runtime.onStartup.addListener(() => {
  void organizer.syncBadge();
});

void organizer.syncBadge();
