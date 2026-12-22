import { CHROME_COLOR_HEX, CHROME_COLOR_LABELS, CHROME_GROUP_COLORS } from '../shared/colors.js';
import type {
  ActionResult,
  ChromeGroupColor,
  GroupSummaryItem,
  RuntimeRequest,
  TabSummaryItem,
  WindowStateResponse,
} from '../shared/types.js';

// Views
const appEl = document.querySelector('.app') as HTMLElement;
const viewMain = document.getElementById('view-main') as HTMLDivElement;
const viewEditor = document.getElementById('view-editor') as HTMLDivElement;

// Main view elements
const headerSubtitle = document.getElementById('header-subtitle') as HTMLParagraphElement;
const btnToggleEnabled = document.getElementById('btn-toggle-enabled') as HTMLButtonElement;
const powerLabel = document.getElementById('power-label') as HTMLSpanElement;
const statTabsEl = document.getElementById('stat-tabs') as HTMLSpanElement;
const statGroupsEl = document.getElementById('stat-groups') as HTMLSpanElement;
const statUngroupedEl = document.getElementById('stat-ungrouped') as HTMLSpanElement;
const btnOrganize = document.getElementById('btn-organize') as HTMLButtonElement;
const organizeLabel = document.getElementById('organize-label') as HTMLSpanElement;
const organizeIcon = document.getElementById('organize-icon') as HTMLSpanElement;
const btnNewGroup = document.getElementById('btn-new-group') as HTMLButtonElement;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const statusBanner = document.getElementById('status-banner') as HTMLDivElement;
const statusText = document.getElementById('status-text') as HTMLSpanElement;
const groupsList = document.getElementById('groups-list') as HTMLUListElement;
const emptyState = document.getElementById('empty-state') as HTMLDivElement;
const emptyTitle = document.getElementById('empty-title') as HTMLParagraphElement;
const emptyDesc = document.getElementById('empty-desc') as HTMLParagraphElement;
const filterButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.filter-pill'));

// Editor view elements
const btnEditorBack = document.getElementById('btn-editor-back') as HTMLButtonElement;
const editorTitle = document.getElementById('editor-title') as HTMLHeadingElement;
const editorPreviewPill = document.getElementById('editor-preview-pill') as HTMLSpanElement;
const editorPreviewDot = document.getElementById('editor-preview-dot') as HTMLSpanElement;
const editorPreviewText = document.getElementById('editor-preview-text') as HTMLSpanElement;
const inputGroupName = document.getElementById('input-group-name') as HTMLInputElement;
const selectedColorName = document.getElementById('selected-color-name') as HTMLSpanElement;
const colorSwatchesWrap = document.getElementById('color-swatches') as HTMLDivElement;
const editorSelectedCount = document.getElementById('editor-selected-count') as HTMLSpanElement;
const btnSelectFree = document.getElementById('btn-select-free') as HTMLButtonElement;
const inputTabSearch = document.getElementById('input-tab-search') as HTMLInputElement;
const editorTabsList = document.getElementById('editor-tabs-list') as HTMLUListElement;
const inputGroupCollapsed = document.getElementById('input-group-collapsed') as HTMLInputElement;
const btnEditorDelete = document.getElementById('btn-editor-delete') as HTMLButtonElement;
const btnEditorCancel = document.getElementById('btn-editor-cancel') as HTMLButtonElement;
const btnEditorSave = document.getElementById('btn-editor-save') as HTMLButtonElement;

// State
type GroupFilter = 'all' | 'manual' | 'auto';
let currentState: WindowStateResponse | null = null;
let currentWindowId: number | undefined;
let currentEnabled = true;
let activeFilter: GroupFilter = 'all';
let isBusy = false;
let bannerTimeout: number | undefined;

// Editor state
let editingGroupId: number | null = null;
let editorColor: ChromeGroupColor = 'blue';
let editorSelectedTabIds = new Set<number>();
let deleteArmed = false;
let deleteArmTimeout: number | undefined;

const SPARK_ICON_SVG = `
  <svg viewBox="0 0 20 20" fill="none">
    <path d="M10 2.75L11.75 7.25L16.25 9L11.75 10.75L10 15.25L8.25 10.75L3.75 9L8.25 7.25L10 2.75Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
  </svg>
`;

const REORGANIZE_ICON_SVG = `
  <svg viewBox="0 0 20 20" fill="none">
    <path d="M15.5 10A5.5 5.5 0 1 1 13.85 6.07" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    <path d="M14.25 3.5V6.75H11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
`;

const PAUSED_ICON_SVG = `
  <svg viewBox="0 0 20 20" fill="none">
    <path d="M10 3.25V9.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
    <path d="M6.25 5.45A6 6 0 1 0 13.75 5.45" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
  </svg>
`;

const EDIT_ICON_SVG = `
  <svg viewBox="0 0 20 20" fill="none">
    <path d="M13.586 3.586a2 2 0 1 1 2.828 2.828L7.25 15.578 3.5 16.5l.922-3.75L13.586 3.586Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
  </svg>
`;

const CHEVRON_DOWN_SVG = `
  <svg viewBox="0 0 20 20" fill="none">
    <path d="M5.5 7.75L10 12.25L14.5 7.75" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
`;

const CHEVRON_RIGHT_SVG = `
  <svg viewBox="0 0 20 20" fill="none">
    <path d="M7.75 5.5L12.25 10L7.75 14.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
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
  }, 4800);
}

function getFilteredGroups(groups: GroupSummaryItem[]): GroupSummaryItem[] {
  if (activeFilter === 'manual') return groups.filter((g) => !g.managedByTab);
  if (activeFilter === 'auto') return groups.filter((g) => g.managedByTab);
  return groups;
}

function renderGroups(groups: GroupSummaryItem[]): void {
  groupsList.innerHTML = '';
  const visible = getFilteredGroups(groups);

  if (visible.length === 0) {
    emptyState.classList.remove('hidden');
    if (groups.length > 0 && activeFilter === 'manual') {
      emptyTitle.textContent = 'Sin carpetas manuales';
      emptyDesc.textContent = 'Pulsa + Nueva o edita cualquier carpeta para guardarla como manual.';
    } else if (groups.length > 0 && activeFilter === 'auto') {
      emptyTitle.textContent = 'Sin carpetas automáticas';
      emptyDesc.textContent = 'Pulsa Organizar para que Tab agrupe automáticamente tus pestañas libres.';
    } else if (!currentEnabled) {
      emptyTitle.textContent = 'Extensión apagada';
      emptyDesc.textContent = 'Los grupos automáticos están desactivados. Puedes encenderla arriba o crear una carpeta manual.';
    } else {
      emptyTitle.textContent = 'Sin carpetas activas';
      emptyDesc.innerHTML = 'Pulsa <strong>Organizar</strong> para agrupar automáticamente o <strong>+ Nueva</strong> para crear una carpeta.';
    }
    return;
  }

  emptyState.classList.add('hidden');

  visible.forEach((group, idx) => {
    const palette = CHROME_COLOR_HEX[group.color] ?? CHROME_COLOR_HEX.grey;
    const li = document.createElement('li');
    li.className = 'group-card';
    li.style.setProperty('--card-accent', palette.dot);
    li.style.animationDelay = `${Math.min(idx * 22, 160)}ms`;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'group-main-btn';
    mainBtn.title = `Ir a la carpeta «${group.title}»`;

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
    mainBtn.append(pill);

    const badge = document.createElement('span');
    badge.className = `group-badge ${group.managedByTab ? 'is-auto' : 'is-manual'}`;
    badge.textContent = group.managedByTab ? 'Auto' : 'Manual';
    badge.title = group.managedByTab
      ? 'Carpeta creada automáticamente por Tab'
      : 'Carpeta personalizada (protegida al reorganizar o apagar Tab)';
    mainBtn.append(badge);

    mainBtn.addEventListener('click', () => {
      void handleFocusGroup(group.id);
    });

    const controls = document.createElement('div');
    controls.className = 'group-controls';

    const count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = String(group.tabCount);
    count.title = `${group.tabCount} ${group.tabCount === 1 ? 'pestaña' : 'pestañas'}`;

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'card-action-btn';
    collapseBtn.innerHTML = group.collapsed ? CHEVRON_RIGHT_SVG : CHEVRON_DOWN_SVG;
    collapseBtn.title = group.collapsed ? 'Abrir carpeta en Chrome' : 'Cerrar carpeta en Chrome';
    collapseBtn.setAttribute('aria-label', collapseBtn.title);
    collapseBtn.addEventListener('click', () => {
      void handleToggleCollapse(group.id, !group.collapsed);
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'card-action-btn is-edit';
    editBtn.innerHTML = EDIT_ICON_SVG;
    editBtn.title = `Editar carpeta «${group.title}»`;
    editBtn.setAttribute('aria-label', editBtn.title);
    editBtn.addEventListener('click', () => {
      openEditor(group);
    });

    controls.append(count, collapseBtn, editBtn);
    li.append(mainBtn, controls);
    groupsList.append(li);
  });
}

function renderState(state: WindowStateResponse): void {
  currentState = state;
  currentWindowId = state.windowId;
  currentEnabled = state.enabled;

  statTabsEl.textContent = String(state.totalTabs);
  statGroupsEl.textContent = String(state.totalGroups);
  statUngroupedEl.textContent = String(state.ungroupedTabs);

  if (state.manualGroupsCount > 0) {
    headerSubtitle.textContent = `${state.manualGroupsCount} ${state.manualGroupsCount === 1 ? 'manual protegida' : 'manuales protegidas'}`;
  } else if (!state.enabled) {
    headerSubtitle.textContent = 'Agrupación automática pausada';
  } else {
    headerSubtitle.textContent = 'Organizador de pestañas';
  }

  appEl.classList.toggle('is-disabled', !state.enabled);
  btnToggleEnabled.classList.toggle('is-on', state.enabled);
  btnToggleEnabled.classList.toggle('is-off', !state.enabled);
  btnToggleEnabled.setAttribute('aria-checked', String(state.enabled));
  btnToggleEnabled.title = state.enabled
    ? 'Desactivar Tab y quitar carpetas automáticas'
    : 'Activar Tab y organizar pestañas';
  powerLabel.textContent = state.enabled ? 'Activa' : 'Apagada';

  if (!state.enabled) {
    organizeLabel.textContent = 'Apagada';
    organizeIcon.innerHTML = PAUSED_ICON_SVG;
  } else if (state.managedGroupsCount > 0) {
    organizeLabel.textContent = 'Reorganizar';
    organizeIcon.innerHTML = REORGANIZE_ICON_SVG;
  } else {
    organizeLabel.textContent = 'Organizar';
    organizeIcon.innerHTML = SPARK_ICON_SVG;
  }

  btnToggleEnabled.disabled = isBusy;
  btnOrganize.disabled = isBusy || !state.enabled;
  btnNewGroup.disabled = isBusy;
  btnUndo.disabled = isBusy || !state.enabled || !state.canUndo;

  filterButtons.forEach((btn) => {
    const f = btn.dataset.filter as GroupFilter;
    btn.classList.toggle('is-active', f === activeFilter);
    if (f === 'all') btn.textContent = `Todas (${state.totalGroups})`;
    if (f === 'manual') btn.textContent = `Manual (${state.manualGroupsCount})`;
    if (f === 'auto') btn.textContent = `Auto (${state.managedGroupsCount})`;
  });

  renderGroups(state.groups);
}

function setBusy(busy: boolean): void {
  isBusy = busy;
  btnToggleEnabled.disabled = busy;
  btnOrganize.disabled = busy || !currentEnabled;
  btnNewGroup.disabled = busy;
  btnOrganize.classList.toggle('is-loading', busy && currentEnabled);
  btnEditorSave.disabled = busy;
  btnEditorDelete.disabled = busy;
  if (busy) {
    btnUndo.disabled = true;
  }
}

/* ==================== EDITOR VIEW ==================== */
function renderColorSwatches(): void {
  colorSwatchesWrap.innerHTML = '';
  for (const color of CHROME_GROUP_COLORS) {
    const hex = CHROME_COLOR_HEX[color].dot;
    const label = CHROME_COLOR_LABELS[color];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-swatch ${editorColor === color ? 'is-selected' : ''}`;
    btn.style.backgroundColor = hex;
    btn.style.setProperty('--swatch-color', hex);
    btn.title = label;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-checked', String(editorColor === color));
    btn.addEventListener('click', () => {
      editorColor = color;
      renderColorSwatches();
      updateEditorPreview();
    });
    colorSwatchesWrap.append(btn);
  }
}

function updateEditorPreview(): void {
  const palette = CHROME_COLOR_HEX[editorColor];
  const label = inputGroupName.value.trim() || 'Carpeta';
  editorPreviewPill.style.backgroundColor = palette.bg;
  editorPreviewPill.style.borderColor = palette.border;
  editorPreviewPill.style.color = palette.text;
  editorPreviewDot.style.backgroundColor = palette.dot;
  editorPreviewText.textContent = label;
  selectedColorName.textContent = CHROME_COLOR_LABELS[editorColor];
  editorSelectedCount.textContent = String(editorSelectedTabIds.size);
}

function buildFaviconElement(tab: TabSummaryItem): HTMLElement {
  const safeFavicon =
    tab.favIconUrl && (tab.favIconUrl.startsWith('https://') || tab.favIconUrl.startsWith('http://'))
      ? tab.favIconUrl
      : '';

  if (safeFavicon) {
    const img = document.createElement('img');
    img.className = 'tab-favicon';
    img.src = safeFavicon;
    img.alt = '';
    img.addEventListener('error', () => {
      const fallback = document.createElement('span');
      fallback.className = 'tab-favicon-fallback';
      fallback.textContent = (tab.domain || tab.title || '?').charAt(0);
      img.replaceWith(fallback);
    });
    return img;
  }

  const fallback = document.createElement('span');
  fallback.className = 'tab-favicon-fallback';
  fallback.textContent = (tab.domain || tab.title || '?').charAt(0);
  return fallback;
}

function renderEditorTabs(): void {
  editorTabsList.innerHTML = '';
  const allTabs = (currentState?.tabs ?? []).filter((t) => !t.pinned);
  const query = inputTabSearch.value.trim().toLowerCase();
  const groupById = new Map((currentState?.groups ?? []).map((g) => [g.id, g]));

  const filtered = query
    ? allTabs.filter(
        (t) =>
          t.title.toLowerCase().includes(query) ||
          t.domain.toLowerCase().includes(query)
      )
    : allTabs;

  // Show tabs currently selected for this folder first
  const sorted = [...filtered].sort((a, b) => {
    const aSel = editorSelectedTabIds.has(a.id) ? 0 : 1;
    const bSel = editorSelectedTabIds.has(b.id) ? 0 : 1;
    if (aSel !== bSel) return aSel - bSel;
    const aFree = a.groupId === -1 ? 0 : 1;
    const bFree = b.groupId === -1 ? 0 : 1;
    return aFree - bFree;
  });

  if (sorted.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'editor-tabs-empty';
    empty.textContent = query ? 'Ninguna pestaña coincide con el filtro.' : 'No hay pestañas disponibles (sin fijar).';
    editorTabsList.append(empty);
    return;
  }

  for (const tab of sorted) {
    const li = document.createElement('li');
    const isSelected = editorSelectedTabIds.has(tab.id);
    const label = document.createElement('label');
    label.className = `editor-tab-item ${isSelected ? 'is-selected' : ''}`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = isSelected;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        editorSelectedTabIds.add(tab.id);
      } else {
        editorSelectedTabIds.delete(tab.id);
      }
      label.classList.toggle('is-selected', checkbox.checked);
      updateEditorPreview();
    });

    const favicon = buildFaviconElement(tab);

    const textWrap = document.createElement('div');
    textWrap.className = 'editor-tab-text';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'editor-tab-title';
    titleSpan.textContent = tab.title;

    const domainSpan = document.createElement('span');
    domainSpan.className = 'editor-tab-domain';
    domainSpan.textContent = tab.domain || tab.url;

    textWrap.append(titleSpan, domainSpan);
    label.append(checkbox, favicon, textWrap);

    if (tab.groupId !== -1 && tab.groupId !== editingGroupId) {
      const otherGroup = groupById.get(tab.groupId);
      if (otherGroup) {
        const pal = CHROME_COLOR_HEX[otherGroup.color];
        const tag = document.createElement('span');
        tag.className = 'editor-tab-group-tag';
        tag.textContent = otherGroup.title;
        tag.title = `Actualmente en «${otherGroup.title}»`;
        tag.style.backgroundColor = pal.bg;
        tag.style.color = pal.text;
        tag.style.border = `1px solid ${pal.border}`;
        label.append(tag);
      }
    }

    li.append(label);
    editorTabsList.append(li);
  }
}

function resetDeleteArm(): void {
  deleteArmed = false;
  if (deleteArmTimeout !== undefined) {
    window.clearTimeout(deleteArmTimeout);
    deleteArmTimeout = undefined;
  }
  btnEditorDelete.classList.remove('is-confirm');
  btnEditorDelete.textContent = 'Desagrupar';
}

function openEditor(group?: GroupSummaryItem): void {
  if (!currentState) return;
  resetDeleteArm();
  inputTabSearch.value = '';
  btnSelectFree.textContent = 'Seleccionar libres';
  const hasFreeTabs = currentState.tabs.some((t) => !t.pinned && t.groupId === -1);
  btnSelectFree.classList.toggle('hidden', !hasFreeTabs);

  if (group) {
    editingGroupId = group.id;
    editorTitle.textContent = 'Editar carpeta';
    inputGroupName.value = group.title;
    editorColor = group.color;
    editorSelectedTabIds = new Set(group.tabIds);
    inputGroupCollapsed.checked = group.collapsed;
    btnEditorSave.textContent = 'Guardar';
    btnEditorDelete.classList.remove('hidden');
  } else {
    editingGroupId = null;
    editorTitle.textContent = 'Nueva carpeta';
    inputGroupName.value = '';
    // Pick the first color not currently in use for better contrast
    const usedColors = new Set(currentState.groups.map((g) => g.color));
    editorColor = CHROME_GROUP_COLORS.find((c) => !usedColors.has(c)) ?? 'blue';
    // Pre-select the active unpinned tab if it's ungrouped
    const activeUngrouped = currentState.tabs.find((t) => !t.pinned && t.active && t.groupId === -1);
    editorSelectedTabIds = new Set(activeUngrouped ? [activeUngrouped.id] : []);
    inputGroupCollapsed.checked = true;
    btnEditorSave.textContent = 'Crear';
    btnEditorDelete.classList.add('hidden');
  }

  renderColorSwatches();
  updateEditorPreview();
  renderEditorTabs();

  viewMain.classList.add('hidden');
  viewEditor.classList.remove('hidden');
  window.setTimeout(() => inputGroupName.focus(), 40);
}

function closeEditor(): void {
  resetDeleteArm();
  editingGroupId = null;
  viewEditor.classList.add('hidden');
  viewMain.classList.remove('hidden');
}

/* ==================== ACTIONS ==================== */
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
    if (result?.state) renderState(result.state);
    showBanner(result.message, result.ok ? 'success' : 'info');
  } catch {
    showBanner('Ocurrió un error al organizar las pestañas.', 'info');
  } finally {
    setBusy(false);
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
    if (result?.state) renderState(result.state);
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
    if (result?.state) renderState(result.state);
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
    if (result?.state) renderState(result.state);
  } catch {
    // Non-critical
  }
}

async function handleToggleCollapse(groupId: number, collapsed: boolean): Promise<void> {
  try {
    const result = await sendMessage<ActionResult>({
      type: 'TOGGLE_GROUP_COLLAPSE',
      groupId,
      collapsed,
      windowId: currentWindowId,
    });
    if (result?.state) renderState(result.state);
  } catch {
    // Non-critical
  }
}

async function handleSaveEditor(): Promise<void> {
  if (isBusy) return;
  const title = inputGroupName.value.trim();
  if (!title) {
    inputGroupName.focus();
    showBanner('Escribe un nombre para la carpeta.', 'info');
    return;
  }

  if (editingGroupId === null && editorSelectedTabIds.size === 0) {
    showBanner('Selecciona al menos una pestaña.', 'info');
    return;
  }

  setBusy(true);
  try {
    const tabIds = Array.from(editorSelectedTabIds);
    const result =
      editingGroupId === null
        ? await sendMessage<ActionResult>({
            type: 'CREATE_GROUP',
            title,
            color: editorColor,
            tabIds,
            collapsed: inputGroupCollapsed.checked,
            windowId: currentWindowId,
          })
        : await sendMessage<ActionResult>({
            type: 'UPDATE_GROUP',
            groupId: editingGroupId,
            title,
            color: editorColor,
            tabIds,
            collapsed: inputGroupCollapsed.checked,
            windowId: currentWindowId,
          });

    if (result?.state) {
      renderState(result.state);
    }
    if (result.ok) {
      closeEditor();
    }
    showBanner(result.message, result.ok ? 'success' : 'info');
  } catch {
    showBanner('No se pudo guardar la carpeta.', 'info');
  } finally {
    setBusy(false);
    await loadState();
  }
}

async function handleDeleteEditingGroup(): Promise<void> {
  if (editingGroupId === null || isBusy) return;

  if (!deleteArmed) {
    deleteArmed = true;
    btnEditorDelete.classList.add('is-confirm');
    btnEditorDelete.textContent = '¿Soltar?';
    deleteArmTimeout = window.setTimeout(() => resetDeleteArm(), 3200);
    return;
  }

  setBusy(true);
  try {
    const result = await sendMessage<ActionResult>({
      type: 'DELETE_GROUP',
      groupId: editingGroupId,
      windowId: currentWindowId,
    });
    if (result?.state) renderState(result.state);
    closeEditor();
    showBanner(result.message, result.ok ? 'success' : 'info');
  } catch {
    showBanner('No se pudo desagrupar la carpeta.', 'info');
  } finally {
    setBusy(false);
    await loadState();
  }
}

/* ==================== LISTENERS ==================== */
btnToggleEnabled.addEventListener('click', () => {
  void handleToggleEnabled();
});

btnOrganize.addEventListener('click', () => {
  void handleOrganize();
});

btnNewGroup.addEventListener('click', () => {
  openEditor();
});

btnUndo.addEventListener('click', () => {
  void handleUndo();
});

filterButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    activeFilter = (btn.dataset.filter as GroupFilter) || 'all';
    if (currentState) renderState(currentState);
  });
});

btnEditorBack.addEventListener('click', closeEditor);
btnEditorCancel.addEventListener('click', closeEditor);
btnEditorSave.addEventListener('click', () => {
  void handleSaveEditor();
});
btnEditorDelete.addEventListener('click', () => {
  void handleDeleteEditingGroup();
});

inputGroupName.addEventListener('input', updateEditorPreview);
inputGroupName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    void handleSaveEditor();
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !viewEditor.classList.contains('hidden')) {
    closeEditor();
  }
});

inputTabSearch.addEventListener('input', renderEditorTabs);

btnSelectFree.addEventListener('click', () => {
  const freeTabs = (currentState?.tabs ?? []).filter((t) => !t.pinned && t.groupId === -1);
  if (freeTabs.length === 0) return;
  const allFreeSelected = freeTabs.every((t) => editorSelectedTabIds.has(t.id));
  if (allFreeSelected) {
    for (const t of freeTabs) editorSelectedTabIds.delete(t.id);
    btnSelectFree.textContent = 'Seleccionar libres';
  } else {
    for (const t of freeTabs) editorSelectedTabIds.add(t.id);
    btnSelectFree.textContent = 'Quitar libres';
  }
  updateEditorPreview();
  renderEditorTabs();
});

void loadState();
