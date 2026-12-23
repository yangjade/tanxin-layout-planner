/**
 * 工作室版面狀態（純函式，可單元測試）
 */

export function hasStudioSelection(state = {}) {
    return Boolean(state.selectedId || state.selectedAreaId);
}

export function shouldCollapseInspector(state = {}, pinned = false) {
    if (pinned) return false;
    return !hasStudioSelection(state);
}

export function drawHintText(state = {}) {
    if (state.pendingOpening === 'window') return '點選牆面加窗・Esc 取消';
    if (state.pendingOpening === 'door') return '點選牆面加門・Esc 取消';
    if (state.drawing === 'wall') return '點擊畫牆（自動吸附直角與端點），右鍵或 Esc 結束';
    if (state.structureTool === 'beam') return '在畫布上拖拉天花板大樑・Esc 取消';
    if (state.structureTool === 'column') return '在畫布上拖拉結構柱・Esc 取消';
    if (state.drawing === 'floor') return '點擊畫地板，靠近起點閉合・Esc 取消';
    return '';
}

export function shouldShowDrawHint(state = {}) {
    return Boolean(drawHintText(state));
}

/** Pure 3D cannot host 2D draw tools; split on wide screens, 2D when narrow. */
export function drawSurfaceViewForTool(currentView, viewportWidth) {
    if (currentView !== '3d') return currentView || '2d';
    return Number(viewportWidth) < 980 ? '2d' : 'split';
}

export function parseRoomSizeInputs(width, depth, height) {
    const w = Number(width);
    const d = Number(depth);
    const h = Number(height);
    return {
        width: Number.isFinite(w) ? Math.round(w) : 0,
        depth: Number.isFinite(d) ? Math.round(d) : 0,
        height: Number.isFinite(h) ? Math.round(h) : 0,
        valid: w >= 80 && d >= 80 && h >= 220,
    };
}
