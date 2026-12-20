import { CHROME_COLOR_HEX } from '../shared/colors.js';
import type { ActionResult, GroupSummaryItem, RuntimeRequest, WindowStateResponse } from '../shared/types.js';

const appEl = document.querySelector('.app') as HTMLElement;
const btnToggleEnabled = document.getElementById('btn-toggle-enabled') as HTMLButtonElement;
const powerLabel = document.getElementById('power-label') as HTMLSpanElement;
const statTabsEl = document.getElementById('stat-tabs') as HTMLSpanElement;
const statGroupsEl = document.getElementById('stat-groups') as HTMLSpanElement;
const statUngroupedEl = document.getElementById('stat-ungrouped') as HTMLSpanElement;
const btnOrganize = document.getElementById('btn-organize') as HTMLButtonElement;
const organizeLabel = document.getElementById('organize-label') as HTMLSpanElement;
const organizeIcon = document.getElementById('organize-icon') as HTMLSpanElement;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const statusBanner = document.getElementById('status-banner') as HTMLDivElement;
const statusText = document.getElementById('status-text') as HTMLSpanElement;
const groupsList = document.getElementById('groups-list') as HTMLUListElement;
const emptyState = document.getElementById('empty-state') as HTMLDivElement;
const emptyTitle = document.getElementById('empty-title') as HTMLParagraphElement;
const emptyDesc = document.getElementById('empty-desc') as HTMLParagraphElement;
const manualMeta = document.getElementById('manual-meta') as HTMLSpanElement;

let currentWindowId: number | undefined;
let currentEnabled = true;
let isBusy = false;
let bannerTimeout: number | undefined;

const SPARK_ICON_SVG = `
  <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M10 2.75L11.75 7.25L16.25 9L11.75 10.75L10 15.25L8.25 10.75L3.75 9L8.25 7.25L10 2.75Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
    <path d="M15.75 14L16.4 15.6L18 16.25L16.4 16.9L15.75 18.5L15.1 16.9L13.5 16.25L15.1 15.6L15.75 14Z" fill="currentColor" />
  </svg>
`;

const REORGANIZE_ICON_SVG = `
  <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M15.5 10A5.5 5.5 0 1 1 13.85 6.07" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    <path d="M14.25 3.5V6.75H11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
`;

const PAUSED_ICON_SVG = `
  <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M10 3.25V9.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
    <path d="M6.25 5.45A6 6 0 1 0 13.75 5.45" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
  </svg>
`;

async function sendMessage<T>(request: RuntimeRequest): Promise<T> {
  return chrome.runtime.sendMessage(request) as Promise<T>;
}

function showBanner(message: string, variant: 'success' | 'info' = 'success'): void {
  if (bannerTimeout !== undefined) {
    window.clearTimeout(bannerTimeout);
  }
  statusText.textContent = message;
  statusBanner.classList.remove('hidden', 'is-success', 'is-info');
  statusBanner.classList.add(variant === 'success' ? 'is-success' : 'is-info');

  bannerTimeout = window.setTimeout(() => {
    statusBanner.classList.add('hidden');
  }, 5500);
}

function renderGroups(groups: GroupSummaryItem[]): void {
  groupsList.innerHTML = '';

  if (groups.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }

  emptyState.classList.add('hidden');

  groups.forEach((group, idx) => {
    const palette = CHROME_COLOR_HEX[group.color] ?? CHROME_COLOR_HEX.grey;
    const li = document.createElement('li');

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'group-item';
    button.style.animationDelay = `${Math.min(idx * 28, 180)}ms`;
    button.title = `Ir al grupo ${group.title}`;

    const left = document.createElement('div');
    left.className = 'group-left';

    const pill = document.createElement('span');
    pill.className = 'group-pill';
    pill.style.backgroundColor = palette.bg;
    pill.style.borderColor = palette.border;
    pill.style.color = palette.text;

    const dot = document.createElement('span');
    dot.className = 'group-dot';
    dot.style.backgroundColor = palette.dot;

    const titleSpan = document.createElement('span');
    titleSpan.textContent = group.title;

    pill.append(dot, titleSpan);
    left.append(pill);

    if (!group.managedByTab) {
      const manualTag = document.createElement('span');
      manualTag.className = 'group-tag-manual';
      manualTag.textContent = 'Manual';
      manualTag.title = 'Grupo creado manualmente (conservado por Tab)';
      left.append(manualTag);
    }

    const count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = String(group.tabCount);
    count.setAttribute('aria-label', `${group.tabCount} pestañas`);

    button.append(left, count);
    button.addEventListener('click', () => {
      void handleFocusGroup(group.id);
    });

    li.append(button);
    groupsList.append(li);
  });
}

function renderState(state: WindowStateResponse): void {
  currentWindowId = state.windowId;
  currentEnabled = state.enabled;
  statTabsEl.textContent = String(state.totalTabs);
  statGroupsEl.textContent = String(state.totalGroups);
  statUngroupedEl.textContent = String(state.ungroupedTabs);

  appEl.classList.toggle('is-disabled', !state.enabled);
  btnToggleEnabled.classList.toggle('is-on', state.enabled);
  btnToggleEnabled.classList.toggle('is-off', !state.enabled);
  btnToggleEnabled.setAttribute('aria-checked', String(state.enabled));
  btnToggleEnabled.title = state.enabled
    ? 'Desactivar Tab y quitar sus grupos'
    : 'Activar Tab y organizar pestañas';
  powerLabel.textContent = state.enabled ? 'Activa' : 'Apagada';

  if (!state.enabled) {
    organizeLabel.textContent = 'Tab está apagada';
    organizeIcon.innerHTML = PAUSED_ICON_SVG;
    emptyTitle.textContent = 'Extensión apagada';
    emptyDesc.textContent =
      'Los grupos automáticos de Tab están desactivados. Activa el interruptor superior para volver a agrupar tus pestañas.';
  } else if (state.managedGroupsCount > 0) {
    organizeLabel.textContent = 'Volver a organizar';
    organizeIcon.innerHTML = REORGANIZE_ICON_SVG;
    emptyTitle.textContent = 'Sin grupos activos';
    emptyDesc.innerHTML =
      'Pulsa <strong>Organizar pestañas</strong> para agrupar automáticamente por tema y dominio sin cerrar ninguna pestaña.';
  } else {
    organizeLabel.textContent = 'Organizar pestañas';
    organizeIcon.innerHTML = SPARK_ICON_SVG;
    emptyTitle.textContent = 'Sin grupos activos';
    emptyDesc.innerHTML =
      'Pulsa <strong>Organizar pestañas</strong> para agrupar automáticamente por tema y dominio sin cerrar ninguna pestaña.';
  }

  btnToggleEnabled.disabled = isBusy;
  btnUndo.disabled = isBusy || !state.enabled || !state.canUndo;
  btnOrganize.disabled = isBusy || !state.enabled;

  if (state.manualGroupsCount > 0) {
    const label = state.manualGroupsCount === 1 ? '1 manual protegido' : `${state.manualGroupsCount} manuales protegidos`;
    manualMeta.textContent = label;
  } else if (state.managedGroupsCount > 0) {
    const label = state.managedGroupsCount === 1 ? '1 creado por Tab' : `${state.managedGroupsCount} creados por Tab`;
    manualMeta.textContent = label;
  } else {
    manualMeta.textContent = '';
  }

  renderGroups(state.groups);
}

function setBusy(busy: boolean): void {
  isBusy = busy;
  btnToggleEnabled.disabled = busy;
  btnOrganize.disabled = busy || !currentEnabled;
  btnOrganize.classList.toggle('is-loading', busy && currentEnabled);
  if (busy) {
    btnUndo.disabled = true;
  }
}

async function loadState(): Promise<void> {
  try {
    const currentWin = await chrome.windows.getCurrent();
    currentWindowId = currentWin.id;
    const state = await sendMessage<WindowStateResponse>({
      type: 'GET_STATE',
      windowId: currentWindowId,
    });
    renderState(state);
  } catch {
    showBanner('No se pudo leer el estado de la ventana actual.', 'info');
  }
}

async function handleOrganize(): Promise<void> {
  if (isBusy) return;
  setBusy(true);
  try {
    const result = await sendMessage<ActionResult>({
      type: 'ORGANIZE_WINDOW',
      windowId: currentWindowId,
    });
    if (result?.state) {
      renderState(result.state);
    }
    showBanner(result.message, result.ok ? 'success' : 'info');
  } catch {
    showBanner('Ocurrió un error al organizar las pestañas.', 'info');
  } finally {
    setBusy(false);
    // Re-sync undo button state after busy clears
    await loadState();
  }
}

async function handleUndo(): Promise<void> {
  if (isBusy) return;
  setBusy(true);
  try {
    const result = await sendMessage<ActionResult>({
      type: 'UNDO_LAST_ORGANIZE',
      windowId: currentWindowId,
    });
    if (result?.state) {
      renderState(result.state);
    }
    showBanner(result.message, result.ok ? 'success' : 'info');
  } catch {
    showBanner('No se pudo deshacer la última organización.', 'info');
  } finally {
    setBusy(false);
    await loadState();
  }
}

async function handleToggleEnabled(): Promise<void> {
  if (isBusy) return;
  const nextEnabled = !currentEnabled;
  setBusy(true);
  try {
    const result = await sendMessage<ActionResult>({
      type: 'SET_ENABLED',
      enabled: nextEnabled,
      windowId: currentWindowId,
    });
    if (result?.state) {
      renderState(result.state);
    }
    showBanner(result.message, nextEnabled ? 'success' : 'info');
  } catch {
    showBanner('No se pudo cambiar el estado de Tab.', 'info');
  } finally {
    setBusy(false);
    await loadState();
  }
}

async function handleFocusGroup(groupId: number): Promise<void> {
  try {
    const result = await sendMessage<ActionResult>({
      type: 'FOCUS_GROUP',
      groupId,
      windowId: currentWindowId,
    });
    if (result?.state) {
      renderState(result.state);
    }
  } catch {
    // Non-critical UI interaction
  }
}

btnToggleEnabled.addEventListener('click', () => {
  void handleToggleEnabled();
});

btnOrganize.addEventListener('click', () => {
  void handleOrganize();
});

btnUndo.addEventListener('click', () => {
  void handleUndo();
});

void loadState();
