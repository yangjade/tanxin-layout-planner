/**
 * 三步驟工作室外殼：頂列、左側空間／櫃體／材質、右側情境面板、提示列。
 * 依賴既有 LP_LayoutPlanner 按鈕與 window.__LP_STUDIO__。
 */
import {
    shouldCollapseInspector,
    drawHintText,
    shouldShowDrawHint,
    parseRoomSizeInputs,
    drawSurfaceViewForTool,
} from './LP_studio_ui.js?v=34';
import { openPhotorealStudio } from './LP_photoreal.js?v=34';
import {
    SEED_COMBOS,
    catalogDrawerForItem,
    furnitureCategoryForItem,
    cabinetCategoryForItem,
    sanitizeFixtureDisplayName,
    catalogNameForReplaceSelect,
} from './LP_designpro.js?v=34';
import { isCurvedWallName } from './LP_curved_walls.js?v=34';

const CASE_NAME_KEY = 'layoutPlanner_case_name_v1';
let inspectorPinned = false;
let currentRail = 'plan';
let furnitureCat = '全部';
let cabinetCat = '全部';

function studio() {
    return window.__LP_STUDIO__ || null;
}

function currentView() {
    if (document.body.classList.contains('lp-split-mode')) return 'split';
    if (document.body.classList.contains('lp-3d-mode')) return '3d';
    return '2d';
}

async function ensure3dOpen() {
    const api = studio();
    if (!api) return null;
    if (!document.body.classList.contains('lp-3d-mode') && !document.body.classList.contains('lp-split-mode')) {
        await api.open3d();
    }
    return api.getViewer();
}

function setHint(text) {
    const el = document.getElementById('ux-hint-bar');
    if (el && text) el.textContent = text;
    const statusHint = document.getElementById('ux-status-hint');
    if (statusHint && text) statusHint.textContent = text;
}

function hintForState() {
    const api = studio();
    const state = api?.getUiState?.() || {};
    if (state.drawing === 'wall') return '點擊畫牆（自動吸附直角與端點），右鍵或 Esc 結束';
    if (state.drawing === 'floor') return '點擊畫出地板範圍，靠近起點閉合；Esc 取消';
    if (state.structureTool === 'beam') return '在畫布上拖拉天花板大樑・Esc 取消';
    if (state.structureTool === 'column') return '在畫布上拖拉結構柱・Esc 取消';
    if (currentView() === '3d' || currentView() === 'split') {
        if (document.body.classList.contains('lp-3d-walk')) return '漫遊：WASD 移動，滑鼠轉向；Esc 回到鳥瞰';
        return '點選 3D 櫃體即可改尺寸、旋轉、換材質；拖曳可在地板上移動';
    }
    if (state.selectedId) return '拖曳移動、拉角落縮放；可用旋轉、靠牆、複製、刪除';
    return '點擊或拖曳家具到畫布；點選物件可直接旋轉、縮放、靠牆對齊';
}

function refreshHint() {
    setHint(hintForState());
    const state = studio()?.getUiState?.() || {};
    const hint = document.getElementById('ux-draw-hint');
    if (hint) {
        const text = drawHintText(state);
        hint.hidden = !shouldShowDrawHint(state);
        if (text) hint.textContent = text;
    }
}

function syncRoomSizeInputs() {
    const size = studio()?.getRoomSize?.();
    if (!size) return;
    const fields = [
        ['ux-room-w', size.width],
        ['ux-room-d', size.depth],
        ['ux-room-h', size.height],
    ];
    fields.forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (!el || document.activeElement === el) return;
        if (value > 0) el.value = String(value);
    });
}

function applyRoomSizeFromInspector() {
    const parsed = parseRoomSizeInputs(
        document.getElementById('ux-dim-w')?.value,
        document.getElementById('ux-dim-d')?.value,
        document.getElementById('ux-dim-h')?.value,
    );
    if (!parsed.valid) return;
    studio()?.applyRoomDimensions?.(parsed.width, parsed.depth, parsed.height);
}

function applyRoomSizeFromInputs() {
    const parsed = parseRoomSizeInputs(
        document.getElementById('ux-room-w')?.value,
        document.getElementById('ux-room-d')?.value,
        document.getElementById('ux-room-h')?.value,
    );
    if (!parsed.valid) return;
    const current = studio()?.getRoomSize?.();
    if (current && current.width === parsed.width && current.depth === parsed.depth && current.height === parsed.height) {
        return;
    }
    studio()?.applyRoomDimensions?.(parsed.width, parsed.depth, parsed.height);
    syncRoomSizeInputs();
}

function syncToolButtons() {
    const state = studio()?.getUiState?.() || {};
    const drawing = state.drawing === 'wall';
    const door = state.pendingOpening === 'door';
    const windowMode = state.pendingOpening === 'window';
    const beam = state.structureTool === 'beam';
    const column = state.structureTool === 'column';
    document.getElementById('ux-draw-wall')?.classList.toggle('ux-active', drawing);
    document.getElementById('ux-add-door')?.classList.toggle('ux-active', door);
    document.getElementById('ux-add-window')?.classList.toggle('ux-active', windowMode);
    document.getElementById('ux-add-beam')?.classList.toggle('ux-active', beam);
    document.getElementById('ux-add-column')?.classList.toggle('ux-active', column);
    document.getElementById('ux-tool-select')?.classList.toggle('ux-active', !drawing && !door && !windowMode && !beam && !column);
}

function syncInspectorChrome() {
    document.body.classList.remove('ux-inspector-collapsed');
    const chip = document.getElementById('ux-inspector-chip');
    if (chip) chip.hidden = true;
}

async function setView(mode) {
    const api = studio();
    if (!api) return;
    document.body.classList.remove('lp-split-mode', 'lp-3d-walk');
    if (mode === '2d') {
        api.close3d();
        document.body.classList.remove('lp-3d-mode');
    } else if (mode === '3d') {
        await api.open3d();
        document.body.classList.remove('lp-split-mode');
        api.getViewer()?.setViewMode?.('orbit');
        api.getViewer()?.restoreOrbitInteraction?.();
        api.getViewer()?.markOrbitZoomBaseline?.();
    } else if (mode === 'split') {
        await api.open3d();
        document.body.classList.add('lp-split-mode');
        api.getViewer()?.setViewMode?.('orbit');
        api.getViewer()?.restoreOrbitInteraction?.();
        window.dispatchEvent(new Event('resize'));
    }
    document.querySelectorAll('#ux-view-switch [data-view]').forEach((btn) => {
        btn.classList.toggle('ux-active', btn.dataset.view === mode);
    });
    refreshHint();
}

async function ensurePlanSurfaceForDrawTool() {
    if (currentView() === '3d') {
        await setView(drawSurfaceViewForTool('3d', window.innerWidth));
    }
    studio()?.getViewer()?.restoreOrbitInteraction?.();
}

function setLeftTab(tab) {
    document.querySelectorAll('.ux-left-tabs [data-ux-tab]').forEach((btn) => {
        btn.classList.toggle('ux-active', btn.dataset.uxTab === tab);
    });
    document.querySelectorAll('.ux-tab-panel').forEach((panel) => {
        panel.classList.toggle('ux-active', panel.dataset.uxPanel === tab);
    });
}

const RAIL_META = {
    plan: { panel: 'space', title: '戶型' },
    cabinet: { panel: 'library', title: '系統櫃' },
    furniture: { panel: 'library', title: '家具' },
    toolbox: { panel: 'toolbox', title: '工作箱' },
    material: { panel: 'materials', title: '材質' },
    light: { panel: 'light', title: '燈光渲染' },
};

function applyLibraryFilter() {
    const q = (document.getElementById('ux-library-search')?.value || '').trim().toLowerCase();
    const drawer = currentRail === 'cabinet' ? 'cabinet' : 'furniture';
    document.querySelectorAll('#cabinet-components .ux-lib-card, #cabinet-components .ux-lib-group').forEach((el) => {
        if (el.classList.contains('ux-lib-group')) {
            el.style.display = '';
            return;
        }
        const name = (el.dataset.search || el.dataset.name || el.textContent || '').toLowerCase();
        const itemDrawer = el.dataset.drawer || 'furniture';
        const opening = el.dataset.opening === '1' || el.dataset.cabCat === '門窗隔間';
        const furnOk = drawer !== 'furniture' || furnitureCat === '全部' || el.dataset.furnCat === furnitureCat;
        const cabOk = drawer !== 'cabinet' || cabinetCat === '全部' || el.dataset.cabCat === cabinetCat;
        const drawerOk = drawer === 'cabinet' ? (itemDrawer === 'cabinet' || opening) : itemDrawer === drawer;
        el.style.display = drawerOk && furnOk && cabOk && (!q || name.includes(q)) ? '' : 'none';
    });
    const countRoot = drawer === 'cabinet' ? '#ux-cab-cats' : '#ux-furn-cats';
    const countAttr = drawer === 'cabinet' ? 'cabCat' : 'furnCat';
    document.querySelectorAll(`${countRoot} button`).forEach((btn) => {
        const key = drawer === 'cabinet' ? btn.dataset.cabCat : btn.dataset.furnCat;
        const label = key || '全部';
        let count = 0;
        document.querySelectorAll('#cabinet-components .ux-lib-card').forEach((card) => {
            const opening = card.dataset.opening === '1' || card.dataset.cabCat === '門窗隔間';
            const cardDrawer = card.dataset.drawer || 'furniture';
            if (drawer === 'cabinet' ? !(cardDrawer === 'cabinet' || opening) : cardDrawer !== drawer) return;
            if (label !== '全部' && card.dataset[countAttr] !== label) return;
            count += 1;
        });
        btn.textContent = `${label} ${count}`;
    });
    document.querySelectorAll('#cabinet-components .ux-lib-group').forEach((group) => {
        let node = group.nextElementSibling;
        let any = false;
        while (node && !node.classList.contains('ux-lib-group')) {
            if (node.classList.contains('ux-lib-card') && node.style.display !== 'none') any = true;
            node = node.nextElementSibling;
        }
        group.style.display = any ? '' : 'none';
    });
}

function renderSeedCombos() {
    const list = document.getElementById('ux-combo-list');
    if (!list || list.dataset.ready === '1') return;
    list.innerHTML = SEED_COMBOS.map((combo) => (
        `<button type="button" data-combo="${combo.id}">${combo.label}</button>`
    )).join('');
    list.dataset.ready = '1';
    list.querySelectorAll('[data-combo]').forEach((btn) => {
        btn.draggable = true;
        btn.addEventListener('pointerdown', (event) => {
            studio()?.beginCatalogPointerDrag?.(event, {
                kind: 'combo',
                comboId: btn.dataset.combo,
                label: btn.textContent,
            });
        });
        btn.addEventListener('dragstart', (event) => {
            const payload = {
                kind: 'combo',
                comboId: btn.dataset.combo,
                label: btn.textContent,
            };
            studio()?.armCatalogHtmlDrag?.(payload, event.dataTransfer);
        });
        btn.addEventListener('click', (event) => {
            if (studio()?.consumeCatalogClickSuppress?.()) {
                event.preventDefault();
                return;
            }
            studio()?.placeSeedCombo?.(btn.dataset.combo);
        });
    });
}

function setRail(rail) {
    currentRail = RAIL_META[rail] ? rail : 'plan';
    const meta = RAIL_META[currentRail];
    document.body.classList.remove('ux-drawer-collapsed', 'ux-left-collapsed');
    const toggle = document.getElementById('ux-left-toggle');
    if (toggle) toggle.textContent = '收合';
    document.querySelectorAll('#ux-icon-rail [data-rail]').forEach((btn) => {
        btn.classList.toggle('ux-active', btn.dataset.rail === currentRail);
    });
    const title = document.getElementById('ux-drawer-title');
    if (title) title.textContent = meta.title;
    setLeftTab(meta.panel);
    const comboBlock = document.getElementById('ux-combo-block');
    const furnCats = document.getElementById('ux-furn-cats');
    const cabCats = document.getElementById('ux-cab-cats');
    if (comboBlock) comboBlock.hidden = currentRail !== 'cabinet';
    if (furnCats) furnCats.hidden = currentRail !== 'furniture';
    if (cabCats) cabCats.hidden = currentRail !== 'cabinet';
    if (currentRail === 'cabinet') renderSeedCombos();
    if (currentRail === 'cabinet' || currentRail === 'furniture') applyLibraryFilter();
    if (currentRail === 'toolbox' || currentRail === 'plan') studio()?.refreshOpeningCatalogLists?.();
    window.dispatchEvent(new Event('resize'));
}

function refreshStatusBar() {
    const api = studio();
    const state = api?.getUiState?.() || {};
    const snap = api?.getSnapshot?.();
    const floors = (snap?.drawnAreas || []).filter((a) => a.type === 'floor' && a.points?.length >= 3);
    const walls = (snap?.drawnAreas || []).filter((a) => a.type === 'wall' && a.points?.length >= 3);
    const rings = floors.length ? floors : walls;
    const areaCm2 = rings.reduce((sum, area) => sum + polygonAreaCm2(area.points), 0);
    const ping = areaCm2 / 33057.85;
    const areaEl = document.getElementById('ux-status-area');
    if (areaEl) areaEl.textContent = areaCm2 > 0 ? `${ping.toFixed(1)} 坪` : '尚未畫空間';
    const snapEl = document.getElementById('ux-status-snap');
    if (snapEl) snapEl.textContent = state.snapEnabled === false ? '吸附關' : '吸附開';
    const zoomEl = document.getElementById('ux-status-zoom');
    if (zoomEl) {
        if (currentView() === '3d') {
            const pct = api?.getViewer?.()?.getOrbitZoomPercent?.();
            zoomEl.textContent = `${Number.isFinite(pct) ? pct : 100}%`;
        } else if (state.viewScale) {
            zoomEl.textContent = `${Math.round(state.viewScale * 100)}%`;
        }
    }
    const badge = document.getElementById('ux-quote-badge');
    if (badge && Number.isFinite(state.quoteCount)) badge.textContent = String(state.quoteCount);
    const snapBtn = document.getElementById('ux-snap-toggle');
    if (snapBtn) {
        snapBtn.classList.toggle('ux-active', state.snapEnabled !== false);
        snapBtn.setAttribute('aria-pressed', state.snapEnabled === false ? 'false' : 'true');
    }
}

function fillReplaceSelect(cab) {
    const select = document.getElementById('ux-replace-select');
    if (!select) return;
    const items = studio()?.getCatalogItems?.() || [];
    const drawer = catalogDrawerForItem(cab?.data || {});
    const cat = furnitureCategoryForItem(cab?.data || {});
    const options = items.filter((item) => {
        if (catalogDrawerForItem(item) !== drawer) return false;
        if (drawer === 'furniture') return furnitureCategoryForItem(item) === cat;
        return true;
    });
    const current = cab?.data?.name || '';
    const matched = catalogNameForReplaceSelect(current, options.map((item) => item.name));
    const rows = options.map((item) => (
        `<option value="${item.name}" ${item.name === matched ? 'selected' : ''}>${sanitizeFixtureDisplayName(item.name)}</option>`
    ));
    if (current && !options.some((item) => item.name === current) && matched !== current) {
        rows.unshift(`<option value="${current}" selected>${sanitizeFixtureDisplayName(current)}</option>`);
        select.innerHTML = rows.join('');
        select.value = current;
        return;
    }
    if (current && !options.some((item) => item.name === matched)) {
        rows.unshift(`<option value="${current}" selected>${sanitizeFixtureDisplayName(current)}</option>`);
    }
    select.innerHTML = rows.join('');
    if (current && [...select.options].some((opt) => opt.value === current)) select.value = current;
    else if (matched) select.value = matched;
}

function closeMoreMenu() {
    document.getElementById('ux-more-menu')?.classList.remove('ux-open');
}

function polygonAreaCm2(points) {
    if (!points || points.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) / 2;
}

function refreshRoomSummary() {
    const api = studio();
    const snap = api?.getSnapshot?.();
    if (!snap) return;
    const floors = (snap.drawnAreas || []).filter((a) => a.type === 'floor' && a.points?.length >= 3);
    const walls = (snap.drawnAreas || []).filter((a) => a.type === 'wall' && a.points?.length >= 3);
    const rings = floors.length ? floors : walls;
    const areaCm2 = rings.reduce((sum, area) => sum + polygonAreaCm2(area.points), 0);
    const ping = areaCm2 / 33057.85;
    const areaEl = document.getElementById('ux-sum-area');
    const cabEl = document.getElementById('ux-sum-cabs');
    const priceEl = document.getElementById('ux-sum-price');
    if (areaEl) areaEl.textContent = areaCm2 > 0 ? `${(areaCm2 / 10000).toFixed(1)} m² · ${ping.toFixed(1)} 坪` : '尚未畫空間';
    if (cabEl) cabEl.textContent = `${(snap.placedCabinets || []).length} 件`;
    const total = document.getElementById('total-price-display');
    if (priceEl) priceEl.textContent = total?.textContent || '$0';

    const state = api.getUiState?.() || {};
    const selected = !!(state.selectedId || state.selectedAreaId);
    const summary = document.getElementById('ux-room-summary');
    const idleActions = document.getElementById('ux-idle-actions');
    if (summary) summary.style.display = selected ? 'none' : 'block';
    if (idleActions) idleActions.style.display = selected ? 'none' : 'block';
}

function positionQuickActions() {
    const bar = document.getElementById('ux-quick-actions');
    const api = studio();
    const state = api?.getUiState?.() || {};
    const id = state.selectedId;
    if (!bar) return;
    if ((!id && !state.selectedAreaId) || currentView() === '3d') {
        bar.classList.remove('ux-open');
        return;
    }
    const el = id
        ? document.getElementById(id)
        : document.querySelector(`#drawn-areas-layer [data-id="${state.selectedAreaId}"]`);
    if (!el) {
        bar.classList.remove('ux-open');
        return;
    }
    bar.querySelector('#ux-qa-rotate')?.toggleAttribute('hidden', !id);
    bar.querySelector('#ux-qa-dup')?.toggleAttribute('hidden', !id);
    const selectionCount = state.selectionCount || (id ? 1 : 0);
    bar.querySelector('#ux-qa-group')?.toggleAttribute('hidden', !(selectionCount >= 2 && !state.selectionGrouped));
    bar.querySelector('#ux-qa-ungroup')?.toggleAttribute('hidden', !state.selectionGrouped);
    const rect = el.getBoundingClientRect();
    bar.classList.add('ux-open');
    const barW = bar.offsetWidth || 280;
    const barH = bar.offsetHeight || 36;
    const gap = 16;
    const rightPanel = document.getElementById('right-rail') || document.getElementById('info-window');
    const panelLeft = rightPanel?.getBoundingClientRect?.().left;
    const maxRight = Math.min(window.innerWidth - 12, Number.isFinite(panelLeft) ? panelLeft - 10 : window.innerWidth - 12);
    const minTop = 64;
    const maxBottom = window.innerHeight - 48;
    const candidates = [
        { left: rect.right + gap, top: rect.top + (rect.height - barH) / 2 },
        { left: rect.left - barW - gap, top: rect.top + (rect.height - barH) / 2 },
        { left: rect.left + rect.width / 2 - barW / 2, top: rect.bottom + gap + 22 },
        { left: rect.left + rect.width / 2 - barW / 2, top: rect.top - barH - gap - 26 },
    ];
    const overlapsObject = (left, top) => !(
        left + barW < rect.left - 6
        || left > rect.right + 6
        || top + barH < rect.top - 6
        || top > rect.bottom + 6
    );
    const fits = (left, top) => (
        left >= 12
        && top >= minTop
        && left + barW <= maxRight
        && top + barH <= maxBottom
        && !overlapsObject(left, top)
    );
    const chosen = candidates.find((c) => fits(c.left, c.top)) || candidates[2];
    let left = Math.min(maxRight - barW, Math.max(12, chosen.left));
    let top = Math.min(maxBottom - barH, Math.max(minTop, chosen.top));
    if (overlapsObject(left, top)) {
        top = Math.min(maxBottom - barH, rect.bottom + gap + 22);
        left = Math.min(maxRight - barW, Math.max(12, rect.left + rect.width / 2 - barW / 2));
    }
    bar.style.left = `${left}px`;
    bar.style.top = `${top}px`;
}

function syncPriceInspector() {
    const block = document.getElementById('ux-price-block');
    const input = document.getElementById('ux-price-input');
    const reset = document.getElementById('ux-price-reset');
    const info = studio()?.getSelectedPriceInfo?.();
    if (!block || !input) return;
    if (!info) {
        block.hidden = true;
        return;
    }
    block.hidden = false;
    if (document.activeElement !== input) input.value = String(Math.round(Number(info.unitPrice) || 0));
    if (reset) reset.hidden = !info.custom;
}

function syncInspectorFromSelection() {
    const api = studio();
    const state = api?.getUiState?.() || {};
    const cab = api?.getSelectedCabinet?.();
    const area = api?.getSelectedArea?.();
    const nameEl = document.getElementById('ux-sel-name');
    const w = document.getElementById('ux-dim-w');
    const d = document.getElementById('ux-dim-d');
    const h = document.getElementById('ux-dim-h');
    const rot = document.getElementById('ux-dim-rot');
    const extra = document.getElementById('ux-selected-extra');
    const furnitureOnly = document.querySelectorAll('#ux-selected-extra .ux-slider-row, #ux-mat-swatches, #ux-act-rot-ccw, #ux-act-rot, #ux-act-dup, #ux-act-snap');
    if (!cab && !area) {
        if (extra) extra.style.display = 'none';
        const priceBlockEmpty = document.getElementById('ux-price-block');
        if (priceBlockEmpty) priceBlockEmpty.hidden = true;
        const wallPresetsEmpty = document.getElementById('ux-wall-thickness-presets');
        if (wallPresetsEmpty) wallPresetsEmpty.hidden = true;
        const curvedFinishes = document.getElementById('ux-curved-wall-finishes');
        if (curvedFinishes) curvedFinishes.hidden = true;
        const railBlockEmpty = document.getElementById('ux-rail-block');
        const featureBlockEmpty = document.getElementById('ux-feature-block');
        if (railBlockEmpty) railBlockEmpty.hidden = true;
        if (featureBlockEmpty) featureBlockEmpty.hidden = true;
        const beamOptsEmpty = document.getElementById('ux-beam-options');
        if (beamOptsEmpty) beamOptsEmpty.hidden = true;
        syncInspectorChrome();
        refreshRoomSummary();
        positionQuickActions();
        refreshHint();
        syncToolButtons();
        syncRoomSizeInputs();
        return;
    }
    if (extra) extra.style.display = 'block';
    syncPriceInspector();
    if (cab) {
        furnitureOnly.forEach((el) => { el.hidden = false; el.style.display = ''; });
        const wallPresetsCab = document.getElementById('ux-wall-thickness-presets');
        if (wallPresetsCab) wallPresetsCab.hidden = true;
        if (w) { w.min = '1'; w.removeAttribute('max'); }
        if (d) { d.min = '1'; d.removeAttribute('max'); }
        if (h) { h.min = '1'; h.removeAttribute('max'); }
        const selectionCount = state.selectionCount || 1;
        if (nameEl) {
            if (state.selectionGrouped) nameEl.textContent = `群組 · ${selectionCount} 個元件`;
            else if (selectionCount > 1) nameEl.textContent = `已選取 ${selectionCount} 個元件`;
            else nameEl.textContent = sanitizeFixtureDisplayName(cab.data?.name) || '已選物件';
        }
        const groupRow = document.getElementById('ux-group-actions');
        if (groupRow) groupRow.hidden = false;
        const groupBtn = document.getElementById('ux-act-group');
        const ungroupBtn = document.getElementById('ux-act-ungroup');
        if (groupBtn) {
            groupBtn.hidden = false;
            groupBtn.classList.toggle('ux-ready', selectionCount >= 2 && !state.selectionGrouped);
        }
        if (ungroupBtn) {
            ungroupBtn.hidden = false;
            ungroupBtn.classList.toggle('ux-ready', !!state.selectionGrouped);
        }
        const beam = /天花板大樑|天花板樑/.test(String(cab.data?.name || ''));
        const wLabel = document.getElementById('ux-dim-w-label');
        const dLabel = document.getElementById('ux-dim-d-label');
        const hLabel = document.getElementById('ux-dim-h-label');
        if (wLabel) wLabel.textContent = beam ? '樑寬 W' : '寬 W';
        if (dLabel) dLabel.textContent = beam ? '樑長 L' : '深 D';
        if (hLabel) hLabel.textContent = beam ? '樑深 H' : '高 H';
        const editing = document.activeElement;
        if (beam) {
            const beamW = Math.min(cab.currentW, cab.currentH);
            const beamL = Math.max(cab.currentW, cab.currentH);
            if (w && editing !== w) w.value = Math.round(beamW);
            if (d && editing !== d) d.value = Math.round(beamL);
        } else {
            if (w && editing !== w) w.value = Math.round(cab.currentW);
            if (d && editing !== d) d.value = Math.round(cab.currentH);
        }
        if (h && editing !== h) h.value = Math.round(api.getCabinetHeightCm?.(cab) || 90);
        const elev = document.getElementById('ux-elevation-cm');
        const elevRow = document.getElementById('ux-elevation-row');
        if (elevRow) elevRow.hidden = !!beam;
        if (elev && editing !== elev) elev.value = Math.round(api.getSelectedElevationCm?.() || 0);
        const beamOpts = document.getElementById('ux-beam-options');
        if (beamOpts) beamOpts.hidden = !beam;
        if (beam) {
            const height = Math.round(api.getCabinetHeightCm?.(cab) || 45);
            const roomH = api.getUiState?.().roomHeightCm || 280;
            const drop = cab.data?.beamFlush === false ? (Number(cab.data?.beamDrop) || 0) : 0;
            const bottom = document.getElementById('ux-beam-bottom');
            if (bottom) bottom.value = Math.round(roomH - height - drop);
            const flush = document.getElementById('ux-beam-flush');
            if (flush) flush.checked = cab.data?.beamFlush !== false;
            const curved = document.getElementById('ux-beam-curved');
            if (curved) curved.checked = !!(cab.curvedSoffit || cab.data?.curvedSoffit);
        }
        if (rot && editing !== rot) rot.value = Math.round(cab.rotation || 0);
        const rotVal = document.getElementById('ux-dim-rot-val');
        if (rotVal) rotVal.textContent = String(Math.round(cab.rotation || 0));
        document.querySelectorAll('#ux-mat-swatches [data-finish]').forEach((btn) => {
            btn.classList.toggle('ux-active', btn.dataset.finish === (cab.finish || cab.data?.finish || 'oak'));
        });
        const curvedFinishes = document.getElementById('ux-curved-wall-finishes');
        const curved = isCurvedWallName(cab.data?.name);
        if (curvedFinishes) curvedFinishes.hidden = !curved;
        document.querySelectorAll('#ux-curved-wall-finishes [data-finish]').forEach((btn) => {
            btn.classList.toggle('ux-active', btn.dataset.finish === (cab.finish || cab.data?.finish || 'plaster'));
        });
        fillReplaceSelect(cab);
        const styleBlock = document.getElementById('ux-cabinet-style-block');
        const isCab = !!api.isSelectedSystemCabinet?.();
        if (styleBlock) styleBlock.hidden = !isCab;
        const styleSel = document.getElementById('ux-cabinet-style');
        if (styleSel) styleSel.value = api.getSelectedCabinetStyle?.() || 'champagne';
        const led = document.getElementById('ux-cabinet-led');
        if (led) led.checked = !!api.getSelectedCabinetLed?.();
        const featureKind = api.getSelectedFeatureKind?.() || '';
        const railBlock = document.getElementById('ux-rail-block');
        const featureBlock = document.getElementById('ux-feature-block');
        if (railBlock) railBlock.hidden = featureKind !== 'rail';
        if (featureBlock) featureBlock.hidden = featureKind !== 'feature';
        const railSel = document.getElementById('ux-rail-color');
        if (railSel) railSel.value = api.getSelectedRailColor?.() || 'white';
        const featureSel = document.getElementById('ux-feature-style');
        if (featureSel) featureSel.value = api.getSelectedFeatureStyle?.() || (featureKind === 'feature' ? 'artSlat' : 'artSlat');
        const paintSel = document.getElementById('ux-art-paint');
        if (paintSel) paintSel.value = api.getSelectedArtPaint?.() || 'artMilkTea';
        document.getElementById('ux-replace-select')?.removeAttribute('hidden');
        document.getElementById('ux-act-mirror')?.removeAttribute('hidden');
        document.getElementById('ux-act-replace')?.removeAttribute('hidden');
    } else {
        furnitureOnly.forEach((el) => { el.hidden = true; el.style.display = 'none'; });
        const groupRowArea = document.getElementById('ux-group-actions');
        if (groupRowArea) groupRowArea.hidden = true;
        const curvedFinishes = document.getElementById('ux-curved-wall-finishes');
        if (curvedFinishes) curvedFinishes.hidden = true;
        const railBlockArea = document.getElementById('ux-rail-block');
        const featureBlockArea = document.getElementById('ux-feature-block');
        if (railBlockArea) railBlockArea.hidden = true;
        if (featureBlockArea) featureBlockArea.hidden = true;
        const beamOptsArea = document.getElementById('ux-beam-options');
        if (beamOptsArea) beamOptsArea.hidden = true;
        const wLabelArea = document.getElementById('ux-dim-w-label');
        const dLabelArea = document.getElementById('ux-dim-d-label');
        const hLabelArea = document.getElementById('ux-dim-h-label');
        const wallPresets = document.getElementById('ux-wall-thickness-presets');
        const wallMetrics = area.type === 'wall' ? api.getSelectedWallMetrics?.() : null;
        if (wallMetrics) {
            if (wLabelArea) wLabelArea.textContent = '牆長（cm）';
            if (dLabelArea) dLabelArea.textContent = '牆厚（cm）';
            if (hLabelArea) hLabelArea.textContent = '牆高（cm）';
            if (w && document.activeElement !== w) {
                w.min = '40';
                w.removeAttribute('max');
                w.value = wallMetrics.lengthCm || '';
            }
            if (d && document.activeElement !== d) {
                d.min = '5';
                d.max = '60';
                d.step = '1';
                d.value = wallMetrics.thicknessCm || '';
            }
            if (h && document.activeElement !== h) {
                h.min = '40';
                h.removeAttribute('max');
                h.value = wallMetrics.heightCm || '';
            }
            if (nameEl) nameEl.textContent = area.note || (wallMetrics.interior ? '室內隔間牆' : '牆壁');
            if (wallPresets) {
                wallPresets.hidden = false;
                wallPresets.querySelectorAll('[data-wall-thickness]').forEach((btn) => {
                    btn.classList.toggle('ux-active', Number(btn.dataset.wallThickness) === wallMetrics.thicknessCm);
                });
            }
        } else {
            if (wLabelArea) wLabelArea.textContent = '寬 W';
            if (dLabelArea) dLabelArea.textContent = '深 D';
            if (hLabelArea) hLabelArea.textContent = '高 H';
            if (w) { w.min = '1'; w.removeAttribute('max'); }
            if (d) { d.min = '1'; d.removeAttribute('max'); }
            if (h) { h.min = '1'; h.removeAttribute('max'); }
            const size = api.getRoomSize?.() || {};
            if (nameEl) nameEl.textContent = area.note || '空間';
            if (w) w.value = size.width || '';
            if (d) d.value = size.depth || '';
            if (h) h.value = size.height || '';
            if (wallPresets) wallPresets.hidden = true;
        }
    }
    syncInspectorChrome();
    refreshRoomSummary();
    refreshStatusBar();
    positionQuickActions();
    refreshHint();
    syncToolButtons();
    syncRoomSizeInputs();
}

function bindSlider(id, valueId, onChange, suffix = '%') {
    const el = document.getElementById(id);
    const label = document.getElementById(valueId);
    if (!el) return;
    const sync = () => {
        if (label) label.textContent = `${el.value}${suffix}`;
        onChange(Number(el.value));
    };
    el.addEventListener('input', sync);
}

function bindUi() {
    document.querySelectorAll('.ux-left-tabs [data-ux-tab]').forEach((btn) => {
        btn.addEventListener('click', () => setLeftTab(btn.dataset.uxTab));
    });
    document.querySelectorAll('#ux-icon-rail [data-rail]').forEach((btn) => {
        btn.addEventListener('click', () => setRail(btn.dataset.rail));
    });
    setRail('plan');

    document.getElementById('ux-undo-btn')?.addEventListener('click', () => {
        document.getElementById('undo-btn')?.click();
        document.getElementById('ux-undo-btn')?.blur();
    });
    document.getElementById('ux-redo-btn')?.addEventListener('click', () => {
        document.getElementById('redo-btn')?.click();
        document.getElementById('ux-redo-btn')?.blur();
    });
    document.getElementById('ux-quote-btn')?.addEventListener('click', () => document.getElementById('show-budget-modal-btn')?.click());
    document.getElementById('ux-snap-toggle')?.addEventListener('click', () => {
        const next = !(studio()?.isSnapEnabled?.() !== false);
        studio()?.setSnapEnabled?.(next);
        refreshStatusBar();
    });
    document.getElementById('ux-export-btn')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        await viewer?.saveCurrentViewPng?.();
    });
    const zoomStep = (direction) => {
        if (currentView() === '3d') {
            const viewer = studio()?.getViewer?.();
            viewer?.dollyOrbit?.(direction > 0 ? 1 / 1.18 : 1.18);
            refreshStatusBar();
            return;
        }
        studio()?.stepViewZoom?.(direction);
        refreshStatusBar();
    };
    document.getElementById('ux-zoom-in')?.addEventListener('click', () => zoomStep(1));
    document.getElementById('ux-zoom-out')?.addEventListener('click', () => zoomStep(-1));
    document.getElementById('ux-status-zoom')?.addEventListener('click', () => {
        if (currentView() === '3d') {
            const viewer = studio()?.getViewer?.();
            viewer?.applyOrbitPreset?.('corner_iso');
            viewer?.markOrbitZoomBaseline?.();
            refreshStatusBar();
            return;
        }
        studio()?.resetViewZoom?.();
        refreshStatusBar();
    });
    document.getElementById('ux-fit-btn')?.addEventListener('click', () => {
        if (currentView() === '3d') {
            const viewer = studio()?.getViewer?.();
            viewer?.applyOrbitPreset?.('corner_iso');
            viewer?.markOrbitZoomBaseline?.();
            refreshStatusBar();
            return;
        }
        studio()?.fitView?.();
        refreshStatusBar();
    });

    document.querySelectorAll('#ux-view-switch [data-view]').forEach((btn) => {
        btn.addEventListener('click', () => setView(btn.dataset.view));
    });

    const moreBtn = document.getElementById('ux-more-btn');
    const moreMenu = document.getElementById('ux-more-menu');
    const fileBtn = document.getElementById('ux-file-btn');
    const fileMenu = document.getElementById('ux-file-menu');
    moreBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        fileMenu?.classList.remove('ux-open');
        moreMenu?.classList.toggle('ux-open');
    });
    fileBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        moreMenu?.classList.remove('ux-open');
        fileMenu?.classList.toggle('ux-open');
    });
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.ux-more-wrap')) {
            closeMoreMenu();
            fileMenu?.classList.remove('ux-open');
        }
    });
    document.getElementById('ux-file-save')?.addEventListener('click', () => {
        document.getElementById('save-layout-btn')?.click();
        fileMenu?.classList.remove('ux-open');
    });
    document.getElementById('ux-file-load')?.addEventListener('click', () => {
        document.getElementById('layout-upload')?.click();
        fileMenu?.classList.remove('ux-open');
    });
    document.getElementById('ux-menu-reset-view')?.addEventListener('click', async () => {
        studio()?.fitView?.();
        if (currentView() !== '2d') {
            const viewer = await ensure3dOpen();
            viewer?.setViewMode?.('orbit');
            viewer?.applyOrbitPreset?.('corner_iso');
            document.body.classList.remove('lp-3d-walk');
        }
        closeMoreMenu();
    });

    const caseName = document.getElementById('ux-case-name');
    if (caseName) {
        caseName.value = localStorage.getItem(CASE_NAME_KEY) || '';
        caseName.addEventListener('input', () => {
            localStorage.setItem(CASE_NAME_KEY, caseName.value.trim());
        });
    }
    document.getElementById('ux-left-toggle')?.addEventListener('click', () => {
        const collapsed = document.body.classList.toggle('ux-drawer-collapsed');
        document.body.classList.toggle('ux-left-collapsed', collapsed);
        const btn = document.getElementById('ux-left-toggle');
        if (btn) btn.textContent = collapsed ? '展開' : '收合';
        window.dispatchEvent(new Event('resize'));
    });
    document.getElementById('ux-inspector-chip')?.addEventListener('click', () => {
        inspectorPinned = true;
        syncInspectorChrome();
        syncInspectorFromSelection();
    });

    document.getElementById('ux-menu-demo')?.addEventListener('click', () => {
        studio()?.loadDemoLayout?.();
        closeMoreMenu();
    });
    document.getElementById('ux-menu-clear')?.addEventListener('click', () => {
        studio()?.clearLayout?.();
        closeMoreMenu();
    });
    document.getElementById('ux-menu-save-json')?.addEventListener('click', () => {
        document.getElementById('save-layout-btn')?.click();
        closeMoreMenu();
    });
    document.getElementById('ux-menu-load-json')?.addEventListener('click', () => {
        document.getElementById('layout-upload')?.click();
        closeMoreMenu();
    });
    document.getElementById('ux-menu-png-2d')?.addEventListener('click', () => {
        document.getElementById('save-canvas-as-image-btn')?.click();
        closeMoreMenu();
    });
    document.getElementById('ux-menu-png-3d')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        await viewer?.saveCurrentViewPng?.();
        closeMoreMenu();
    });
    document.getElementById('ux-menu-zip')?.addEventListener('click', () => {
        document.getElementById('download-design-files-btn')?.click();
        closeMoreMenu();
    });
    document.getElementById('ux-menu-help')?.addEventListener('click', () => {
        document.getElementById('help-btn')?.click();
        closeMoreMenu();
    });
    document.getElementById('ux-bg-upload-proxy')?.addEventListener('change', (e) => {
        const input = document.getElementById('bg-upload');
        if (!input || !e.target.files?.[0]) return;
        const dt = new DataTransfer();
        dt.items.add(e.target.files[0]);
        input.files = dt.files;
        input.dispatchEvent(new Event('change'));
    });
    document.getElementById('ux-bg-edit')?.addEventListener('change', (e) => {
        const box = document.getElementById('bg-edit-mode');
        if (!box) return;
        box.checked = e.target.checked;
        box.dispatchEvent(new Event('change'));
    });
    document.getElementById('ux-bg-scale')?.addEventListener('input', (e) => {
        const scale = document.getElementById('bg-scale');
        if (!scale) return;
        scale.value = e.target.value;
        scale.dispatchEvent(new Event('input'));
    });

    ['show-walls-toggle', 'show-floors-toggle', 'show-ceilings-toggle', 'show-grid-toggle'].forEach((id) => {
        const proxy = document.getElementById(`ux-${id}`);
        const src = document.getElementById(id);
        if (!proxy || !src) return;
        proxy.checked = src.checked;
        proxy.addEventListener('change', () => {
            src.checked = proxy.checked;
            src.dispatchEvent(new Event('change'));
        });
    });

    document.querySelectorAll('[data-room-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            studio()?.applyRoomPreset?.(btn.dataset.roomPreset);
            syncRoomSizeInputs();
        });
    });
    ['ux-room-w', 'ux-room-d', 'ux-room-h'].forEach((id) => {
        const el = document.getElementById(id);
        el?.addEventListener('focus', () => studio()?.beginHistoryGesture?.());
        el?.addEventListener('change', () => {
            applyRoomSizeFromInputs();
            el.blur();
        });
        el?.addEventListener('blur', () => {
            applyRoomSizeFromInputs();
            studio()?.endHistoryGesture?.();
        });
        el?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                applyRoomSizeFromInputs();
                el.blur();
            }
        });
    });
    document.querySelectorAll('[data-room-step]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const map = { w: 'ux-room-w', d: 'ux-room-d', h: 'ux-room-h' };
            const input = document.getElementById(map[btn.dataset.roomStep]);
            if (!input) return;
            const step = btn.dataset.roomStep === 'h' ? 5 : 5;
            input.value = String(Number(input.value || 0) + Number(btn.dataset.dir) * step);
            applyRoomSizeFromInputs();
        });
    });
    document.getElementById('ux-tool-select')?.addEventListener('click', () => {
        studio()?.cancelStudioTool?.();
        studio()?.getViewer()?.restoreOrbitInteraction?.();
        syncToolButtons();
        refreshHint();
    });
    document.getElementById('ux-draw-wall')?.addEventListener('click', async () => {
        studio()?.cancelStudioTool?.();
        await ensurePlanSurfaceForDrawTool();
        document.getElementById('draw-wall-btn')?.click();
        syncToolButtons();
        refreshHint();
    });
    document.getElementById('ux-add-door')?.addEventListener('click', async () => {
        await ensurePlanSurfaceForDrawTool();
        studio()?.beginOpeningPlacement?.('door');
        syncToolButtons();
        refreshHint();
    });
    document.getElementById('ux-add-window')?.addEventListener('click', async () => {
        await ensurePlanSurfaceForDrawTool();
        studio()?.beginOpeningPlacement?.('window');
        syncToolButtons();
        refreshHint();
    });
    document.getElementById('ux-add-column')?.addEventListener('click', async () => {
        await ensurePlanSurfaceForDrawTool();
        studio()?.cancelStudioTool?.();
        studio()?.beginStructureTool?.('column');
        syncToolButtons();
        refreshHint();
    });
    document.getElementById('ux-add-beam')?.addEventListener('click', async () => {
        await ensurePlanSurfaceForDrawTool();
        studio()?.cancelStudioTool?.();
        studio()?.beginStructureTool?.('beam');
        syncToolButtons();
        refreshHint();
    });
    document.getElementById('ux-trace-upload')?.addEventListener('click', () => document.getElementById('bg-upload')?.click());
    document.getElementById('ux-trace-opacity')?.addEventListener('input', (e) => {
        studio()?.setFloorplanOpacity?.(Number(e.target.value));
        const label = document.getElementById('ux-trace-opacity-val');
        if (label) label.textContent = `${e.target.value}%`;
    });
    document.getElementById('ux-trace-scale')?.addEventListener('input', (e) => {
        studio()?.setFloorplanScale?.(Number(e.target.value));
        const label = document.getElementById('ux-trace-scale-val');
        if (label) label.textContent = `${Math.round(Number(e.target.value) * 100)}%`;
        const proxy = document.getElementById('ux-bg-scale');
        if (proxy) proxy.value = e.target.value;
    });
    document.getElementById('ux-trace-edit')?.addEventListener('change', (e) => {
        const box = document.getElementById('bg-edit-mode');
        if (!box) return;
        box.checked = e.target.checked;
        box.dispatchEvent(new Event('change'));
    });
    document.querySelectorAll('#ux-furn-cats [data-furn-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            furnitureCat = btn.dataset.furnCat;
            document.querySelectorAll('#ux-furn-cats [data-furn-cat]').forEach((b) => {
                b.classList.toggle('ux-active', b.dataset.furnCat === furnitureCat);
            });
            applyLibraryFilter();
        });
    });
    document.querySelectorAll('#ux-cab-cats [data-cab-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            cabinetCat = btn.dataset.cabCat;
            document.querySelectorAll('#ux-cab-cats [data-cab-cat]').forEach((b) => {
                b.classList.toggle('ux-active', b.dataset.cabCat === cabinetCat);
            });
            applyLibraryFilter();
        });
    });
    document.getElementById('ux-draw-floor')?.addEventListener('click', () => document.getElementById('draw-floor-btn')?.click());

    document.getElementById('ux-library-search')?.addEventListener('input', () => applyLibraryFilter());

    document.querySelectorAll('[data-finish]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const finish = btn.dataset.finish;
            const scope = btn.dataset.finishScope || 'cabinet';
            studio()?.applyFinish?.(finish, scope);
        });
    });
    document.querySelectorAll('[data-wall-finish]').forEach((btn) => {
        btn.addEventListener('click', () => studio()?.setWallFinish?.(btn.dataset.wallFinish));
    });
    document.querySelectorAll('[data-counter-finish]').forEach((btn) => {
        btn.addEventListener('click', () => studio()?.setCounterFinish?.(btn.dataset.counterFinish));
    });
    const syncDesignSwatches = () => {
        const design = studio()?.getDesignState?.() || {};
        document.querySelectorAll('[data-wall-finish]').forEach((btn) => {
            btn.classList.toggle('ux-active', btn.dataset.wallFinish === design.wallFinish);
        });
        document.querySelectorAll('[data-counter-finish]').forEach((btn) => {
            btn.classList.toggle('ux-active', btn.dataset.counterFinish === design.counterFinish);
        });
        document.querySelectorAll('[data-light]').forEach((btn) => {
            btn.classList.toggle('ux-active', btn.dataset.light === design.lightingMood);
        });
    };
    document.querySelectorAll('[data-light]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            document.querySelectorAll('[data-light]').forEach((b) => b.classList.toggle('ux-active', b === btn));
            studio()?.setLightingMood?.(btn.dataset.light);
            const viewer = await ensure3dOpen();
            viewer?.setLightingMood?.(btn.dataset.light);
        });
    });
    document.getElementById('ux-light-wall-opacity')?.addEventListener('input', (e) => {
        const v = Number(e.target.value);
        studio()?.getViewer()?.setWallOpacity?.(v);
        const label = document.getElementById('ux-light-wall-opacity-val');
        if (label) label.textContent = `${v}%`;
        const other = document.getElementById('ux-wall-opacity');
        if (other) other.value = String(v);
    });
    document.getElementById('ux-ceiling-toggle')?.addEventListener('change', async (e) => {
        studio()?.setCeilingVisible?.(e.target.checked);
        const viewer = await ensure3dOpen();
        viewer?.setCeilingVisible?.(e.target.checked);
    });
    document.getElementById('ux-cutaway-toggle')?.addEventListener('change', async (e) => {
        studio()?.setCutawayEnabled?.(e.target.checked);
        const viewer = studio()?.getViewer?.();
        viewer?.setCutawayEnabled?.(e.target.checked);
    });
    document.querySelectorAll('[data-light-cam]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const map = { bird: 'ux-cam-bird', indoor: 'ux-cam-indoor', top: 'ux-cam-top', walk: 'ux-cam-walk' };
            document.getElementById(map[btn.dataset.lightCam])?.click();
        });
    });
    document.getElementById('ux-render-export')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        viewer?.setLabelsVisible?.(false);
        await viewer?.saveCurrentViewPng?.();
    });
    const openPhotoreal = async () => {
        const viewer = await ensure3dOpen();
        if (!viewer) return;
        await viewer.waitForGlbLoads?.();
        await openPhotorealStudio(viewer);
    };
    document.getElementById('ux-photoreal-btn')?.addEventListener('click', openPhotoreal);
    document.getElementById('ux-photoreal-open')?.addEventListener('click', openPhotoreal);
    document.getElementById('ux-hq-lighting')?.addEventListener('change', async (e) => {
        studio()?.setHqLighting?.(e.target.checked);
        const viewer = await ensure3dOpen();
        viewer?.setHqLighting?.(e.target.checked);
    });
    document.getElementById('ux-import-glb')?.addEventListener('click', () => {
        document.getElementById('ux-import-glb-file')?.click();
    });
    document.getElementById('ux-import-model-plan')?.addEventListener('click', () => {
        document.getElementById('ux-import-glb-file')?.click();
    });
    document.getElementById('ux-import-glb-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) await studio()?.importGlbFile?.(file);
    });
    document.getElementById('ux-replace-glb')?.addEventListener('click', () => {
        document.getElementById('ux-replace-glb-file')?.click();
    });
    document.getElementById('ux-replace-glb-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) await studio()?.importGlbFile?.(file, { replaceSelected: true });
    });
    document.getElementById('ux-cabinet-style')?.addEventListener('change', (e) => {
        studio()?.setSelectedCabinetStyle?.(e.target.value);
    });
    document.getElementById('ux-cabinet-led')?.addEventListener('change', (e) => {
        studio()?.setSelectedCabinetLed?.(e.target.checked);
    });
    document.getElementById('ux-rail-color')?.addEventListener('change', (e) => {
        studio()?.setSelectedRailColor?.(e.target.value);
    });
    document.getElementById('ux-feature-style')?.addEventListener('change', (e) => {
        studio()?.setSelectedFeatureStyle?.(e.target.value);
    });
    document.getElementById('ux-art-paint')?.addEventListener('change', (e) => {
        studio()?.setSelectedArtPaint?.(e.target.value);
    });
    const bindGlbDrop = (el) => {
        if (!el) return;
        el.addEventListener('dragover', (ev) => {
            if ([...(ev.dataTransfer?.types || [])].includes('Files')) {
                ev.preventDefault();
                if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
            }
        });
        el.addEventListener('drop', async (ev) => {
            const files = [...(ev.dataTransfer?.files || [])];
            if (!files.length) return;
            ev.preventDefault();
            await studio()?.handleDroppedModelFiles?.(files, ev.clientX, ev.clientY);
        });
    };
    bindGlbDrop(document.getElementById('lp-3d-viewport'));
    bindGlbDrop(document.getElementById('lp-3d-overlay'));
    bindGlbDrop(document.getElementById('canvas-wrapper'));
    bindGlbDrop(document.getElementById('ux-import-glb'));
    bindGlbDrop(document.getElementById('ux-import-model-plan'));
    document.querySelectorAll('.ux-warehouse-row').forEach(bindGlbDrop);

    document.getElementById('ux-load-demo')?.addEventListener('click', () => studio()?.loadDemoLayout?.());
    document.getElementById('ux-clear-layout')?.addEventListener('click', () => studio()?.clearLayout?.());
    document.getElementById('ux-toolbox-clear')?.addEventListener('click', () => studio()?.clearLayout?.());
    document.querySelectorAll('[data-toolbox-open]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.toolboxOpen;
            document.querySelectorAll('[data-toolbox-open]').forEach((b) => b.classList.toggle('ux-active', b === btn));
            document.querySelectorAll('#ux-toolbox-openings .ux-lib-card').forEach((card) => {
                card.style.display = mode === '全部' || card.dataset.cabCat === '門窗隔間' ? '' : 'none';
            });
        });
    });

    const readPositive = (id) => {
        const raw = document.getElementById(id)?.value;
        if (raw === '' || raw == null) return null;
        const n = Number(raw);
        return Number.isFinite(n) && n > 0 ? n : null;
    };
    const syncRotReadout = () => {
        const rotVal = document.getElementById('ux-dim-rot-val');
        const rot = document.getElementById('ux-dim-rot');
        if (rotVal && rot) rotVal.textContent = String(Math.round(Number(rot.value) || 0));
    };
    const applyDim = () => {
        const api = studio();
        const selectedArea = api?.getSelectedArea?.();
        if (!api?.getSelectedCabinet?.() && selectedArea?.type === 'wall') {
            const thickness = Number(document.getElementById('ux-dim-d')?.value);
            const patch = {};
            const length = readPositive('ux-dim-w');
            const height = readPositive('ux-dim-h');
            if (length != null && length >= 40) patch.length = length;
            if (Number.isFinite(thickness) && thickness >= 5 && thickness <= 60) patch.thickness = thickness;
            if (height != null && height >= 40) patch.height = height;
            if (Object.keys(patch).length) api.updateSelectedWall?.(patch);
            return;
        }
        if (!api?.getSelectedCabinet?.() && selectedArea) {
            applyRoomSizeFromInspector();
            return;
        }
        const cab = api?.getSelectedCabinet?.();
        if (!cab) return;
        const beam = /天花板大樑|天花板樑/.test(String(cab?.data?.name || ''));
        let width = readPositive('ux-dim-w');
        let depth = readPositive('ux-dim-d');
        if (beam && cab && width != null && depth != null) {
            const longIsW = cab.currentW >= cab.currentH;
            const dimW = width;
            const dimD = depth;
            width = longIsW ? dimD : dimW;
            depth = longIsW ? dimW : dimD;
        }
        const height = readPositive('ux-dim-h');
        const rotationRaw = document.getElementById('ux-dim-rot')?.value;
        const rotation = Number(rotationRaw);
        syncRotReadout();
        api?.updateSelectedDimensions?.({
            width: width ?? undefined,
            depth: depth ?? undefined,
            height: height ?? undefined,
            rotation: Number.isFinite(rotation) ? rotation : undefined,
        });
    };
    ['ux-dim-w', 'ux-dim-d', 'ux-dim-h', 'ux-dim-rot'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('focus', () => studio()?.beginHistoryGesture?.());
        el.addEventListener('input', applyDim);
        el.addEventListener('change', () => {
            applyDim();
            el.blur();
        });
        el.addEventListener('blur', () => {
            applyDim();
            studio()?.endHistoryGesture?.();
        });
        el.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                applyDim();
            }
        });
    });
    const commitPriceInput = (commit) => {
        const input = document.getElementById('ux-price-input');
        if (!input || input.value === '') return;
        studio()?.setSelectedUnitPrice?.(input.value, { commit });
    };
    document.getElementById('ux-price-input')?.addEventListener('focus', () => studio()?.beginHistoryGesture?.());
    document.getElementById('ux-price-input')?.addEventListener('input', () => commitPriceInput(false));
    document.getElementById('ux-price-input')?.addEventListener('change', () => commitPriceInput(true));
    document.getElementById('ux-price-input')?.addEventListener('blur', () => {
        commitPriceInput(true);
        studio()?.endHistoryGesture?.();
    });
    document.getElementById('ux-price-reset')?.addEventListener('click', () => {
        studio()?.resetSelectedUnitPrice?.();
    });
    document.getElementById('ux-price-apply-catalog')?.addEventListener('click', () => {
        studio()?.applySelectedPriceToCatalog?.();
    });
    document.getElementById('ux-wall-thickness-presets')?.addEventListener('click', (e) => {
        const btn = e.target.closest?.('[data-wall-thickness]');
        if (!btn) return;
        const thickness = Number(btn.dataset.wallThickness);
        if (!Number.isFinite(thickness)) return;
        studio()?.updateSelectedWall?.({ thickness });
    });
    document.getElementById('ux-beam-flush')?.addEventListener('change', (e) => {
        studio()?.setSelectedBeamOptions?.({ flush: e.target.checked });
    });
    document.getElementById('ux-beam-curved')?.addEventListener('change', (e) => {
        studio()?.setSelectedBeamOptions?.({ curved: e.target.checked });
    });
    const commitElevation = (commit) => {
        const input = document.getElementById('ux-elevation-cm');
        if (!input) return;
        studio()?.setSelectedElevationCm?.(input.value, { commit });
    };
    document.getElementById('ux-elevation-cm')?.addEventListener('change', () => {
        commitElevation(true);
        document.getElementById('ux-elevation-cm')?.blur();
    });
    document.getElementById('ux-beam-bottom')?.addEventListener('change', (e) => {
        studio()?.setSelectedBeamOptions?.({ bottom: Number(e.target.value), flush: false });
    });

    document.getElementById('ux-act-snap')?.addEventListener('click', () => studio()?.snapSelectedToWall?.());
    document.getElementById('ux-act-mirror')?.addEventListener('click', () => studio()?.mirrorSelected?.());
    document.getElementById('ux-act-replace')?.addEventListener('click', () => {
        const name = document.getElementById('ux-replace-select')?.value;
        if (name) studio()?.replaceSelectedCabinet?.(name);
    });
    document.getElementById('ux-replace-select')?.addEventListener('change', (e) => {
        if (e.target.value) studio()?.replaceSelectedCabinet?.(e.target.value);
    });
    document.getElementById('ux-act-dup')?.addEventListener('click', () => document.getElementById('selected-duplicate-btn')?.click());
    document.getElementById('ux-act-delete')?.addEventListener('click', () => studio()?.deleteStudioSelection?.());
    document.getElementById('ux-act-rot')?.addEventListener('click', () => studio()?.rotateSelectedBy?.(90));
    document.getElementById('ux-act-rot-ccw')?.addEventListener('click', () => studio()?.rotateSelectedBy?.(-90));

    document.getElementById('ux-qa-rotate')?.addEventListener('click', () => studio()?.rotateSelectedBy?.(90));
    document.getElementById('ux-qa-mirror')?.addEventListener('click', () => studio()?.mirrorSelected?.());
    document.getElementById('ux-qa-snap')?.addEventListener('click', () => studio()?.snapSelectedToWall?.());
    document.getElementById('ux-qa-dup')?.addEventListener('click', () => document.getElementById('selected-duplicate-btn')?.click());
    document.getElementById('ux-qa-del')?.addEventListener('click', () => studio()?.deleteStudioSelection?.());
    document.getElementById('ux-qa-group')?.addEventListener('click', () => studio()?.groupSelected?.());
    document.getElementById('ux-qa-ungroup')?.addEventListener('click', () => studio()?.ungroupSelected?.());
    document.getElementById('ux-act-group')?.addEventListener('click', () => studio()?.groupSelected?.());
    document.getElementById('ux-act-ungroup')?.addEventListener('click', () => studio()?.ungroupSelected?.());

    document.getElementById('ux-cam-bird')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        viewer?.setViewMode?.('orbit');
        viewer?.applyOrbitPreset?.('corner_iso');
        document.body.classList.remove('lp-3d-walk');
        document.querySelectorAll('#ux-camera-bar [data-cam]').forEach((b) => b.classList.toggle('ux-active', b.dataset.cam === 'bird'));
        refreshHint();
    });
    document.getElementById('ux-cam-indoor')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        viewer?.setViewMode?.('orbit');
        viewer?.applyOrbitPreset?.('front_iso');
        document.body.classList.remove('lp-3d-walk');
        document.querySelectorAll('#ux-camera-bar [data-cam]').forEach((b) => b.classList.toggle('ux-active', b.dataset.cam === 'indoor'));
        refreshHint();
    });
    document.getElementById('ux-cam-top')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        viewer?.setViewMode?.('orbit');
        viewer?.applyOrbitPreset?.('top');
        document.body.classList.remove('lp-3d-walk');
        document.querySelectorAll('#ux-camera-bar [data-cam]').forEach((b) => b.classList.toggle('ux-active', b.dataset.cam === 'top'));
        refreshHint();
    });
    document.getElementById('ux-cam-reset')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        viewer?.setViewMode?.('orbit');
        viewer?.applyOrbitPreset?.('corner_iso');
        document.body.classList.remove('lp-3d-walk');
        refreshHint();
    });
    document.getElementById('ux-cam-walk')?.addEventListener('click', async () => {
        const viewer = await ensure3dOpen();
        viewer?.setViewMode?.('walk');
        document.body.classList.add('lp-3d-walk');
        document.querySelectorAll('#ux-camera-bar [data-cam]').forEach((b) => b.classList.toggle('ux-active', b.dataset.cam === 'walk'));
        refreshHint();
    });

    bindSlider('ux-wall-opacity', 'ux-wall-opacity-val', (v) => {
        studio()?.getViewer()?.setWallOpacity?.(v);
        const other = document.getElementById('dp-wall-opacity');
        if (other) other.value = String(v);
    });
    bindSlider('dp-wall-opacity', 'dp-wall-opacity-val', (v) => {
        studio()?.getViewer()?.setWallOpacity?.(v);
        const other = document.getElementById('ux-wall-opacity');
        const otherVal = document.getElementById('ux-wall-opacity-val');
        if (other) other.value = String(v);
        if (otherVal) otherVal.textContent = `${v}%`;
    });
    bindSlider('dp-floor-opacity', 'dp-floor-opacity-val', (v) => {
        studio()?.getViewer()?.setFloorOpacity?.(v);
    });

    window.addEventListener('lp-3d-select', (ev) => {
        const id = ev.detail?.id;
        if (id) studio()?.selectCabinet?.(id, { additive: !!ev.detail?.additive });
        else if (!ev.detail?.additive) studio()?.deselectAll?.();
        syncInspectorFromSelection();
    });
    window.addEventListener('lp-studio-ui', () => {
        const state = studio()?.getUiState?.() || {};
        if (state.selectedId || state.selectedAreaId) inspectorPinned = false;
        syncInspectorFromSelection();
        syncDesignSwatches();
    });
    window.addEventListener('resize', positionQuickActions);
    document.getElementById('canvas-wrapper')?.addEventListener('scroll', positionQuickActions);

    setInterval(() => {
        refreshRoomSummary();
        refreshStatusBar();
        positionQuickActions();
        syncRoomSizeInputs();
        syncToolButtons();
        if (currentRail === 'cabinet' || currentRail === 'furniture') applyLibraryFilter();
    }, 400);
    refreshHint();
    syncInspectorChrome();
    syncRoomSizeInputs();
    const hqBox = document.getElementById('ux-hq-lighting');
    if (hqBox) hqBox.checked = studio()?.getHqLighting?.() === true;
    setView('2d');
}

function waitForStudio(tries = 40) {
    if (studio()) {
        bindUi();
        return;
    }
    if (tries <= 0) return;
    setTimeout(() => waitForStudio(tries - 1), 100);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => waitForStudio());
} else {
    waitForStudio();
}
