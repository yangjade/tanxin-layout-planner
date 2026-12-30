// v3.0 - 2025-11-24 16:30 (Asia/Taipei)
// 修改內容: 新增動態計價系統、透明度控制、備註功能、施工面積輸入
import {
    showGlobalNotification,
    sanitizeSvgString,
    cmToFeet,
    project,
    overlap,
    getAxes,
    calculateFloorAreaWithLoss,
    normalizeDrawnAreaForImport,
    axisAlignedBoundsFromPoints,
    computeObjectSnapDelta,
    computeCabinetResizeGeometry,
    rotateCabinetAroundPivot,
    mirrorCabinetsAsGroupAboutVerticalAxis,
    collectVerticesFromDrawnAreas,
    resolveDrawingPointerPosition,
    resolveWallChainPoint,
    collectWallSnapTargets,
    segmentLengthCmRounded,
    collectWallSnapEdges,
    computeWallSnapDelta,
    computeDistanceToWalls,
    compareLibraryGroupNames,
    inferStudioOpeningKind,
} from './LP_core.js?v=34';
import {
    resolveFixtureDisplayCategory,
    resolveFixtureDisplayHeightCm,
    resolveFixtureMountBaseCm,
} from './LP_3D_furniture.js?v=34';
import { createHistoryGestureCoalescer } from './LP_layout_history.js?v=34';
import { detachSelectedFromExistingLayoutGroups } from './LP_layout_group_logic.js?v=34';
import {
    ROOM_HEIGHT_DEFAULT_CM,
    measureRoomSize,
    buildRoomPresetAreas,
    resizeRoomToSize,
    createRectRoomAreas,
    wallSegments,
    nearestWallEdge,
    offsetWallEdge,
    setWallEdgeLength,
    syncMatchingAreaPoints,
    dimensionLabelPoint,
    wallSnapOptions,
    wallEdgeCursor,
    snapDraggedWallVertex,
    propagateSharedWallPoints,
    snapCm,
} from './LP_room_layout.js?v=34';
import {
    buildLayoutPlannerQuoteDraft,
    budgetWebDraftToCsvWithBom,
} from './LP_quotation_budgetweb_export.js?v=34';
import {
    arrayBufferToDataUrl,
    readGlbBounds,
} from './LP_glbLoader.js?v=34';
import { prepareImportedModelFile, realisticInteriorSize, SKP_IMPORT_HINT, detectModelKind } from './LP_model_import.js?v=34';
import {
    isSystemCabinetName,
    resolveCabinetLed,
    resolveCabinetStyle,
} from './LP_cabinet_style.js?v=34';
import {
    lightingPresetById,
    seedComboById,
    catalogDrawerForItem,
    furnitureCategoryForItem,
    cabinetCategoryForItem,
    isTanxinOpeningCatalogItem,
    openingPlanSymbolSvg,
    replaceCabinetCatalogItem,
    buildSeedComboPlacements,
    normalizeFloorplanTrace,
    quoteBadgeCount,
    rotationForWallBack,
    nearestWallEdgeToPoint,
    WALL_FINISHES,
    COUNTER_FINISHES,
    sanitizeFixtureDisplayName,
    recolorPlanSvg,
} from './LP_designpro.js?v=34';
import {
    computeTanxinQuoteTotals,
    flattenTanxinQuoteCatalog,
    normalizeQuoteExtra,
    TANXIN_TAX_NOTE,
} from './LP_tanxin_quote.js?v=34';

/** 開啟時於 console 輸出除錯訊息（元件載入、渲染、縮放、繪圖等） */
const DEBUG = false;
function dbgLog(...args) {
    if (DEBUG) console.log(...args);
}

let placedCabinets = [];
let isBgEditMode = false;
let bgScale = 1.0;
let bgPosition = { x: 0, y: 0 };
/** 底圖 data URL 僅保留一份；history 快照只存位置／縮放與是否顯示 */
let layoutPlannerActiveBgDataUrl = '';
let placedAnnotations = []; // [新增] 工程標註資料陣列
let selectedCabId = null;
/** @type {Set<string>} 多選櫃體（含 layout 群組成員） */
let selectedCabIds = new Set();
/** @type {{ cab: object, startX: number, startY: number }[] | null} */
let dragGroupSnapshot = null;

// [錯誤修正] 宣告遺漏的拖曳與縮放狀態變數
let isDraggingCab = false;
let currentDragCab = null;

let dragOffset = { x: 0, y: 0 };
let startPos = { x: 0, y: 0 };
let dragStartMouse = { x: 0, y: 0 }; // [v9.13 新增] 記錄拖曳開始時的滑鼠位置
let dragStartClient = { x: 0, y: 0 };
let dragMovedPastThreshold = false;
const CAB_DRAG_THRESHOLD_PX = 5;
// [v8.12 修復] 明確宣告 canvas 變數，避免依賴隱式全域變數導致的潛在錯誤
const canvas = document.getElementById('lp-world') || document.getElementById('design-canvas');
const stageCanvas = document.getElementById('design-canvas');
let studioPanState = null;
let studioDrawPointer = null;
let spacePanHeld = false;
let isRotatingCab = false;
let rotateDrag = null;

function notifyStudioUi() {
    window.dispatchEvent(new CustomEvent('lp-studio-ui'));
    const ids = selectedCabIds.size ? [...selectedCabIds] : (selectedCabId ? [selectedCabId] : []);
    if (lp3dViewer?.setSelectedFixtureIds) lp3dViewer.setSelectedFixtureIds(ids);
    else lp3dViewer?.setSelectedFixtureId?.(selectedCabId);
}

function getCabinetHeightCm(cab) {
    if (!cab) return 90;
    if (cab.data?.height > 0) return cab.data.height;
    const cat = resolveFixtureDisplayCategory(cab, 'cabinet');
    return resolveFixtureDisplayHeightCm(cat, cab, 90);
}
/** @type {{ open: () => void, close: () => void, rebuild: () => void } | null} */
let lp3dViewer = null;
let lp3dMode = false;
let lp3dRebuildTimer = null;
/** @type {Promise<{ open: () => void, close: () => void, rebuild: () => void }> | null} */
let lp3dViewerPromise = null;
let lp3dOpening = false;
/** 載入失敗後遞增，避免瀏覽器快取 rejected 的 dynamic import 無法重試 */
let lp3dViewerLoadNonce = 0;

function lp3dViewerModuleUrl() {
    return lp3dViewerLoadNonce
        ? `./LP_3DViewer.js?v=34&retry=${lp3dViewerLoadNonce}`
        : './LP_3DViewer.js?v=34';
}

async function ensureLp3dViewer() {
    if (lp3dViewer) return lp3dViewer;
    if (!lp3dViewerPromise) {
        lp3dViewerPromise = (async () => {
            const mount = document.getElementById('lp-3d-viewport');
            if (!mount) throw new Error('3D viewport missing');
            const mod = await import(lp3dViewerModuleUrl());
            const viewer = mod.createLayoutPlanner3DViewer({
                mountEl: mount,
                getData: () => ({
                    workspaceSize: getWorkspaceCanvasPx(),
                    placedCabinets,
                    drawnAreas,
                    layerVisibility,
                    showWalls: document.getElementById('show-walls-toggle')?.checked !== false,
                    showFloors: document.getElementById('show-floors-toggle')?.checked !== false,
                    showCeilings: document.getElementById('show-ceilings-toggle')?.checked !== false,
                    roomHeightCm,
                    wallFinish,
                    counterFinish,
                    lightingMood,
                    cutawayEnabled,
                }),
                onRequestClose: () => {
                    document.getElementById('toggle-3d-view-btn')?.click();
                },
            });
            lp3dViewer = viewer;
            viewer.setHqLighting?.(hqLighting);
            return viewer;
        })().catch((err) => {
            resetLp3dViewerAfterLoadFailure();
            throw err;
        });
    }
    return lp3dViewerPromise;
}

function resetLp3dViewerAfterLoadFailure() {
    lp3dViewer = null;
    lp3dViewerPromise = null;
    lp3dOpening = false;
    lp3dViewerLoadNonce += 1;
}

function scheduleLp3dRebuild() {
    if (!lp3dMode || !lp3dViewer) return;
    clearTimeout(lp3dRebuildTimer);
    lp3dRebuildTimer = setTimeout(() => {
        lp3dRebuildTimer = null;
        if (!lp3dMode || !lp3dViewer) return;
        try {
            lp3dViewer.rebuild();
        } catch (err) {
            console.warn('[LP 3D] rebuild failed:', err);
        }
    }, 420);
}

function cancelScheduledLp3dRebuild() {
    if (lp3dRebuildTimer) {
        clearTimeout(lp3dRebuildTimer);
        lp3dRebuildTimer = null;
    }
}
// [v8.9 修復] 補回遺失的變數宣告
let isResizing = false;
let resizeTarget = null;
let resizeDirection = null; // [v9.0 新增] 記錄拉伸方向
let resizeStart = { x: 0, y: 0, w: 0, h: 0 };
let isDraggingBg = false;
let bgDragStart = { x: 0, y: 0 };
let bgStartPos = { x: 0, y: 0 };
let clipboardCab = null;
let isDrawing = false;
let wallChain = null;
let currentDrawingType = null; // [v8.23 修復] 補回遺失的 global 變數
let drawingType = null;
let currentDrawingPoints = [];
/** 進入繪圖模式時快取的既有區域頂點（供吸附） */
let drawingSnapVertices = [];
let drawnAreas = [];
/** 報價單手動覆寫（lineKey → 欄位）；隨佈局儲存 */
let quotationManualOverrides = {};
const CUSTOM_PRICES_KEY = 'tanxin_lp_custom_prices_v1';
let quoteExtras = [];
let tanxinQuoteCatalog = { categories: [], taxRate: 0.05, taxNote: TANXIN_TAX_NOTE };
let budgetEditMode = false;
let catalogPointerDrag = null;
let catalogClickSuppress = false;
let catalogHtmlDragPayload = null;
let catalogHtmlDragActive = false;
let catalogGesturePlaced = false;
const CATALOG_DRAG_MIME = 'application/x-tanxin-catalog';
let selectedAreaId = null;
let roomHeightCm = ROOM_HEIGHT_DEFAULT_CM;
let pendingOpeningKind = null;
let wallDrag = null;
let pendingWallPress = null;
let hoveredWallId = null;
let vertexDragOrigin = null;
let wallLengthEdit = null;
let selectedWallEdgeIndex = 0;
let structureTool = null;
let structureDraft = null;
let studioSnapEnabled = true;
let bgOpacity = 55;
let wallFinish = 'plaster';
let counterFinish = 'stone';
let lightingMood = 'warm';
let hqLighting = false;
let suppressAutoWallSnap = false;
let cutawayEnabled = true;
let isDraggingVertex = false;
let draggedAreaId = null;
let draggedVertexIndex = null;
// [新增] 標註拖曳相關變數
let isDraggingAnnotation = false;
let currentDragAnnotationId = null;
let annotationDragType = null; // 'box' or 'target'
let annotationDragOffset = { x: 0, y: 0 }; // [修正] 補上遺漏的變數宣告
// [v8.8 新增] 全局畫布縮放比列
let viewScale = 1.0;
let viewPanX = 0;
let viewPanY = 0;
let workspaceSizePx = 2000;
let stageResizeObserver = null;
// [v8.8 補回] 歷史紀錄堆疊
let history = [];
let historyIndex = -1;
const MAX_HISTORY_STATES = 50;
const historyGesture = createHistoryGestureCoalescer(() => commitSaveState());
const LP_SHOW_GRID_KEY = 'lp_show_grid';
const LP_SNAP_GRID_STEP_KEY = 'lp_snap_grid_step_cm';
/** 拖曳位移格線吸附步距（cm）；預設 2 與改版前行為一致 */
let snapGridStepCm = 2;
let layoutGroupIdCounter = 0;

function createLayoutGroupId() {
    layoutGroupIdCounter += 1;
    const suffix = Math.random().toString(36).slice(2, 10);
    return `grp-${layoutGroupIdCounter}-${suffix}`;
}
const svgStyle = 'width="100%" height="100%" preserveAspectRatio="none"';
const svgs = {
    sofa3: `<svg ${svgStyle} viewBox="0 0 210 90"><rect width="210" height="90" fill="#e5e7eb" stroke="#9ca3af" stroke-width="2"/><rect x="10" y="10" width="190" height="20" fill="#d1d5db"/><rect x="10" y="35" width="60" height="45" rx="5" fill="#fff"/><rect x="75" y="35" width="60" height="45" rx="5" fill="#fff"/><rect x="140" y="35" width="60" height="45" rx="5" fill="#fff"/></svg>`,
    sofaL: `<svg ${svgStyle} viewBox="0 0 280 170"><path d="M0 0 H280 V90 H90 V170 H0 Z" fill="#e5e7eb" stroke="#9ca3af" stroke-width="2"/><rect x="10" y="10" width="260" height="20" fill="#d1d5db"/><rect x="10" y="90" width="70" height="70" rx="5" fill="#fff"/></svg>`,
    tv: `<svg ${svgStyle} viewBox="0 0 240 45"><rect width="240" height="45" fill="#4b5563"/><rect x="10" y="5" width="220" height="35" fill="#1f2937"/></svg>`,
    door: `<svg ${svgStyle} viewBox="0 0 90 90"><path d="M5,85 L5,5 L85,5" fill="none" stroke="#333" stroke-width="2"/><path d="M5,85 A80,80 0 0,1 85,5" fill="none" stroke="#999" stroke-dasharray="4,4"/></svg>`,
    ruler: `<svg ${svgStyle} viewBox="0 0 300 10"><rect width="300" height="10" fill="#fef08a" stroke="#eab308"/><path d="M0,0 v10 M50,0 v10 M100,0 v10 M150,0 v10 M200,0 v10 M250,0 v10 M300,0 v10" stroke="#000"/></svg>`,
    // [最終修正] 讓 default 函式只回傳純粹的 SVG 標籤字串
    default: (t) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#f3f4f6"/><text x="50" y="50" font-family="Arial" font-size="12" fill="#374151" text-anchor="middle" dy=".3em">${t}</text></svg>`
};
const getSvg = (k) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgs[k])}`;

// 移除內建元件，改為由 Google Sheet 動態載入
let cabinetCategories = {};

/** 分類圖層顯示順序（報價單、圖層面板共用） */
const LP_GROUP_DISPLAY_ORDER = [
    '保護工程',
    '拆除工程',
    '其他工程',
    '水電', '水電工程',
    '泥作工程',
    '木作', '木作工程',
    '天花板工程',
    '油漆工程',
    '櫃體', '系統櫃',
    '地板工程',
    '門片', '門窗工程',
    '玻璃工程',
    '衛浴', '衛浴設備',
    '家具家電', '家具', '家電',
    '雜項工程',
    '清潔工程',
    '窗簾工程',
    '壁紙工程',
    '傢俱',
    '添心招牌',
    '未分類'
];

/** 分類圖層可見性：false = 隱藏 */
let layerVisibility = {};

// 價格計算函式（cmToFeet 見 LP_core.js）
function catalogPriceKey(name, group) {
    return `${String(group || '').trim()}::${String(name || '').trim()}`;
}

function readCustomCatalogPrices() {
    try {
        const raw = localStorage.getItem(CUSTOM_PRICES_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeCustomCatalogPrices(map) {
    localStorage.setItem(CUSTOM_PRICES_KEY, JSON.stringify(map || {}));
}

function customCatalogPriceFor(name, group) {
    const map = readCustomCatalogPrices();
    const exact = map[catalogPriceKey(name, group)];
    if (Number.isFinite(Number(exact))) return Number(exact);
    const byName = map[catalogPriceKey(name, '')];
    if (Number.isFinite(Number(byName))) return Number(byName);
    return null;
}

function applyCustomCatalogPrices() {
    const map = readCustomCatalogPrices();
    Object.values(cabinetCategories).flat().forEach((item) => {
        const custom = customCatalogPriceFor(item.name, item.group);
        if (custom == null) return;
        if (!Number.isFinite(Number(item.catalogUnitPrice))) item.catalogUnitPrice = Number(item.unitPrice) || 0;
        item.unitPrice = custom;
    });
}

function resolvedCabinetUnitPrice(cab) {
    const stored = Number(cab?.data?.unitPrice);
    if (Number.isFinite(stored)) return stored;
    const custom = customCatalogPriceFor(cab?.data?.name, cab?.data?.group);
    if (custom != null) return custom;
    const catalog = findCatalogItemByName?.(cab?.data?.name);
    return Number(catalog?.unitPrice) || 0;
}

function calculatePrice(cabinet) {
    const unitPrice = resolvedCabinetUnitPrice(cabinet);
    const pricingType = cabinet.data?.pricingType;
    const { currentW, currentH } = cabinet;
    let price = 0;

    const widthFeet = cmToFeet(currentW);
    const depthFeet = cmToFeet(currentH);

    // 1. 基礎價格計算
    if (pricingType === 'fixed' || pricingType === 'number' || (pricingType === 'none' && unitPrice > 0)) {
        price = unitPrice;
    } else {
        switch (pricingType) {
            case 'width': price = unitPrice * widthFeet; break;
            case 'depth': price = unitPrice * depthFeet; break;
            case 'area': price = unitPrice * widthFeet * depthFeet; break;
            case 'cai': price = unitPrice * (cabinet.caiQty || 0); break; // [修正] 變數名稱錯誤修正 (cab -> cabinet)
            case 'cm': price = unitPrice * currentW; break; // [新增] 公分計價 (通常指寬度)
            default: price = 0;
        }
    }

    // 2. 副屬性 (Addons) 加價計算
    if (cabinet.data.addonsConfig && cabinet.addons) {
        cabinet.data.addonsConfig.forEach((addon, idx) => {
            const qty = cabinet.addons[idx] || 0;
            if (qty > 0) {
                price += qty * addon.price;
            }
        });
    }

    // 3. 自訂副屬性 (Custom Addons) 加價計算
    if (cabinet.customAddons && cabinet.customAddons.length > 0) {
        cabinet.customAddons.forEach(addon => {
            if (addon.qty > 0) {
                price += addon.qty * (addon.price || 0);
            }
        });
    }

    return price;
}

// [新增] LINE 聯繫相關常數
const LINE_ID = '@uis9604v';
const LINE_OFFICIAL_URL = 'https://line.me/R/ti/p/@uis9604v'; // LINE 官方帳號加入連結

// 簡單開啟 LINE 官方帳號
function openLineOfficialAccount() {
    window.open(LINE_OFFICIAL_URL, '_blank');
    showGlobalNotification(`已開啟 LINE 官方帳號，請點擊「加入」按鈕`, 2000, 'info');
}

// 複製 LINE ID 到剪貼簿
function copyLineId() {
    if (!navigator.clipboard) {
        showGlobalNotification(`LINE ID: ${LINE_ID}`, 3000, 'info');
        return;
    }
    navigator.clipboard.writeText(LINE_ID).then(() => {
        showGlobalNotification(`已複製 LINE ID: ${LINE_ID}`, 3000, 'success');
    }).catch(() => {
        showGlobalNotification(`請手動複製 LINE ID: ${LINE_ID}`, 3000, 'warning');
    });
}

/**
 * [自動修正] SVG 幾何校正函式
 * 偵測並修正填滿 ViewBox 的矩形，將其向內縮半個邊框寬度，避免邊框被切掉。
 */
function autoFixSvgGeometry(svgStr) {
    if (!svgStr || !svgStr.trim().startsWith('<svg')) return svgStr;

    // [v9.11 修正] 增強 SVG 清理邏輯，處理 Markdown 連結與雙重引號錯誤
    let cleanSvgStr = svgStr.replace(/xmlns="\[(.*?)\]\(.*?\)"/g, 'xmlns="$1"')
                            .replace(/xmlns=""(.*?)""/g, 'xmlns="$1"');

    try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(cleanSvgStr, "image/svg+xml");
        const svg = doc.querySelector('svg');
        if (!svg) return svgStr;

        // [修正 1] 強制設定 preserveAspectRatio="none" 以填滿容器，避免因比例不符產生的白邊
        if (svg.getAttribute('preserveAspectRatio') !== 'none') {
            svg.setAttribute('preserveAspectRatio', 'none');
        }
        // [修正 2] 確保 width/height 為 100%
        if (svg.getAttribute('width') !== '100%') svg.setAttribute('width', '100%');
        if (svg.getAttribute('height') !== '100%') svg.setAttribute('height', '100%');

        // 1. 取得 ViewBox 資訊
        const viewBox = svg.getAttribute('viewBox');
        if (!viewBox) return new XMLSerializer().serializeToString(doc); // 回傳已修正屬性的 SVG

        const [vbX, vbY, vbW, vbH] = viewBox.split(/\s+|,/).map(parseFloat);
        if (isNaN(vbW) || isNaN(vbH)) return new XMLSerializer().serializeToString(doc);

        // 2. 尋找並修正矩形
        const rects = svg.querySelectorAll('rect');

        rects.forEach(rect => {
            // [重要修正] 若有 vector-effect="non-scaling-stroke"，則不進行內縮修正
            // 因為 non-scaling-stroke 的線條寬度不隨縮放改變，若依據 SVG 座標內縮，
            // 在放大元件時會產生明顯的白邊間隙 (Gap)。
            const vectorEffect = rect.getAttribute('vector-effect');
            const style = rect.getAttribute('style') || '';
            if (vectorEffect === 'non-scaling-stroke' || style.includes('non-scaling-stroke')) return;

            const x = parseFloat(rect.getAttribute('x')) || 0;
            const y = parseFloat(rect.getAttribute('y')) || 0;
            const w = parseFloat(rect.getAttribute('width')); // 假設是數字 (Sheet中的SVG通常是)
            const h = parseFloat(rect.getAttribute('height'));
            const stroke = rect.getAttribute('stroke');
            const strokeWidth = parseFloat(rect.getAttribute('stroke-width')) || 0;

            // 條件：有邊框、邊框寬度 > 0、且矩形尺寸等於 ViewBox 尺寸 (允許 0.1 的誤差)
            if (stroke && stroke !== 'none' && strokeWidth > 0 &&
                Math.abs(x - vbX) < 0.1 && Math.abs(y - vbY) < 0.1 &&
                Math.abs(w - vbW) < 0.1 && Math.abs(h - vbH) < 0.1) {

                const inset = strokeWidth / 2;
                // 向內縮：起點 + 0.5寬度，總長 - 1.0寬度
                rect.setAttribute('x', x + inset);
                rect.setAttribute('y', y + inset);
                rect.setAttribute('width', w - strokeWidth);
                rect.setAttribute('height', h - strokeWidth);
            }
        });

        return new XMLSerializer().serializeToString(doc);
    } catch (e) {
        console.warn('Auto-fix SVG failed:', e);
    }
    return svgStr;
}

function showComponentSheetLoadError_(message) {
    const human = message || '請檢查網路後再試';
    const hasItems = Object.keys(cabinetCategories).length > 0;

    const container = document.getElementById('cabinet-components');
    if (container && !hasItems) {
        container.innerHTML = '';
        const wrap = document.createElement('div');
        wrap.className = 'col-span-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded p-2';
        const strong = document.createElement('strong');
        strong.textContent = '元件表讀不到';
        const p = document.createElement('p');
        p.className = 'mt-1 text-gray-600';
        p.textContent = human;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'btnRetrySheetLoad';
        btn.className = 'mt-2 w-full py-1.5 bg-red-600 text-white rounded text-xs';
        btn.textContent = '再試一次';
        btn.addEventListener('click', () => loadFromSheets());
        wrap.appendChild(strong);
        wrap.appendChild(p);
        wrap.appendChild(btn);
        container.appendChild(wrap);
    }

    const list = document.getElementById('layer-visibility-list');
    if (list && !hasItems) {
        list.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'text-[10px] text-red-700';
        p.textContent = '元件表讀不到';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'btnRetrySheetLoadLayer';
        btn.className = 'text-[10px] text-blue-600 hover:underline mt-1 block';
        btn.textContent = '再試一次';
        btn.addEventListener('click', () => loadFromSheets());
        list.appendChild(p);
        list.appendChild(btn);
    }
}

async function loadLocalCatalog() {
    const container = document.getElementById('cabinet-components');
    const layerList = document.getElementById('layer-visibility-list');
    try {
        const res = await fetch('./fixtures/lp-local-catalog.json', { cache: 'no-store' });
        if (!res.ok) throw new Error(`本機元件庫 ${res.status}`);
        const data = await res.json();
        const next = {};
        for (const [group, items] of Object.entries(data || {})) {
            next[group] = (items || []).map((item, i) => ({
                id: `local-${group}-${i}`,
                name: String(item.name || ''),
                width: parseFloat(item.width) || 0,
                depth: parseFloat(item.depth) || 0,
                height: parseFloat(item.height) || 0,
                elevationCm: Number.isFinite(Number(item.elevationCm)) ? Number(item.elevationCm) : undefined,
                sku: item.sku || '',
                keywords: item.keywords || '',
                unitPrice: parseFloat(item.unitPrice) || 0,
                pricingType: item.pricingType || 'fixed',
                adjustable: item.adjustable || 'both',
                depthOptions: item.depthOptions || '',
                defaultOpacity: parseInt(item.defaultOpacity, 10) || 80,
                note: item.note || '',
                allowOverlap: !!item.allowOverlap,
                addonsConfig: item.addonsConfig || [],
                group: item.group || group,
                img: item.img || '',
            })).filter((item) => item.name && item.width && item.depth);
        }
        cabinetCategories = next;
        applyCustomCatalogPrices();
        renderComponentList();
        renderLayerVisibilityPanel();
        updateQuotation();
        return Object.values(cabinetCategories).flat().length;
    } catch (err) {
        console.warn('[LP] 本機元件庫載入失敗', err);
        if (container && Object.keys(cabinetCategories).length === 0) {
            container.innerHTML = '<p class="col-span-2 text-[10px] text-gray-500">本機元件庫讀不到</p>';
        }
        if (layerList && Object.keys(cabinetCategories).length === 0) {
            layerList.innerHTML = '<p class="text-[10px] text-gray-400">尚無分類</p>';
        }
        return 0;
    }
}

async function loadStudioDemoLayout(options = {}) {
    const urls = [
        './fixtures/lp-3d-studio-demo.json',
        './e2e/fixtures/lp-3d-spec-demo.json',
    ];
    let lastErr = null;
    for (const url of urls) {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
            const layoutData = await res.json();
            loadLayoutFromData(layoutData, { successMessage: false });
            studioCleared = false;
            if (options.notify !== false) {
                showGlobalNotification('已載入 3D 示範佈局', 2800, 'success');
            }
            return true;
        } catch (err) {
            lastErr = err;
        }
    }
    console.error('[LP demo]', lastErr);
    showGlobalNotification('示範佈局載入失敗', 5000, 'error');
    return false;
}

async function maybeLoadStudioDemoOnFirstOpen() {
    if (isLayoutPlannerUrlPreview()) return;
    try {
        const json = localStorage.getItem(AUTO_SAVE_KEY);
        if (json) {
            const data = JSON.parse(json);
            const now = Date.now();
            if (data && now - data.timestamp <= 24 * 60 * 60 * 1000) {
                const hasContent = (data.placedCabinets && data.placedCabinets.length)
                    || (data.drawnAreas && data.drawnAreas.length)
                    || (data.placedAnnotations && data.placedAnnotations.length)
                    || data.studioCleared === true;
                if (hasContent) {
                    loadLayoutFromData(data, { successMessage: false });
                    return;
                }
            }
        }
    } catch (e) {
        console.warn('[LP] 讀取本機進度失敗', e);
    }
    await loadStudioDemoLayout({ notify: true });
}

// Google Sheets 載入
async function loadFromSheets() {
    // 將您的 Sheet ID 直接寫在程式碼中
    const sheetId = '1y8iD3Pe8AvYxDYFGYVOZ0afsdW10j1GSnDXqUCyEh-Q';
    const container = document.getElementById('cabinet-components');
    const layerList = document.getElementById('layer-visibility-list');
    let abortTimer = null;
    if (Object.keys(cabinetCategories).length === 0) {
        if (container) container.innerHTML = '<p class="col-span-2 text-[10px] text-gray-500">正在載入元件表…</p>';
        if (layerList) layerList.innerHTML = '<p class="text-[10px] text-gray-400">正在載入分類…</p>';
    }

    try {
        const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json&gid=0`;
        const ac = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        abortTimer = ac ? setTimeout(() => ac.abort(), 10000) : null;
        const response = await fetch(url, ac ? { signal: ac.signal } : undefined);
        if (!response.ok) throw new Error('元件表暫時連不上');
        const text = await response.text();
        
        // [修正] 使用更穩健的方式擷取 JSON 字串，不依賴固定長度 (解決資料截斷或解析錯誤問題)
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        if (start === -1 || end === -1) throw new Error('無法解析元件表資料格式');
        const jsonString = text.substring(start, end + 1);
        
        const data = JSON.parse(jsonString);
        const rows = data.table.rows;
        const nextCategories = {};

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            if (!row.c || !row.c[0]) continue;

            const name = row.c[0]?.v || '';
            const width = row.c[1]?.v || 0;
            const depth = row.c[2]?.v || 0;
            const unitPrice = parseInt(row.c[3]?.v) || 0; // [修正] 確保單價是數字
            const pricingType = row.c[4]?.v || 'fixed';
            const adjustable = row.c[5]?.v || 'both';
            const depthOptions = row.c[6]?.v || '';
            const defaultOpacity = row.c[7]?.v || 80;
            // [自動修正] 讀取 SVG 時自動執行幾何校正
            let img = row.c[8]?.v || '';
            if (img && typeof img === 'string' && img.trim().startsWith('<svg')) {
                img = normalizeSheetSvg(img);
            }

            // 讀取 J 欄 (索引為 9) 的組別，若為空則預設為 '未分類'
            const group = row.c[9]?.v || '未分類';
            // [您的要求] 讀取 K 欄 (索引為 10) 作為預設備註
            const note = row.c[10]?.v || '';
            // [您的要求] 讀取 M 欄 (索引為 12) 作為 '允許重疊' 屬性
            const allowOverlap = row.c[12]?.v === true;

            // [新增] 讀取副屬性 (13-21)
            const addonsConfig = [];
            // Group 1 (13, 14, 15)
            if (row.c[13]?.v) addonsConfig.push({ name: row.c[13].v, unit: row.c[14]?.v || '式', price: parseFloat(row.c[15]?.v) || 0 });
            // Group 2 (16, 17, 18)
            if (row.c[16]?.v) addonsConfig.push({ name: row.c[16].v, unit: row.c[17]?.v || '式', price: parseFloat(row.c[18]?.v) || 0 });
            // Group 3 (19, 20, 21)
            if (row.c[19]?.v) addonsConfig.push({ name: row.c[19].v, unit: row.c[20]?.v || '式', price: parseFloat(row.c[21]?.v) || 0 });

            if (name && width && depth) {
                // 如果該組別還不存在，就建立一個空陣列
                if (!nextCategories[group]) {
                    nextCategories[group] = [];
                }

                nextCategories[group].push({
                    id: `sheets-${Date.now()}-${i}`,
                    name: String(name),
                    width: parseInt(width),
                    depth: parseInt(depth),
                    unitPrice: unitPrice,
                    pricingType: pricingType,
                    adjustable: adjustable,
                    depthOptions: depthOptions,
                    defaultOpacity: parseInt(defaultOpacity) || 80,
                    note: note, // [您的要求] 將 K 欄的備註存入元件資料
                    allowOverlap: allowOverlap, // [您的要求] 將屬性存入元件資料
                    addonsConfig: addonsConfig, // [新增] 儲存副屬性設定
                    group: group, // [新增] 儲存群組資訊，用於報價單分類
                    // [最終修正] 當 Sheet 的 img 為空時，就讓它保持為空。後續渲染邏輯會自動處理 onerror 事件。
                    img: img
                });
            }
        }

        cabinetCategories = nextCategories;
        applyCustomCatalogPrices();
        renderComponentList();
        updateQuotation();
        renderLayerVisibilityPanel();
        if (!document.body.classList.contains('lp-studio')) {
            showGlobalNotification(`成功載入 ${Object.values(cabinetCategories).flat().length} 個元件`, 3000, 'success');
        }
        dbgLog(`[Input] 成功載入 ${Object.values(cabinetCategories).flat().length} 個元件`);
    } catch (error) {
        console.error('載入錯誤:', error);
        if (Object.keys(cabinetCategories).length === 0) {
            await loadLocalCatalog();
        }
        if (Object.keys(cabinetCategories).length === 0) {
            const aborted = error && (error.name === 'AbortError' || /aborted/i.test(String(error.message || '')));
            const rawMsg = String((error && error.message) || '');
            const human = aborted
                ? '連線逾時'
                : (/failed to fetch|networkerror|load failed/i.test(rawMsg) ? '請檢查網路後再試' : (rawMsg || '請檢查網路後再試'));
            showGlobalNotification(`❌ 載入失敗: ${human}`, 8000, 'error');
            showComponentSheetLoadError_(human);
        }
    } finally {
        if (abortTimer) clearTimeout(abortTimer);
    }
}

/**
 * [您的要求] 新增輔助函式：從 SVG 字串中偵測其 viewBox 的長寬比
 * @param {string} svgString - SVG 原始碼
 * @returns {string|null} - 返回 CSS aspect-ratio 字串 (e.g., "210 / 90") 或 null
 */
function getSvgAspectRatio(svgString) {
    if (!svgString || typeof svgString !== 'string') return null;
    // 使用正規表達式匹配 viewBox 屬性中的數字
    const viewBoxMatch = svgString.match(/viewBox\s*=\s*["']\s*(\d+\.?\d*)\s+(\d+\.?\d*)\s+(\d+\.?\d*)\s+(\d+\.?\d*)\s*["']/);
    if (viewBoxMatch && viewBoxMatch.length === 5) {
        const width = parseFloat(viewBoxMatch[3]);
        const height = parseFloat(viewBoxMatch[4]);
        if (width > 0 && height > 0) {
            return `${width} / ${height}`;
        }
    }
    return null; // 如果找不到或尺寸無效，返回 null
}



/**
 * [v8.0 新增] SVG 內容處理核心
 * 強制 SVG 填滿容器，解決「邊緣留白」問題
 */
function processSvgStr(svgStr) {
    if (!svgStr) return '';
    let result = sanitizeSvgString(svgStr);

    // 1. 移除既有的 width/height/preserveAspectRatio 設定 (避免衝突)
    result = result.replace(/\s(width|height|preserveAspectRatio)=["'][^"']*["']/gi, '');

    // 2. 強制設定 width="100%" height="100%" preserveAspectRatio="none"
    // 這會讓 SVG 無視原本比例，強制拉伸填滿容器 (解決留白問題)
    // 插入到 <svg 標籤後的第一個空格處
    result = result.replace('<svg', '<svg width="100%" height="100%" preserveAspectRatio="none" style="overflow:visible;"');

    return result;
}

/** Sheet／佈局載入之 SVG：先消毒再幾何修正，供列表與畫布共用 */
function normalizeSheetSvg(raw) {
    if (!raw || typeof raw !== 'string' || !raw.trim().startsWith('<svg')) return raw;
    return autoFixSvgGeometry(sanitizeSvgString(raw));
}

function planGlyphSvg(item) {
    const name = String(item?.name || '');
    const w = Math.max(8, Number(item?.width) || 60);
    const d = Math.max(8, Number(item?.depth) || 40);
    const hay = `${name} ${item?.group || ''}`;
    let body = `<rect x="1" y="1" width="${w - 2}" height="${d - 2}" rx="3" fill="#e7d3b0" stroke="#8a5a32" stroke-width="2"/>`;
    if (/L型沙發/.test(hay)) body = `<path d="M2 2 H${w - 2} V${Math.round(d * 0.55)} H${Math.round(w * 0.42)} V${d - 2} H2 Z" fill="#d6c7b4" stroke="#8d6e63" stroke-width="2"/>`;
    else if (/沙發|貴妃/.test(hay)) body = `<rect x="2" y="2" width="${w - 4}" height="${d - 4}" rx="8" fill="#d6c7b4" stroke="#8d6e63" stroke-width="2"/><rect x="8" y="8" width="${w - 16}" height="12" rx="3" fill="#b9a48c"/>`;
    else if (/圓|盆栽|燈|立扇/.test(hay) && !/櫃/.test(hay)) body = `<ellipse cx="${w / 2}" cy="${d / 2}" rx="${w / 2 - 2}" ry="${d / 2 - 2}" fill="${/盆栽/.test(hay) ? '#6f8f62' : '#e7d3b0'}" stroke="#8a5a32" stroke-width="2"/>`;
    else if (/地毯/.test(hay)) body = `<rect x="2" y="2" width="${w - 4}" height="${d - 4}" rx="6" fill="#c4a484" stroke="#8d6e63" stroke-width="2"/>`;
    else if (isTanxinOpeningCatalogItem(item)) {
        const openingSvg = openingPlanSymbolSvg(item);
        if (openingSvg) return openingSvg;
    }
    else if (/格柵|屏風/.test(hay)) body = `<rect x="1" y="1" width="${w - 2}" height="${d - 2}" fill="#efe6d6" stroke="#8a5a32"/>${Array.from({ length: Math.max(3, Math.floor(w / 10)) }, (_, i) => `<rect x="${4 + i * 8}" y="2" width="3" height="${d - 4}" fill="#c4a574"/>`).join('')}`;
    else if (/床/.test(hay) && !/床頭|床尾/.test(hay)) body = `<rect x="2" y="2" width="${w - 4}" height="${d - 4}" rx="4" fill="#f4efe6" stroke="#b08968" stroke-width="2"/><rect x="8" y="8" width="${Math.round(w * 0.28)}" height="${Math.round(d * 0.16)}" rx="2" fill="#fff"/>`;
    else if (/E8891/.test(hay)) body = `<rect x="1.5" y="1.5" width="${w - 3}" height="${d - 3}" rx="2" fill="#1f2933" stroke="#111827" stroke-width="1.6"/><rect x="4" y="${d - 11}" width="${w - 8}" height="6" rx="1" fill="#0b1220"/><rect x="8" y="${d - 9}" width="16" height="2" rx="1" fill="#f59e0b"/><text x="${w / 2}" y="${d / 2}" text-anchor="middle" font-size="9" font-weight="700" fill="#f8fafc">E8891</text>`;
    else if (/E3625A/.test(hay)) body = `<rect x="1.5" y="1.5" width="${w - 3}" height="${d - 3}" rx="2" fill="#e5e7eb" stroke="#6b7280" stroke-width="1.6"/><rect x="4" y="${d - 11}" width="${w - 8}" height="6" rx="1" fill="#111827"/><rect x="${w / 2 - 8}" y="${d - 9}" width="16" height="2" rx="1" fill="#d1d5db"/><circle cx="${w - 8}" cy="8" r="1.6" fill="#22c55e"/><text x="${w / 2}" y="${d / 2}" text-anchor="middle" font-size="8" font-weight="700" fill="#111827">E3625A</text>`;
    else if (/冰箱|洗衣|烘衣|烤箱|微波|洗碗|除濕|掃地|冷氣|油煙/.test(hay)) body = `<rect x="2" y="2" width="${w - 4}" height="${d - 4}" rx="3" fill="#e5e7eb" stroke="#64748b" stroke-width="2"/><circle cx="${w / 2}" cy="${d / 2}" r="${Math.min(w, d) * 0.18}" fill="#94a3b8"/>`;
    else if (/馬桶|洗手|浴缸|淋浴/.test(hay)) body = `<rect x="2" y="2" width="${w - 4}" height="${d - 4}" rx="8" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>`;
    return `<svg ${svgStyle} viewBox="0 0 ${w} ${d}">${body}</svg>`;
}

function libraryThumbSvg(item) {
    const hay = `${item?.name || ''} ${item?.group || ''}`;
    let fill = '#d7b48a';
    let accent = '#8a5a32';
    let glyph = 'cabinet';
    if (/L型沙發/.test(hay)) { fill = '#cbbba6'; accent = '#8d6e63'; glyph = 'lsofa'; }
    else if (/沙發|貴妃/.test(hay)) { fill = '#cbbba6'; accent = '#8d6e63'; glyph = 'sofa'; }
    else if (/床/.test(hay) && !/床頭|床尾/.test(hay)) { fill = '#f4efe6'; accent = '#b08968'; glyph = 'bed'; }
    else if (/圓形|圓餐|子母|邊几|盆栽/.test(hay)) { fill = /盆栽/.test(hay) ? '#86a873' : '#e7d3b0'; accent = '#6b4f32'; glyph = 'round'; }
    else if (/桌|茶几/.test(hay)) { fill = '#e7d3b0'; accent = '#6b4f32'; glyph = 'table'; }
    else if (/椅|凳|腳凳|臥榻/.test(hay)) { fill = '#c4a484'; accent = '#5c4030'; glyph = 'chair'; }
    else if (/地毯/.test(hay)) { fill = '#c4a484'; accent = '#8d6e63'; glyph = 'rug'; }
    else if (/燈/.test(hay)) { fill = '#f3e2b8'; accent = '#8a6a32'; glyph = 'lamp'; }
    else if (/格柵|屏風/.test(hay)) { fill = '#e8d3b0'; accent = '#8a5a32'; glyph = 'slat'; }
    else if (/窗/.test(hay) && !/臥榻/.test(hay)) { fill = '#d7eef8'; accent = '#64748b'; glyph = 'window'; }
    else if (/推拉|拉門/.test(hay) && !/櫃/.test(hay)) { fill = '#d7eef8'; accent = '#1f2933'; glyph = 'slider'; }
    else if (/折疊/.test(hay)) { fill = '#f3e2c8'; accent = '#9a3412'; glyph = 'fold'; }
    else if (/門/.test(hay) && !/櫃/.test(hay)) { fill = '#c4a574'; accent = '#6b4f32'; glyph = 'door'; }
    else if (/廚|中島|流理|吊櫃/.test(hay) && !/椅/.test(hay)) { fill = '#f4f0e8'; accent = '#78716c'; glyph = 'kitchen'; }
    else if (/冰箱|洗衣|烘衣|烤箱|微波|洗碗|冷氣|油煙|除濕|掃地/.test(hay)) { fill = '#e5e7eb'; accent = '#64748b'; glyph = 'appliance'; }
    else if (/衣櫃|高櫃|展示/.test(hay)) { fill = '#e8d3b0'; accent = '#6b4f32'; glyph = 'tall'; }
    else if (/電視/.test(hay)) { fill = '#d7b48a'; accent = '#1d4e68'; glyph = 'tv'; }
    const body = {
        sofa: '<rect x="8" y="18" width="56" height="22" rx="6" fill="currentFill"/><rect x="12" y="22" width="14" height="10" rx="2" fill="#fff" opacity=".55"/><rect x="30" y="22" width="14" height="10" rx="2" fill="#fff" opacity=".55"/><rect x="48" y="22" width="12" height="10" rx="2" fill="#fff" opacity=".55"/>',
        lsofa: '<path d="M8 12 H64 V32 H36 V46 H8 Z" fill="currentFill"/><rect x="12" y="16" width="16" height="8" rx="2" fill="#fff" opacity=".55"/>',
        round: '<circle cx="36" cy="28" r="16" fill="currentFill" stroke="currentAccent" stroke-width="2"/>',
        lamp: '<circle cx="36" cy="16" r="8" fill="currentFill"/><path d="M36 24 V44" stroke="currentAccent" stroke-width="3"/><ellipse cx="36" cy="46" rx="10" ry="3" fill="currentAccent"/>',
        slat: '<rect x="12" y="8" width="48" height="40" fill="currentFill"/><path d="M20 10 V46 M28 10 V46 M36 10 V46 M44 10 V46 M52 10 V46" stroke="currentAccent" stroke-width="2"/>',
        appliance: '<rect x="16" y="8" width="40" height="40" rx="4" fill="currentFill" stroke="currentAccent" stroke-width="2"/><circle cx="36" cy="28" r="9" fill="none" stroke="currentAccent" stroke-width="2"/>',
        bed: '<rect x="10" y="14" width="52" height="30" rx="3" fill="currentFill"/><rect x="14" y="18" width="16" height="8" rx="2" fill="#fff"/><rect x="34" y="18" width="16" height="8" rx="2" fill="#fff"/>',
        table: '<rect x="10" y="16" width="52" height="22" rx="2" fill="currentFill"/><path d="M16 38 L14 48 M56 38 L58 48" stroke="currentAccent" stroke-width="3"/>',
        chair: '<rect x="22" y="16" width="28" height="18" rx="3" fill="currentFill"/><path d="M26 34 L24 46 M46 34 L48 46" stroke="currentAccent" stroke-width="3"/>',
        rug: '<rect x="8" y="16" width="56" height="26" rx="4" fill="currentFill"/><rect x="14" y="21" width="44" height="16" rx="2" fill="none" stroke="currentAccent" stroke-width="1.5"/>',
        window: '<rect x="14" y="10" width="44" height="34" rx="2" fill="currentFill" stroke="currentAccent" stroke-width="3"/><path d="M36 10 V44 M14 27 H58" stroke="currentAccent" stroke-width="2"/>',
        door: '<rect x="22" y="8" width="28" height="40" rx="2" fill="currentFill" stroke="currentAccent" stroke-width="2"/><circle cx="42" cy="30" r="2" fill="currentAccent"/>',
        slider: '<rect x="10" y="12" width="34" height="28" fill="currentFill" stroke="currentAccent" stroke-width="2"/><rect x="28" y="18" width="34" height="28" fill="currentFill" stroke="currentAccent" stroke-width="2"/><path d="M16 26 H30 M42 38 H56" stroke="currentAccent" stroke-width="2"/>',
        fold: '<path d="M12 44 L24 12 L36 44 L48 12 L60 44" fill="none" stroke="currentAccent" stroke-width="3"/><path d="M12 44 H60" stroke="currentAccent" stroke-width="2"/>',
        kitchen: '<rect x="8" y="16" width="56" height="24" rx="2" fill="currentFill"/><rect x="24" y="20" width="18" height="10" rx="2" fill="#d6d3d1"/><path d="M33 20 V12 H44" stroke="currentAccent" fill="none" stroke-width="2"/>',
        tall: '<rect x="18" y="6" width="36" height="44" rx="2" fill="currentFill"/><path d="M36 8 V48" stroke="currentAccent" stroke-width="2"/><rect x="28" y="22" width="3" height="12" rx="1" fill="currentAccent"/>',
        tv: '<rect x="8" y="28" width="56" height="14" rx="2" fill="currentFill"/><rect x="16" y="8" width="40" height="22" rx="2" fill="currentAccent"/><rect x="20" y="12" width="32" height="14" rx="1" fill="#7dd3fc"/>',
        cabinet: '<rect x="10" y="14" width="52" height="28" rx="2" fill="currentFill"/><path d="M36 16 V40" stroke="currentAccent" stroke-width="2"/><rect x="24" y="24" width="3" height="8" fill="currentAccent"/><rect x="45" y="24" width="3" height="8" fill="currentAccent"/>',
    }[glyph];
    return `<svg viewBox="0 0 72 56" width="72" height="56" aria-hidden="true">${body.replaceAll('currentFill', fill).replaceAll('currentAccent', accent)}</svg>`;
}

function renderComponentList() {
    const container = document.getElementById('cabinet-components');
    container.innerHTML = '';
    const grouped = Object.entries(cabinetCategories).sort((a, b) => compareLibraryGroupNames(a[0], b[0]));
    for (const [cat, items] of grouped) {
        if (!items || items.length === 0) continue;
        const title = document.createElement('div');
        title.className = 'ux-lib-group col-span-2 font-bold text-gray-500 mt-2 text-xs';
        title.innerText = cat;
        title.dataset.drawer = catalogDrawerForItem({ group: cat, name: cat });
        container.appendChild(title);

        items.forEach(item => {
            const el = document.createElement('div');
            el.className = 'ux-lib-card border rounded p-1 bg-white hover:shadow cursor-grab flex flex-col items-center text-center';
            el.draggable = true;
            el.dataset.json = JSON.stringify(item);
            el.dataset.name = item.name;
            el.dataset.search = `${item.name} ${item.sku || ''} ${item.keywords || ''}`;
            el.dataset.drawer = catalogDrawerForItem(item);
            el.dataset.furnCat = furnitureCategoryForItem(item);
            el.dataset.cabCat = cabinetCategoryForItem(item);
            el.dataset.opening = isTanxinOpeningCatalogItem(item) ? '1' : '0';
            el.dataset.group = item.group || cat;

            // [您的要求] 組合出標準的 Data URI，用於圖片載入失敗時的替代方案
            const imageHtml = `<div class="ux-lib-thumb">${libraryThumbSvg(item)}</div>`;
            const shownName = sanitizeFixtureDisplayName(item.name);
            const priceHint = item.unitPrice > 0 ? ` · $${Number(item.unitPrice).toLocaleString()}` : '';
            el.innerHTML = `${imageHtml}<div class="ux-lib-name" title="${shownName}">${shownName}</div><div class="ux-lib-size">${item.width}×${item.depth} cm${priceHint}</div>`;
            el.addEventListener('pointerdown', (e) => beginCatalogPointerDrag(e, { kind: 'item', item }));
            bindCatalogHtmlDrag(el, () => ({ kind: 'item', item }));
            el.addEventListener('click', (e) => {
                if (catalogClickSuppress || catalogGesturePlaced) {
                    e.preventDefault();
                    e.stopPropagation();
                    catalogClickSuppress = false;
                    return;
                }
                placeCatalogItemAtViewCenter(item);
                catalogGesturePlaced = true;
            });
            container.appendChild(el);
        });
    }
    renderOpeningCatalogLists();
}

function appendOpeningCard(container, item) {
    const el = document.createElement('div');
    el.className = 'ux-lib-card border rounded p-1 bg-white hover:shadow cursor-grab flex flex-col items-center text-center';
    el.draggable = true;
    el.dataset.json = JSON.stringify(item);
    el.dataset.name = item.name;
    el.dataset.drawer = catalogDrawerForItem(item);
    el.dataset.furnCat = furnitureCategoryForItem(item);
    el.dataset.cabCat = cabinetCategoryForItem(item);
    el.dataset.group = item.group || '';
    el.dataset.opening = '1';
    const shownName = sanitizeFixtureDisplayName(item.name);
    const priceHint = item.unitPrice > 0 ? ` · $${Number(item.unitPrice).toLocaleString()}` : '';
    el.innerHTML = `<div class="ux-lib-thumb">${libraryThumbSvg(item)}</div><div class="ux-lib-name" title="${shownName}">${shownName}</div><div class="ux-lib-size">${item.width}×${item.depth} cm${priceHint}</div>`;
    el.addEventListener('pointerdown', (e) => beginCatalogPointerDrag(e, { kind: 'item', item }));
    bindCatalogHtmlDrag(el, () => ({ kind: 'item', item }));
    el.addEventListener('click', (e) => {
        if (catalogClickSuppress || catalogGesturePlaced) {
            e.preventDefault();
            e.stopPropagation();
            catalogClickSuppress = false;
            return;
        }
        placeCatalogItemAtViewCenter(item);
        catalogGesturePlaced = true;
    });
    container.appendChild(el);
}

function renderOpeningCatalogLists() {
    const items = Object.values(cabinetCategories).flat().filter((item) => isTanxinOpeningCatalogItem(item));
    for (const id of ['ux-plan-openings', 'ux-toolbox-openings']) {
        const container = document.getElementById(id);
        if (!container) continue;
        container.innerHTML = '';
        items.forEach((item) => appendOpeningCard(container, item));
    }
}



function defaultCaiQty(data) {
    if ((data?.pricingType || '') !== 'cai') return 0;
    const height = Number(data.height) > 0 ? Number(data.height) : (/窗/.test(String(data.name || '')) ? 120 : 210);
    return Math.round(cmToFeet(Number(data.width) || 0) * cmToFeet(height) * 100) / 100;
}

function addCabinet(data, x, y) {
    const cab = {
        id: `cab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        data,
        x,
        y,
        rotation: 0,
        currentW: data.width,
        currentH: data.depth,
        opacity: data.defaultOpacity || 80,
        note: data.note || '', // [您的要求] 新增元件時，帶入從 Sheet 讀取的預設備註
        caiQty: defaultCaiQty(data),
        mirrored: false, // [新增] 鏡像狀態
        addons: data.addonsConfig ? new Array(data.addonsConfig.length).fill(0) : [], // [新增] 初始化副屬性數量
        customAddons: [] // [新增] 初始化自訂副屬性
    };
    if (data?.glbData) cab.glbData = data.glbData;
    if (data?.glbUrl) cab.glbUrl = data.glbUrl;
    if (data?.colladaData) cab.colladaData = data.colladaData;
    if (data?.colladaZipData) cab.colladaZipData = data.colladaZipData;
    if (data?.finish) cab.finish = data.finish;
    else if (/圓弧轉角牆|弧形造型牆|圓弧拱門|弧形包柱|弧形半高隔間|天花板大樑|結構柱/.test(String(data?.name || ''))) cab.finish = 'plaster';
    if (data?.cabinetStyle) cab.cabinetStyle = data.cabinetStyle;
    if (typeof data?.cabinetLed === 'boolean') cab.cabinetLed = data.cabinetLed;
    if (data?.railColor) cab.railColor = data.railColor;
    if (data?.featureStyle) cab.featureStyle = data.featureStyle;
    if (data?.artPaint) cab.artPaint = data.artPaint;
    if (/吊圖軌|沙發背牆|藝術塗料造型牆/.test(String(data?.name || ''))) cab.data.allowOverlap = true;
    if (/天花板大樑|天花板樑/.test(String(data?.name || ''))) {
        cab.data.allowOverlap = true;
        cab.data.adjustable = 'both';
        cab.data.height = cab.data.height || 45;
        cab.data.beamFlush = data.beamFlush !== false;
        cab.data.beamDrop = Number(data.beamDrop) || 0;
        cab.data.curvedSoffit = !!data.curvedSoffit;
        cab.curvedSoffit = cab.data.curvedSoffit;
    }
    if (String(data?.name || '') === '結構柱') cab.data.adjustable = 'both';
    const openingKind = inferStudioOpeningKind(data);
    if (openingKind) cab.model3dKind = openingKind;
    const importedModel = !!(data?.glbData || data?.colladaData || data?.colladaZipData);
    if (!suppressAutoWallSnap && !openingKind && !importedModel && studioSnapEnabled && data?.name !== '結構柱' && data?.name !== '天花板大樑' && data?.name !== '地毯') {
        orientAndSnapCabinetToWall(cab, 160);
    }
    if (checkCollision(cab)) {
        const originX = cab.x;
        const originY = cab.y;
        let freed = false;
        for (const off of [36, 72, 108, 150, 200, 260]) {
            for (const [dx, dy] of [[off, 0], [0, off], [-off, 0], [0, -off], [off, off], [-off, off], [off, -off]]) {
                cab.x = originX + dx;
                cab.y = originY + dy;
                if (!checkCollision(cab)) {
                    freed = true;
                    break;
                }
            }
            if (freed) break;
        }
        if (!freed) {
            cab.x = originX;
            cab.y = originY;
            return showGlobalNotification("位置重疊，請更換位置", 3000, 'error');
        }
    }
    placedCabinets.push(cab);
    studioCleared = false;
    renderAllCabinets();
    selectCabinet(cab.id); // 選取新元件
    deselectAllAnnotations(); // [新增] 取消選取標註
    updateQuotation();
    saveState(); // [修正] 新增元件後保存狀態
    renderLayerVisibilityPanel();
    scheduleLp3dRebuild();
}

function getAreaLayerGroup(area) {
    if (!area || area.type === 'wall') return null;
    if (area.linkedComponent?.group) return area.linkedComponent.group;
    if (area.type === 'floor') return '地板工程';
    if (area.type === 'ceiling') return '木作';
    return '未分類';
}

function sortLayerGroupNames(names) {
    const uniq = [...new Set(names.filter(Boolean))];
    return uniq.sort((a, b) => {
        const idxA = LP_GROUP_DISPLAY_ORDER.indexOf(a);
        const idxB = LP_GROUP_DISPLAY_ORDER.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.localeCompare(b, 'zh-Hant');
    });
}

function collectLayerGroupNames() {
    const names = new Set();
    Object.keys(cabinetCategories).forEach((g) => names.add(g));
    placedCabinets.forEach((cab) => names.add(cab.data.group || '未分類'));
    placedAnnotations.forEach((anno) => names.add(anno.data.group || '其他工程'));
    drawnAreas.forEach((area) => {
        const g = getAreaLayerGroup(area);
        if (g) names.add(g);
    });
    return sortLayerGroupNames([...names]);
}

function isLayerGroupVisible(groupName) {
    if (!groupName) return true;
    return layerVisibility[groupName] !== false;
}

function countLayerGroupItems(groupName) {
    let n = 0;
    placedCabinets.forEach((cab) => {
        if ((cab.data.group || '未分類') === groupName) n++;
    });
    placedAnnotations.forEach((anno) => {
        if ((anno.data.group || '其他工程') === groupName) n++;
    });
    drawnAreas.forEach((area) => {
        if (area.type !== 'wall' && getAreaLayerGroup(area) === groupName) n++;
    });
    return n;
}

function layerPanelEscape(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderLayerVisibilityPanel() {
    const list = document.getElementById('layer-visibility-list');
    if (!list) return;
    const groups = collectLayerGroupNames();
    if (!groups.length) {
        list.innerHTML = '<p class="text-[10px] text-gray-400">載入元件後顯示分類</p>';
        return;
    }
    list.innerHTML = groups.map((g) => {
        const checked = isLayerGroupVisible(g);
        const cnt = countLayerGroupItems(g);
        const cntLabel = cnt > 0 ? ` <span class="text-gray-400 font-normal">(${cnt})</span>` : '';
        return `<label class="flex items-center gap-2 text-xs text-gray-700">
            <input type="checkbox" class="layer-vis-toggle" data-group="${layerPanelEscape(g)}" ${checked ? 'checked' : ''}>
            <span>${layerPanelEscape(g)}${cntLabel}</span>
        </label>`;
    }).join('');
}

function applyLayerVisibilityRefresh() {
    renderAllCabinets();
    renderAllAnnotations();
    renderAllDrawnAreas();
}

function onLayerVisibilityToggle(groupName, visible) {
    layerVisibility[groupName] = visible;
    if (!visible) {
        if (selectedCabId) {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            if (cab && (cab.data.group || '未分類') === groupName) deselectAll();
            const anno = placedAnnotations.find((a) => a.id === selectedCabId);
            if (anno && (anno.data.group || '其他工程') === groupName) deselectAll();
        }
        if (selectedAreaId) {
            const area = drawnAreas.find((a) => a.id === selectedAreaId);
            if (area && getAreaLayerGroup(area) === groupName) deselectAllAreas();
        }
    }
    applyLayerVisibilityRefresh();
    saveState();
    scheduleLp3dRebuild();
}

function setAllLayerVisibility(visible) {
    collectLayerGroupNames().forEach((g) => {
        layerVisibility[g] = visible;
    });
    renderLayerVisibilityPanel();
    applyLayerVisibilityRefresh();
    scheduleLp3dRebuild();
}

function renderAllCabinets() {
    // 移除畫布上除了底圖和格線外的所有元件
    const existingCabinets = canvas.querySelectorAll('.placed-cabinet');
    existingCabinets.forEach(el => el.remove());

    // 依分類圖層過濾
    const visible = placedCabinets.filter((cab) => isLayerGroupVisible(cab.data.group || '未分類'));
    const beams = visible.filter((cab) => isCeilingBeamCab(cab));
    const rest = visible.filter((cab) => !isCeilingBeamCab(cab));
    [...beams, ...rest].forEach((cab) => renderCabinet(cab));

    // 確保 placeholder 的可見性正確
    document.getElementById('canvas-placeholder').style.display = placedCabinets.length > 0 ? 'none' : 'block';
    updateLayoutGroupFrame();
    dbgLog(`已渲染 ${placedCabinets.length} 個元件`);
}

// [新增] 渲染所有已繪製的區域
function renderAllDrawnAreas() {
    const layer = document.getElementById('drawn-areas-layer');
    layer.innerHTML = ''; // 清空舊的圖形

    // [v5.0 新增] 取得顯示選項的狀態
    const showCeilings = document.getElementById('show-ceilings-toggle').checked;
    const showFloors = document.getElementById('show-floors-toggle').checked;
    const showWalls = document.getElementById('show-walls-toggle') ? document.getElementById('show-walls-toggle').checked : true;

    // [您的要求] 清除舊的頂點調整控點
    clearVertexHandles();

    const unselectedAreas = drawnAreas.filter(area => area.id !== selectedAreaId);
    const selectedArea = drawnAreas.find(area => area.id === selectedAreaId);

    // 地板在下、牆壁在上，選取地板時也不蓋住室內牆，方便點選與改牆厚。
    const typeOrder = { floor: 1, wall: 2, ceiling: 3 };
    const visibleAreas = drawnAreas.filter((area) => {
        const typeOk = (area.type === 'ceiling' && showCeilings) || (area.type === 'floor' && showFloors) || (area.type === 'wall' && showWalls);
        const groupOk = area.type === 'wall' || isLayerGroupVisible(getAreaLayerGroup(area));
        return typeOk && groupOk;
    });
    visibleAreas.sort((a, b) => {
        const typeDiff = (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
        if (typeDiff) return typeDiff;
        const aSel = a.id === selectedAreaId ? 1 : 0;
        const bSel = b.id === selectedAreaId ? 1 : 0;
        return aSel - bSel;
    });
    visibleAreas.forEach((area) => {
        renderSingleArea(layer, area, area.id === selectedAreaId);
    });
    if (selectedArea && visibleAreas.some((area) => area.id === selectedArea.id)) {
        renderVertexHandles(selectedArea);
    }
    dbgLog(`已渲染 ${drawnAreas.length} 個區域`);
}

// [您的要求] 新增輔助函式，用於渲染單一區域，避免程式碼重複


/* renderSingleArea(layer, area, isSelected)
    layer: SVG 元素
    area: 區域物件
    isSelected: 是否為選取狀態
    return: SVG 元素
    功能說明：渲染單一區域，包括多邊形和頂點
*/
function renderSingleArea(layer, area, isSelected) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.dataset.id = area.id;
    if (area.type === 'wall' && hoveredWallId === area.id) group.classList.add('wall-hover');

    if (area.type === 'wall' && area.points?.length >= 2) {
        area.pathData = calculateWallPath(area.points, area.thickness || 15);
    }

    // [修正] 鎖定邏輯：同時檢查「鎖定繪圖」與「鎖定牆壁」
    const lockDrawnAreas = document.getElementById('lock-drawn-areas').checked;
    const lockWalls = document.getElementById('lock-walls-toggle') ? document.getElementById('lock-walls-toggle').checked : false;
    
    if (lockDrawnAreas) {
        group.style.pointerEvents = 'none';
    } else if (area.type === 'wall' && lockWalls) {
        group.style.pointerEvents = 'none';
    } else {
        group.style.pointerEvents = 'auto';
    }

    const colors = {
        ceiling: { fill: 'rgba(139, 92, 246, 0.4)', stroke: 'rgba(139, 92, 246, 0.8)' },
        floor: { fill: 'rgba(232, 211, 176, 0.94)', stroke: 'rgba(176, 142, 98, 0.95)' },
        wall: { fill: 'rgba(75, 85, 99, 0.9)', stroke: 'rgba(31, 41, 55, 1)' } // [新增] 牆壁樣式 (深灰色)
    };
    const areaColor = colors[area.type] || colors.ceiling;

    // [修正] 根據類型決定繪製 Path (牆壁) 或 Polygon (其他)
    if (area.type === 'wall' && area.pathData) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', area.pathData);
        path.setAttribute('fill-rule', 'evenodd'); // 關鍵！這才能正確填充內外圈之間的區域
        path.setAttribute('fill', areaColor.fill);
        
        if (isSelected) {
            path.setAttribute('stroke', '#3b82f6'); // 藍色高亮
            path.setAttribute('stroke-width', '3');
        } else {
            path.setAttribute('stroke', areaColor.stroke);
            path.setAttribute('stroke-width', '1');
        }
        group.appendChild(path);
    } else {
        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        const pointsStr = area.points.map(p => `${p.x},${p.y}`).join(' ');
        polygon.setAttribute('points', pointsStr);
        polygon.setAttribute('fill', areaColor.fill);
        polygon.setAttribute('stroke', areaColor.stroke);
        polygon.setAttribute('stroke-width', '1');

        if (isSelected) {
            polygon.classList.add('selected');
        }
        group.appendChild(polygon);
    }

    group.addEventListener('mousedown', (e) => {
        if (area.type !== 'wall' || e.button !== 0 || isDrawing || pendingOpeningKind) return;
        if (e.target.closest?.('.ux-wall-dim')) return;
        const point = clientToCanvasPoint(e.clientX, e.clientY);
        const x = point.x;
        const y = point.y;
        const hit = nearestWallEdge(area.points, x, y);
        if (!hit || hit.dist > 28) return;
        e.stopPropagation();
        if (structureTool) {
            startStructureDraft(e);
            return;
        }
        pendingWallPress = {
            areaId: area.id,
            edgeIndex: hit.edgeIndex,
            startX: x,
            startY: y,
            clientX: e.clientX,
            clientY: e.clientY,
            origin: area.points.map((p) => ({ x: p.x, y: p.y })),
            originAreas: cloneDrawnAreas(drawnAreas),
        };
        selectArea(area.id);
    });
    group.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pendingOpeningKind) {
            placePendingOpeningAt(e);
            return;
        }
        selectArea(area.id);
    });
 
    if (area.type === 'wall') {
        appendWallDimensionLabels(group, area);
    }

    // [修正] 牆壁不顯示文字標籤
    if (area.type !== 'wall') {
        const centroid = getPolygonCentroid(area.points);
        const textElement = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        textElement.setAttribute('x', centroid.x);
        textElement.setAttribute('y', centroid.y);
        textElement.setAttribute('text-anchor', 'middle');
        textElement.setAttribute('font-size', '16');
        textElement.setAttribute('font-weight', 'bold');
        textElement.setAttribute('fill', '#ffffff');
        textElement.style.pointerEvents = 'none';
        textElement.style.textShadow = '0 0 3px rgba(0,0,0,0.5)';

        const areaTypeText = area.type === 'floor' ? '地板' : '天花板';
        const areaInPingText = area.type === 'floor'
            ? `${calculateFloorAreaWithLoss(area.areaInPing)} 坪 (含損耗)`
            : `${area.areaInPing} 坪`; // [您的要求] 天花板坪數顯示為整數

        const noteTspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        noteTspan.setAttribute('x', centroid.x);
        noteTspan.setAttribute('dy', area.note ? '-0.6em' : '0.35em');
        noteTspan.textContent = area.note || `${areaTypeText} ${areaInPingText}`;
        textElement.appendChild(noteTspan);

        if (area.note) {
            const areaTspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
            areaTspan.setAttribute('x', centroid.x);
            areaTspan.setAttribute('dy', '1.2em');
            areaTspan.textContent = `(${areaInPingText})`;
            textElement.appendChild(areaTspan);
        }
        group.appendChild(textElement);
    }

    layer.appendChild(group);
}

function appendWallDimensionLabels(group, area) {
    const segments = wallSegments(area);
    const scale = viewScale || 1;
    const fontPx = Math.max(18, Math.round(18 / scale));
    segments.forEach((segment) => {
        if (segment.lengthCm < 20) return;
        const labelAt = dimensionLabelPoint(segment, area.points, (area.thickness || 15) + fontPx);
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', String(labelAt.x));
        text.setAttribute('y', String(labelAt.y));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('dominant-baseline', 'middle');
        text.setAttribute('class', 'ux-wall-dim');
        text.setAttribute('font-size', String(fontPx));
        text.style.fontSize = `${fontPx}px`;
        text.dataset.areaId = area.id;
        text.dataset.edgeIndex = String(segment.edgeIndex);
        const thicknessCm = Math.round(area.thickness || 15);
        text.textContent = area.id === selectedAreaId
            ? `${segment.lengthCm} · 厚 ${thicknessCm}`
            : `${segment.lengthCm}`;
        const openEditor = (e) => {
            e.stopPropagation();
            selectedWallEdgeIndex = segment.edgeIndex;
            openWallLengthEditor(area.id, segment.edgeIndex, e.clientX, e.clientY, segment.lengthCm);
        };
        text.addEventListener('mousedown', (e) => e.stopPropagation());
        text.addEventListener('click', openEditor);
        group.appendChild(text);
    });
}

function openWallLengthEditor(areaId, edgeIndex, clientX, clientY, lengthCm) {
    const editor = document.getElementById('ux-wall-length-editor');
    const input = document.getElementById('ux-wall-length-input');
    if (!editor || !input) return;
    wallLengthEdit = { areaId, edgeIndex };
    editor.hidden = false;
    editor.style.left = `${Math.min(window.innerWidth - 180, Math.max(12, clientX - 40))}px`;
    editor.style.top = `${Math.min(window.innerHeight - 48, Math.max(64, clientY - 18))}px`;
    input.value = String(lengthCm);
    const area = drawnAreas.find((item) => item.id === areaId);
    const readout = document.getElementById('ux-wall-thickness-readout');
    if (readout) readout.textContent = `厚 ${Math.round(area?.thickness || 15)} cm`;
    input.focus();
    input.select();
}

function applyWallLengthEdit() {
    if (!wallLengthEdit) return;
    const input = document.getElementById('ux-wall-length-input');
    const area = drawnAreas.find((item) => item.id === wallLengthEdit.areaId);
    const nextLength = Number(input?.value);
    if (!area || !Number.isFinite(nextLength) || nextLength < 40) {
        closeWallLengthEditor();
        return;
    }
    const previous = area.points.map((p) => ({ x: p.x, y: p.y }));
    const nextPoints = setWallEdgeLength(area.points, wallLengthEdit.edgeIndex, nextLength);
    drawnAreas = syncMatchingAreaPoints(drawnAreas, nextPoints, previous).map((item) => {
        if (item.id !== area.id) return item;
        const updated = { ...item, points: nextPoints };
        if (updated.type === 'wall') updated.pathData = calculateWallPath(nextPoints, updated.thickness || 15);
        return updated;
    });
    const edited = drawnAreas.find((item) => item.id === area.id);
    if (edited?.type === 'wall') edited.pathData = calculateWallPath(edited.points, edited.thickness || 15);
    closeWallLengthEditor();
    renderAllDrawnAreas();
    if (selectedAreaId) selectArea(selectedAreaId);
    updateQuotation();
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function closeWallLengthEditor() {
    wallLengthEdit = null;
    const editor = document.getElementById('ux-wall-length-editor');
    if (editor) editor.hidden = true;
}

function refreshWallPaths() {
    drawnAreas.forEach((area) => {
        if (area.type === 'wall' && area.points?.length >= 2) {
            area.pathData = calculateWallPath(area.points, area.thickness || 15);
        }
    });
}

function cloneDrawnAreas(areas) {
    return (areas || []).map((area) => ({
        ...area,
        points: Array.isArray(area.points) ? area.points.map((p) => ({ x: p.x, y: p.y })) : area.points,
    }));
}

function isCeilingBeamCab(cab) {
    return /天花板大樑|天花板樑/.test(String(cab?.data?.name || ''));
}

function isStructuralColumnCab(cab) {
    return String(cab?.data?.name || '') === '結構柱';
}

function cabinetSizeLabel(cab) {
    if (isCeilingBeamCab(cab)) {
        const beamW = Math.round(Math.min(cab.currentW, cab.currentH));
        return `樑 ${beamW}×${Math.round(getCabinetHeightCm(cab))} cm`;
    }
    return `${Math.round(cab.currentW)}x${Math.round(cab.currentH)} cm (${cmToFeet(cab.currentW)}x${cmToFeet(cab.currentH)}尺)`;
}

function findNearestWallHit(x, y, maxDist = 28) {
    let best = null;
    for (const area of drawnAreas) {
        if (area.type !== 'wall' || !area.points?.length) continue;
        const hit = nearestWallEdge(area.points, x, y);
        if (!hit || hit.dist > maxDist) continue;
        if (!best || hit.dist < best.hit.dist) best = { area, hit };
    }
    return best;
}

function updateWallHover(x, y) {
    const lockWalls = document.getElementById('lock-walls-toggle')?.checked;
    const lockDrawn = document.getElementById('lock-drawn-areas')?.checked;
    if (lockWalls || lockDrawn || structureTool) {
        if (!structureTool) canvas.style.cursor = '';
        return;
    }
    const found = findNearestWallHit(x, y);
    canvas.style.cursor = found ? wallEdgeCursor(found.area.points, found.hit.edgeIndex) : '';
    const nextId = found?.area.id || null;
    if (nextId === hoveredWallId) return;
    hoveredWallId = nextId;
    document.querySelectorAll('#drawn-areas-layer g').forEach((group) => {
        group.classList.toggle('wall-hover', group.dataset.id === hoveredWallId);
    });
    if (found) renderVertexHandles(found.area);
    else {
        const selected = drawnAreas.find((area) => area.id === selectedAreaId);
        if (selected) renderVertexHandles(selected);
        else clearVertexHandles();
    }
}

function canvasPointFromClient(clientX, clientY) {
    return clientToCanvasPoint(clientX, clientY);
}

function snapStructurePoint(x, y, eventLike = {}) {
    if (!studioSnapEnabled || eventLike.altKey) return { x, y };
    const opts = wallSnapOptions(eventLike);
    return { x: snapCm(x, opts), y: snapCm(y, opts) };
}

function beginStructureTool(kind) {
    structureTool = kind === 'column' ? 'column' : 'beam';
    pendingOpeningKind = null;
    if (isDrawing) cancelDrawing(true);
    canvas.style.cursor = 'crosshair';
    showGlobalNotification(structureTool === 'column' ? '在畫布上拖拉結構柱的寬與深' : '在畫布上拖拉天花板大樑的長與寬', 2200, 'info');
    notifyStudioUi();
}

function ensureStructurePreview() {
    let el = document.getElementById('ux-structure-draft');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ux-structure-draft';
    canvas.appendChild(el);
    return el;
}

function startStructureDraft(e) {
    if (!structureTool || e.button !== 0 || isDrawing || isBgEditMode) return;
    e.preventDefault();
    e.stopPropagation();
    const point = canvasPointFromClient(e.clientX, e.clientY);
    const snapped = snapStructurePoint(point.x, point.y, e);
    structureDraft = {
        kind: structureTool,
        startX: snapped.x,
        startY: snapped.y,
        clientX: e.clientX,
        clientY: e.clientY,
        x: snapped.x,
        y: snapped.y,
        w: structureTool === 'column' ? 40 : 180,
        d: 40,
        moved: false,
    };
    updateStructureDraft(snapped.x, snapped.y, e);
}

function updateStructureDraft(mouseX, mouseY, e) {
    if (!structureDraft) return;
    if (!structureDraft.moved && Math.hypot(e.clientX - structureDraft.clientX, e.clientY - structureDraft.clientY) >= CAB_DRAG_THRESHOLD_PX) {
        structureDraft.moved = true;
    }
    const snapped = snapStructurePoint(mouseX, mouseY, e);
    const x = Math.min(structureDraft.startX, snapped.x);
    const y = Math.min(structureDraft.startY, snapped.y);
    let w = Math.abs(snapped.x - structureDraft.startX);
    let d = Math.abs(snapped.y - structureDraft.startY);
    if (!structureDraft.moved) {
        w = structureDraft.kind === 'column' ? 40 : 180;
        d = 40;
        structureDraft.x = structureDraft.startX - w / 2;
        structureDraft.y = structureDraft.startY - d / 2;
    } else {
        structureDraft.x = x;
        structureDraft.y = y;
        w = Math.max(12, w);
        d = Math.max(12, d);
    }
    structureDraft.w = w;
    structureDraft.d = d;
    const preview = ensureStructurePreview();
    preview.className = structureDraft.kind === 'beam' ? 'is-beam' : 'is-column';
    preview.style.left = `${structureDraft.x}px`;
    preview.style.top = `${structureDraft.y}px`;
    preview.style.width = `${structureDraft.w}px`;
    preview.style.height = `${structureDraft.d}px`;
    preview.hidden = false;
    const readout = document.getElementById('ux-wall-drag-readout');
    if (readout) {
        readout.hidden = false;
        readout.textContent = structureDraft.kind === 'beam'
            ? `樑 ${Math.round(Math.min(w, d))}×45 · ${Math.round(Math.max(w, d))} cm`
            : `柱 ${Math.round(w)}×${Math.round(d)} cm`;
        readout.style.left = `${e.clientX + 16}px`;
        readout.style.top = `${e.clientY + 16}px`;
    }
}

function fallbackBeamItem() {
    return {
        name: '天花板大樑',
        width: 180,
        depth: 40,
        height: 45,
        unitPrice: 0,
        pricingType: 'none',
        adjustable: 'both',
        defaultOpacity: 72,
        allowOverlap: true,
        group: '其他工程',
        img: '',
    };
}

function snapColumnToWallsAndCorners(cab) {
    if (!cab || !studioSnapEnabled) return;
    const corners = [
        { x: cab.x, y: cab.y },
        { x: cab.x + cab.currentW, y: cab.y },
        { x: cab.x + cab.currentW, y: cab.y + cab.currentH },
        { x: cab.x, y: cab.y + cab.currentH },
    ];
    const verts = collectVerticesFromDrawnAreas(drawnAreas);
    let best = null;
    for (const corner of corners) {
        for (const vert of verts) {
            const dist = Math.hypot(corner.x - vert.x, corner.y - vert.y);
            if (dist <= 22 && (!best || dist < best.dist)) {
                best = { dist, dx: vert.x - corner.x, dy: vert.y - corner.y };
            }
        }
    }
    if (best) {
        cab.x += best.dx;
        cab.y += best.dy;
        return;
    }
    orientAndSnapCabinetToWall(cab, 36);
}

function finishStructureDraft() {
    if (!structureDraft) return;
    const draft = structureDraft;
    structureDraft = null;
    const preview = document.getElementById('ux-structure-draft');
    if (preview) preview.hidden = true;
    const readout = document.getElementById('ux-wall-drag-readout');
    if (readout) readout.hidden = true;
    const item = draft.kind === 'column'
        ? (findCatalogItemByName('結構柱') || fallbackOpeningItem('結構柱'))
        : (findCatalogItemByName('天花板大樑') || fallbackBeamItem());
    const placed = {
        ...item,
        width: Math.round(draft.w),
        depth: Math.round(draft.d),
        height: draft.kind === 'column' ? (item.height || roomHeightCm) : (item.height || 45),
        adjustable: 'both',
        allowOverlap: draft.kind === 'beam' ? true : !!item.allowOverlap,
        beamFlush: true,
        beamDrop: 0,
        curvedSoffit: false,
    };
    const prevSnap = suppressAutoWallSnap;
    suppressAutoWallSnap = true;
    addCabinet(placed, draft.x, draft.y);
    suppressAutoWallSnap = prevSnap;
    const cab = placedCabinets[placedCabinets.length - 1];
    if (cab && isStructuralColumnCab(cab)) {
        snapColumnToWallsAndCorners(cab);
        renderAllCabinets();
        selectCabinet(cab.id);
        saveState();
        scheduleLp3dRebuild();
    }
    structureTool = null;
    canvas.style.cursor = '';
    notifyStudioUi();
}

function cancelStructureTool() {
    structureTool = null;
    structureDraft = null;
    const preview = document.getElementById('ux-structure-draft');
    if (preview) preview.hidden = true;
    canvas.style.cursor = '';
}

function applyRoomDimensions(width, depth, height) {
    if (Number.isFinite(height) && height >= 220) roomHeightCm = Math.round(height);
    const size = measureRoomSize(drawnAreas, roomHeightCm);
    if (!size.areaId) {
        if (width >= 80 && depth >= 80) {
            drawnAreas = createRectRoomAreas(width, depth, getWorkspaceCanvasPx(), parseInt(document.getElementById('wall-thickness-input')?.value, 10) || 15);
            refreshWallPaths();
        }
    } else if (width >= 80 && depth >= 80 && (width !== size.width || depth !== size.depth)) {
        drawnAreas = resizeRoomToSize(drawnAreas, width, depth);
        refreshWallPaths();
    }
    renderAllDrawnAreas();
    updateQuotation();
    saveState();
    scheduleLp3dRebuild();
    fitViewToLayout();
    notifyStudioUi();
}

function placePendingOpeningAt(e) {
    const kind = pendingOpeningKind;
    if (!kind) return;
    const name = kind === 'window' ? '大窗' : '單開門';
    const item = findCatalogItemByName(name) || fallbackOpeningItem(name);
    if (!item) return;
    const point = clientToCanvasPoint(e.clientX, e.clientY);
    const x = point.x;
    const y = point.y;
    placeOpeningOnNearestWall(item, kind, { x, y });
    pendingOpeningKind = null;
    notifyStudioUi();
}

// [您的要求] 新增：渲染可拖曳的頂點控點
function renderVertexHandles(area) {
    // [您的要求] 核心修正：將控點渲染到最上層的預覽圖層，才能接收滑鼠事件
    const layer = document.getElementById('drawing-preview-layer');
    layer.style.display = 'block'; // 確保圖層可見
    layer.style.pointerEvents = 'none';

    // 建立一個專門放控點的群組，方便管理
    let handleGroup = document.getElementById('area-vertex-handles');
    if (!handleGroup) {
        handleGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        handleGroup.id = 'area-vertex-handles';
        layer.appendChild(handleGroup);
    }
    handleGroup.innerHTML = ''; // 清空舊的控點

    area.points.forEach((point, index) => {
        const handle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        handle.setAttribute('cx', point.x);
        handle.setAttribute('cy', point.y);
        handle.setAttribute('r', '6'); // 控點大小
        handle.setAttribute('fill', '#ffffff');
        handle.setAttribute('stroke', '#3b82f6'); // [您的要求] 修正拼寫錯誤
        handle.setAttribute('stroke-width', '2');
        handle.style.cursor = 'move';
        handle.style.pointerEvents = 'auto';

        // 為每個控點綁定 mousedown 事件
        handle.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            isDraggingVertex = true;
            draggedAreaId = area.id;
            draggedVertexIndex = index;
            vertexDragOrigin = {
                point: { x: point.x, y: point.y },
                clientX: e.clientX,
                clientY: e.clientY,
                moved: false,
            };
        });
        handleGroup.appendChild(handle);
    });
}

// [您的要求] 新增：清除頂點控點
function clearVertexHandles() {
    const handleGroup = document.getElementById('area-vertex-handles');
    const previewLayer = document.getElementById('drawing-preview-layer');
    if (handleGroup) {
        handleGroup.innerHTML = '';
        // 如果不是在繪圖模式，就隱藏整個預覽圖層
        if (!isDrawing) previewLayer.style.display = 'none';
    }
}

// [新增] 新增工程標註
function addAnnotation() {
    // 取得畫布中心點
    const center = getViewCenterCanvasPoint();
    const centerX = center.x - 50;
    const centerY = center.y - 20;

    const anno = {
        id: `anno-${Date.now()}`,
        x: centerX,
        y: centerY,
        targetX: centerX + 100, // 指示點預設在右方 100px
        targetY: centerY + 50,
        data: { 
            name: '隱藏門', 
            unitPrice: 0, 
            pricingType: 'fixed',
            group: '木作工程' // 預設群組
        },
        addons: [],
        customAddons: [{ name: '', unit: '式', price: 0, qty: 1 }], // [修正] 預設加入主計價項目 (名稱留空，因會使用標註名稱)
        note: ''
    };

    placedAnnotations.push(anno);
    renderAllAnnotations();
    selectAnnotation(anno.id);
    saveState();
    updateQuotation();
    renderLayerVisibilityPanel();
    showGlobalNotification('已新增工程標註', 2000, 'success');
}

// [新增] 渲染所有工程標註
function renderAllAnnotations() {
    const layer = document.getElementById('annotation-layer');
    layer.innerHTML = '';

    // 1. 建立 SVG 容器用於繪製連接線 (在底層)
    const svgns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgns, "svg");
    svg.style.position = "absolute";
    svg.style.top = "0";
    svg.style.left = "0";
    svg.style.width = "100%";
    svg.style.height = "100%";
    svg.style.pointerEvents = "none"; // 讓 SVG 不擋住下方的點擊
    layer.appendChild(svg);

    placedAnnotations.forEach(anno => {
        if (!isLayerGroupVisible(anno.data.group || '其他工程')) return;
        // A. 繪製連接線與指示點 (SVG)
        // 連接線
        const line = document.createElementNS(svgns, "line");
        // 計算方塊中心點 (假設方塊寬約 120px, 高約 40px，這裡做簡單估算，實際拖曳時會更新)
        // 為了美觀，線條從方塊中心連到目標點
        const boxCenterX = anno.x + 60; 
        const boxCenterY = anno.y + 20;
        
        line.setAttribute("x1", boxCenterX);
        line.setAttribute("y1", boxCenterY);
        line.setAttribute("x2", anno.targetX);
        line.setAttribute("y2", anno.targetY);
        line.setAttribute("stroke", "#f97316"); // Orange-500
        line.setAttribute("stroke-width", "2");
        line.setAttribute("stroke-dasharray", "5,5");
        svg.appendChild(line);

        // 指示點 (Target Dot)
        const targetDot = document.createElementNS(svgns, "circle");
        targetDot.setAttribute("cx", anno.targetX);
        targetDot.setAttribute("cy", anno.targetY);
        targetDot.setAttribute("r", "6");
        targetDot.setAttribute("fill", "#f97316");
        targetDot.setAttribute("stroke", "white");
        targetDot.setAttribute("stroke-width", "2");
        targetDot.style.cursor = "crosshair";
        targetDot.style.pointerEvents = "auto"; // 允許拖曳
        
        // 綁定指示點拖曳事件
        targetDot.addEventListener('mousedown', (e) => startAnnotationDrag(e, anno, 'target'));
        svg.appendChild(targetDot);

        // B. 繪製說明方塊 (HTML Div)
        const box = document.createElement('div');
        box.className = 'absolute bg-white border-2 border-orange-500 rounded shadow-md p-2 text-xs cursor-move flex flex-col items-center justify-center';
        box.style.left = `${anno.x}px`;
        box.style.top = `${anno.y}px`;
        box.style.width = '120px';
        box.style.minHeight = '40px';
        box.style.zIndex = '35'; // 比 SVG 高
        box.style.pointerEvents = 'auto';

        if (selectedCabId === anno.id) { // 借用 selectedCabId 變數來存標註 ID (或新增 selectedAnnotationId)
            box.classList.add('ring-2', 'ring-blue-500');
        }

        box.innerHTML = `
            <div class="font-bold text-orange-700">${anno.data.name}</div>
            ${anno.data.unitPrice > 0 ? `<div class="text-gray-500">$${anno.data.unitPrice}</div>` : ''}
        `;

        // 綁定方塊拖曳事件
        box.addEventListener('mousedown', (e) => startAnnotationDrag(e, anno, 'box'));
        
        layer.appendChild(box);
    });
}

/**
 * 渲染單個元件到畫布上
 * @param {Object} cab - 元件資料物件
 */
function renderCabinet(cab) {
    const el = document.createElement('div');
    el.className = 'placed-cabinet';
    if (isCeilingBeamCab(cab)) el.classList.add('is-ceiling-beam');
    if (isStructuralColumnCab(cab)) el.classList.add('is-structural-column');
    if (cab.data.isWall) {
        // [v9.1] 牆壁顯示與鎖定控制
        const showWalls = document.getElementById('show-walls-toggle') ? document.getElementById('show-walls-toggle').checked : true;
        const lockWalls = document.getElementById('lock-walls-toggle') ? document.getElementById('lock-walls-toggle').checked : false;

        if (!showWalls) {
            el.style.display = 'none';
        }
        if (lockWalls) {
            el.style.pointerEvents = 'none';
        }
        el.classList.add('is-wall');
    }
    el.id = cab.id;
    if (cab.layoutGroupId) {
        el.dataset.layoutGroupId = cab.layoutGroupId;
    } else {
        delete el.dataset.layoutGroupId;
    }
    updateCabStyle(el, cab);

    // [v9.0 重構] 根據 adjustable 屬性生成對應方向的拉伸控點
    // 支援: width (左右), depth (上下), both (四邊), none (無)
    const openingItem = !!inferStudioOpeningKind(cab.data);
    const adjustable = (isCeilingBeamCab(cab) || isStructuralColumnCab(cab))
        ? 'both'
        : (cab.data.adjustable ?? (openingItem ? 'none' : 'both'));
    let handlesHtml = '';

    // [v9.10 修正] 支援 Inline SVG 渲染，解決 Data URI 編碼問題與 vector-effect 失效問題
    let svgContent = '';
    const planImg = cabPlanImage(cab);
    if (!cab.data.isWall && planImg && planImg.trim().startsWith('<svg')) {
        // [v9.11 修正] 改為 overflow:visible 以避免邊界線條(stroke)被裁切
        svgContent = `<div class="cab-svg-content" style="position:absolute;top:0;left:0;width:100%;height:100%;z-index:0;overflow:visible;">${planImg}</div>`;
    }

    if (adjustable !== 'none' && adjustable !== false) {
        // 左右拉伸點 (Width)
        if (adjustable === 'width' || adjustable === 'both' || adjustable === 'width-depth-select') {
            handlesHtml += `<div class="resize-handle resize-handle-w" data-dir="w"></div>`;
            handlesHtml += `<div class="resize-handle resize-handle-e" data-dir="e"></div>`;
        }
        // 上下拉伸點 (Depth)
        if (adjustable === 'depth' || adjustable === 'both' || adjustable === 'width-depth-select') {
            handlesHtml += `<div class="resize-handle resize-handle-n" data-dir="n"></div>`;
            handlesHtml += `<div class="resize-handle resize-handle-s" data-dir="s"></div>`;
        }
        if (adjustable === 'both' || adjustable === 'width-depth-select') {
            handlesHtml += `<div class="resize-handle resize-handle-nw" data-dir="nw"></div>`;
            handlesHtml += `<div class="resize-handle resize-handle-ne" data-dir="ne"></div>`;
            handlesHtml += `<div class="resize-handle resize-handle-sw" data-dir="sw"></div>`;
            handlesHtml += `<div class="resize-handle resize-handle-se" data-dir="se"></div>`;
        }
        handlesHtml += `<div class="rotate-handle" data-dir="rotate" title="拖曳旋轉">↻</div>`;
    }

    el.innerHTML = `
        ${svgContent}
        ${handlesHtml}
        <div class="size-label">${cabinetSizeLabel(cab)}</div>
        ${isCeilingBeamCab(cab) ? '<div class="beam-hit beam-hit-n"></div><div class="beam-hit beam-hit-s"></div><div class="beam-hit beam-hit-e"></div><div class="beam-hit beam-hit-w"></div>' : ''}
    `;

    // 綁定元件拖曳事件
    el.onmousedown = (e) => startCabDrag(e, cab);
    el.querySelectorAll('.beam-hit').forEach((hit) => {
        hit.addEventListener('mousedown', (e) => startCabDrag(e, cab));
    });

    // 綁定拉伸控點事件
    const handles = el.querySelectorAll('.resize-handle');
    handles.forEach(handle => {
        handle.addEventListener('mousedown', (e) => {
            const direction = handle.dataset.dir;
            dbgLog(`[Resize] Start resizing cab ${cab.id}, direction: ${direction}`);
            startResize(cab.id, e, direction);
        });
    });
    el.querySelector('.rotate-handle')?.addEventListener('mousedown', (e) => startRotateDrag(e, cab));

    canvas.appendChild(el);
    if (selectedCabIds.has(cab.id)) {
        el.classList.add('selected');
    }
}

function getLayoutGroupMembers(cab) {
    if (!cab?.layoutGroupId) return [cab];
    return placedCabinets.filter((c) => c.layoutGroupId === cab.layoutGroupId);
}

function selectionIsSingleGroup() {
    const selected = getSelectedCabinetObjects();
    if (selected.length < 2) return false;
    const gid = selected[0].layoutGroupId;
    if (!gid) return false;
    if (!selected.every((cab) => cab.layoutGroupId === gid)) return false;
    return getLayoutGroupMembers(selected[0]).length === selected.length;
}

function updateLayoutGroupFrame() {
    const world = document.getElementById('lp-world');
    if (!world) return;
    let frame = document.getElementById('lp-group-frame');
    if (!selectionIsSingleGroup()) {
        frame?.remove();
        return;
    }
    const members = getSelectedCabinetObjects();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    members.forEach((cab) => {
        minX = Math.min(minX, cab.x);
        minY = Math.min(minY, cab.y);
        maxX = Math.max(maxX, cab.x + cab.currentW);
        maxY = Math.max(maxY, cab.y + cab.currentH);
    });
    if (!frame) {
        frame = document.createElement('div');
        frame.id = 'lp-group-frame';
        frame.innerHTML = '<span></span>';
        world.appendChild(frame);
    }
    const pad = 8;
    frame.style.left = `${minX - pad}px`;
    frame.style.top = `${minY - pad}px`;
    frame.style.width = `${Math.max(8, maxX - minX + pad * 2)}px`;
    frame.style.height = `${Math.max(8, maxY - minY + pad * 2)}px`;
    const badge = frame.querySelector('span');
    if (badge) badge.textContent = `群組 (${members.length})`;
}

let marqueeState = null;
let marqueeSuppressClick = false;

function ensureMarqueeEl() {
    let el = document.getElementById('lp-marquee');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'lp-marquee';
    el.hidden = true;
    document.getElementById('canvas-wrapper')?.appendChild(el);
    return el;
}

function startMarquee(e) {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper) return;
    marqueeState = {
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
    };
    const el = ensureMarqueeEl();
    el.hidden = true;
}

function updateMarquee(e) {
    if (!marqueeState) return;
    marqueeState.x = e.clientX;
    marqueeState.y = e.clientY;
    if (Math.hypot(marqueeState.x - marqueeState.startX, marqueeState.y - marqueeState.startY) > 4) {
        marqueeState.moved = true;
    }
    if (!marqueeState.moved) return;
    const wrapper = document.getElementById('canvas-wrapper');
    const rect = wrapper.getBoundingClientRect();
    const el = ensureMarqueeEl();
    const left = Math.min(marqueeState.startX, marqueeState.x) - rect.left;
    const top = Math.min(marqueeState.startY, marqueeState.y) - rect.top;
    el.hidden = false;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${Math.abs(marqueeState.x - marqueeState.startX)}px`;
    el.style.height = `${Math.abs(marqueeState.y - marqueeState.startY)}px`;
}

function finishMarquee() {
    if (!marqueeState) return;
    const state = marqueeState;
    marqueeState = null;
    const el = document.getElementById('lp-marquee');
    if (el) el.hidden = true;
    if (!state.moved) return;
    marqueeSuppressClick = true;
    const world = document.getElementById('lp-world');
    const worldRect = world.getBoundingClientRect();
    const size = getWorkspaceCanvasPx();
    const toCanvas = (clientX, clientY) => ({
        x: ((clientX - worldRect.left) / Math.max(worldRect.width, 1)) * size,
        y: ((clientY - worldRect.top) / Math.max(worldRect.height, 1)) * size,
    });
    const a = toCanvas(state.startX, state.startY);
    const b = toCanvas(state.x, state.y);
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    const ids = placedCabinets
        .filter((cab) => isLayerGroupVisible(cab.data?.group || '未分類'))
        .filter((cab) => {
            const cx = cab.x + cab.currentW / 2;
            const cy = cab.y + cab.currentH / 2;
            return cx >= minX && cx <= maxX && cy >= minY && cy <= maxY;
        })
        .map((cab) => cab.id);
    if (!ids.length) {
        deselectAll();
        return;
    }
    setCabinetSelection(ids, ids[ids.length - 1]);
    refreshSelectedCabinetPanel(selectedCabId);
    notifyStudioUi();
}

function handleGroupShortcutKeydown(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (!shortcutMatches(e, 'KeyG', 'g')) return;
    if (isEditableTextTarget(e.target) || isEditableTextTarget(document.activeElement)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) ungroupSelectedCabinets();
    else groupSelectedCabinets();
}

function getSelectedCabinetObjects() {
    const ids = selectedCabIds.size ? [...selectedCabIds] : (selectedCabId ? [selectedCabId] : []);
    return ids
        .map((id) => placedCabinets.find((c) => c.id === id))
        .filter(Boolean);
}

function syncCabinetSelectionClasses() {
    document.querySelectorAll('.placed-cabinet').forEach((el) => {
        el.classList.toggle('selected', selectedCabIds.has(el.id));
    });
}

function expandIdsToLayoutGroups(ids) {
    const expanded = new Set(ids);
    for (const id of ids) {
        const cab = placedCabinets.find((c) => c.id === id);
        if (!cab?.layoutGroupId) continue;
        for (const member of getLayoutGroupMembers(cab)) {
            expanded.add(member.id);
        }
    }
    return expanded;
}

function setCabinetSelection(ids, primaryId = null) {
    selectedCabIds = expandIdsToLayoutGroups(ids);
    selectedCabId = primaryId && selectedCabIds.has(primaryId)
        ? primaryId
        : (selectedCabIds.size ? [...selectedCabIds][0] : null);
    syncCabinetSelectionClasses();
}

function toggleCabinetInSelection(id) {
    const cab = placedCabinets.find((c) => c.id === id);
    if (!cab) return;
    if (cab.layoutGroupId) {
        const memberIds = getLayoutGroupMembers(cab).map((c) => c.id);
        const allSelected = memberIds.every((mid) => selectedCabIds.has(mid));
        if (allSelected) {
            memberIds.forEach((mid) => selectedCabIds.delete(mid));
        } else {
            memberIds.forEach((mid) => selectedCabIds.add(mid));
        }
    } else if (selectedCabIds.has(id)) {
        selectedCabIds.delete(id);
    } else {
        selectedCabIds.add(id);
    }
    selectedCabId = selectedCabIds.has(id) ? id : ([...selectedCabIds][0] || null);
    syncCabinetSelectionClasses();
    updateLayoutGroupFrame();
    if (selectedCabId) {
        refreshSelectedCabinetPanel(selectedCabId);
    } else {
        document.getElementById('selected-info').style.display = 'none';
        notifyStudioUi();
    }
}

function refreshSelectedCabinetPanel(id) {
    const cab = placedCabinets.find((c) => c.id === id);
    if (!cab) return;
    const count = getSelectedCabinetObjects().length;
    document.getElementById('selected-info').style.display = 'block';
    document.getElementById('selected-name').style.display = 'block';
    const nameInput = document.getElementById('selected-name-input');
    if (nameInput) nameInput.style.display = 'none';
    document.getElementById('selected-group-input').value = cab.data.group || '未分類';
    const nameEl = document.getElementById('selected-name');
    nameEl.innerText = count > 1 ? `${sanitizeFixtureDisplayName(cab.data.name)} 等 ${count} 件` : sanitizeFixtureDisplayName(cab.data.name);
    document.getElementById('selected-width').value = cab.currentW;
    document.getElementById('selected-height').value = cab.currentH;
    document.getElementById('selected-size-inputs').style.display = count === 1 ? 'grid' : 'none';
    document.getElementById('selected-cab-actions').style.display = 'flex';
    const groupBtn = document.getElementById('selected-group-btn');
    const ungroupBtn = document.getElementById('selected-ungroup-btn');
    if (groupBtn) groupBtn.style.display = count >= 2 ? 'flex' : 'none';
    if (ungroupBtn) {
        const hasGroup = getSelectedCabinetObjects().some((c) => c.layoutGroupId);
        ungroupBtn.style.display = hasGroup ? 'flex' : 'none';
    }
}

function cabPlanImage(cab) {
    const img = String(cab?.data?.img || '').trim();
    const name = String(cab?.data?.name || '');
    const finish = cab?.finish || cab?.data?.finish || '';
    const preferGlyph = (/L型沙發|圓|盆栽|地毯|格柵|屏風|床|燈|鏡|掛畫|冷氣|油煙|E8891|E3625A/.test(name) && !/床頭|床尾/.test(name))
        || isTanxinOpeningCatalogItem(cab?.data || { name });
    const tint = (svg) => (finish && String(svg || '').trim().startsWith('<svg') ? recolorPlanSvg(svg, finish) : svg);
    if (img && !preferGlyph) return tint(img);
    if (cab?.data?.isWall) return '';
    if (img.startsWith('<svg') && !preferGlyph) return tint(img);
    if (/吊圖軌|沙發背牆|藝術塗料造型牆/.test(name)) {
        const w = Math.max(12, cab.currentW || cab.data?.width || 200);
        const d = Math.max(4, cab.currentH || cab.data?.depth || 6);
        const rail = /吊圖軌/.test(name);
        const label = rail ? '吊圖軌' : (/藝術塗料造型牆/.test(name) ? '藝術塗料' : '沙發背牆');
        const fill = rail ? 'rgba(198,180,138,0.28)' : 'rgba(217,195,164,0.55)';
        const stroke = rail ? '#8a7344' : '#8a6a48';
        return tint(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${d}" width="100%" height="100%" preserveAspectRatio="none"><rect x="0.6" y="0.6" width="${w - 1.2}" height="${d - 1.2}" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>${rail ? `<line x1="4" y1="${d * 0.5}" x2="${w - 4}" y2="${d * 0.5}" stroke="${stroke}" stroke-width="1.2"/>` : ''}<text x="${w / 2}" y="${d * 0.72}" text-anchor="middle" font-size="${Math.max(3.2, Math.min(6, d * 0.55))}" fill="#3f3428">${label}</text></svg>`);
    }
    if (isCeilingBeamCab(cab)) {
        const w = Math.max(8, cab.currentW || cab.data?.width || 180);
        const d = Math.max(8, cab.currentH || cab.data?.depth || 40);
        const curved = !!(cab.curvedSoffit || cab.data?.curvedSoffit);
        const rx = curved ? Math.min(10, d / 2) : 1;
        return tint(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${d}" width="100%" height="100%" preserveAspectRatio="none"><rect x="1" y="1" width="${w - 2}" height="${d - 2}" rx="${rx}" fill="rgba(100,116,139,0.16)" stroke="#64748b" stroke-width="1.6" stroke-dasharray="7 4"/></svg>`);
    }
    const openingSvg = openingPlanSymbolSvg({
        name: cab?.data?.name,
        group: cab?.data?.group,
        width: cab?.currentW || cab?.data?.width,
        depth: cab?.currentH || cab?.data?.depth,
    });
    if (openingSvg) return tint(openingSvg);
    return tint(planGlyphSvg({
        name: cab?.data?.name,
        group: cab?.data?.group,
        width: cab?.currentW || cab?.data?.width,
        depth: cab?.currentH || cab?.data?.depth,
    }));
}

function updateCabStyle(el, cab) {
    el.style.left = cab.x + 'px';
    el.style.top = cab.y + 'px';
    el.style.width = cab.currentW + 'px';
    el.style.height = cab.currentH + 'px';

    if (cab.data.isWall) {
        el.style.backgroundColor = '#374151'; // dark gray
        el.style.backgroundImage = 'none';
    } else {
        const planImg = cabPlanImage(cab);
        if (planImg && planImg.trim().startsWith('<svg')) {
            // [v9.10 修正] 若為 SVG 則不設定背景圖 (已改為 Inline 渲染)
            el.style.backgroundImage = 'none';
        } else if (cab.data.img) {
            const defaultSvgDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgs.default(cab.data.name))}`;
            const img = new Image();
            img.src = cab.data.img;
            img.onload = () => { el.style.backgroundImage = `url('${cab.data.img}')`; };
            img.onerror = () => { el.style.backgroundImage = `url("${defaultSvgDataUri}")`; };
        } else {
            el.style.backgroundImage = 'none';
            el.style.backgroundColor = '#f3f4f6';
        }
    }
    el.style.transform = `rotate(${cab.rotation}deg) scaleX(${cab.mirrored ? -1 : 1})`; // [新增] 支援鏡像
    el.style.opacity = (cab.opacity / 100);
    const finish = cab.finish || cab.data?.finish || '';
    if (finish) el.dataset.finish = finish;
    else delete el.dataset.finish;
}

/**
 * 僅更新單一元件 DOM（寬高／標籤／碰撞外框），避免 renderAllCabinets 整批重繪造成右側尺寸輸入框失焦或選取「跳掉」。
 */
function applyCabinetVisualUpdate(cab) {
    const el = document.getElementById(cab.id);
    if (!el) {
        renderAllCabinets();
        return;
    }
    updateCabStyle(el, cab);
    const label = el.querySelector('.size-label');
    if (label) {
        label.textContent = cabinetSizeLabel(cab);
    }
    if (checkCollision(cab, cab.id)) {
        el.classList.add('collision-warning');
    } else {
        el.classList.remove('collision-warning');
    }
}


function handleGlobalClick(e) {
    // [v9.2 修正] 防止因 DOM 元素被移除導致的誤判 (例如點擊 "新增自訂項目" 按鈕後該按鈕被重繪移除)
    // 如果點擊的目標已經不在文件中，視為有效操作，不觸發取消選取
    if (!document.body.contains(e.target)) return;

    // [新增] 如果正在繪圖模式，則處理點擊事件
    if (isDrawing && e.target.closest('#design-canvas')) {
        // handleDrawingClick(e); // [修正] 避免與 canvas click 事件重複觸發導致產生雙重點
        return; // 阻止取消選取等其他點擊事件
    }
    // 點右側內容面板或牆長編輯器時保留選取，才能改牆厚與牆長。
    const editingWallChrome = e.target.closest('#right-rail')
        || e.target.closest('#ux-wall-length-editor')
        || e.target.closest('.ux-wall-dim');
    if (!editingWallChrome && !e.target.closest('polygon') && !e.target.closest('path')) {
        deselectAllAreas();
    }

    // [修正] 增加對 annotation-layer 的檢查
    if (marqueeSuppressClick) {
        marqueeSuppressClick = false;
        return;
    }
    if (!e.target.closest('.placed-cabinet') && !e.target.closest('#annotation-layer') && !e.target.closest('.floating-window') && !e.target.closest('.modal') && !e.target.closest('#minimized-bar') && !e.target.closest('#canvas-header') && !e.target.closest('#ux-topbar') && !e.target.closest('#ux-quick-actions') && !e.target.closest('#ux-camera-bar') && !e.target.closest('#ux-more-menu') && !e.target.closest('#lp-3d-overlay') && !e.target.closest('#left-rail') && !e.target.closest('#right-rail') && !e.target.closest('#ux-status-bar') && !e.target.closest('#ux-icon-rail')) {
        deselectAll();
        deselectAllAnnotations(); // [新增]
    }
}

// [v9.5 新增] 統一渲染副屬性面板的函式 (供 selectCabinet 與 selectArea 共用)
function renderAddonsPanel(targetId) {
    const container = document.getElementById('selected-addons');
    if (!container) return;
    container.innerHTML = '';

    let target = placedCabinets.find(c => c.id === targetId);
    let isArea = false;
    if (!target) {
        target = drawnAreas.find(a => a.id === targetId);
        isArea = true;
    }
    // [新增] 支援標註
    if (!target) {
        target = placedAnnotations.find(a => a.id === targetId);
    }
    if (!target) return;

    // 1. Sheet 定義的副屬性 (預設副屬性)
    let sheetAddons = [];
    let sheetAddonQtys = target.addons || [];
    let updateFuncName = '';

    if (isArea) {
        if (target.linkedComponent && target.linkedComponent.addonsConfig) {
            sheetAddons = target.linkedComponent.addonsConfig;
        }
        updateFuncName = 'window.updateAreaAddon';
    } else {
        if (target.data && target.data.addonsConfig) {
            sheetAddons = target.data.addonsConfig;
        }
        updateFuncName = 'window.updateCabinetAddon';
    }

    if (sheetAddons.length > 0) {
        sheetAddons.forEach((addon, idx) => {
            const row = document.createElement('div');
            row.className = 'flex justify-between items-center mb-2';
            row.innerHTML = `
                <span class="text-xs text-gray-600">${addon.name} ($${addon.price}/${addon.unit})</span>
                <input type="number" min="0" value="${sheetAddonQtys[idx] || 0}" class="w-12 text-xs border rounded text-center" onchange="${updateFuncName}('${target.id}', ${idx}, this.value)">
            `;
            container.appendChild(row);
        });
    }

    // 2. 自訂副屬性
    if (target.customAddons && target.customAddons.length > 0) {
        // 分隔線
        if (sheetAddons.length > 0) {
            const sep = document.createElement('div');
            sep.className = 'border-t border-gray-100 my-2';
            container.appendChild(sep);
        }

        // Header - [v9.7] 統一使用標準元件的簡潔版面 (移除分類欄位)
        const header = document.createElement('div');
        header.className = 'flex gap-1 mb-1 text-[10px] text-gray-500 font-bold';
        header.innerHTML = `
            <div class="flex-1 pl-1">項目</div>
            <div class="w-12 text-center">單位</div>
            <div class="w-16 text-right">單價</div>
            <div class="w-12 text-center">數量</div>
            <div class="w-5"></div>
        `;
        container.appendChild(header);

        // Datalists (共用 ID)
        const datalistUnit = document.createElement('datalist');
        datalistUnit.id = 'unit-options-shared';
        datalistUnit.innerHTML = `<option value="式"><option value="坪"><option value="尺"><option value="才"><option value="公分"><option value="口"><option value="個"><option value="組">`;
        container.appendChild(datalistUnit);

        target.customAddons.forEach((addon, idx) => {
            const row = document.createElement('div');
            row.className = 'flex gap-1 mb-1 items-center';
            
            // [修正] 針對標註的第一個項目(基本費用)，隱藏名稱輸入與刪除按鈕
            const isAnno = target.id.startsWith('anno-');
            let nameInputHtml = '';
            let deleteBtnHtml = '';

            if (isAnno && idx === 0) {
                nameInputHtml = `<div class="flex-1 text-xs border-0 p-1 text-gray-500 font-bold">主項目計價</div>`;
                deleteBtnHtml = `<div class="w-5"></div>`; // 佔位但不顯示刪除鈕
            } else {
                nameInputHtml = `<input type="text" value="${addon.name}" class="flex-1 text-xs border rounded p-1 min-w-0" placeholder="名稱" onchange="window.updateCustomAddon('${target.id}', ${idx}, 'name', this.value)">`;
                deleteBtnHtml = `<button class="w-5 text-red-500 hover:text-red-700 flex justify-center items-center" onclick="window.removeCustomAddon('${target.id}', ${idx})">×</button>`;
            }

            row.innerHTML = `
                ${nameInputHtml}
                <input type="text" value="${addon.unit}" list="unit-options-shared" class="w-12 text-xs border rounded p-1 text-center px-0" placeholder="式" onchange="window.updateCustomAddon('${target.id}', ${idx}, 'unit', this.value)">
                <input type="number" value="${addon.price}" step="100" class="w-16 text-xs border rounded p-1 text-right px-0" placeholder="0" onchange="window.updateCustomAddon('${target.id}', ${idx}, 'price', this.value)">
                <input type="number" value="${addon.qty}" class="w-12 text-xs border rounded p-1 text-center px-0" placeholder="1" onchange="window.updateCustomAddon('${target.id}', ${idx}, 'qty', this.value)">
                ${deleteBtnHtml}
            `;
            container.appendChild(row);
        });
    }

    // 3. Add Button
    const addBtn = document.createElement('button');
    addBtn.className = 'w-full mt-2 py-1 text-xs bg-blue-50 text-blue-600 rounded hover:bg-blue-100 border border-dashed border-blue-300 transition-colors flex justify-center items-center';
    addBtn.innerHTML = '<span class="text-lg leading-none mr-1">+</span> 新增自訂項目';
    addBtn.onclick = () => window.addCustomAddon(target.id);
    container.appendChild(addBtn);

    container.style.display = 'block';
}

function selectCabinet(id, options = {}) {
    const { additive = false } = options;
    if (!additive) {
        if (selectedCabId !== id || selectedCabIds.size !== expandIdsToLayoutGroups([id]).size) {
            deselectAllAreas();
            deselectAllAnnotations();
        }
        setCabinetSelection([id], id);
    } else {
        toggleCabinetInSelection(id);
        notifyStudioUi();
        return;
    }

    const cab = placedCabinets.find(c => c.id === id);
    if (cab) {
        refreshSelectedCabinetPanel(id);
        
        // [修正] 恢復顯示名稱文字，隱藏輸入框 (避免從標註切換過來時殘留)
        document.getElementById('selected-name').style.display = 'block';
        const nameInput = document.getElementById('selected-name-input');
        if (nameInput) nameInput.style.display = 'none';

        const selectionCount = getSelectedCabinetObjects().length;

        let priceText = '此項目不計價';
        if (cab.data.pricingType !== 'none' && typeof cab.data.unitPrice === 'number') {
            const price = calculatePrice(cab);
            priceText = `單價: $${cab.data.unitPrice.toLocaleString()} `;
            if (cab.data.pricingType === 'width') {
                priceText += `/ 尺 | 總價: $${price.toLocaleString()}`;
            } else if (cab.data.pricingType === 'cai' || cab.data.pricingType === 'area') {
                priceText += `/ 才 | 總價: $${price.toLocaleString()}`;
            } else if (cab.data.pricingType === 'cm') {
                priceText += `/ cm | 總價: $${price.toLocaleString()}`;
            } else if (cab.data.pricingType === 'fixed' || cab.data.pricingType === 'number') {
                priceText = `總價: $${price.toLocaleString()}`;
            }
        }
        document.getElementById('selected-price').innerText = priceText;

        const model3dSel = document.getElementById('selected-model3d-kind');
        if (model3dSel) model3dSel.value = cab.model3dKind || 'auto';

        document.getElementById('opacity-slider').value = cab.opacity;
        document.getElementById('opacity-value').innerText = cab.opacity + '%';
        document.getElementById('opacity-slider').parentElement.style.display = 'block'; // [v6.0 UX優化] 確保透明度滑桿可見
        document.getElementById('note-input').parentElement.style.display = 'block'; // [v6.0 UX優化] 確保備註欄可見
        document.getElementById('note-input').value = cab.note || '';
        document.getElementById('selected-cab-actions').style.display = 'flex'; // [您的要求] 顯示元件操作按鈕

        // [修改] 顯示/隱藏才數輸入框
        const caiWrapper = document.getElementById('selected-cai-wrapper');
        if (cab.data.pricingType === 'cai') {
            caiWrapper.style.display = 'block';
            // 使用已儲存的才數
            document.getElementById('selected-cai-qty').value = cab.caiQty || 0;
        } else {
            caiWrapper.style.display = 'none';
        }

        const addonContainer = document.getElementById('selected-addons');
        if (addonContainer) {
            if (selectionCount > 1) {
                addonContainer.style.display = 'none';
            } else {
                addonContainer.innerHTML = '';
                renderAddonsPanel(cab.id);
                addonContainer.style.display = 'block';
            }
        }
        notifyStudioUi();
    }
}

// [新增] 選取工程標註
function selectAnnotation(id) {
    if (selectedCabId !== id) {
        deselectAll();
        deselectAllAreas();
    }
    selectedCabIds = new Set();
    // 這裡我們借用 selectedCabId 來儲存選取的標註 ID，因為 UI 共用
    selectedCabId = id; 
    renderAllAnnotations(); // 重繪以顯示選取狀態

    const anno = placedAnnotations.find(a => a.id === id);
    if (anno) {
        document.getElementById('selected-info').style.display = 'block';
        
        // [修正] 標註支援修改名稱：隱藏文字，顯示輸入框
        document.getElementById('selected-name').style.display = 'none';
        let nameInput = document.getElementById('selected-name-input');
        if (!nameInput) {
            nameInput = document.createElement('input');
            nameInput.id = 'selected-name-input';
            nameInput.className = 'w-full text-sm border rounded p-1 font-bold mb-1';
            const pName = document.getElementById('selected-name');
            pName.parentNode.insertBefore(nameInput, pName);
            nameInput.addEventListener('input', (e) => {
                const currentAnno = placedAnnotations.find(a => a.id === selectedCabId);
                if (currentAnno) {
                    currentAnno.data.name = e.target.value;
                    renderAllAnnotations();
                    updateQuotation(); // 名稱改變可能影響分組
                    saveState();
                }
            });
        }
        nameInput.style.display = 'block';
        nameInput.value = anno.data.name;

        // [新增] 載入分類群組
        document.getElementById('selected-group-input').value = anno.data.group || '其他工程';

        // 標註通常不需要尺寸輸入，隱藏之
        document.getElementById('selected-size-inputs').style.display = 'none';
        document.getElementById('selected-cai-wrapper').style.display = 'none';

        // 顯示價格
        let priceText = '此項目不計價';
        const totalPrice = calculatePrice(anno);
        if (totalPrice > 0) {
            priceText = `總價: $${totalPrice.toLocaleString()}`;
        }
        document.getElementById('selected-price').innerText = priceText;

        // 隱藏透明度，顯示備註
        document.getElementById('opacity-slider').parentElement.style.display = 'none';
        document.getElementById('note-input').parentElement.style.display = 'block';
        document.getElementById('note-input').value = anno.note || '';
        
        // 顯示刪除按鈕，隱藏其他變形按鈕
        document.getElementById('selected-cab-actions').style.display = 'flex';
        // 隱藏旋轉、鏡像等不適用於標註的按鈕
        ['selected-rotate-btn', 'selected-mirror-btn', 'selected-layer-up-btn', 'selected-layer-down-btn'].forEach(btnId => {
            document.getElementById(btnId).style.display = 'none';
        });

        // 渲染副屬性
        const addonContainer = document.getElementById('selected-addons');
        if (addonContainer) {
            addonContainer.innerHTML = '';
            renderAddonsPanel(anno.id);
            addonContainer.style.display = 'block';
        }
    }
}

function deselectAll() {
    selectedCabId = null;
    selectedCabIds = new Set();
    document.querySelectorAll('.placed-cabinet.selected').forEach(e => e.classList.remove('selected'));
    updateLayoutGroupFrame();
    document.getElementById('selected-info').style.display = 'none';
    document.getElementById('selected-size-inputs').style.display = 'none';
    // [修改] 隱藏才數輸入框
    document.getElementById('selected-cai-wrapper').style.display = 'none';
    // 清空副屬性區
    const addonContainer = document.getElementById('selected-addons');
    if (addonContainer) addonContainer.style.display = 'none';
    document.getElementById('selected-cab-actions').style.display = 'none'; // [您的要求] 隱藏元件操作按鈕
    notifyStudioUi();
    
    // [修正] 恢復名稱顯示狀態
    document.getElementById('selected-name').style.display = 'block';
    const nameInput = document.getElementById('selected-name-input');
    if (nameInput) nameInput.style.display = 'none';

    // 恢復所有按鈕顯示 (因為 selectAnnotation 可能隱藏了部分)
    ['selected-rotate-btn', 'selected-mirror-btn', 'selected-layer-up-btn', 'selected-layer-down-btn'].forEach(btnId => {
        const btn = document.getElementById(btnId);
        if(btn) btn.style.display = 'flex';
    });
}

// [新增] 取消選取所有標註
function deselectAllAnnotations() {
    // 由於我們共用 selectedCabId，deselectAll 已經處理了 ID 清空
    // 這裡主要負責重繪以移除視覺選取效果
    renderAllAnnotations();
}

function updateOpacity(value) {
    if (!selectedCabId) return;
    const cab = placedCabinets.find(c => c.id === selectedCabId);
    if (cab) {
        cab.opacity = parseInt(value);
        updateCabStyle(document.getElementById(cab.id), cab);
        saveState(); // [您的要求] 儲存狀態
        document.getElementById('opacity-value').innerText = value + '%';
    }
}

function updateNote() {
    // [修正] 修正備註儲存邏輯，確保標註也能正確儲存
    const noteValue = document.getElementById('note-input').value;
    if (selectedCabId) {
        const cab = placedCabinets.find(c => c.id === selectedCabId);
        if (cab) {
            cab.note = noteValue;
            saveState(); // [您的要求] 儲存狀態
            return;
        }
        // [修正] 若找不到 cabinet，嘗試找 annotation
        const anno = placedAnnotations.find(a => a.id === selectedCabId);
        if (anno) {
            anno.note = noteValue;
            saveState();
            return;
        }
    } 
    
    if (selectedAreaId) {
        const area = drawnAreas.find(a => a.id === selectedAreaId);
        if (area) {
            area.note = noteValue;
            renderAllDrawnAreas(); // [v4.0 新增] 更新備註後，立即重繪以顯示標籤
            saveState(); // [您的要求] 儲存狀態
        }
    }
}

// [新增] 更新分類群組
function updateSelectedGroup() {
    const val = document.getElementById('selected-group-input').value;
    if (selectedCabId) {
        const cab = placedCabinets.find(c => c.id === selectedCabId);
        if (cab) {
            cab.data.group = val;
        } else {
            const anno = placedAnnotations.find(a => a.id === selectedCabId);
            if (anno) {
                anno.data.group = val;
            }
        }
    } else if (selectedAreaId) {
        const area = drawnAreas.find(a => a.id === selectedAreaId);
        if (area) {
            if (!area.linkedComponent) area.linkedComponent = {};
            area.linkedComponent.group = val;
        }
    }
    saveState();
    updateQuotation();
    renderLayerVisibilityPanel();
    applyLayerVisibilityRefresh();
}

function isEditableTextTarget(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag !== 'INPUT') return false;
    const type = String(el.getAttribute('type') || 'text').toLowerCase();
    // 數字、滑桿、勾選改完後，Ctrl+Z 要復原版面操作；純文字欄才保留原生文字復原。
    return ['text', 'search', 'url', 'tel', 'email', 'password'].includes(type);
}

function commitFocusedLayoutControl() {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return;
    if (isEditableTextTarget(el)) return;
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT') el.blur();
}

function shortcutMatches(e, code, letter) {
    return e.code === code || String(e.key || '').toLowerCase() === letter;
}

function isUndoShortcut(e) {
    return !!(e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && shortcutMatches(e, 'KeyZ', 'z');
}

function isRedoShortcut(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
    if (!e.shiftKey && shortcutMatches(e, 'KeyY', 'y')) return true;
    return !!e.shiftKey && shortcutMatches(e, 'KeyZ', 'z');
}

function releaseTransientFocus() {
    const el = document.activeElement;
    if (!el || el === document.body) return;
    if (el.tagName === 'BUTTON' || el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.isContentEditable) {
        el.blur();
    }
}

function handleUndoRedoKeydown(e) {
    if (!isUndoShortcut(e) && !isRedoShortcut(e)) return;
    if (isEditableTextTarget(e.target) || isEditableTextTarget(document.activeElement)) return;
    e.preventDefault();
    e.stopPropagation();
    commitFocusedLayoutControl();
    if (isUndoShortcut(e) && isDrawing && currentDrawingType === 'wall') {
        undoLastWallSegment();
        return;
    }
    if (isUndoShortcut(e)) undo();
    else redo();
}

function handleKeyDown(e) {
    // [安全修正] 確保 e.key 存在，避免在某些特殊輸入狀態下 (如 IME) 導致 undefined 錯誤
    if (!e.key) return;

    // 雙視窗時 3D 仍開啟，繪圖 Esc / Enter 必須先處理，避免被 3D 快捷鍵吃掉
    if (e.key === 'Escape' && isDrawing) {
        e.preventDefault();
        if (currentDrawingType === 'wall') finishWallChain();
        else if (currentDrawingPoints.length >= 3) finishDrawing();
        else cancelDrawing();
        lp3dViewer?.restoreOrbitInteraction?.();
        notifyStudioUi();
        return;
    }
    if (e.key === 'Enter' && isDrawing) {
        e.preventDefault();
        if (currentDrawingType === 'wall') finishWallChain();
        else finishDrawing();
        lp3dViewer?.restoreOrbitInteraction?.();
        notifyStudioUi();
        return;
    }
    if (isUndoShortcut(e) && isDrawing && currentDrawingType === 'wall') {
        e.preventDefault();
        e.stopPropagation();
        undoLastWallSegment();
        return;
    }
    if (e.key === 'Escape' && pendingOpeningKind) {
        e.preventDefault();
        pendingOpeningKind = null;
        lp3dViewer?.restoreOrbitInteraction?.();
        notifyStudioUi();
        return;
    }
    if (e.key === 'Escape' && (structureTool || structureDraft)) {
        e.preventDefault();
        cancelStructureTool();
        notifyStudioUi();
        return;
    }

    if (lp3dMode) {
        if (e.key === 'Escape') {
            e.preventDefault();
            if (document.body.classList.contains('lp-3d-walk')) {
                lp3dViewer?.setViewMode?.('orbit');
                document.body.classList.remove('lp-3d-walk');
            } else {
                deselectAll();
            }
            lp3dViewer?.restoreOrbitInteraction?.();
            notifyStudioUi();
        }
        const typingEl = e.target;
        const typing = typingEl && (typingEl.tagName === 'INPUT' || typingEl.tagName === 'TEXTAREA' || typingEl.tagName === 'SELECT' || typingEl.isContentEditable);
        if (!typing && (e.key === 'Delete' || e.key === 'Backspace') && selectedCabId) {
            e.preventDefault();
            deleteSelectedCabinets();
        }
        return;
    }
    if (e.code === 'Space') {
        const formEl = e.target;
        const typing = formEl && (formEl.tagName === 'INPUT' || formEl.tagName === 'TEXTAREA' || formEl.tagName === 'SELECT' || formEl.isContentEditable);
        if (!typing) {
            e.preventDefault();
            spacePanHeld = true;
            document.body.classList.add('ux-space-pan');
        }
    }
    if (e.key === 'Escape') {
        pendingOpeningKind = null;
        closeWallLengthEditor();
        deselectAll();
        deselectAllAreas();
        lp3dViewer?.restoreOrbitInteraction?.();
        notifyStudioUi();
        return;
    }
    if (e.key === 'Enter' && wallLengthEdit) {
        e.preventDefault();
        applyWallLengthEdit();
        return;
    }
    // [新增] 如果正在繪圖，按下 'Enter' 鍵完成繪製
    if (e.key === 'Enter' && isDrawing) {
        e.preventDefault();
        finishDrawing();
        return;
    }

    const formEl = e.target;
    if (formEl && (formEl.tagName === 'INPUT' || formEl.tagName === 'TEXTAREA' || formEl.tagName === 'SELECT' || formEl.isContentEditable)) {
        return;
    }

    // 復原／重做由 capture 監聽處理，這裡只擋住後續快捷鍵誤觸。
    if (isUndoShortcut(e) || isRedoShortcut(e)) {
        e.preventDefault();
        return;
    }

    if ((e.ctrlKey || e.metaKey) && shortcutMatches(e, 'KeyG', 'g')) {
        e.preventDefault();
        return;
    }

    // [您的要求] 複製功能 (Ctrl+D)
    if (e.ctrlKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelectedCab();
        return;
    }
    
    // [新增] 鏡像功能 (M)
    if (e.key.toLowerCase() === 'm' && !e.ctrlKey) {
        e.preventDefault();
        mirrorSelectedCab();
        return;
    }

    // [新增] 如果選取了區域，按下 'D' 鍵刪除
    if (selectedAreaId && (e.key.toLowerCase() === 'd' || e.key === 'Delete')) { // [您的要求] 增加 Delete 鍵支援
        e.preventDefault();
        deleteArea(selectedAreaId);
        return;
    }

    // [您的要求] 複製功能 (Ctrl+C)
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        if (selectedCabId) {
            e.preventDefault();
            const cab = placedCabinets.find(c => c.id === selectedCabId);
            if (cab) {
                clipboardCab = JSON.parse(JSON.stringify(cab));
                showGlobalNotification('已複製元件', 1000, 'info');
            }
        }
        return;
    }

    // [新增] 刪除標註
    const selectedAnno = placedAnnotations.find(a => a.id === selectedCabId);
    if (selectedAnno && (e.key.toLowerCase() === 'd' || e.key === 'Delete')) {
        e.preventDefault();
        deleteAnnotation(selectedCabId);
        return;
    }

    // [您的要求] 貼上功能 (Ctrl+V)
    if (e.ctrlKey && e.key.toLowerCase() === 'v') {
        if (clipboardCab) {
            e.preventDefault();
            // 貼上時給予一點位移
            const newCab = JSON.parse(JSON.stringify(clipboardCab));
            newCab.id = `cab-${Date.now()}`;
            newCab.x += 20;
            newCab.y += 20;
            delete newCab.layoutGroupId;

            if (checkCollision(newCab)) {
                newCab.x += 20;
                newCab.y += 20;
            }

            placedCabinets.push(newCab);
            renderAllCabinets();
            selectCabinet(newCab.id);
            saveState();
            showGlobalNotification('已貼上元件', 1000, 'success');
        }
        return;
    }


    if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && !isDrawing) {
        e.preventDefault();
        fitViewToLayout();
        return;
    }

    if (isDrawing || !selectedCabId || isBgEditMode) return;
    const cab = placedCabinets.find(c => c.id === selectedCabId);
    if (!cab) return;

    // [您的要求] 圖層調整熱鍵 ([ 下移, ] 上移)
    if (e.key === ']') {
        e.preventDefault();
        moveSelectedCabLayer('up');
        return;
    }
    if (e.key === '[') {
        e.preventDefault();
        moveSelectedCabLayer('down');
        return;
    }

    if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        rotateSelectedCab();
        return;
    }
    if (e.key.toLowerCase() === 'd' || e.key === 'Delete' || e.key === 'Backspace') { // [您的要求] 增加 Delete 鍵支援
        e.preventDefault();
        deleteSelectedCabinets();
        return;
    }
    const step = e.shiftKey ? 10 : snapGridStepCm;
    let dx = 0, dy = 0;
    if (e.key === 'ArrowUp') dy = -step;
    if (e.key === 'ArrowDown') dy = step;
    if (e.key === 'ArrowLeft') dx = -step;
    if (e.key === 'ArrowRight') dx = step;
    if (dx || dy) {
        e.preventDefault();
        const targets = getSelectedCabinetObjects();
        const moveSet = targets.length ? targets : [cab];
        const snapshots = moveSet.map((c) => ({ cab: c, x: c.x, y: c.y }));
        snapshots.forEach(({ cab: c }) => {
            c.x += dx;
            c.y += dy;
        });
        const blocked = snapshots.some(({ cab: c }) => checkCollision(c, c.id));
        if (blocked) {
            snapshots.forEach(({ cab: c, x, y }) => {
                c.x = x;
                c.y = y;
            });
        } else {
            renderAllCabinets();
            saveState();
        }
    }
}

function rotateSelectedCab() {
    const targets = getSelectedCabinetObjects();
    if (!targets.length && selectedCabId) {
        const cab = placedCabinets.find((c) => c.id === selectedCabId);
        if (cab) targets.push(cab);
    }
    if (!targets.length) return;
    rotateCabinetsByDelta(targets, 90);
    renderAllCabinets();
    saveState();
}

function collectLayoutGroupsForMirror(targets) {
    const groups = new Map();
    const singles = [];
    for (const cab of targets) {
        if (cab.layoutGroupId) {
            if (!groups.has(cab.layoutGroupId)) {
                groups.set(cab.layoutGroupId, getLayoutGroupMembers(cab));
            }
        } else {
            singles.push(cab);
        }
    }
    return { groups: [...groups.values()], singles };
}

function applyGroupVerticalMirror(members) {
    const updates = mirrorCabinetsAsGroupAboutVerticalAxis(members, getVertices);
    members.forEach((cab, idx) => {
        cab.x = updates[idx].x;
        cab.y = updates[idx].y;
        cab.mirrored = updates[idx].mirrored;
        cab.rotation = updates[idx].rotation;
    });
}

// [新增] 鏡像選取的元件（群組：以外框垂直中心線鏡像整組）
function mirrorSelectedCab() {
    const targets = getSelectedCabinetObjects();
    if (!targets.length && selectedCabId) {
        const cab = placedCabinets.find((c) => c.id === selectedCabId);
        if (cab) targets.push(cab);
    }
    if (!targets.length) return;

    const { groups, singles } = collectLayoutGroupsForMirror(targets);
    for (const group of groups) {
        applyGroupVerticalMirror(group);
    }
    singles.forEach((cab) => {
        cab.mirrored = !cab.mirrored;
    });
    renderAllCabinets();
    saveState();
}

function groupSelectedCabinets() {
    const targets = getSelectedCabinetObjects();
    if (targets.length < 2) {
        showGlobalNotification('請按住 Shift 多選或拖曳框選 2 個以上元件即可群組', 2500, 'info');
        return;
    }
    const selectedIds = new Set(targets.map((c) => c.id));
    detachSelectedFromExistingLayoutGroups(placedCabinets, selectedIds);
    const groupId = createLayoutGroupId();
    targets.forEach((cab) => {
        cab.layoutGroupId = groupId;
    });
    setCabinetSelection(targets.map((c) => c.id), selectedCabId);
    refreshSelectedCabinetPanel(selectedCabId);
    updateLayoutGroupFrame();
    notifyStudioUi();
    saveState();
    showGlobalNotification(`已建立群組（${targets.length} 個元件）`, 2000, 'success');
}

function ungroupSelectedCabinets() {
    const targets = getSelectedCabinetObjects();
    if (!targets.length) return;
    const groupIds = new Set(targets.map((c) => c.layoutGroupId).filter(Boolean));
    if (!groupIds.size) {
        showGlobalNotification('目前選取的元件尚未群組', 2000, 'info');
        return;
    }
    placedCabinets.forEach((cab) => {
        if (cab.layoutGroupId && groupIds.has(cab.layoutGroupId)) {
            delete cab.layoutGroupId;
        }
    });
    if (selectedCabId) refreshSelectedCabinetPanel(selectedCabId);
    updateLayoutGroupFrame();
    notifyStudioUi();
    saveState();
    showGlobalNotification('已解散群組', 2000, 'success');
}

function getLayoutGroupPivot(cabs) {
    let sx = 0;
    let sy = 0;
    for (const cab of cabs) {
        sx += cab.x + cab.currentW / 2;
        sy += cab.y + cab.currentH / 2;
    }
    return { x: sx / cabs.length, y: sy / cabs.length };
}

function rotateCabinetsByDelta(cabs, deltaDeg) {
    if (!cabs.length) return;
    const pivot = getLayoutGroupPivot(cabs);
    for (const cab of cabs) {
        const next = rotateCabinetAroundPivot(cab, pivot.x, pivot.y, deltaDeg);
        cab.x = next.x;
        cab.y = next.y;
        cab.rotation = next.rotation;
    }
}

// [您的要求] 新增：複製選取的元件
function duplicateSelectedCab() {
    const sources = getSelectedCabinetObjects();
    if (!sources.length) return;
    const groupMap = new Map();
    const created = [];
    sources.forEach((sourceCab, index) => {
        const newCab = JSON.parse(JSON.stringify(sourceCab));
        newCab.id = `cab-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
        newCab.x += 20;
        newCab.y += 20;
        if (sourceCab.layoutGroupId) {
            if (!groupMap.has(sourceCab.layoutGroupId)) groupMap.set(sourceCab.layoutGroupId, createLayoutGroupId());
            newCab.layoutGroupId = groupMap.get(sourceCab.layoutGroupId);
        } else {
            delete newCab.layoutGroupId;
        }
        placedCabinets.push(newCab);
        created.push(newCab);
    });
    renderAllCabinets();
    setCabinetSelection(created.map((cab) => cab.id), created[0].id);
    refreshSelectedCabinetPanel(created[0].id);
    notifyStudioUi();
    saveState();
    showGlobalNotification(created.length > 1 ? `已複製 ${created.length} 個元件` : '已複製元件', 1400, 'success');
}

// [新增] 調整元件圖層順序
function moveSelectedCabLayer(direction) {
    if (!selectedCabId) return;
    const index = placedCabinets.findIndex(c => c.id === selectedCabId);
    if (index === -1) return;

    if (direction === 'up') {
        // 往後移動 (DOM 順序越後面越上層)
        if (index < placedCabinets.length - 1) {
            const temp = placedCabinets[index];
            placedCabinets[index] = placedCabinets[index + 1];
            placedCabinets[index + 1] = temp;
            renderAllCabinets();
            saveState();
        }
    } else if (direction === 'down') {
        // 往前移動
        if (index > 0) {
            const temp = placedCabinets[index];
            placedCabinets[index] = placedCabinets[index - 1];
            placedCabinets[index - 1] = temp;
            renderAllCabinets();
            saveState();
        }
    }
}

function deleteSelectedCabinets() {
    const targets = getSelectedCabinetObjects();
    if (!targets.length) {
        if (selectedCabId) deleteCabById(selectedCabId);
        return;
    }
    const idsToRemove = new Set();
    targets.forEach((cab) => {
        idsToRemove.add(cab.id);
        if (cab.layoutGroupId) {
            placedCabinets
                .filter((c) => c.layoutGroupId === cab.layoutGroupId)
                .forEach((c) => idsToRemove.add(c.id));
        }
    });
    placedCabinets = placedCabinets.filter((c) => !idsToRemove.has(c.id));
    deselectAll();
    renderAllCabinets();
    updateQuotation();
    saveState();
    renderLayerVisibilityPanel();
}

function deleteCabById(id) {
    if (!id) return;
    setCabinetSelection([id], id);
    deleteSelectedCabinets();
}

// [新增] 刪除標註
function deleteAnnotation(id) {
    placedAnnotations = placedAnnotations.filter(a => a.id !== id);
    deselectAll();
    renderAllAnnotations();
    updateQuotation();
    saveState();
    renderLayerVisibilityPanel();
}

// [v6.0 核心修正] 輔助函式：將角度轉換為弧度
function toRad(deg) {
    return deg * Math.PI / 180;
}

// [v6.0 核心修正] 輔助函式：旋轉點
function rotatePoint(x, y, cx, cy, angleDeg) {
    const rad = toRad(angleDeg);
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = x - cx;
    const dy = y - cy;
    return {
        x: cx + dx * cos - dy * sin,
        y: cy + dx * sin + dy * cos
    };
}

// [v6.1 新增] 計算兩物件間的 MTV (Minimum Translation Vector)
// 如果沒有碰撞，回傳 null
// 如果有碰撞，回傳 {x, y} 表示 cab1 需要移動多少距離才能離開 cab2
function getMTV(cab1, cab2) {
    const v1 = getVertices(cab1);
    const v2 = getVertices(cab2);
    const axes = [...getAxes(v1), ...getAxes(v2)];

    let minOverlap = Infinity;
    let smallestAxis = null;

    for (const axis of axes) {
        const p1 = project(v1, axis);
        const p2 = project(v2, axis);

        if (!overlap(p1, p2)) {
            return null; // 有分離軸，表示未碰撞
        } else {
            // 計算重疊量
            const o = Math.min(p1.max, p2.max) - Math.max(p1.min, p2.min);
            if (o < minOverlap) {
                minOverlap = o;
                smallestAxis = axis;
            }
        }
    }

    if (!smallestAxis) return null;

    // 確保推離方向是正確的 (從 cab2 推向 cab1)
    // 簡單判斷：計算兩中心點向量，看是否需反轉軸向
    const c1 = getCenter(cab1);
    const c2 = getCenter(cab2);
    const dir = { x: c1.x - c2.x, y: c1.y - c2.y };

    if (dotProduct(dir, smallestAxis) < 0) {
        smallestAxis = { x: -smallestAxis.x, y: -smallestAxis.y };
    }

    return {
        x: smallestAxis.x * minOverlap,
        y: smallestAxis.y * minOverlap
    };
}

// [v6.1 新增] 輔助函式：取得中心點
function getCenter(cab) {
    return {
        x: cab.x + cab.currentW / 2,
        y: cab.y + cab.currentH / 2
    };
}

// [v6.1 新增] 輔助函式：內積
function dotProduct(v1, v2) {
    return v1.x * v2.x + v1.y * v2.y;
}

/**
 * 處理全域滑鼠移動事件 (拖曳元件、調整大小)
 * @param {MouseEvent} e - 滑鼠事件物件
 */
function handleGlobalMove(e) {
    if (isRotatingCab && rotateDrag?.cab) {
        const rotatePoint = clientToCanvasPoint(e.clientX, e.clientY);
        const mx = rotatePoint.x;
        const my = rotatePoint.y;
        const angle = Math.atan2(my - rotateDrag.center.y, mx - rotateDrag.center.x);
        let deg = rotateDrag.startRotation + ((angle - rotateDrag.startAngle) * 180) / Math.PI;
        if (!e.altKey) deg = Math.round(deg / 15) * 15;
        rotateDrag.cab.rotation = ((deg % 360) + 360) % 360;
        const el = document.getElementById(rotateDrag.cab.id);
        if (el) updateCabStyle(el, rotateDrag.cab);
        return;
    }
    // [v8.14 修復] 拖曳時必須考慮畫布的縮放與位移，與 startCabDrag 保持一致
    const pointer = clientToCanvasPoint(e.clientX, e.clientY);
    let mouseX = pointer.x;
    let mouseY = pointer.y;

    if (isDrawing) {
        if (currentDrawingType === 'wall') {
            const resolved = resolveCurrentWallPoint(mouseX, mouseY, e.altKey);
            updateDrawingPreview({ x: resolved.x, y: resolved.y, snapped: resolved.snapped });
            return;
        }
        const resolved = resolveDrawingPointerPosition({
            x: mouseX,
            y: mouseY,
            altKey: e.altKey,
            currentDrawingPoints,
            areaVertices: drawingSnapVertices,
        });
        updateDrawingPreview({ x: resolved.x, y: resolved.y });
        return;
    }

    if (pendingWallPress && !wallDrag) {
        if (Math.hypot(e.clientX - pendingWallPress.clientX, e.clientY - pendingWallPress.clientY) < CAB_DRAG_THRESHOLD_PX) return;
        historyGesture.begin();
        wallDrag = { ...pendingWallPress, moved: true };
        pendingWallPress = null;
    }

    if (wallDrag) {
        const originAreas = wallDrag.originAreas || cloneDrawnAreas(drawnAreas);
        drawnAreas = cloneDrawnAreas(originAreas);
        const area = drawnAreas.find((item) => item.id === wallDrag.areaId);
        if (area) {
            const nextPoints = offsetWallEdge(
                wallDrag.origin,
                wallDrag.edgeIndex,
                mouseX - wallDrag.startX,
                mouseY - wallDrag.startY,
                wallSnapOptions(e),
            );
            const moves = [];
            nextPoints.forEach((point, index) => {
                const prev = wallDrag.origin[index];
                if (prev && (prev.x !== point.x || prev.y !== point.y)) {
                    moves.push({ from: { x: prev.x, y: prev.y }, to: { x: point.x, y: point.y } });
                }
            });
            drawnAreas = propagateSharedWallPoints(drawnAreas, moves);
            drawnAreas = syncMatchingAreaPoints(drawnAreas, nextPoints, wallDrag.origin);
            refreshWallPaths();
            renderAllDrawnAreas();
            if (selectedAreaId) renderVertexHandles(drawnAreas.find((item) => item.id === selectedAreaId) || area);
            const size = measureRoomSize(drawnAreas, roomHeightCm);
            const readout = document.getElementById('ux-wall-drag-readout');
            if (readout) {
                readout.hidden = false;
                readout.textContent = `${size.width} × ${size.depth} cm`;
                readout.style.left = `${e.clientX + 16}px`;
                readout.style.top = `${e.clientY + 16}px`;
            }
            scheduleLp3dRebuild();
            notifyStudioUi();
        }
        return;
    }

    if (structureDraft) {
        updateStructureDraft(mouseX, mouseY, e);
        return;
    }

    // --------------------------
    // 0. 處理標註拖曳 (Annotation)
    // --------------------------
    if (isDraggingAnnotation && currentDragAnnotationId) {
        const anno = placedAnnotations.find(a => a.id === currentDragAnnotationId);
        if (anno) {
            if (annotationDragType === 'box') {
                anno.x = mouseX - annotationDragOffset.x;
                anno.y = mouseY - annotationDragOffset.y;
            } else if (annotationDragType === 'target') {
                // 指示點直接跟隨滑鼠
                anno.targetX = mouseX;
                anno.targetY = mouseY;
            }
            renderAllAnnotations();
        }
        return; // 標註拖曳時不處理其他
    }

    // --------------------------
    // 1. 處理元件拖曳 (Move)
    // --------------------------
    if (isDraggingCab && currentDragCab) {
        if (!dragMovedPastThreshold) {
            if (Math.hypot(e.clientX - dragStartClient.x, e.clientY - dragStartClient.y) < CAB_DRAG_THRESHOLD_PX) return;
            dragMovedPastThreshold = true;
        }
        const deltaX = mouseX - dragStartMouse.x;
        const deltaY = mouseY - dragStartMouse.y;
        const dragUnits = dragGroupSnapshot || [{ cab: currentDragCab, startX: startPos.x, startY: startPos.y }];
        const dragIds = new Set(dragUnits.map((u) => u.cab.id));

        let snappedDeltaX = deltaX;
        let snappedDeltaY = deltaY;
        let proposedX = startPos.x + snappedDeltaX;
        let proposedY = startPos.y + snappedDeltaY;

        if (studioSnapEnabled && !e.shiftKey && !e.altKey) {
            const SNAP_THRESHOLD = 12;
            proposedX = startPos.x + deltaX;
            proposedY = startPos.y + deltaY;

            const shiftX = proposedX - startPos.x;
            const shiftY = proposedY - startPos.y;
            const ghostPoints = [];
            for (const unit of dragUnits) {
                const ghost = { ...unit.cab, x: unit.startX + shiftX, y: unit.startY + shiftY };
                ghostPoints.push(...getVertices(ghost));
            }
            const movingBounds = axisAlignedBoundsFromPoints(ghostPoints);
            const referenceBounds = [];
            for (const other of placedCabinets) {
                if (dragIds.has(other.id)) continue;
                referenceBounds.push(axisAlignedBoundsFromPoints(getVertices(other)));
            }
            const { dx, dy } = computeObjectSnapDelta(movingBounds, referenceBounds, SNAP_THRESHOLD);
            proposedX += dx;
            proposedY += dy;

            const wallEdges = collectWallSnapEdges(drawnAreas);
            const wallBounds = {
                minX: movingBounds.minX + dx,
                minY: movingBounds.minY + dy,
                maxX: movingBounds.maxX + dx,
                maxY: movingBounds.maxY + dy,
            };
            const wallSnap = computeWallSnapDelta(wallBounds, wallEdges, 18);
            proposedX += wallSnap.dx;
            proposedY += wallSnap.dy;
        }

        const applyShiftX = proposedX - startPos.x;
        const applyShiftY = proposedY - startPos.y;
        for (const unit of dragUnits) {
            unit.cab.x = unit.startX + applyShiftX;
            unit.cab.y = unit.startY + applyShiftY;
        }

        let totalCorrection = { x: 0, y: 0 };
        let hasCollision = false;
        for (const unit of dragUnits) {
            for (const other of placedCabinets) {
                if (dragIds.has(other.id)) continue;
                if (unit.cab.data.allowOverlap || other.data.allowOverlap) continue;
                const mtv = getMTV(unit.cab, other);
                if (mtv) {
                    hasCollision = true;
                    if (Math.abs(mtv.x) > Math.abs(totalCorrection.x) || Math.abs(mtv.y) > Math.abs(totalCorrection.y)) {
                        totalCorrection = mtv;
                    }
                }
            }
        }

        if (hasCollision) {
            for (const unit of dragUnits) {
                unit.cab.x += totalCorrection.x;
                unit.cab.y += totalCorrection.y;
            }
        }

        for (const unit of dragUnits) {
            const el = document.getElementById(unit.cab.id);
            if (!el) continue;
            updateCabStyle(el, unit.cab);
            if (checkCollision(unit.cab, unit.cab.id)) {
                el.classList.add('collision-warning');
            } else {
                el.classList.remove('collision-warning');
            }
        }
        updateWallDistanceGuides(currentDragCab);
        updateLayoutGroupFrame();
    }

    // --------------------------
    // 2. 處理元件縮放 (Resize)
    // --------------------------
    if (isResizing && resizeTarget) {
        // [v9.0] 使用原始記錄的滑鼠位置計算 delta
        const dx = e.clientX - resizeStart.checkX;
        const dy = e.clientY - resizeStart.checkY;

        // 轉換為畫布縮放後的 delta
        const safeScale = viewScale || 1.0;
        const localDx = dx / safeScale;
        const localDy = dy / safeScale;

        const geom = computeCabinetResizeGeometry({
            startX: resizeStart.x,
            startY: resizeStart.y,
            startW: resizeStart.w,
            startH: resizeStart.h,
            rotationDeg: resizeTarget.rotation,
            mirrored: !!resizeTarget.mirrored,
            direction: resizeDirection,
            localDx,
            localDy,
            adjustable: resizeTarget.data.adjustable,
        });

        resizeTarget.currentW = geom.currentW;
        resizeTarget.currentH = geom.currentH;
        resizeTarget.x = geom.x;
        resizeTarget.y = geom.y;

        // 與手動輸入寬深一致：若新尺寸會與他物重疊則維持縮放前狀態
        if (checkCollision(resizeTarget, resizeTarget.id)) {
            resizeTarget.x = resizeStart.x;
            resizeTarget.y = resizeStart.y;
            resizeTarget.currentW = resizeStart.w;
            resizeTarget.currentH = resizeStart.h;
        }

        const el = document.getElementById(resizeTarget.id);
        updateCabStyle(el, resizeTarget);
        el.querySelector('.size-label').innerText = cabinetSizeLabel(resizeTarget);
        if (isCeilingBeamCab(resizeTarget) || isStructuralColumnCab(resizeTarget)) {
            const readout = document.getElementById('ux-wall-drag-readout');
            if (readout) {
                readout.hidden = false;
                readout.textContent = isCeilingBeamCab(resizeTarget)
                    ? cabinetSizeLabel(resizeTarget)
                    : `柱 ${Math.round(resizeTarget.currentW)}×${Math.round(resizeTarget.currentH)} cm`;
                readout.style.left = `${e.clientX + 16}px`;
                readout.style.top = `${e.clientY + 16}px`;
            }
        }
        if (checkCollision(resizeTarget, resizeTarget.id)) {
            el.classList.add('collision-warning');
        } else {
            el.classList.remove('collision-warning');
        }
    }

    // --------------------------
    // 3. 處理區域頂點拖曳 (Vertex Move)
    // --------------------------
    if (isDraggingVertex && draggedAreaId !== null && draggedVertexIndex !== null) {
        if (vertexDragOrigin && !vertexDragOrigin.moved) {
            if (Math.hypot(e.clientX - vertexDragOrigin.clientX, e.clientY - vertexDragOrigin.clientY) < CAB_DRAG_THRESHOLD_PX) return;
            vertexDragOrigin.moved = true;
            historyGesture.begin();
        }
        const area = drawnAreas.find(a => a.id === draggedAreaId);
        if (area) {
            const snapped = snapDraggedWallVertex(mouseX, mouseY, area.points, draggedVertexIndex, wallSnapOptions(e));
            const from = { x: area.points[draggedVertexIndex].x, y: area.points[draggedVertexIndex].y };
            drawnAreas = propagateSharedWallPoints(drawnAreas, [{ from, to: snapped }]);
            refreshWallPaths();
            renderAllDrawnAreas();
            const live = drawnAreas.find((item) => item.id === draggedAreaId);
            if (live) renderVertexHandles(live);
            const readout = document.getElementById('ux-wall-drag-readout');
            if (readout && live) {
                const segs = wallSegments(live);
                const near = segs.filter((seg) => seg.edgeIndex === draggedVertexIndex || seg.edgeIndex === (draggedVertexIndex - 1 + segs.length) % segs.length);
                readout.hidden = false;
                readout.textContent = near.map((seg) => `${seg.lengthCm} cm`).join(' · ') || `${Math.round(snapped.x)}, ${Math.round(snapped.y)}`;
                readout.style.left = `${e.clientX + 16}px`;
                readout.style.top = `${e.clientY + 16}px`;
            }
            scheduleLp3dRebuild();
            notifyStudioUi();
        }
        return;
    }

    if (!isDraggingCab && !isResizing && !isDrawing && !structureTool) {
        updateWallHover(mouseX, mouseY);
    }

    // --------------------------
    // 4. 處理底圖拖曳
    // --------------------------
    if (isDraggingBg && isBgEditMode) {
        const safeScale = viewScale || 1.0;
        const deltaX = (e.clientX - bgDragStart.x) / safeScale;
        const deltaY = (e.clientY - bgDragStart.y) / safeScale;
        bgPosition.x = bgStartPos.x + deltaX;
        bgPosition.y = bgStartPos.y + deltaY;
        updateBgTransform();
    }
}

function endDrag() {
    const wasDraggingBg = isDraggingBg;
    if (isDraggingCab && dragMovedPastThreshold && currentDragCab && isStructuralColumnCab(currentDragCab)) {
        snapColumnToWallsAndCorners(currentDragCab);
        renderAllCabinets();
        selectCabinet(currentDragCab.id);
    }
    if (isDraggingCab && dragMovedPastThreshold && studioSnapEnabled && currentDragCab && !dragGroupSnapshot && !isStructuralColumnCab(currentDragCab)) {
        const rot = ((Number(currentDragCab.rotation) || 0) % 360 + 360) % 360;
        const nearAxis = [0, 90, 180, 270].some((axis) => Math.min(Math.abs(rot - axis), 360 - Math.abs(rot - axis)) <= 8);
        if (nearAxis) {
            const hit = nearestWallEdgeToPoint(collectWallSnapEdges(drawnAreas), {
                x: currentDragCab.x + currentDragCab.currentW / 2,
                y: currentDragCab.y + currentDragCab.currentH / 2,
            });
            if (hit && hit.dist <= 36) orientAndSnapCabinetToWall(currentDragCab, 48);
        }
        renderAllCabinets();
        selectCabinet(currentDragCab.id);
    }
    if (isDraggingCab && dragMovedPastThreshold) saveState();
    if (isResizing && resizeTarget && isStructuralColumnCab(resizeTarget)) {
        snapColumnToWallsAndCorners(resizeTarget);
        renderAllCabinets();
        selectCabinet(resizeTarget.id);
    }
    if (isResizing) {
        const readout = document.getElementById('ux-wall-drag-readout');
        if (readout) readout.hidden = true;
        saveState();
        scheduleLp3dRebuild();
    }
    if (wasDraggingBg) saveState();
    if (pendingWallPress) pendingWallPress = null;
    if (wallDrag) {
        wallDrag = null;
        const readout = document.getElementById('ux-wall-drag-readout');
        if (readout) readout.hidden = true;
        updateQuotation();
        saveState();
        scheduleLp3dRebuild();
        notifyStudioUi();
    }
    if (structureDraft) finishStructureDraft();
    if (isDraggingVertex) {
        const area = drawnAreas.find(a => a.id === draggedAreaId);
        const readout = document.getElementById('ux-wall-drag-readout');
        if (readout) readout.hidden = true;
        if (area && vertexDragOrigin?.moved) {
            const calculatedArea = getPolygonCentroid(area.points).area;
            area.areaInPing = Math.ceil(Math.abs(calculatedArea) / 30000);
            updateQuotation();
            saveState();
            scheduleLp3dRebuild();
            notifyStudioUi();
        }
        vertexDragOrigin = null;
    }

    if (isRotatingCab) saveState();
    isRotatingCab = false;
    rotateDrag = null;
    isDraggingCab = false;
    currentDragCab = null;
    dragGroupSnapshot = null;
    clearWallDistanceGuides();
    notifyStudioUi();
    isResizing = false;
    resizeTarget = null;
    resizeDirection = null;
    isDraggingBg = false;
    isDraggingVertex = false;
    draggedAreaId = null;
    draggedVertexIndex = null;
    // [新增] 重置標註拖曳狀態
    if (isDraggingAnnotation) {
        saveState();
    }
    isDraggingAnnotation = false;
    currentDragAnnotationId = null;

    historyGesture.end();
    releaseTransientFocus();

    const bgLayer = document.getElementById('bg-layer');
    if (bgLayer) bgLayer.style.cursor = isBgEditMode ? 'grab' : 'default';
}

// [錯誤修正] 新增遺漏的 checkCollision 函式及相關輔助函式
function checkCollision(cab, excludeId = null) {
    const cab1Vertices = getVertices(cab);

    for (const otherCab of placedCabinets) {
        if (otherCab.id === cab.id || otherCab.id === excludeId) continue;

        // [您的要求] 如果任一元件允許重疊，則跳過這次碰撞檢查
        if (cab.data.allowOverlap || otherCab.data.allowOverlap) {
            continue;
        }

        const cab2Vertices = getVertices(otherCab);
        const axes = getAxes(cab1Vertices).concat(getAxes(cab2Vertices));

        // [優化] 增加一個旗標來追蹤是否碰撞
        let collided = true;

        for (const axis of axes) {
            const p1 = project(cab1Vertices, axis);
            const p2 = project(cab2Vertices, axis);

            if (!overlap(p1, p2)) {
                // 找到一個分離軸，表示這兩個物件「沒有」碰撞
                collided = false;
                break; // 跳出軸線檢查迴圈，繼續檢查下一個物件
            }
        }

        if (collided) {
            // 如果檢查完所有軸都沒有找到分離軸，表示發生碰撞，立刻回傳 true
            return true;
        }
    }
    // 沒有與任何其他物件碰撞
    return false;
}

// 輔助函式：取得矩形的四個頂點座標（含鏡像：與 DOM `scaleX(-1)` 後之 OBB 一致）
function getVertices(cab) {
    const w = cab.currentW;
    const h = cab.currentH;
    const x = cab.x;
    const y = cab.y;
    const angle = cab.rotation;

    const cx = x + w / 2;
    const cy = y + h / 2;

    const points = cab.mirrored ? [
        { x: x + w, y: y },
        { x: x, y: y },
        { x: x, y: y + h },
        { x: x + w, y: y + h }
    ] : [
        { x: x, y: y },
        { x: x + w, y: y },
        { x: x + w, y: y + h },
        { x: x, y: y + h }
    ];

    return points.map(p => rotatePoint(p.x, p.y, cx, cy, angle));
}

// project／overlap／getAxes 見 LP_core.js

// [v3.0 核心新增] 計算多邊形的質心 (用於放置標籤)
function getPolygonCentroid(points) {
    let area = 0;
    let cx = 0;
    let cy = 0;
    let j = points.length - 1;

    for (let i = 0; i < points.length; i++) {
        const p1 = points[i];
        const p2 = points[j];
        const factor = p1.x * p2.y - p2.x * p1.y;
        area += factor;
        cx += (p1.x + p2.x) * factor;
        cy += (p1.y + p2.y) * factor;
        j = i;
    }
    area /= 2;
    return area === 0 ? (points[0] || { x: 0, y: 0, area: 0 }) : { x: cx / (6 * area), y: cy / (6 * area), area: area };
}

function selectArea(id) {
    deselectAll(); // 取消選取其他元件
    deselectAllAreas(); // 取消選取其他區域
    deselectAllAnnotations(); // [新增]
    selectedCabId = null; // [v6.0 核心修正] 確保在選取區域時，取消對元件的選取

    clearVertexHandles(); // [您的要求] 清除舊的頂點控點

    // [v4.0 核心改造] 選取區域時，顯示資訊面板並填入資料
    selectedAreaId = id;
    selectedWallEdgeIndex = 0;
    const area = drawnAreas.find(a => a.id === id);

    if (area) {
        renderAllDrawnAreas();
        renderVertexHandles(area);

        document.getElementById('selected-info').style.display = 'block';
        
        // [修正] 恢復顯示名稱文字
        document.getElementById('selected-name').style.display = 'block';
        const nameInput = document.getElementById('selected-name-input');
        if (nameInput) nameInput.style.display = 'none';

        // [新增] 載入分類群組
        const comp = area.linkedComponent || {};
        document.getElementById('selected-group-input').value = comp.group || (area.type === 'floor' ? '地板工程' : '木作');

        // [您的要求] 隱藏尺寸輸入框
        document.getElementById('selected-size-inputs').style.display = 'none';
        const areaTypeText = area.type === 'floor' ? '地板區域' : '天花板區域';
        const areaInPingText = area.type === 'floor'
            ? `${calculateFloorAreaWithLoss(area.areaInPing)} 坪(含損耗)`
            : `${area.areaInPing} 坪`; // [您的要求] 天花板坪數顯示為整數

        document.getElementById('selected-name').innerText = areaTypeText;
        document.getElementById('selected-price').innerText = ''; // 區域沒有單價
        document.getElementById('opacity-slider').parentElement.style.display = 'none'; // 隱藏透明度滑桿
        document.getElementById('note-input').parentElement.style.display = 'block'; // [v5.0 新增] 確保備註欄可見
        document.getElementById('selected-cab-actions').style.display = 'none'; // [您的要求] 隱藏元件操作按鈕
        document.getElementById('note-input').value = area.note || '';

        // [v9.3 新增] 渲染區域的自訂副屬性 (如維修孔、迴風口)
        const addonContainer = document.getElementById('selected-addons');
        if (addonContainer) {
            addonContainer.innerHTML = '';
        // [v9.5] 使用統一函式渲染副屬性面板
        renderAddonsPanel(area.id);

        // [v9.6 修正] 移除重複的副屬性渲染程式碼
        // 舊有的手動渲染邏輯已由 renderAddonsPanel 取代
        // 這樣可以解決「天花板和地板的新增加工項目,輸入格不正確」的問題
        // 並確保所有元件使用統一的 UI 邏輯

            addonContainer.style.display = 'block';
        }

        showGlobalNotification('已選取繪圖區域，可編輯備註或按 "D" 鍵刪除。', 3000, 'info');
        notifyStudioUi();
    }
}

function deselectAllAreas() {
    selectedAreaId = null;
    document.querySelectorAll('#drawn-areas-layer polygon.selected').forEach(p => {
        p.classList.remove('selected'); // [v3.0 修正] 移除 polygon 上的 selected class
    });
    clearVertexHandles(); // [您的要求] 清除頂點控點
}

function deleteArea(id) {
    drawnAreas = drawnAreas.filter(area => area.id !== id);
    selectedAreaId = null;
    renderAllDrawnAreas();
    saveState(); // [您的要求] 儲存狀態
    updateQuotation();
}

function toggleDrawnAreasLock(isLocked) {
    // Lock SVG areas
    const layer = document.getElementById('drawn-areas-layer');
    layer.querySelectorAll('g').forEach(g => {
        g.style.pointerEvents = isLocked ? 'none' : 'auto';
    });

    if (isLocked) {
        deselectAllAreas();
        const selectedCab = placedCabinets.find(c => c.id === selectedCabId);
        if (selectedCab && selectedCab.data.isWall) {
            deselectAll();
        }
    }
}

// [錯誤修正] 新增遺漏的 handleBgUpload 函式
function handleBgUpload(event) {
    const file = event.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = function (e) {
            const bgImg = document.getElementById('bg-img');
            layoutPlannerActiveBgDataUrl = e.target.result;
            bgImg.src = layoutPlannerActiveBgDataUrl;
            bgImg.style.display = 'block';
            document.getElementById('bg-controls').classList.remove('opacity-50', 'pointer-events-none');
            // Reset position and scale when new image loaded
            bgPosition = { x: 0, y: 0 };
            bgScale = 1.0;
            updateBgScale(1.0);
            updateBgTransform();
            saveState();
        };
        reader.readAsDataURL(file);
    }
}

// [錯誤修正] 新增遺漏的 saveCanvasAsImage 函式
function saveCanvasAsImage() {
    // 1. 暫時取消選取，隱藏 UI 元素
    const previouslySelectedCabId = selectedCabId;
    const previouslySelectedAreaId = selectedAreaId;
    deselectAll();
    deselectAllAreas();

    // [您的要求] 顯示浮水印
    const watermark = document.getElementById('canvas-watermark');
    watermark.style.display = 'flex';

    const canvasElement = document.getElementById('design-canvas');

    showGlobalNotification('正在產生圖片，請稍候...', 5000, 'info');

    // 2. 使用 html2canvas 進行截圖
    html2canvas(canvasElement, {
        logging: false, // 關閉 html2canvas 的 console log
        backgroundColor: '#ffffff', // 確保背景是白色
        useCORS: true, // 允許載入跨域圖片 (例如從 Google Sheet 來的圖片)
        scale: 1 // 使用 1:1 的比例，避免模糊
    }).then(canvas => {
        // 3. 建立下載連結
        const link = document.createElement('a');
        link.download = `design-layout-${Date.now()}.png`;
        link.href = canvas.toDataURL();
        link.click();

        // 4. 恢復狀態
        watermark.style.display = 'none';
        if (previouslySelectedCabId) selectCabinet(previouslySelectedCabId);
        if (previouslySelectedAreaId) selectArea(previouslySelectedAreaId);
        showGlobalNotification('圖片下載完成', 3000, 'success');
    });
}

function saveLayout() {
    const constructionAreaEl = document.getElementById('construction-area');
    const layoutData = {
        version: '2.0',
        timestamp: new Date().toISOString(),
        placedCabinets: placedCabinets,
        drawnAreas: drawnAreas,
        placedAnnotations: placedAnnotations, // [修正] 加入標註資料
        workspaceSize: getWorkspaceCanvasPx(),
        background: {
            position: bgPosition,
            scale: bgScale,
            src: document.getElementById('bg-img').src,
            opacity: bgOpacity,
        },
        constructionArea: constructionAreaEl ? constructionAreaEl.value : '',
        quotationManualOverrides: quotationManualOverrides,
        quoteExtras: quoteExtras,
        layerVisibility: layerVisibility,
        roomHeightCm,
        wallFinish,
        counterFinish,
        lightingMood,
        snapEnabled: studioSnapEnabled,
    };

    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(layoutData, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", `layout-${Date.now()}.json`);
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
}

function loadLayout(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const layoutData = JSON.parse(e.target.result);
            loadLayoutFromData(layoutData);
            showGlobalNotification('佈局已成功載入！', 3000, 'success');
        } catch (error) {
            console.error('載入佈局失敗:', error);
            showGlobalNotification(`載入失敗: ${error.message} `, 8000, 'error');
        } finally {
            event.target.value = ''; // 清空 input，以便可以再次載入同一個檔案
        }
    };
    reader.readAsText(file);
}

const LP_WORKSPACE_LS_KEY = 'lp_workspace_size_cm';
/** 舊版單一勾選「浮動」；讀取後會遷移到 lp_ui_layout_mode 並刪除 */
const LP_UI_FLOATING_LEGACY_KEY = 'lp_ui_floating';
const LP_UI_LAYOUT_MODE_KEY = 'lp_ui_layout_mode';
const UI_LAYOUT_CLASS_BY_MODE = {
    'dock-both': 'lp-ui-dock-both',
    'dock-tb-float-bi': 'lp-ui-dock-tb-float-bi',
    'float-tb-dock-bi': 'lp-ui-float-tb-dock-bi',
    'float-both': 'lp-ui-float-both'
};
const ALL_UI_LAYOUT_CLASSES = Object.values(UI_LAYOUT_CLASS_BY_MODE);

function getUiLayoutMode() {
    const b = document.body;
    if (!b) return 'dock-both';
    for (const [mode, cls] of Object.entries(UI_LAYOUT_CLASS_BY_MODE)) {
        if (b.classList.contains(cls)) return mode;
    }
    return 'dock-both';
}

/** 該視窗在目前配置下是否為「浮動且可拖曳標題列」 */
function canDragFloatingWindow(windowId) {
    const m = getUiLayoutMode();
    if (windowId === 'toolbox-window') return m === 'float-both' || m === 'float-tb-dock-bi';
    if (windowId === 'info-window') return m === 'float-both' || m === 'dock-tb-float-bi';
    return false;
}

/** 目前畫布邊長（px，與圖面 cm 1:1） */
function getWorkspaceCanvasPx() {
    return workspaceSizePx || 2000;
}

function updateWorkspaceHeaderLabel(px) {
    const n = px || getWorkspaceCanvasPx();
    const lab = document.getElementById('canvas-size-label');
    if (lab) lab.textContent = `📐 工作區：${n}cm × ${n}cm`;
    const ph = document.getElementById('canvas-placeholder-size');
    if (ph) ph.textContent = `${n}cm x ${n}cm 工作區`;
}

function applyWorkspaceSize(sizeCm, opts = {}) {
    const el = document.getElementById('lp-world') || canvas;
    if (!el) return;
    let n = parseInt(sizeCm, 10);
    if (!Number.isFinite(n) || n < 800) n = 2000;
    if (n > 5600) n = 5600;
    workspaceSizePx = n;
    el.style.width = `${n}px`;
    el.style.height = `${n}px`;
    try {
        localStorage.setItem(LP_WORKSPACE_LS_KEY, String(n));
    } catch (_) { /* ignore */ }
    const sel = document.getElementById('workspace-size-select');
    if (sel && [...sel.options].some(o => o.value === String(n))) sel.value = String(n);
    updateWorkspaceHeaderLabel(n);
    if (!opts.skipZoomRefresh) updateViewZoom(viewScale);
}

function initWorkspaceAndUiFromStorage() {
    let w = 2000;
    try {
        const s = localStorage.getItem(LP_WORKSPACE_LS_KEY);
        if (s) {
            const p = parseInt(s, 10);
            if (Number.isFinite(p) && p >= 800 && p <= 5600) w = p;
        }
    } catch (_) { /* ignore */ }
    applyWorkspaceSize(w, { skipZoomRefresh: true });

    let uiMode = 'dock-both';
    try {
        const stored = localStorage.getItem(LP_UI_LAYOUT_MODE_KEY);
        if (stored && UI_LAYOUT_CLASS_BY_MODE[stored]) uiMode = stored;
        else if (localStorage.getItem(LP_UI_FLOATING_LEGACY_KEY) === '1') {
            uiMode = 'float-both';
            localStorage.setItem(LP_UI_LAYOUT_MODE_KEY, uiMode);
            localStorage.removeItem(LP_UI_FLOATING_LEGACY_KEY);
        }
    } catch (_) { /* ignore */ }
    applyUiLayoutMode(uiMode);
    const sel = document.getElementById('workspace-size-select');
    if (sel) sel.value = String(getWorkspaceCanvasPx());
    updateViewZoom(viewScale);
    initGridAndSnapSettings();
}

function applyGridLayerVisibility() {
    const grid = document.getElementById('grid-layer');
    if (grid) grid.style.display = 'none';
    draw2dStage();
}

function sync2dCanvasSize() {
    const stage = document.getElementById('lp-2d-canvas');
    const wrapper = document.getElementById('canvas-wrapper');
    if (!stage || !wrapper) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const width = Math.max(1, wrapper.clientWidth);
    const height = Math.max(1, wrapper.clientHeight);
    const nextW = Math.round(width * dpr);
    const nextH = Math.round(height * dpr);
    if (stage.width !== nextW || stage.height !== nextH) {
        stage.width = nextW;
        stage.height = nextH;
    }
    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    draw2dStage();
}

function draw2dStage() {
    const stage = document.getElementById('lp-2d-canvas');
    if (!stage) return;
    const ctx = stage.getContext('2d');
    if (!ctx) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const width = stage.clientWidth || 1;
    const height = stage.clientHeight || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#f7f8fb';
    ctx.fillRect(0, 0, width, height);
    const showToggle = document.getElementById('show-grid-toggle');
    const show = showToggle ? showToggle.checked : true;
    if (!show) return;
    const scale = viewScale || 1;
    const step = 50 * scale;
    if (step < 4) return;
    const startX = ((viewPanX % step) + step) % step;
    const startY = ((viewPanY % step) + step) % step;
    ctx.beginPath();
    ctx.strokeStyle = '#d5dbe3';
    ctx.lineWidth = 1;
    for (let x = startX; x <= width + 1; x += step) {
        const px = Math.round(x) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
    }
    for (let y = startY; y <= height + 1; y += step) {
        const py = Math.round(y) + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(width, py);
    }
    ctx.stroke();
}

function applyViewCamera() {
    if (!canvas) return;
    canvas.style.transformOrigin = '0 0';
    canvas.style.transform = `translate(${viewPanX}px, ${viewPanY}px) scale(${viewScale})`;
    canvas.style.marginRight = '0px';
    canvas.style.marginBottom = '0px';
    const percentage = Math.round(viewScale * 100);
    const displayEl = document.getElementById('zoom-level-display');
    if (displayEl) displayEl.innerText = `${percentage}%`;
    const statusZoom = document.getElementById('ux-status-zoom');
    if (statusZoom) statusZoom.textContent = `${percentage}%`;
    draw2dStage();
    if (document.querySelector('.ux-wall-dim')) renderAllDrawnAreas();
}

function bind2dStageResize() {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper || stageResizeObserver) return;
    sync2dCanvasSize();
    stageResizeObserver = new ResizeObserver(() => sync2dCanvasSize());
    stageResizeObserver.observe(wrapper);
    window.addEventListener('resize', sync2dCanvasSize);
}

function initGridAndSnapSettings() {
    const showToggle = document.getElementById('show-grid-toggle');
    const stepSel = document.getElementById('snap-grid-step-select');
    try {
        const sg = localStorage.getItem(LP_SHOW_GRID_KEY);
        if (showToggle && sg === '0') showToggle.checked = false;
        const st = localStorage.getItem(LP_SNAP_GRID_STEP_KEY);
        if (st) {
            const n = parseInt(st, 10);
            if ([2, 5, 10].includes(n)) snapGridStepCm = n;
        }
    } catch (_) { /* ignore */ }
    if (stepSel) stepSel.value = String(snapGridStepCm);
    applyGridLayerVisibility();
    if (showToggle) {
        showToggle.addEventListener('change', () => {
            applyGridLayerVisibility();
            try {
                localStorage.setItem(LP_SHOW_GRID_KEY, showToggle.checked ? '1' : '0');
            } catch (_) { /* ignore */ }
        });
    }
    if (stepSel) {
        stepSel.addEventListener('change', (e) => {
            const n = parseInt(e.target.value, 10);
            snapGridStepCm = [2, 5, 10].includes(n) ? n : 2;
            try {
                localStorage.setItem(LP_SNAP_GRID_STEP_KEY, String(snapGridStepCm));
            } catch (_) { /* ignore */ }
        });
    }
}

/**
 * @param {string} mode dock-both | dock-tb-float-bi | float-tb-dock-bi | float-both
 */
function applyUiLayoutMode(mode) {
    const body = document.body;
    if (!body) return;
    if (!UI_LAYOUT_CLASS_BY_MODE[mode]) mode = 'dock-both';
    ALL_UI_LAYOUT_CLASSES.forEach((c) => body.classList.remove(c));
    body.classList.add(UI_LAYOUT_CLASS_BY_MODE[mode]);
    const tb = document.getElementById('toolbox-window');
    const inf = document.getElementById('info-window');
    if (tb) {
        ['left', 'top', 'right', 'bottom'].forEach((p) => tb.style.removeProperty(p));
    }
    if (inf) {
        ['left', 'top', 'right', 'bottom'].forEach((p) => inf.style.removeProperty(p));
    }
    try {
        localStorage.setItem(LP_UI_LAYOUT_MODE_KEY, mode);
    } catch (_) { /* ignore */ }
    const uiSel = document.getElementById('ui-layout-mode-select');
    if (uiSel) uiSel.value = mode;
    setTimeout(() => {
        try {
            centerView();
        } catch (_) { /* ignore */ }
    }, 40);
}

/** 報價用：規格顯示字串 */
function quotationSizeDisplay(item) {
    if (!item || item.source === 'annotation') return '';
    if (item.source === 'cabinet') {
        const w = Math.round(item.widthCm || 0);
        const h = Math.round(item.heightCm || 0);
        if (!w && !h) return '';
        return `${w}×${h}cm`;
    }
    if (item.source === 'area') {
        const q = Number(item.quantity) || 0;
        return `約 ${q.toFixed(2)} 坪`;
    }
    return '';
}

/** 報價單「備註」欄：合併尺寸與備註，對齊 BudgetWeb 單一「備註／規格」欄（spec） */
function quotationMergedSpecNote(item) {
    const s = String(item.sizeLabel || '').trim();
    const n = String(item.note || '').trim();
    if (s && n) return `${s} ${n}`;
    return s || n;
}

/**
 * 報價「合併分群」用尺寸段（不含實際寬高／坪數）：櫃體與區域是否併列改由相鄰 spatialCluster 決定，
 * 故此處不帶寬高或坪數，避免「同寬但遠」誤併或「不同寬但相鄰」無法併」。
 * 尺寸字串仍由 {@link quotationSizeDisplay} 產出，經群組彙整後併入 {@link quotationMergedSpecNote} 之備註欄。
 */
function quotationSizeMergeKey(item) {
    if (item.source === 'cabinet') return 'c';
    if (item.source === 'area') return 'a';
    if (item.source === 'quoteExtra') return 'q';
    return 'n';
}

/** 外接矩形邊到邊距離（座標與畫布 cm≈px 一致）；0 表示相接或重疊 */
function quotationRectEdgeGapCm(boxA, boxB) {
    if (!boxA || !boxB || boxA.w <= 0 || boxA.h <= 0 || boxB.w <= 0 || boxB.h <= 0) return Infinity;
    const dx = Math.max(0, Math.max(boxA.x - (boxB.x + boxB.w), boxB.x - (boxA.x + boxA.w)));
    const dy = Math.max(0, Math.max(boxA.y - (boxB.y + boxB.h), boxB.y - (boxA.y + boxA.h)));
    return Math.hypot(dx, dy);
}

function quotationAreaBoundingBox(area) {
    const pts = area && area.points;
    if (!pts || !pts.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    pts.forEach((p) => {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
    });
    const w = maxX - minX;
    const h = maxY - minY;
    if (!(w > 0) || !(h > 0)) return { x: minX, y: minY, w: 1, h: 1 };
    return { x: minX, y: minY, w, h };
}

/** 用於「是否相鄰可併報價」的幾何外框 */
function quotationItemGeomBox(item) {
    if (item.source === 'cabinet') {
        const c = placedCabinets.find((x) => x.id === item.id);
        if (!c) return null;
        return { x: c.x, y: c.y, w: c.currentW, h: c.currentH };
    }
    if (item.source === 'area') {
        const a = drawnAreas.find((x) => x.id === item.id);
        if (!a || a.type === 'wall') return null;
        return quotationAreaBoundingBox(a);
    }
    if (item.source === 'annotation') {
        const n = placedAnnotations.find((x) => x.id === item.id);
        if (!n) return null;
        const s = 80;
        return { x: n.x, y: n.y, w: s, h: s };
    }
    return null;
}

/**
 * 與報價列相同的副屬性／主價計算（不含合併鍵位置段）。
 * @returns {null|object}
 */
function quotationComputePricingParts(item) {
    let currentUnit = item.unit;
    let currentQty = item.quantity;
    let currentUnitPrice = item.unitPrice;
    let basePrice = currentQty * currentUnitPrice;

    const itemAddons = [];
    let addonsTotal = 0;

    if (item.addonsConfig && item.addons) {
        item.addonsConfig.forEach((addon, idx) => {
            const qty = item.addons[idx] || 0;
            if (qty > 0) {
                const total = qty * addon.price;
                addonsTotal += total;
                itemAddons.push({ name: addon.name, unit: addon.unit, price: addon.price, qty, total });
            }
        });
    }

    if (item.customAddons) {
        item.customAddons.forEach((addon, idx) => {
            if (item.source === 'annotation' && idx === 0) {
                currentUnitPrice = parseFloat(addon.price) || 0;
                currentQty = parseFloat(addon.qty) || 0;
                currentUnit = addon.unit || '式';
                basePrice = currentUnitPrice * currentQty;
            } else if (addon.qty > 0) {
                const price = parseFloat(addon.price) || 0;
                const total = addon.qty * price;
                addonsTotal += total;
                itemAddons.push({ name: addon.name, unit: addon.unit, price, qty: parseFloat(addon.qty), total });
            }
        });
    }

    if (basePrice + addonsTotal === 0 && item.source !== 'quoteExtra') return null;

    const addonsKey = JSON.stringify(itemAddons.map((a) => `${a.name}-${a.qty}`));
    const sizeMk = quotationSizeMergeKey(item);
    const grp = item.group || '未分類';
    return {
        currentUnit,
        currentQty,
        currentUnitPrice,
        basePrice,
        addonsTotal,
        itemAddons,
        addonsKey,
        sizeMk,
        grp
    };
}

/**
 * 同品項／計價條件下，僅「外框邊距 ≤ 閾值」者併為同一報價列；不相鄰則分列（寬高／坪數不決定是否併列）。
 * @param {Array} allItems calculateFullQuotation 內已組好的清單
 */
function quotationAssignSpatialClusterKeys(allItems) {
    const gapCm = 55;
    const bySig = new Map();

    allItems.forEach((item) => {
        const parts = quotationComputePricingParts(item);
        if (!parts) return;
        const sig = `${parts.grp}_${item.name}_${parts.currentUnitPrice}_${parts.currentUnit}_${item.pricingType}_${item.note || ''}_${parts.addonsKey}_${parts.sizeMk}`;
        if (!bySig.has(sig)) bySig.set(sig, []);
        bySig.get(sig).push({ item, box: quotationItemGeomBox(item) });
    });

    bySig.forEach((list) => {
        if (list.length <= 1) {
            if (list.length === 1) delete list[0].item.spatialCluster;
            return;
        }
        const n = list.length;
        const parent = list.map(() => -1);
        function find(i) {
            if (parent[i] < 0) return i;
            parent[i] = find(parent[i]);
            return parent[i];
        }
        function union(i, j) {
            let ri = find(i);
            let rj = find(j);
            if (ri === rj) return;
            if (parent[ri] > parent[rj]) [ri, rj] = [rj, ri];
            parent[ri] += parent[rj];
            parent[rj] = ri;
        }
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const bi = list[i].box;
                const bj = list[j].box;
                if (!bi || !bj) continue;
                if (quotationRectEdgeGapCm(bi, bj) <= gapCm) union(i, j);
            }
        }
        const rootToIdx = new Map();
        let seq = 0;
        for (let i = 0; i < n; i++) {
            const r = find(i);
            if (!rootToIdx.has(r)) rootToIdx.set(r, seq++);
            list[i].item.spatialCluster = `loc${rootToIdx.get(r)}`;
        }
    });
}

/**
 * [您的要求] 核心重構：計價系統的計算引擎。
 * 這個函式只負責計算，不接觸任何 DOM 元素。
 * @returns {object} 一個包含所有計價資訊的物件 { lineItems, subtotals, grandTotal }
 */
function calculateFullQuotation() {
    const lineItems = [];
    let grandTotal = 0;
    const subtotals = { ceilingCost: 0, floorCost: 0 }; // 保留相容性，雖然現在統一處理

    // 1. 準備統一的計價項目列表 (包含元件與繪製區域)
    const allItems = [];

    // A. 加入一般元件 (Cabinets)
    placedCabinets.forEach(cab => {
        const catalogItem = findCatalogItemByName(cab.data?.name);
        const pricingType = cab.data.pricingType || catalogItem?.pricingType || 'fixed';
        const name = cab.data.name;
        const unitPrice = resolvedCabinetUnitPrice(cab);
        const { currentW, currentH } = cab;
        let qty = 0;
        let unit = '尺';

        // 計算數量與單位
        if (pricingType === 'number') { qty = 1; unit = '個'; }
        else if (pricingType === 'fixed') { qty = 1; unit = '式'; }
        else if (pricingType === 'cai') { qty = cab.caiQty || 0; unit = '才'; }
        else if (pricingType === 'area') { qty = Math.round((cmToFeet(currentW) * cmToFeet(currentH)) * 100) / 100; unit = '才'; }
        else if (pricingType === 'depth') { qty = cmToFeet(currentH); unit = '尺'; }
        else if (pricingType === 'cm') { qty = currentW; unit = 'cm'; }
        else if (pricingType === 'none') {
            if (unitPrice > 0) { qty = 1; unit = '式'; }
            else { qty = 0; unit = ''; }
        }
        else { qty = cmToFeet(currentW); unit = '尺'; } // default width

        allItems.push({
            source: 'cabinet',
            id: cab.id,
            name: name,
            group: cab.data.group || '未分類',
            unit: unit,
            unitPrice: unitPrice,
            quantity: qty,
            pricingType: pricingType,
            addonsConfig: cab.data.addonsConfig,
            addons: cab.addons,
            customAddons: cab.customAddons,
            note: cab.note,
            widthCm: currentW,
            heightCm: currentH
        });
    });

    drawnAreas.forEach((area) => {
        if (area.type !== 'wall') return;
        const unitPrice = Number(area.unitPrice);
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) return;
        allItems.push({
            source: 'wall',
            id: area.id,
            name: area.note || ((area.points || []).length === 2 ? '室內隔間牆' : '牆壁'),
            group: area.linkedComponent?.group || '泥作工程',
            unit: '式',
            unitPrice,
            quantity: 1,
            pricingType: 'fixed',
            addonsConfig: [],
            addons: [],
            customAddons: [],
            note: area.note,
            widthCm: 0,
            heightCm: 0,
        });
    });

    // B. 加入繪製區域 (Areas: 天花板/地板)
    drawnAreas.forEach(area => {
        if (area.type === 'wall') return; // 未設單價的牆壁不列入報價

        const comp = area.linkedComponent || {};
        let name = comp.name || (area.type === 'floor' ? '超耐磨木地板' : '平釘天花板');
        let groupName = comp.group || (area.type === 'floor' ? '地板工程' : '木作');
        let qty = area.areaInPing;
        
        // 地板特殊處理：加計損耗
        if (area.type === 'floor') {
            qty = calculateFloorAreaWithLoss(qty);
            name = `${name} (含損耗)`;
        }

        allItems.push({
            source: 'area',
            id: area.id,
            name: name,
            group: groupName,
            unit: '坪',
            unitPrice: Number.isFinite(Number(comp.unitPrice)) ? Number(comp.unitPrice) : (area.type === 'floor' ? 3950 : 3400),
            quantity: qty,
            pricingType: 'area',
            addonsConfig: comp.addonsConfig,
            addons: area.addons,
            customAddons: area.customAddons,
            note: area.note,
            widthCm: 0,
            heightCm: 0
        });
    });

    // C. 加入工程標註 (Annotations)
    placedAnnotations.forEach(anno => {
        allItems.push({
            source: 'annotation',
            id: anno.id,
            name: anno.data.name,
            group: anno.data.group || '其他工程',
            unit: '式', // 標註預設為式
            unitPrice: anno.data.unitPrice,
            quantity: 1,
            pricingType: 'fixed',
            addonsConfig: [],
            addons: [],
            customAddons: anno.customAddons,
            note: anno.note,
            widthCm: 0,
            heightCm: 0
        });
    });

    quoteExtras.forEach((raw, index) => {
        const extra = normalizeQuoteExtra(raw, index);
        if (!extra.name) return;
        allItems.push({
            source: 'quoteExtra',
            id: extra.id,
            name: extra.name,
            group: extra.group,
            unit: extra.unit,
            unitPrice: extra.unitPrice,
            quantity: extra.quantity,
            pricingType: 'number',
            addonsConfig: [],
            addons: [],
            customAddons: [],
            note: extra.note,
            widthCm: 0,
            heightCm: 0,
        });
    });

    quotationAssignSpatialClusterKeys(allItems);

    // 2. 統一處理計價與分組
    const groups = {};
    const groupOrder = [];

    allItems.forEach(item => {
        const parts = quotationComputePricingParts(item);
        if (!parts) return;

        const { currentUnit, currentQty, currentUnitPrice, basePrice, addonsTotal, itemAddons, addonsKey, sizeMk, grp } = parts;

        grandTotal += (basePrice + addonsTotal);

        // 更新舊版相容的 subtotals (僅供參考)
        if (item.group === '天花板工程') subtotals.ceilingCost += (basePrice + addonsTotal);
        if (item.group === '地板工程') subtotals.floorCost += (basePrice + addonsTotal);

        // 合併鍵：價格／副屬性等 + spatialCluster（相鄰群）；寬高／坪數不在 sizeMk，故不相鄰不同群即分列
        // 櫃體／標註：每個實例獨立一列，副屬性（如二抽）緊跟該櫃體，不與他處同類合併
        const locMk = item.spatialCluster ? `_${item.spatialCluster}` : '';
        const instanceMk = (item.source === 'cabinet' || item.source === 'annotation' || item.source === 'quoteExtra') ? `_${item.id}` : '';
        const key = `${grp}_${item.name}_${currentUnitPrice}_${currentUnit}_${item.pricingType}_${item.note || ''}_${addonsKey}_${sizeMk}${locMk}${instanceMk}`;

        if (!groups[key]) {
            groups[key] = {
                isConstruction: item.source === 'area', // 標記來源
                sourceType: item.source,
                sourceId: item.id,
                sourceIds: [item.id],
                unitPrice: currentUnitPrice,
                name: item.name,
                group: item.group,
                unit: currentUnit,
                quantity: 0,
                totalPrice: 0,
                note: item.note || '',
                addons: {},
                _sizeLabels: new Set()
            };
            groupOrder.push(key);
        }

        const group = groups[key];
        const oneSize = quotationSizeDisplay(item);
        if (oneSize) group._sizeLabels.add(oneSize);
        group.sizeLabel = group._sizeLabels.size <= 1
            ? (oneSize || '')
            : Array.from(group._sizeLabels).sort((a, b) => a.localeCompare(b, 'zh-Hant')).join('、');
        if (!group.sourceIds.includes(item.id)) group.sourceIds.push(item.id);
        group.quantity += currentQty;
        group.totalPrice += basePrice;

        // 合併副屬性到群組中
        itemAddons.forEach(addon => {
            const addonKey = `${addon.name}_${addon.unit}_${addon.price}`;
            if (!group.addons[addonKey]) {
                group.addons[addonKey] = {
                    name: `└ ${addon.name}`,
                    unit: addon.unit,
                    quantity: 0,
                    totalPrice: 0
                };
            }
            group.addons[addonKey].quantity += addon.qty;
            group.addons[addonKey].totalPrice += addon.total;
        });
    });

    // 3. 將群組轉換回 lineItems 陣列
    groupOrder.forEach(key => {
        const group = groups[key];
        const mainLineKey = group.sourceType && group.sourceId
            ? `${group.sourceType}_${group.sourceId}`
            : `grp_${key}`;
        lineItems.push({
            isConstruction: group.isConstruction,
            lineKey: mainLineKey,
            isAddon: false,
            name: group.name,
            unit: group.unit,
            group: group.group, // [新增] 傳遞群組
            quantity: group.quantity,
            unitPrice: group.unitPrice,
            totalPrice: group.totalPrice,
            sourceType: group.sourceType,
            sourceIds: group.sourceIds || [],
            note: group.note,
            sizeLabel: group.sizeLabel || ''
        });

        // 加入該項目的副屬性
        if (group.addons) {
            Object.entries(group.addons).forEach(([addonKey, addon]) => {
                lineItems.push({
                    isConstruction: false,
                    lineKey: `${mainLineKey}_addon_${addonKey}`,
                    isAddon: true,
                    name: addon.name,
                    unit: addon.unit,
                    group: group.group, // [新增] 副屬性跟隨主項目的群組
                    quantity: addon.quantity,
                    unitPrice: addon.quantity ? addon.totalPrice / addon.quantity : addon.totalPrice,
                    totalPrice: addon.totalPrice,
                    sourceType: group.sourceType,
                    sourceIds: group.sourceIds || [],
                    note: '',
                    sizeLabel: ''
                });
            });
        }
    });

    // [新增] 報價單分組排序邏輯
    const groupedLineItems = [];
    const itemGroups = {};

    lineItems.forEach(item => {
        const g = item.group || '其他';
        if (!itemGroups[g]) itemGroups[g] = [];
        itemGroups[g].push(item);
    });

    /** 主項目與其 └ 副屬性視為一組；只排序主項目，副屬性緊跟主項目下方 */
    function quotationSortRowsPreservingAddons(rows) {
        const blocks = [];
        let current = null;
        rows.forEach((item) => {
            const isAddon = item.isAddon || (item.name || '').startsWith('└');
            if (!isAddon) {
                current = { main: item, addons: [] };
                blocks.push(current);
            } else if (current) {
                current.addons.push(item);
            } else {
                blocks.push({ main: item, addons: [] });
            }
        });
        blocks.sort((a, b) => {
            const an = a.main.name || '';
            const bn = b.main.name || '';
            const c1 = an.localeCompare(bn, 'zh-Hant');
            if (c1 !== 0) return c1;
            const c2 = (a.main.sizeLabel || '').localeCompare((b.main.sizeLabel || ''), 'zh-Hant');
            if (c2 !== 0) return c2;
            return (b.main.totalPrice || 0) - (a.main.totalPrice || 0);
        });
        const out = [];
        blocks.forEach((b) => {
            out.push(b.main);
            b.addons.forEach((a) => out.push(a));
        });
        return out;
    }

    // 定義群組顯示順序
    const preferredOrder = LP_GROUP_DISPLAY_ORDER;
    
    const sortedGroupNames = Object.keys(itemGroups).sort((a, b) => {
        const idxA = preferredOrder.indexOf(a);
        const idxB = preferredOrder.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.localeCompare(b);
    });

    sortedGroupNames.forEach(gName => {
        groupedLineItems.push({ isHeader: true, lineKey: `hdr_${gName}`, name: gName });
        quotationSortRowsPreservingAddons(itemGroups[gName]).forEach((item) => groupedLineItems.push(item));
    });

    return { lineItems: groupedLineItems, subtotals, grandTotal };
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** 報價備註欄顯示（含手動覆寫） */
function quotationDisplaySpecNote(item) {
    const o = item.lineKey ? quotationManualOverrides[item.lineKey] : null;
    if (o && o.specNote !== undefined) return String(o.specNote);
    return quotationMergedSpecNote(item);
}

/** 自動計算 + 手動覆寫／隱藏列 */
function getQuotationForDisplay() {
    const calc = calculateFullQuotation();
    let grandTotal = 0;
    const lineItems = [];

    calc.lineItems.forEach((item) => {
        if (item.isHeader) {
            lineItems.push(item);
            return;
        }
        const o = item.lineKey ? quotationManualOverrides[item.lineKey] : null;
        if (o && o.hidden) return;

        const merged = { ...item };
        if (o) {
            if (o.name !== undefined) merged.name = o.name;
            if (o.unit !== undefined) merged.unit = o.unit;
            if (o.quantity !== undefined) merged.quantity = o.quantity;
            if (o.unitPrice !== undefined) {
                merged.unitPrice = o.unitPrice;
                if (o.totalPrice === undefined) merged.totalPrice = (Number(merged.quantity) || 0) * (Number(o.unitPrice) || 0);
            }
            if (o.totalPrice !== undefined) merged.totalPrice = o.totalPrice;
            if (o.note !== undefined) merged.note = o.note;
            if (o.sizeLabel !== undefined) merged.sizeLabel = o.sizeLabel;
        }
        grandTotal += Number(merged.totalPrice) || 0;
        lineItems.push(merged);
    });

    const tax = computeTanxinQuoteTotals(grandTotal);
    return { lineItems, subtotals: calc.subtotals, grandTotal, tax };
}

function getAutoQuotationFieldValue(lineKey, field) {
    const calc = calculateFullQuotation();
    for (const item of calc.lineItems) {
        if (item.isHeader || item.lineKey !== lineKey) continue;
        if (field === 'quantity') return item.quantity > 0 ? item.quantity : '';
        if (field === 'totalPrice') return item.totalPrice > 0 ? item.totalPrice : '';
        return item[field];
    }
    return undefined;
}

function budgetFieldValuesEqual(field, a, b) {
    if (field === 'quantity' || field === 'totalPrice') {
        const na = a === '' || a === undefined ? 0 : Number(a);
        const nb = b === '' || b === undefined ? 0 : Number(b);
        if (!Number.isFinite(na) && !Number.isFinite(nb)) return String(a ?? '') === String(b ?? '');
        return na === nb;
    }
    return String(a ?? '') === String(b ?? '');
}

function applyBudgetFieldEdit(lineKey, field, rawValue) {
    if (!lineKey) return;
    const autoVal = getAutoQuotationFieldValue(lineKey, field);
    const normalized = (field === 'quantity' || field === 'totalPrice')
        ? (rawValue === '' ? '' : (parseFloat(rawValue) || 0))
        : rawValue;

    if (budgetFieldValuesEqual(field, normalized, autoVal)) {
        const o = quotationManualOverrides[lineKey];
        if (o) {
            delete o[field];
            const keys = Object.keys(o).filter((k) => k !== 'hidden');
            if (keys.length === 0 && !o.hidden) delete quotationManualOverrides[lineKey];
        }
    } else {
        if (!quotationManualOverrides[lineKey]) quotationManualOverrides[lineKey] = {};
        quotationManualOverrides[lineKey][field] = normalized;
    }
    const quotation = getQuotationForDisplay();
    const totalEl = document.getElementById('modal-total-price');
    if (totalEl) totalEl.innerText = `$${quotation.grandTotal.toLocaleString()} `;
    updateQuotation();
}

function commitBudgetFieldEdit(lineKey, field, rawValue) {
    applyBudgetFieldEdit(lineKey, field, rawValue);
    commitSaveState();
}

function refreshBudgetModalIfOpen() {
    const modal = document.getElementById('budget-modal');
    if (modal && modal.style.display === 'flex') {
        renderBudgetTable();
    }
}

function hideQuotationRow(lineKey) {
    if (!lineKey) return;
    if (!quotationManualOverrides[lineKey]) quotationManualOverrides[lineKey] = {};
    quotationManualOverrides[lineKey].hidden = true;
    renderBudgetTable();
    updateQuotation();
    saveState();
}

function resetQuotationToAuto() {
    quotationManualOverrides = {};
    budgetEditMode = false;
    const btn = document.getElementById('budget-edit-toggle-btn');
    if (btn) btn.textContent = '編輯報價';
    const container = document.getElementById('budget-table-container');
    if (container) container.classList.remove('budget-edit-mode');
    const modal = document.getElementById('budget-modal');
    if (modal) modal.classList.remove('budget-edit-mode');
    renderBudgetTable();
    updateQuotation();
    showGlobalNotification('已還原為自動計算報價', 2000, 'info');
}

function toggleBudgetEditMode() {
    budgetEditMode = !budgetEditMode;
    const btn = document.getElementById('budget-edit-toggle-btn');
    if (btn) btn.textContent = budgetEditMode ? '完成編輯' : '編輯報價';
    const container = document.getElementById('budget-table-container');
    if (container) container.classList.toggle('budget-edit-mode', budgetEditMode);
    const modal = document.getElementById('budget-modal');
    if (modal) modal.classList.toggle('budget-edit-mode', budgetEditMode);
    renderBudgetTable();
}

function renderBudgetTable() {
    const quotation = getQuotationForDisplay();
    const tableBody = document.getElementById('budget-table-body');
    if (!tableBody) return;

    let itemIndex = 1;
    const rows = [];

    quotation.lineItems.forEach((item) => {
        if (item.isHeader) {
            rows.push(`
                <tr class="bg-gray-100 font-bold">
                    <td class="px-2 py-2 border-b text-center"></td>
                    <td class="px-2 py-2 border-b text-gray-700" colspan="6">${escapeHtml(sanitizeFixtureDisplayName(item.name))}</td>
                </tr>`);
            return;
        }

        const rowCls = item.isAddon ? 'budget-addon-row' : '';
        const lk = escapeHtml(item.lineKey || '');
        const qtyVal = item.quantity > 0 ? item.quantity : '';
        const priceVal = item.totalPrice > 0 ? item.totalPrice : '';
        const specNote = quotationDisplaySpecNote(item);
        const o = item.lineKey ? quotationManualOverrides[item.lineKey] : null;

        rows.push(`
            <tr class="${rowCls}" data-line-key="${lk}">
                <td class="px-2 py-2 border-b text-center">${itemIndex++}</td>
                <td class="px-2 py-2 border-b budget-col-name">
                    <button type="button" class="budget-hide-row-btn budget-edit-only" data-line-key="${lk}" title="隱藏此列">✕</button>
                    <span class="budget-display-value">${escapeHtml(sanitizeFixtureDisplayName(item.name))}</span>
                    <input type="text" class="budget-edit-input w-full border rounded px-1 py-0.5 text-sm" data-line-key="${lk}" data-field="name" value="${escapeHtml(o && o.name !== undefined ? o.name : item.name)}">
                </td>
                <td class="px-2 py-2 border-b">
                    <span class="budget-display-value">${escapeHtml(item.unit)}</span>
                    <input type="text" class="budget-edit-input w-full border rounded px-1 py-0.5 text-sm text-center" data-line-key="${lk}" data-field="unit" value="${escapeHtml(o && o.unit !== undefined ? o.unit : item.unit)}">
                </td>
                <td class="px-2 py-2 border-b text-center">
                    <span class="budget-display-value">${qtyVal}</span>
                    <input type="number" step="any" class="budget-edit-input w-full border rounded px-1 py-0.5 text-sm text-center" data-line-key="${lk}" data-field="quantity" value="${qtyVal}">
                </td>
                <td class="px-2 py-2 border-b text-right">
                    <input type="number" min="0" step="1" class="budget-unit-price-input" data-line-key="${lk}" value="${Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : ''}" aria-label="單價">
                </td>
                <td class="px-2 py-2 border-b text-right" data-line-subtotal="${lk}">
                    <span class="budget-display-value">${priceVal ? '$' + Number(priceVal).toLocaleString() : ''}</span>
                    <input type="number" step="any" class="budget-edit-input w-full border rounded px-1 py-0.5 text-sm text-right" data-line-key="${lk}" data-field="totalPrice" value="${priceVal}">
                </td>
                <td class="px-2 py-2 border-b text-xs text-gray-600">
                    <span class="budget-display-value">${escapeHtml(specNote)}</span>
                    <input type="text" class="budget-edit-input w-full border rounded px-1 py-0.5 text-xs" data-line-key="${lk}" data-field="specNote" value="${escapeHtml(o && o.specNote !== undefined ? o.specNote : specNote)}">
                </td>
            </tr>`);
    });

    tableBody.innerHTML = rows.join('');
    const totalEl = document.getElementById('modal-total-price');
    if (totalEl) totalEl.innerText = `$${quotation.grandTotal.toLocaleString()} `;
    const untaxedEl = document.getElementById('modal-untaxed-price');
    const taxEl = document.getElementById('modal-tax-price');
    const taxedEl = document.getElementById('modal-taxed-price');
    if (untaxedEl) untaxedEl.textContent = `$${Number(quotation.tax?.untaxed || quotation.grandTotal).toLocaleString()}`;
    if (taxEl) taxEl.textContent = `$${Number(quotation.tax?.tax || 0).toLocaleString()}`;
    if (taxedEl) taxedEl.textContent = `$${Number(quotation.tax?.taxed || quotation.grandTotal).toLocaleString()}`;
    renderTanxinQuotePicker();
}

// [錯誤修正] 新增遺漏的 showBudgetModal 和 closeBudgetModal 函式
async function showBudgetModal() {
    if (!tanxinQuoteCatalog.categories?.length) await loadTanxinQuoteCatalog();
    const container = document.getElementById('budget-table-container');
    if (container) container.classList.toggle('budget-edit-mode', budgetEditMode);
    const modal = document.getElementById('budget-modal');
    if (modal) modal.classList.toggle('budget-edit-mode', budgetEditMode);
    renderBudgetTable();
    document.getElementById('budget-modal').style.display = 'flex';
}

function closeBudgetModal() {
    document.getElementById('budget-modal').style.display = 'none';
}

/**
 * [您的要求] 新增：將報價單匯出為 CSV 檔案
 */
function exportBudgetAsCSV() {
    const quotation = getQuotationForDisplay();
    const headers = ['項次', '項目', '單位', '數量', '單價', '小計', '備註'];
    let csvContent = headers.join(',') + '\n';
    let itemIndex = 1;

    quotation.lineItems.forEach(item => {
        if (item.isHeader) {
            // [新增] CSV 標題列
            csvContent += `,"${item.name}",,,,,\n`;
        } else {
            const row = [
                itemIndex++,
                `"${item.name.replace(/"/g, '""')}"`, // 處理項目名稱中的引號
                item.unit,
                item.quantity > 0 ? item.quantity : '', // [修正] 0不顯示
                Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : '',
                item.totalPrice > 0 ? item.totalPrice : '', // [修正] 0元不顯示
                `"${quotationDisplaySpecNote(item).replace(/"/g, '""')}"` // 備註（含尺寸），對齊 BudgetWeb spec 欄
            ];
            csvContent += row.join(',') + '\n';
        }
    });

    // 加上總計
    csvContent += `\n"","","","","未稅工程合計","${quotation.grandTotal}",""\n`;
    csvContent += `"","","","","5%發票稅","${quotation.tax?.tax || 0}",""\n`;
    csvContent += `"","","","","含稅合計","${quotation.tax?.taxed || quotation.grandTotal}","${TANXIN_TAX_NOTE}"\n`;

    // 建立並下載 Blob
    const bom = new Uint8Array([0xEF, 0xBB, 0xBF]); // UTF-8 BOM，確保 Excel 正確讀取中文
    const blob = new Blob([bom, csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    const dateString = new Date().toISOString().slice(0, 10);
    link.setAttribute("download", `budget-${dateString}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showGlobalNotification('CSV 已開始下載！', 'success');
}

/** 最近一次「匯出報價明細」草稿（供預覽 Modal 下載） */
let lastQuoteExportDraft = null;

function renderQuoteExportDraftModal(draft) {
    const modal = document.getElementById('quote-export-draft-modal');
    const tbody = document.getElementById('quote-export-draft-tbody');
    const summary = document.getElementById('quote-export-draft-summary');
    if (!modal || !tbody) return;
    tbody.innerHTML = '';
    (draft.items || []).forEach((it) => {
        const tr = document.createElement('tr');
        tr.className = 'border-b border-gray-100 text-sm';
        tr.innerHTML = `
            <td class="py-1 pr-2">${escapeHtml(it.zone)}</td>
            <td class="py-1 pr-2">${escapeHtml(sanitizeFixtureDisplayName(it.name))}</td>
            <td class="py-1 pr-2">${escapeHtml(it.unit)}</td>
            <td class="py-1 pr-2 text-right">${escapeHtml(it.qty)}</td>
            <td class="py-1 pr-2 text-right">${escapeHtml(it.price)}</td>
            <td class="py-1 text-gray-600">${escapeHtml(it.spec)}</td>`;
        tbody.appendChild(tr);
    });
    if (summary) {
        const n = (draft.items || []).length;
        const total = draft.total_summary?.grand_total ?? 0;
        summary.textContent = `共 ${n} 筆工項草稿 · 合計約 $${Number(total).toLocaleString()}（未含稅／未寫雲端）`;
    }
    modal.style.display = 'flex';
}

function closeQuoteExportDraftModal() {
    const modal = document.getElementById('quote-export-draft-modal');
    if (modal) modal.style.display = 'none';
}

function exportQuoteDraftDetails() {
    const quotation = getQuotationForDisplay();
    const lineItems = quotation.lineItems.map((item) => {
        if (item.isHeader) return item;
        return { ...item, specNote: quotationDisplaySpecNote(item) };
    });
    lastQuoteExportDraft = buildLayoutPlannerQuoteDraft({
        lineItems,
        grandTotal: quotation.grandTotal,
        meta: { exportedAt: new Date().toISOString() },
    });
    renderQuoteExportDraftModal(lastQuoteExportDraft);
    showGlobalNotification('已產生報價明細草稿（可下載 JSON／CSV）', 'success');
}

function downloadQuoteExportDraftJson() {
    if (!lastQuoteExportDraft) return;
    const blob = new Blob([JSON.stringify(lastQuoteExportDraft, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const dateString = new Date().toISOString().slice(0, 10);
    link.download = `layout-quote-draft-${dateString}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
}

function downloadQuoteExportDraftCsv() {
    if (!lastQuoteExportDraft) return;
    const bytes = budgetWebDraftToCsvWithBom(lastQuoteExportDraft);
    const blob = new Blob([bytes], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const dateString = new Date().toISOString().slice(0, 10);
    link.download = `layout-quote-draft-${dateString}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
}

// [錯誤修正] 新增遺漏的 updateQuotation 函式
function clampUnitPrice(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.round(n);
}

function selectedPriceTarget() {
    const cab = placedCabinets.find((item) => item.id === selectedCabId);
    if (cab) {
        const catalog = findCatalogItemByName(cab.data?.name);
        const catalogPrice = Number.isFinite(Number(cab.data?.catalogUnitPrice))
            ? Number(cab.data.catalogUnitPrice)
            : (customCatalogPriceFor(cab.data?.name, cab.data?.group) ?? (Number(catalog?.catalogUnitPrice ?? catalog?.unitPrice) || 0));
        return {
            kind: 'cabinet',
            id: cab.id,
            name: cab.data?.name || '',
            group: cab.data?.group || '',
            unitPrice: resolvedCabinetUnitPrice(cab),
            catalogPrice,
        };
    }
    const area = drawnAreas.find((item) => item.id === selectedAreaId);
    if (!area) return null;
    if (area.type === 'wall') {
        const catalogPrice = Number.isFinite(Number(area.catalogUnitPrice)) ? Number(area.catalogUnitPrice) : 0;
        return {
            kind: 'wall',
            id: area.id,
            name: area.note || '牆壁',
            group: '泥作工程',
            unitPrice: Number(area.unitPrice) || 0,
            catalogPrice,
        };
    }
    const comp = area.linkedComponent || {};
    const fallback = area.type === 'floor' ? 3950 : 3400;
    const unitPrice = Number.isFinite(Number(comp.unitPrice)) ? Number(comp.unitPrice) : fallback;
    const catalogPrice = Number.isFinite(Number(comp.catalogUnitPrice)) ? Number(comp.catalogUnitPrice) : fallback;
    return {
        kind: 'area',
        id: area.id,
        name: comp.name || (area.type === 'floor' ? '超耐磨木地板' : '平釘天花板'),
        group: comp.group || (area.type === 'floor' ? '地板工程' : '木作'),
        unitPrice,
        catalogPrice,
    };
}

function getSelectedPriceInfo() {
    const target = selectedPriceTarget();
    if (!target) return null;
    return {
        ...target,
        custom: Number(target.unitPrice) !== Number(target.catalogPrice),
    };
}

function writeUnitPriceToTarget(target, price) {
    if (!target) return false;
    if (target.kind === 'cabinet') {
        const cab = placedCabinets.find((item) => item.id === target.id);
        if (!cab) return false;
        if (!Number.isFinite(Number(cab.data.catalogUnitPrice))) {
            cab.data.catalogUnitPrice = resolvedCabinetUnitPrice(cab);
        }
        if (!cab.data.pricingType) {
            cab.data.pricingType = findCatalogItemByName(cab.data?.name)?.pricingType || 'fixed';
        }
        cab.data.unitPrice = price;
        return true;
    }
    const area = drawnAreas.find((item) => item.id === target.id);
    if (!area) return false;
    if (area.type === 'wall') {
        if (!Number.isFinite(Number(area.catalogUnitPrice))) area.catalogUnitPrice = Number(area.unitPrice) || 0;
        area.unitPrice = price;
        return true;
    }
    if (!area.linkedComponent) area.linkedComponent = {};
    if (!Number.isFinite(Number(area.linkedComponent.catalogUnitPrice))) {
        area.linkedComponent.catalogUnitPrice = Number.isFinite(Number(area.linkedComponent.unitPrice))
            ? Number(area.linkedComponent.unitPrice)
            : (area.type === 'floor' ? 3950 : 3400);
    }
    area.linkedComponent.unitPrice = price;
    return true;
}

function refreshPriceViews() {
    updateQuotation();
    refreshBudgetModalIfOpen();
    notifyStudioUi();
}

function setSelectedUnitPrice(value, options = {}) {
    const price = clampUnitPrice(value);
    const target = selectedPriceTarget();
    if (price == null || !target) return false;
    if (Number(target.unitPrice) === price && options.commit !== true) return true;
    if (!writeUnitPriceToTarget(target, price)) return false;
    refreshPriceViews();
    if (options.commit !== false) saveState();
    return true;
}

function resetSelectedUnitPrice() {
    const target = selectedPriceTarget();
    if (!target) return false;
    return setSelectedUnitPrice(target.catalogPrice, { commit: true });
}

function applySelectedPriceToCatalog() {
    const target = selectedPriceTarget();
    if (!target) return false;
    const map = readCustomCatalogPrices();
    map[catalogPriceKey(target.name, target.group)] = Number(target.unitPrice) || 0;
    writeCustomCatalogPrices(map);
    Object.values(cabinetCategories).flat().forEach((item) => {
        if (item.name !== target.name) return;
        if (!Number.isFinite(Number(item.catalogUnitPrice))) item.catalogUnitPrice = Number(item.unitPrice) || 0;
        item.unitPrice = Number(target.unitPrice) || 0;
    });
    renderComponentList();
    showGlobalNotification(`已將「${target.name}」預設價設為 $${Number(target.unitPrice || 0).toLocaleString()}`, 2200, 'success');
    return true;
}

function applyUnitPriceToLineSources(item, price) {
    const ids = item?.sourceIds?.length ? item.sourceIds : [];
    const type = item?.sourceType;
    if (!type || !ids.length) return false;
    ids.forEach((id) => {
        if (type === 'cabinet') {
            const cab = placedCabinets.find((cabItem) => cabItem.id === id);
            if (!cab) return;
            if (!Number.isFinite(Number(cab.data.catalogUnitPrice))) cab.data.catalogUnitPrice = resolvedCabinetUnitPrice(cab);
            if (!cab.data.pricingType) cab.data.pricingType = findCatalogItemByName(cab.data?.name)?.pricingType || 'fixed';
            cab.data.unitPrice = price;
        } else if (type === 'wall') {
            const area = drawnAreas.find((areaItem) => areaItem.id === id);
            if (!area) return;
            if (!Number.isFinite(Number(area.catalogUnitPrice))) area.catalogUnitPrice = Number(area.unitPrice) || 0;
            area.unitPrice = price;
        } else if (type === 'area') {
            const area = drawnAreas.find((areaItem) => areaItem.id === id);
            if (!area) return;
            if (!area.linkedComponent) area.linkedComponent = {};
            if (!Number.isFinite(Number(area.linkedComponent.catalogUnitPrice))) {
                area.linkedComponent.catalogUnitPrice = Number.isFinite(Number(area.linkedComponent.unitPrice))
                    ? Number(area.linkedComponent.unitPrice)
                    : (area.type === 'floor' ? 3950 : 3400);
            }
            area.linkedComponent.unitPrice = price;
        } else if (type === 'annotation') {
            const anno = placedAnnotations.find((annoItem) => annoItem.id === id);
            if (anno?.data) anno.data.unitPrice = price;
        } else if (type === 'quoteExtra') {
            const extra = quoteExtras.find((extraItem) => extraItem.id === id);
            if (extra) extra.unitPrice = price;
        }
    });
    return true;
}

function setQuotationLineUnitPrice(lineKey, rawValue, options = {}) {
    const price = clampUnitPrice(rawValue);
    if (!lineKey || price == null) return false;
    const quotation = calculateFullQuotation();
    const item = quotation.lineItems.find((row) => row.lineKey === lineKey);
    if (!item || item.isHeader) return false;
    if (item.isAddon) {
        if (!quotationManualOverrides[lineKey]) quotationManualOverrides[lineKey] = {};
        quotationManualOverrides[lineKey].unitPrice = price;
        delete quotationManualOverrides[lineKey].totalPrice;
    } else if (!applyUnitPriceToLineSources(item, price)) {
        if (!quotationManualOverrides[lineKey]) quotationManualOverrides[lineKey] = {};
        quotationManualOverrides[lineKey].unitPrice = price;
        delete quotationManualOverrides[lineKey].totalPrice;
    } else if (quotationManualOverrides[lineKey]) {
        delete quotationManualOverrides[lineKey].unitPrice;
        delete quotationManualOverrides[lineKey].totalPrice;
    }
    const display = getQuotationForDisplay();
    const row = document.querySelector(`#budget-table-body tr[data-line-key="${CSS.escape(lineKey)}"]`);
    const shown = display.lineItems.find((entry) => entry.lineKey === lineKey);
    const subtotalCell = row?.querySelector('[data-line-subtotal]');
    const subtotalText = subtotalCell?.querySelector('.budget-display-value');
    if (subtotalText && shown) subtotalText.textContent = shown.totalPrice > 0 ? `$${Number(shown.totalPrice).toLocaleString()}` : '';
    const totalInput = subtotalCell?.querySelector('input[data-field="totalPrice"]');
    if (totalInput && shown) totalInput.value = shown.totalPrice > 0 ? shown.totalPrice : '';
    const totalEl = document.getElementById('modal-total-price');
    if (totalEl) totalEl.innerText = `$${display.grandTotal.toLocaleString()} `;
    const taxEl = document.getElementById('modal-tax-price');
    const taxedEl = document.getElementById('modal-taxed-price');
    if (taxEl) taxEl.textContent = `$${Number(display.tax?.tax || 0).toLocaleString()}`;
    if (taxedEl) taxedEl.textContent = `$${Number(display.tax?.taxed || display.grandTotal).toLocaleString()}`;
    updateQuotation();
    notifyStudioUi();
    if (options.commit !== false) saveState();
    return true;
}

function updateQuotation() {
    const quotation = getQuotationForDisplay();
    const { grandTotal } = quotation;

    document.getElementById('total-price-display').innerText = `$${Math.round(grandTotal).toLocaleString()}`;
    const badge = document.getElementById('ux-quote-badge');
    if (badge) badge.textContent = String(quoteBadgeCount(quotation.lineItems));
}

// [錯誤修正] 新增遺漏的視窗與UI操作函式
function switchTab(tabName) {
    const settingsBtn = document.getElementById('tab-btn-settings');
    const componentsBtn = document.getElementById('tab-btn-components');
    const settingsContent = document.getElementById('tab-content-settings');
    const componentsContent = document.getElementById('tab-content-components');

    settingsBtn.classList.remove('active');
    componentsBtn.classList.remove('active');
    settingsContent.classList.add('hidden');
    componentsContent.classList.add('hidden');

    if (tabName === 'settings') {
        settingsBtn.classList.add('active');
        settingsContent.classList.remove('hidden');
    } else if (tabName === 'components') {
        componentsBtn.classList.add('active');
        componentsContent.classList.remove('hidden');
    }
}

function toggleWindow(windowId) {
    const win = document.getElementById(windowId);
    if (!win) {
        console.warn('toggleWindow: element not found', windowId);
        return;
    }

    // 嘗試多種可能的按鈕 id 命名方式，以兼容現有 HTML
    const base = windowId.replace('-window', '');
    const candidateBtnIds = [
        `${base}-btn`,
        `toggle-${base}-btn`,
        `${base}-toggle-btn`,
        `toggle-${base}`
    ];

    let btn = null;
    for (const id of candidateBtnIds) {
        btn = document.getElementById(id);
        if (btn) break;
    }

    const isHidden = (win.style.display === 'none') || (getComputedStyle(win).display === 'none');
    if (isHidden) {
        win.style.display = 'flex';
        if (btn) btn.classList.add('hidden');
    } else {
        win.style.display = 'none';
        if (btn) btn.classList.remove('hidden');
    }
}

function initDraggable(windowId) {
    const win = document.getElementById(windowId);
    if (!win) return;
    const header = win.querySelector('.window-header');
    if (!header || header.dataset.lpDragInit === '1') return;
    header.dataset.lpDragInit = '1';
    let isDragging = false;
    let offsetX, offsetY;

    header.addEventListener('mousedown', (e) => {
        if (!canDragFloatingWindow(windowId)) return;
        if (e.target.closest('button')) return;
        isDragging = true;
        const rect = win.getBoundingClientRect();
        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;
        // 與 CSS 的 right/top !important 脫鉤，否則無法用 left/top 拖曳
        win.style.setProperty('right', 'auto', 'important');
        win.style.setProperty('bottom', 'auto', 'important');
        win.style.setProperty('left', `${rect.left}px`, 'important');
        win.style.setProperty('top', `${rect.top}px`, 'important');
        header.style.cursor = 'grabbing';
    });

    document.addEventListener('mousemove', (e) => {
        if (!isDragging || !canDragFloatingWindow(windowId)) return;
        win.style.setProperty('left', `${e.clientX - offsetX}px`, 'important');
        win.style.setProperty('top', `${e.clientY - offsetY}px`, 'important');
    });

    document.addEventListener('mouseup', () => {
        if (!isDragging) return;
        isDragging = false;
        header.style.cursor = canDragFloatingWindow(windowId) ? 'grab' : 'default';
    });
}

function clampWallThicknessCm(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return null;
    return Math.min(60, Math.max(5, n));
}

function wallThicknessCm() {
    return clampWallThicknessCm(document.getElementById('wall-thickness-input')?.value) || 15;
}

function wallHeightForArea(area) {
    const height = Math.round(Number(area?.height));
    if (Number.isFinite(height) && height > 0) return height;
    return roomHeightCm;
}

function selectedWallLengthCm(area) {
    const segments = wallSegments(area);
    if (!segments.length) return 0;
    const edge = segments[selectedWallEdgeIndex] || segments[0];
    return edge.lengthCm;
}

function getSelectedWallMetrics() {
    const area = drawnAreas.find((item) => item.id === selectedAreaId);
    if (!area || area.type !== 'wall') return null;
    return {
        id: area.id,
        lengthCm: selectedWallLengthCm(area),
        thicknessCm: Math.round(area.thickness || 15),
        heightCm: wallHeightForArea(area),
        edgeIndex: selectedWallEdgeIndex,
        interior: (area.points || []).length === 2,
    };
}

function updateSelectedWall(patch = {}) {
    const area = drawnAreas.find((item) => item.id === selectedAreaId);
    if (!area || area.type !== 'wall') return false;
    let changed = false;

    if (patch.thickness != null && patch.thickness !== '') {
        const thickness = clampWallThicknessCm(patch.thickness);
        if (thickness != null && thickness !== Math.round(area.thickness || 15)) {
            area.thickness = thickness;
            area.pathData = calculateWallPath(area.points, thickness);
            changed = true;
        }
    }

    if (patch.height != null && patch.height !== '') {
        const height = Math.round(Number(patch.height));
        if (Number.isFinite(height) && height >= 40 && height <= 600 && height !== wallHeightForArea(area)) {
            area.height = height;
            changed = true;
        }
    }

    if (patch.length != null && patch.length !== '') {
        const nextLength = Math.round(Number(patch.length));
        const currentLength = selectedWallLengthCm(area);
        if (Number.isFinite(nextLength) && nextLength >= 40 && nextLength !== currentLength) {
            const edgeIndex = wallSegments(area)[selectedWallEdgeIndex] ? selectedWallEdgeIndex : 0;
            const previous = area.points.map((p) => ({ x: p.x, y: p.y }));
            const nextPoints = setWallEdgeLength(area.points, edgeIndex, nextLength);
            drawnAreas = syncMatchingAreaPoints(drawnAreas, nextPoints, previous).map((item) => {
                if (item.id !== area.id) return item;
                const updated = { ...item, points: nextPoints };
                if (updated.type === 'wall') updated.pathData = calculateWallPath(nextPoints, updated.thickness || 15);
                return updated;
            });
            const edited = drawnAreas.find((item) => item.id === area.id);
            if (edited?.type === 'wall') edited.pathData = calculateWallPath(edited.points, edited.thickness || 15);
            changed = true;
        }
    }

    if (!changed) return false;
    const readout = document.getElementById('ux-wall-thickness-readout');
    const live = drawnAreas.find((item) => item.id === selectedAreaId);
    if (readout && live) readout.textContent = `厚 ${Math.round(live.thickness || 15)} cm`;
    renderAllDrawnAreas();
    if (selectedAreaId) renderVertexHandles(drawnAreas.find((item) => item.id === selectedAreaId));
    updateQuotation();
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
    return true;
}

function wallSegmentCorners(a, b, thickness) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * (thickness / 2);
    const ny = (dx / len) * (thickness / 2);
    return [
        { x: a.x + nx, y: a.y + ny },
        { x: b.x + nx, y: b.y + ny },
        { x: b.x - nx, y: b.y - ny },
        { x: a.x - nx, y: a.y - ny },
    ];
}

function resolveCurrentWallPoint(x, y, altKey = false) {
    const targets = collectWallSnapTargets(drawnAreas);
    const anchor = wallChain?.anchor || null;
    return resolveWallChainPoint({
        x,
        y,
        anchor,
        endpoints: targets.endpoints,
        edges: targets.edges,
        altKey,
        endpointThreshold: 18,
        edgeThreshold: 18,
        gridCm: 10,
    });
}

function commitWallSegment(from, to) {
    const thickness = wallThicknessCm();
    const area = {
        id: `area-wall-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'wall',
        points: [{ x: from.x, y: from.y }, { x: to.x, y: to.y }],
        thickness,
        pathData: calculateWallPath([{ x: from.x, y: from.y }, { x: to.x, y: to.y }], thickness),
        areaInPing: 0,
        note: '',
    };
    drawnAreas.push(area);
    studioCleared = false;
    if (wallChain) wallChain.ids.push(area.id);
    renderAllDrawnAreas();
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function undoLastWallSegment() {
    if (!isDrawing || currentDrawingType !== 'wall' || !wallChain) return false;
    if (wallChain.ids.length) {
        const start = wallChain.start ? { ...wallChain.start } : null;
        const remainingIds = wallChain.ids.slice(0, -1);
        undo();
        const last = remainingIds.length
            ? drawnAreas.find((area) => area.id === remainingIds[remainingIds.length - 1])
            : null;
        isDrawing = true;
        currentDrawingType = 'wall';
        wallChain = {
            start,
            ids: remainingIds,
            anchor: last?.points?.[1]
                ? { x: last.points[1].x, y: last.points[1].y }
                : start,
        };
        currentDrawingPoints = wallChain.anchor ? [{ ...wallChain.anchor }] : [];
        document.body.classList.add('ux-wall-draw');
        canvas.style.cursor = 'crosshair';
        document.getElementById('drawing-preview-layer').style.display = 'block';
        updateDrawingPreview();
        scheduleLp3dRebuild();
        notifyStudioUi();
        return true;
    }
    if (wallChain.anchor) {
        wallChain.anchor = null;
        wallChain.start = null;
        currentDrawingPoints = [];
        updateDrawingPreview();
        notifyStudioUi();
        return true;
    }
    return false;
}

function finishWallChain() {
    wallChain = null;
    cancelDrawing(true);
}

function startDrawing(type) {
    if (isDrawing && currentDrawingType === 'wall' && type === 'wall') {
        finishWallChain();
    }
    if (isDrawing) {
        showGlobalNotification('已在繪圖模式中，請先完成或取消。', 3000, 'warning');
        return;
    }
    pendingOpeningKind = null;
    isDrawing = true;
    currentDrawingType = type;
    currentDrawingPoints = [];
    drawingSnapVertices = collectVerticesFromDrawnAreas(drawnAreas);
    wallChain = type === 'wall' ? { anchor: null, start: null, ids: [] } : null;
    document.body.classList.toggle('ux-wall-draw', type === 'wall');
    const overlay = document.getElementById('drawing-overlay');
    if (overlay) overlay.style.display = type === 'wall' ? 'none' : 'block';
    document.getElementById('design-canvas').style.cursor = 'crosshair';
    if (type !== 'wall') {
        document.getElementById('design-canvas').style.zIndex = '99';
        showGlobalNotification('繪圖模式已啟用。點擊畫布以放置頂點，按 Enter 完成，按 Esc 取消。', 8000, 'info');
        document.querySelectorAll('.placed-cabinet').forEach(el => {
            el.style.opacity = '0.3';
            el.style.pointerEvents = 'none';
        });
    }
    try {
        document.getElementById('lp-3d-viewport')?.querySelector('canvas')?.releasePointerCapture?.(1);
    } catch (_) { /* ignore */ }
    lp3dViewer?.restoreOrbitInteraction?.();
    // 根據繪圖類型，隱藏另一種類型的區域
    if (type === 'ceiling') {
        document.getElementById('show-floors-toggle').checked = false;
    } else if (type === 'floor') {
        document.getElementById('show-ceilings-toggle').checked = false;
    } else if (type === 'wall') {
        // 繪製牆壁時，通常不需要隱藏其他層，或者可以選擇隱藏天花板以便看清牆壁位置
    }
    renderAllDrawnAreas();
    notifyStudioUi();
}

function handleDrawingClick(e) {
    const drawPoint = clientToCanvasPoint(e.clientX, e.clientY);
    let x = drawPoint.x;
    let y = drawPoint.y;

    if (isDrawing && currentDrawingType === 'wall') {
        const resolved = resolveCurrentWallPoint(x, y, e.altKey);
        if (!wallChain) wallChain = { anchor: null, start: null, ids: [] };
        if (!wallChain.anchor) {
            wallChain.anchor = { x: resolved.x, y: resolved.y };
            wallChain.start = { x: resolved.x, y: resolved.y };
            currentDrawingPoints = [{ ...wallChain.anchor }];
            updateDrawingPreview();
            notifyStudioUi();
            return;
        }
        const from = wallChain.anchor;
        const to = { x: resolved.x, y: resolved.y };
        if (Math.hypot(to.x - from.x, to.y - from.y) < 8) return;
        commitWallSegment(from, to);
        wallChain.anchor = { ...to };
        currentDrawingPoints = [{ ...to }];
        updateDrawingPreview();
        return;
    }

    if (isDrawing) {
        const resolved = resolveDrawingPointerPosition({
            x,
            y,
            altKey: e.altKey,
            currentDrawingPoints,
            areaVertices: drawingSnapVertices,
        });
        if (resolved.snapToStart && currentDrawingPoints.length > 2) {
            finishDrawing();
            return;
        }
        x = resolved.x;
        y = resolved.y;
    }

    currentDrawingPoints.push({ x, y });
    // [您的要求] 新增：更新繪圖預覽
    updateDrawingPreview();
}

// [您的要求] 新增：更新繪圖預覽的函式
function updateDrawingPreview(tempNextPoint = null) {
    const polyline = document.getElementById('drawing-preview-polyline');
    const polygon = document.getElementById('drawing-preview-polygon');
    const verticesGroup = document.getElementById('drawing-preview-vertices');
    const guide = document.getElementById('drawing-preview-guide');
    const snapDot = document.getElementById('drawing-preview-snap');

    let previewPoints = [...currentDrawingPoints];
    if (tempNextPoint) {
        previewPoints.push(tempNextPoint);
    }
    const pointsStr = previewPoints.map(p => `${p.x},${p.y}`).join(' ');

    if (polyline) {
        polyline.setAttribute('points', pointsStr);
        polyline.setAttribute('stroke-width', currentDrawingType === 'wall' ? '12' : '2');
    }
    if (guide) {
        if (currentDrawingType === 'wall' && wallChain?.anchor && tempNextPoint) {
            const a = wallChain.anchor;
            guide.setAttribute('x1', String(a.x));
            guide.setAttribute('y1', String(a.y));
            guide.setAttribute('x2', String(tempNextPoint.x));
            guide.setAttribute('y2', String(tempNextPoint.y));
            guide.style.display = '';
        } else {
            guide.style.display = 'none';
        }
    }
    if (snapDot) {
        if (currentDrawingType === 'wall' && tempNextPoint) {
            snapDot.setAttribute('cx', String(tempNextPoint.x));
            snapDot.setAttribute('cy', String(tempNextPoint.y));
            snapDot.style.display = '';
        } else {
            snapDot.style.display = 'none';
        }
    }
    // [您的要求] 新增：更新預覽頂點
    if (verticesGroup) {
        verticesGroup.innerHTML = ''; // 清空舊的點
        currentDrawingPoints.forEach(p => {
            const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            circle.setAttribute('cx', p.x);
            circle.setAttribute('cy', p.y);
            circle.setAttribute('r', '4'); // 預覽點的大小
            circle.setAttribute('fill', '#3b82f6');
            verticesGroup.appendChild(circle);
        });
    }
    // [您的要求] 繪製牆壁時不顯示預覽填充
    if (currentDrawingType === 'wall') {
        polygon.style.display = 'none';
    } else {
        // 當有超過兩個點時，才顯示預覽的閉合區域
        if (polygon && previewPoints.length > 2) {
            polygon.setAttribute('points', pointsStr);
            polygon.style.display = 'block';
        } else if (polygon) {
            polygon.style.display = 'none';
        }
    }
    const segmentLabel = document.getElementById('drawing-preview-segment-label');
    if (segmentLabel) {
        if (tempNextPoint && currentDrawingPoints.length > 0) {
            const last = currentDrawingPoints[currentDrawingPoints.length - 1];
            const len = segmentLengthCmRounded(last, tempNextPoint);
            const mx = (last.x + tempNextPoint.x) / 2;
            const my = (last.y + tempNextPoint.y) / 2 - 10;
            segmentLabel.setAttribute('x', String(mx));
            segmentLabel.setAttribute('y', String(my));
            segmentLabel.textContent = `${len} cm`;
            segmentLabel.style.display = '';
        } else {
            segmentLabel.textContent = '';
            segmentLabel.style.display = 'none';
        }
    }

    document.getElementById('drawing-preview-layer').style.display = 'block';
}

function finishDrawing() {
    dbgLog('finishDrawing called. Points:', currentDrawingPoints.length);

    if (currentDrawingType === 'wall') {
        finishWallChain();
        return;
    }

    // [核心重構] 根據您的需求，修改牆壁繪製邏輯
    if (currentDrawingType === 'wall') { // 牆壁繪製模式
        if (currentDrawingPoints.length < 3) {
            showGlobalNotification('至少需要 3 個頂點才能形成閉合牆體。', 3000, 'error');
            cancelDrawing();
            return;
        }

        // 1. 自動閉合與校正
        const firstPoint = currentDrawingPoints[0];
        let lastPoint = currentDrawingPoints[currentDrawingPoints.length - 1];

        // 檢查最後一點與第一點的垂直/水平對齊 (Ortho Snap)
        if (Math.abs(lastPoint.x - firstPoint.x) < 10) { // 10px 容錯
            lastPoint.x = firstPoint.x;
        }
        if (Math.abs(lastPoint.y - firstPoint.y) < 10) {
            lastPoint.y = firstPoint.y;
        }

        // [修正] 保持頂點唯一性：如果最後一點與第一點重合（使用者點擊起點結束），則移除最後一點
        // 這樣可以避免雙重頂點導致拖曳時的問題，且 SVG polygon 會自動閉合
        if (lastPoint.x === firstPoint.x && lastPoint.y === firstPoint.y) {
            currentDrawingPoints.pop();
        }

        const wallThickness = parseInt(document.getElementById('wall-thickness-input').value) || 15;
        
        // [修正] 使用新的輔助函式計算路徑，自動判斷方向確保向外擴
        const finalPathData = calculateWallPath(currentDrawingPoints, wallThickness);

        // 4. 建立新的 Area 物件，存入 drawnAreas 陣列
        const newWallArea = {
            id: `area-${Date.now()}`,
            type: 'wall',
            points: currentDrawingPoints, // 儲存原始點位以便後續編輯
            thickness: wallThickness, // [新增] 儲存牆壁厚度，以便後續編輯時重算
            pathData: finalPathData, // 儲存計算好的 SVG 路徑
            areaInPing: 0, // 牆壁通常不算坪數，但保留欄位
            note: ''
        };

        drawnAreas.push(newWallArea);
        studioCleared = false;
        renderAllDrawnAreas();
        saveState();
        updateQuotation();
        cancelDrawing();

    } else { // 原有的天花板/地板邏輯
        if (currentDrawingPoints.length < 3) {
            showGlobalNotification('至少需要 3 個頂點才能形成一個區域。', 3000, 'error');
            cancelDrawing();
            return;
        }
        try {
            const centroidData = getPolygonCentroid(currentDrawingPoints);
            const calculatedArea = centroidData.area;
            const areaInPing = Math.ceil(Math.abs(calculatedArea) / 30000);

            // [v9.4 修正] 嘗試連結元件資料 (支援天花板與地板)
            let linkedComponent = null;
            let targetName = '';

            // [v9.7] 定義預設的元件資料 (Fallback)，確保即使 Sheet 未載入也能正常運作
            const ceilingDef = {
                name: '平釘天花板', group: '木作', unitPrice: 3400, addonsConfig: [
                    { name: '迴風口', unit: '處', price: 2000 },
                    { name: '維修孔(60X60內)', unit: '處', price: 1200 },
                    { name: '特殊加工(留縫)', unit: '公分', price: 20 }
                ]
            };
            const floorDef = {
                name: '超耐磨木地板', group: '地板工程', unitPrice: 3950, addonsConfig: [
                    { name: '升級12mm', unit: '坪', price: 1000 },
                    { name: '不足5坪加基本工資', unit: '式', price: 2500 },
                    { name: '傢俱位移', unit: '式', price: 2000 }
                ]
            };

            if (currentDrawingType === 'ceiling') {
                targetName = '平釘天花板';
                linkedComponent = ceilingDef;
            } else if (currentDrawingType === 'floor') {
                targetName = '超耐磨木地板'; // [v9.7 修正] 名稱對應 Sheet 資料
                linkedComponent = floorDef;
            }

            if (targetName) {
                for (const group in cabinetCategories) {
                    const found = cabinetCategories[group].find(c => c.name === targetName);
                    if (found) { linkedComponent = found; break; } // 若 Sheet 中有定義，則覆蓋預設值
                }
            }

            drawnAreas.push({
                id: `area-${Date.now()}`,
                type: currentDrawingType,
                points: [...currentDrawingPoints],
                areaInPing: areaInPing,
                note: '',
                customAddons: [], // [v9.3] 初始化自訂副屬性
                linkedComponent: linkedComponent || {}, // [v9.3] 連結元件資料
                addons: (linkedComponent && linkedComponent.addonsConfig) ? new Array(linkedComponent.addonsConfig.length).fill(0) : [] // [v9.4] 初始化預設副屬性數量
            });
            studioCleared = false;
            renderAllDrawnAreas();
            updateQuotation();
            saveState();
            cancelDrawing(true); // [v9.6] 確保傳入 true 以靜默取消，解決「地板連起來後會顯示繪圖已取消」的問題
        } catch (e) {
            console.error('finishDrawing error:', e);
            showGlobalNotification('繪圖錯誤: ' + e.message, 3000, 'error');
            cancelDrawing();
        }
    }
}

function cancelDrawing(silent = false) {
    isDrawing = false;
    wallChain = null;
    currentDrawingPoints = [];
    drawingSnapVertices = [];
    document.body.classList.remove('ux-wall-draw');
    document.getElementById('drawing-overlay').style.display = 'none';
    canvas.style.cursor = 'default';
    const guide = document.getElementById('drawing-preview-guide');
    const snapDot = document.getElementById('drawing-preview-snap');
    if (guide) guide.style.display = 'none';
    if (snapDot) snapDot.style.display = 'none';
    // [您的要求] 新增：清除並隱藏預覽圖層
    document.getElementById('drawing-preview-layer').style.display = 'none';
    document.getElementById('drawing-preview-polyline').setAttribute('points', '');
    document.getElementById('drawing-preview-polygon').setAttribute('points', '');
    document.getElementById('drawing-preview-vertices').innerHTML = '';
    const segmentLabel = document.getElementById('drawing-preview-segment-label');
    if (segmentLabel) {
        segmentLabel.textContent = '';
        segmentLabel.style.display = 'none';
    }
    canvas.style.zIndex = 'auto';

    // 恢復元件的透明度與點擊事件
    renderAllCabinets();
    lp3dViewer?.restoreOrbitInteraction?.();
    if (!silent) showGlobalNotification('繪圖已取消', 2000, 'info');
    notifyStudioUi();
}
// [錯誤修正] 新增遺漏的 startCabDrag, startResize, toggleBgMode, updateBgScale 函式
function startRotateDrag(e, cab) {
    if (e.button !== 0 || isBgEditMode || isDrawing) return;
    e.stopPropagation();
    e.preventDefault();
    historyGesture.begin();
    isRotatingCab = true;
    selectCabinet(cab.id);
    const center = { x: cab.x + cab.currentW / 2, y: cab.y + cab.currentH / 2 };
    const rotateStart = clientToCanvasPoint(e.clientX, e.clientY);
    const mx = rotateStart.x;
    const my = rotateStart.y;
    rotateDrag = {
        cab,
        center,
        startAngle: Math.atan2(my - center.y, mx - center.x),
        startRotation: cab.rotation || 0,
    };
}

function startCabDrag(e, cab) {
    if (e.button !== 0 || isBgEditMode || isDrawing) return;
    if (structureTool) {
        startStructureDraft(e);
        return;
    }
    if (e.target.closest('.rotate-handle') || e.target.closest('.resize-handle')) return;
    e.stopPropagation();
    if (spacePanHeld) {
        const wrapper = document.getElementById('canvas-wrapper');
        if (wrapper) {
            studioPanState = {
                x: e.clientX,
                y: e.clientY,
                panX: viewPanX,
                panY: viewPanY,
                moved: false,
            };
            document.body.classList.add('ux-panning');
        }
        return;
    }
    if (e.shiftKey) {
        toggleCabinetInSelection(cab.id);
        return;
    }
    historyGesture.begin();
    isDraggingCab = true;
    currentDragCab = cab;
    selectCabinet(cab.id);
    const dragPoint = clientToCanvasPoint(e.clientX, e.clientY);
    const canvasX = dragPoint.x;
    const canvasY = dragPoint.y;

    if (isNaN(canvasX) || isNaN(canvasY)) {
        console.error('拖曳座標計算錯誤 (NaN)', { clientX: e.clientX, rect, safeScale });
        isDraggingCab = false;
        currentDragCab = null;
        dragGroupSnapshot = null;
        historyGesture.end();
        return;
    }

    dragOffset = { x: canvasX - cab.x, y: canvasY - cab.y };
    startPos = { x: cab.x, y: cab.y };
    dragStartMouse = { x: canvasX, y: canvasY }; // [v9.13] 記錄起始滑鼠位置
    dragStartClient = { x: e.clientX, y: e.clientY };
    dragMovedPastThreshold = false;
    const dragMembers = getSelectedCabinetObjects();
    const dragList = dragMembers.some((c) => c.id === cab.id) ? dragMembers : getLayoutGroupMembers(cab);
    dragGroupSnapshot = dragList.map((c) => ({ cab: c, startX: c.x, startY: c.y }));
}

function startResize(id, e, direction = null) {
    if (e.button !== 0) return;
    e.stopPropagation();
    historyGesture.begin();
    isResizing = true;
    resizeDirection = direction; // [v9.0] 記錄拉伸方向

    resizeTarget = placedCabinets.find(c => c.id === id);
    if (resizeTarget) {
        // [v9.0] 記錄起始滑鼠位置與原始幾何狀態
        resizeStart = {
            checkX: e.clientX, // 用 checkX 區別於 x/y (為了不混淆)
            checkY: e.clientY,
            x: resizeTarget.x,
            y: resizeTarget.y,
            w: resizeTarget.currentW,
            h: resizeTarget.currentH
        };
    }
}

// [新增] 開始拖曳標註
function startAnnotationDrag(e, anno, type) {
    if (e.button !== 0) return;
    e.stopPropagation();
    historyGesture.begin();
    isDraggingAnnotation = true;
    currentDragAnnotationId = anno.id;
    annotationDragType = type;
    selectAnnotation(anno.id);
    
    const annoPoint = clientToCanvasPoint(e.clientX, e.clientY);
    const mouseX = annoPoint.x;
    const mouseY = annoPoint.y;

    // 計算偏移量，防止跳動
    if (type === 'box') {
        annotationDragOffset = { x: mouseX - anno.x, y: mouseY - anno.y };
    } else {
        annotationDragOffset = { x: 0, y: 0 };
    }
}

function toggleBgMode(enabled) {
    isBgEditMode = enabled;
    const bgLayer = document.getElementById('bg-layer');
    const bgControls = document.getElementById('bg-controls');
    
    if (isBgEditMode) {
        bgLayer.style.cursor = 'grab';
        bgLayer.style.pointerEvents = 'auto';
        bgControls.classList.remove('opacity-50', 'pointer-events-none');
        showGlobalNotification('底圖調整模式：可拖曳底圖或使用滑桿縮放', 3000, 'info');
    } else {
        bgLayer.style.cursor = 'default';
        bgLayer.style.pointerEvents = 'none';
        bgControls.classList.add('opacity-50', 'pointer-events-none');
    }
}

function updateBgScale(scale) {
    bgScale = scale;
    document.getElementById('bg-scale').value = bgScale;
    document.getElementById('bg-scale-num').value = bgScale;
    updateBgTransform();
}



// [v8.8 新增] 更新畫布縮放 (Zoom In/Out) - 不影響資料結構，只改變顯示比例
function updateViewZoom(newScale) {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper) {
        viewScale = Math.min(3, Math.max(0.2, newScale));
        applyViewCamera();
        return;
    }
    const rect = wrapper.getBoundingClientRect();
    zoomViewAtClientPoint(newScale, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

// [v8.8 新增] 初始化縮放控制
function initZoomControls() {
    document.getElementById('zoom-in-btn').addEventListener('click', () => updateViewZoom(viewScale + 0.1));
    document.getElementById('zoom-out-btn').addEventListener('click', () => updateViewZoom(viewScale - 0.1));
    document.getElementById('zoom-reset-btn').addEventListener('click', () => updateViewZoom(1.0));

    document.addEventListener('wheel', (e) => {
        // [v9.8 新增] 底圖調整模式下，滾輪直接縮放底圖
        if (isBgEditMode) {
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.05 : 0.05;
            updateBgScale(Math.max(0.1, bgScale + delta));
            return;
        }

        const wrapper = document.getElementById('canvas-wrapper');
        const overCanvas = wrapper && (e.target === wrapper || wrapper.contains(e.target));
        const in3dOnly = document.body.classList.contains('lp-3d-mode') && !document.body.classList.contains('lp-split-mode');
        if (overCanvas && !in3dOnly) {
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.08 : 0.08;
            zoomViewAtClientPoint(viewScale + delta, e.clientX, e.clientY);
        }
    }, { passive: false });
}

// [v8.7 修復] 補回遺失的 updateBgTransform 函式，恢復底圖調整功能
function updateBgTransform() {
    const bgImg = document.getElementById('bg-img');
    if (bgImg) {
        // 設定 transform-origin 為左上角，讓位移和縮放更直觀
        bgImg.style.transformOrigin = '0 0';
        bgImg.style.transform = `translate(${bgPosition.x}px, ${bgPosition.y}px) scale(${bgScale})`;
        bgImg.style.opacity = String((bgOpacity || 55) / 100);
        // 確保在調整模式下顯示
        bgImg.style.display = 'block';
    }
}

// [您的要求] 新增：處理手動輸入尺寸變更的函式
function handleDimensionChange() {
    if (!selectedCabId) return;
    const cab = placedCabinets.find(c => c.id === selectedCabId);
    if (!cab) return;

    const widthInput = document.getElementById('selected-width');
    const heightInput = document.getElementById('selected-height');

    const newW = parseInt(widthInput.value, 10);
    const newH = parseInt(heightInput.value, 10);

    if (isNaN(newW) || isNaN(newH) || newW <= 0 || newH <= 0) {
        showGlobalNotification('請輸入有效的尺寸數字。', 3000, 'error');
        // 還原為原始值
        widthInput.value = cab.currentW;
        heightInput.value = cab.currentH;
        return;
    }

    const oldW = cab.currentW;
    const oldH = cab.currentH;

    cab.currentW = newW;
    cab.currentH = newH;

    if (checkCollision(cab, cab.id)) {
        showGlobalNotification('尺寸修改後與其他物件重疊，操作已取消。', 4000, 'warning');
        cab.currentW = oldW; cab.currentH = oldH; // 還原尺寸
        widthInput.value = cab.currentW;
        heightInput.value = cab.currentH;
    }
    saveState();
    applyCabinetVisualUpdate(cab);

    updateQuotation();
    updateSelectedPriceDisplay(cab.id);
}

// [修改] 處理才數變更
function handleCaiQtyChange() {
    if (!selectedCabId) return;
    const cab = placedCabinets.find(c => c.id === selectedCabId);
    if (!cab || cab.data.pricingType !== 'cai') return;

    const newQty = parseFloat(document.getElementById('selected-cai-qty').value);
    if (isNaN(newQty) || newQty < 0) {
        showGlobalNotification('請輸入有效的才數。', 3000, 'error');
        document.getElementById('selected-cai-qty').value = cab.caiQty || 0; // Restore old value
        return;
    }

    cab.caiQty = newQty;
    saveState();
    updateQuotation();
    // [v9.8 修正] 僅更新價格顯示
    updateSelectedPriceDisplay(cab.id);
}

// [您的要求] 新增復原/重做相關函式
let autosaveTimer = null;
let studioLayoutReady = false;
let studioCleared = false;
function scheduleAutosave() {
    if (isLayoutPlannerUrlPreview() || !studioLayoutReady) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => autoSave(true), 250);
}

function saveState() {
    historyGesture.requestSave();
    scheduleAutosave();
}

/**
 * 儲存當前的畫布狀態到歷史紀錄中（實際寫入 history 堆疊）
 */
/** history 底圖：每步 snapshot 存 src 字串參照（與 #222 模型一致，支援 A→B→undo） */
function snapshotBackgroundForHistory() {
    const bgImg = document.getElementById('bg-img');
    const src = bgImg?.src || '';
    const srcRef = src.startsWith('data:image') ? src : '';
    if (srcRef) layoutPlannerActiveBgDataUrl = srcRef;
    return {
        position: { x: bgPosition.x, y: bgPosition.y },
        scale: bgScale,
        src: srcRef,
    };
}

function resolveBackgroundDataUrlFromState(bg) {
    if (bg?.src && String(bg.src).startsWith('data:image')) return bg.src;
    return '';
}

function historyBackgroundFieldsEqual(bgA, bgB) {
    const a = bgA || {};
    const b = bgB || {};
    const srcA = a.src || '';
    const srcB = b.src || '';
    if (srcA !== srcB) return false;
    const stripSrc = (bg) => {
        const { src, ...rest } = bg;
        return rest;
    };
    return JSON.stringify(stripSrc(a)) === JSON.stringify(stripSrc(b));
}

function historyStatesEquivalent(prev, next) {
    if (!historyBackgroundFieldsEqual(prev.background, next.background)) return false;
    const omitBg = (s) => {
        const { background, ...rest } = s;
        return rest;
    };
    return JSON.stringify(omitBg(prev)) === JSON.stringify(omitBg(next));
}

function applyBackgroundFromHistoryState(bg) {
    const bgImg = document.getElementById('bg-img');
    const bgControls = document.getElementById('bg-controls');
    if (!bgImg) return;
    const dataUrl = resolveBackgroundDataUrlFromState(bg);
    if (!dataUrl) {
        bgImg.style.display = 'none';
        bgImg.removeAttribute('src');
        bgControls?.classList.add('opacity-50', 'pointer-events-none');
        bgScale = bg?.scale ?? 1.0;
        bgPosition = bg?.position ? { x: bg.position.x, y: bg.position.y } : { x: 0, y: 0 };
        const scaleInput = document.getElementById('bg-scale');
        const scaleNum = document.getElementById('bg-scale-num');
        if (scaleInput) scaleInput.value = String(bgScale);
        if (scaleNum) scaleNum.value = String(bgScale);
        updateBgTransform();
        return;
    }
    layoutPlannerActiveBgDataUrl = dataUrl;
    bgPosition = bg.position
        ? { x: bg.position.x, y: bg.position.y }
        : { x: 0, y: 0 };
    bgScale = bg.scale ?? 1.0;
    bgImg.src = dataUrl;
    bgImg.style.display = 'block';
    bgControls?.classList.remove('opacity-50', 'pointer-events-none');
    const scaleInput = document.getElementById('bg-scale');
    const scaleNum = document.getElementById('bg-scale-num');
    if (scaleInput) scaleInput.value = String(bgScale);
    if (scaleNum) scaleNum.value = String(bgScale);
    updateBgTransform();
}

function commitSaveState() {
    // 如果當前指針不在歷史紀錄的末尾 (表示已經執行過 undo)，
    // 則移除後續的所有 "redo" 狀態
    if (historyIndex < history.length - 1) {
        history = history.slice(0, historyIndex + 1);
    }

    // 深度複製當前狀態
    const constructionAreaEl = document.getElementById('construction-area');
    const currentState = {
        placedCabinets: JSON.parse(JSON.stringify(placedCabinets)),
        drawnAreas: JSON.parse(JSON.stringify(drawnAreas)),
        placedAnnotations: JSON.parse(JSON.stringify(placedAnnotations)), // [新增]
        background: snapshotBackgroundForHistory(),
        constructionArea: constructionAreaEl ? constructionAreaEl.value : '',
        quotationManualOverrides: JSON.parse(JSON.stringify(quotationManualOverrides)),
        quoteExtras: JSON.parse(JSON.stringify(quoteExtras)),
        layerVisibility: JSON.parse(JSON.stringify(layerVisibility)),
        roomHeightCm,
        wallFinish,
        counterFinish,
        lightingMood,
    };

    if (history.length > 0 && historyStatesEquivalent(history[history.length - 1], currentState)) {
        return;
    }

    history.push(currentState);

    // 如果歷史紀錄超過最大限制，則移除最舊的紀錄
    if (history.length > MAX_HISTORY_STATES) {
        history.shift();
    }

    historyIndex = history.length - 1;
    updateUndoRedoButtons();
    scheduleLp3dRebuild();
}

/**
 * 從歷史紀錄中載入一個指定的狀態
 * @param {object} state - 要載入的狀態物件
 */
function restoreHistorySelection(cabIds, cabId, areaId) {
    const liveCabIds = (cabIds || []).filter((id) => placedCabinets.some((cab) => cab.id === id));
    if (liveCabIds.length) {
        const primary = liveCabIds.includes(cabId) ? cabId : liveCabIds[0];
        selectCabinet(primary);
        if (liveCabIds.length > 1) {
            setCabinetSelection(liveCabIds, primary);
            refreshSelectedCabinetPanel(primary);
        }
        return;
    }
    if (areaId && drawnAreas.some((area) => area.id === areaId)) selectArea(areaId);
}

function loadState(state) {
    const keepCabIds = [...selectedCabIds];
    const keepCabId = selectedCabId;
    const keepAreaId = selectedAreaId;
    historyGesture.reset();
    placedCabinets = JSON.parse(JSON.stringify(state.placedCabinets));
    drawnAreas = JSON.parse(JSON.stringify(state.drawnAreas));
    placedAnnotations = state.placedAnnotations ? JSON.parse(JSON.stringify(state.placedAnnotations)) : []; // [新增]
    quotationManualOverrides = state.quotationManualOverrides
        ? JSON.parse(JSON.stringify(state.quotationManualOverrides))
        : {};
    quoteExtras = Array.isArray(state.quoteExtras)
        ? JSON.parse(JSON.stringify(state.quoteExtras))
        : [];
    layerVisibility = state.layerVisibility
        ? JSON.parse(JSON.stringify(state.layerVisibility))
        : {};
    if (Number(state.roomHeightCm) > 0) roomHeightCm = Math.round(Number(state.roomHeightCm));
    if (state.wallFinish) wallFinish = state.wallFinish;
    if (state.counterFinish) counterFinish = state.counterFinish;
    if (state.lightingMood) lightingMood = lightingPresetById(state.lightingMood).id;
    lp3dViewer?.setLightingMood?.(lightingMood);

    applyBackgroundFromHistoryState(state.background);

    const constructionAreaEl = document.getElementById('construction-area');
    if (constructionAreaEl) {
        constructionAreaEl.value = state.constructionArea !== undefined ? state.constructionArea : '';
    }

    renderAllCabinets();
    renderAllDrawnAreas();
    renderAllAnnotations(); // [新增]
    renderLayerVisibilityPanel();
    applyLayerVisibilityRefresh();
    updateBgTransform();
    updateQuotation();
    refreshBudgetModalIfOpen();
    deselectAll();
    deselectAllAreas();
    restoreHistorySelection(keepCabIds, keepCabId, keepAreaId);
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function flushHistoryGesture() {
    if (!historyGesture.isActive()) return;
    while (historyGesture.isActive()) historyGesture.end();
}

function undo() {
    flushHistoryGesture();
    if (historyIndex > 0) {
        historyIndex--;
        loadState(history[historyIndex]);
        updateUndoRedoButtons();
        showGlobalNotification('已復原上一步', 1200, 'info');
    }
}

function redo() {
    flushHistoryGesture();
    if (historyIndex < history.length - 1) {
        historyIndex++;
        loadState(history[historyIndex]);
        updateUndoRedoButtons();
        showGlobalNotification('已重做', 1200, 'info');
    }
}

function updateUndoRedoButtons() {
    const canUndo = historyIndex > 0;
    const canRedo = historyIndex < history.length - 1;
    for (const id of ['undo-btn', 'ux-undo-btn']) {
        const btn = document.getElementById(id);
        if (btn) btn.disabled = !canUndo;
    }
    for (const id of ['redo-btn', 'ux-redo-btn']) {
        const btn = document.getElementById(id);
        if (btn) btn.disabled = !canRedo;
    }
}

function rebaseHistory() {
    historyGesture.reset();
    history = [];
    historyIndex = -1;
    commitSaveState();
}

// [新增] 說明 Modal 控制
function openHelpModal() {
    document.getElementById('help-modal').style.display = 'flex';
}

function closeHelpModal() {
    document.getElementById('help-modal').style.display = 'none';
}

function closeLayoutPlanner3D() {
    if (!lp3dMode) return;
    const toggleBtn = document.getElementById('toggle-3d-view-btn');
    const overlay = document.getElementById('lp-3d-overlay');
    lp3dMode = false;
    document.body.classList.remove('lp-3d-mode');
    if (overlay) overlay.setAttribute('aria-hidden', 'true');
    if (toggleBtn) {
        toggleBtn.textContent = '🧊 3D 檢視';
        toggleBtn.title = '將牆體與櫃體以 3D 預覽（不影響 2D 編輯）';
    }
    cancelScheduledLp3dRebuild();
    if (lp3dViewer) lp3dViewer.close();
}

function initLayoutPlanner3D() {
    const toggleBtn = document.getElementById('toggle-3d-view-btn');
    if (!document.getElementById('lp-3d-viewport') || !toggleBtn) return;

    const model3dSel = document.getElementById('selected-model3d-kind');
    if (model3dSel && !model3dSel.dataset.lpBound) {
        model3dSel.dataset.lpBound = '1';
        model3dSel.addEventListener('change', () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            if (!cab) return;
            cab.model3dKind = model3dSel.value;
            saveState();
        });
    }

    toggleBtn.addEventListener('click', async () => {
        const overlay = document.getElementById('lp-3d-overlay');
        if (!lp3dMode) {
            if (lp3dOpening) return;
            lp3dOpening = true;
            toggleBtn.disabled = true;
            try {
                const viewer = await ensureLp3dViewer();
                lp3dMode = true;
                document.body.classList.add('lp-3d-mode');
                if (overlay) overlay.setAttribute('aria-hidden', 'false');
                toggleBtn.textContent = '📐 2D 平面';
                toggleBtn.title = '返回 2D 平面編輯';
                viewer.open();
                viewer.rebuild();
            } catch (err) {
                console.error('[LP 3D]', err);
                const webglHint = lp3dViewer?.getUserHint?.()
                    || document.getElementById('lp-3d-hint')?.textContent?.trim();
                resetLp3dViewerAfterLoadFailure();
                lp3dMode = false;
                document.body.classList.remove('lp-3d-mode');
                if (overlay) overlay.setAttribute('aria-hidden', 'true');
                toggleBtn.textContent = '🧊 3D 檢視';
                toggleBtn.title = '將牆體與櫃體以 3D 預覽（不影響 2D 編輯）';
                const notifyMsg = (webglHint && /WebGL/i.test(webglHint))
                    ? webglHint
                    : '3D 模組載入失敗，平面編輯仍可使用';
                showGlobalNotification(notifyMsg, 6000, 'error');
            } finally {
                lp3dOpening = false;
                toggleBtn.disabled = false;
            }
            return;
        }

        closeLayoutPlanner3D();
    });
}

function bindGlobalPointerEndForDrag() {
    const finish = () => endDrag();
    window.addEventListener('mouseup', finish);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', () => {
        if (
            isDraggingCab
            || isResizing
            || isDraggingVertex
            || isDraggingAnnotation
            || isDraggingBg
        ) {
            finish();
        }
    });
}

async function loadTanxinQuoteCatalog() {
    try {
        const res = await fetch('./fixtures/lp-tanxin-quote-catalog.json', { cache: 'no-store' });
        if (!res.ok) throw new Error(`報價目錄 ${res.status}`);
        tanxinQuoteCatalog = await res.json();
    } catch (err) {
        console.warn('[LP] 添心報價目錄載入失敗', err);
        tanxinQuoteCatalog = { categories: [], taxRate: 0.05, taxNote: TANXIN_TAX_NOTE };
    }
}

function renderTanxinQuotePicker() {
    const host = document.getElementById('tanxin-quote-picker');
    if (!host) return;
    const categories = tanxinQuoteCatalog.categories || [];
    const active = host.dataset.category || categories[0]?.id || '';
    const query = (document.getElementById('tanxin-quote-search')?.value || '').trim();
    const category = categories.find((item) => item.id === active) || categories[0];
    const items = (category?.items || []).filter((item) => !query || item.name.includes(query) || (item.note || '').includes(query));
    host.dataset.category = category?.id || '';
    host.innerHTML = `
        <div class="tanxin-quote-picker-head">
            <strong>添心原始報價項目</strong>
            <span>${flattenTanxinQuoteCatalog(tanxinQuoteCatalog).length} 項</span>
        </div>
        <div class="tanxin-quote-cats">
            ${categories.map((item) => `<button type="button" data-quote-cat="${escapeHtml(item.id)}" class="${item.id === category?.id ? 'ux-active' : ''}">${escapeHtml(item.label)}</button>`).join('')}
        </div>
        <input id="tanxin-quote-search" type="search" placeholder="搜尋工程項目" value="${escapeHtml(query)}">
        <div class="tanxin-quote-list">
            ${items.slice(0, 80).map((item) => `
                <button type="button" class="tanxin-quote-item" data-quote-id="${escapeHtml(item.id)}">
                    <span>${escapeHtml(item.name)}</span>
                    <em>${escapeHtml(item.unit)} · $${Number(item.unitPrice || 0).toLocaleString()}</em>
                </button>`).join('') || '<p>此分類沒有符合的項目</p>'}
        </div>
        <div class="tanxin-quote-extras">
            ${quoteExtras.map((extra) => `
                <div class="tanxin-quote-extra" data-extra-id="${escapeHtml(extra.id)}">
                    <strong>${escapeHtml(extra.name)}</strong>
                    <label>數量 <input type="number" step="any" data-extra-field="quantity" value="${extra.quantity}"></label>
                    <label>單價 <input type="number" step="any" data-extra-field="unitPrice" value="${extra.unitPrice}"></label>
                    <label>備註 <input type="text" data-extra-field="note" value="${escapeHtml(extra.note)}"></label>
                    <button type="button" data-extra-remove="${escapeHtml(extra.id)}">移除</button>
                </div>`).join('')}
        </div>`;
    host.querySelectorAll('[data-quote-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            host.dataset.category = btn.dataset.quoteCat;
            renderTanxinQuotePicker();
        });
    });
    host.querySelector('#tanxin-quote-search')?.addEventListener('input', () => renderTanxinQuotePicker());
    host.querySelectorAll('[data-quote-id]').forEach((btn) => {
        btn.addEventListener('click', () => addTanxinQuoteExtra(btn.dataset.quoteId));
    });
    host.querySelectorAll('[data-extra-id]').forEach((row) => {
        row.querySelectorAll('[data-extra-field]').forEach((input) => {
            input.addEventListener('change', () => updateTanxinQuoteExtra(row.dataset.extraId, input.dataset.extraField, input.value));
        });
    });
    host.querySelectorAll('[data-extra-remove]').forEach((btn) => {
        btn.addEventListener('click', () => removeTanxinQuoteExtra(btn.dataset.extraRemove));
    });
}

function addTanxinQuoteExtra(catalogId) {
    const item = flattenTanxinQuoteCatalog(tanxinQuoteCatalog).find((entry) => entry.id === catalogId);
    if (!item) return;
    quoteExtras.push(normalizeQuoteExtra({
        id: `extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        catalogId: item.id,
        name: item.name,
        group: item.group,
        unit: item.unit,
        unitPrice: item.unitPrice,
        quantity: 1,
        note: item.note,
    }, quoteExtras.length));
    updateQuotation();
    renderBudgetTable();
    saveState();
}

function updateTanxinQuoteExtra(id, field, value) {
    const extra = quoteExtras.find((item) => item.id === id);
    if (!extra) return;
    if (field === 'quantity' || field === 'unitPrice') extra[field] = Number(value) || 0;
    else extra[field] = value;
    updateQuotation();
    renderBudgetTable();
    saveState();
}

function removeTanxinQuoteExtra(id) {
    quoteExtras = quoteExtras.filter((item) => item.id !== id);
    updateQuotation();
    renderBudgetTable();
    saveState();
}

function exportQuoteJson() {
    const quotation = getQuotationForDisplay();
    const payload = {
        company: '添心設計',
        version: '2.0',
        taxNote: TANXIN_TAX_NOTE,
        untaxedTotal: quotation.grandTotal,
        tax: quotation.tax,
        lineItems: quotation.lineItems.filter((item) => !item.isHeader),
        quoteExtras,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `tanxin-quote-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
}

function clientToCanvasPoint(clientX, clientY) {
    const wrapper = document.getElementById('canvas-wrapper');
    const rect = wrapper.getBoundingClientRect();
    const scale = viewScale || 1;
    return {
        x: (clientX - rect.left - viewPanX) / scale,
        y: (clientY - rect.top - viewPanY) / scale,
    };
}

function stageContainsClientPoint(clientX, clientY) {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper || getComputedStyle(wrapper).visibility === 'hidden') return false;
    const rect = wrapper.getBoundingClientRect();
    return rect.width > 0 && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
}

function catalogDragFootprint(payload) {
    if (payload?.kind === 'combo') {
        const combo = seedComboById(payload.comboId);
        let width = 280;
        let depth = 80;
        if (combo?.members?.length) {
            width = 40;
            depth = 40;
            combo.members.forEach((member) => {
                const item = findCatalogItemByName(member.name) || {};
                width = Math.max(width, (member.dx || 0) + (Number(item.width) || 60));
                depth = Math.max(depth, (member.dy || 0) + (Number(item.depth) || 40));
            });
        }
        return { width, depth, name: payload.label || combo?.label || '組合樣板' };
    }
    const item = payload?.item || {};
    return { width: item.width || 60, depth: item.depth || 40, name: item.name || '元件' };
}

function probeCatalogDropPose(payload, centerX, centerY) {
    const foot = catalogDragFootprint(payload);
    const pose = {
        x: centerX - foot.width / 2,
        y: centerY - foot.depth / 2,
        width: foot.width,
        depth: foot.depth,
        rotation: 0,
    };
    if (payload?.kind === 'item' && studioSnapEnabled) {
        const cab = {
            id: 'drop-probe',
            data: payload.item,
            x: pose.x,
            y: pose.y,
            rotation: 0,
            currentW: foot.width,
            currentH: foot.depth,
            mirrored: false,
        };
        orientAndSnapCabinetToWall(cab, 160);
        pose.x = cab.x;
        pose.y = cab.y;
        pose.rotation = cab.rotation || 0;
    }
    const ws = getWorkspaceCanvasPx();
    pose.x = Math.max(0, Math.min(ws - pose.width, pose.x));
    pose.y = Math.max(0, Math.min(ws - pose.depth, pose.y));
    return pose;
}

function ensureCatalogDragGhost() {
    let ghost = document.getElementById('ux-catalog-drag-ghost');
    if (!ghost) {
        ghost = document.createElement('div');
        ghost.id = 'ux-catalog-drag-ghost';
        document.body.appendChild(ghost);
    }
    return ghost;
}

function ensureDropPreview2d() {
    let preview = document.getElementById('ux-drop-preview');
    if (!preview && canvas) {
        preview = document.createElement('div');
        preview.id = 'ux-drop-preview';
        canvas.appendChild(preview);
    }
    return preview;
}

function hideCatalogDropPreviews() {
    const preview = document.getElementById('ux-drop-preview');
    if (preview) preview.hidden = true;
    lp3dViewer?.hideCatalogDropPreview?.();
}

function updateCatalogDropPreview(clientX, clientY) {
    if (!catalogPointerDrag) return;
    const foot = catalogDragFootprint(catalogPointerDrag.payload);
    const viewport = document.getElementById('lp-3d-viewport');
    const canvas3d = viewport?.querySelector('canvas');
    const over3d = canvas3d && (() => {
        const rect = canvas3d.getBoundingClientRect();
        const overlay = document.getElementById('lp-3d-overlay');
        const overlayOpen = overlay && overlay.getAttribute('aria-hidden') !== 'true' && getComputedStyle(overlay).display !== 'none';
        return overlayOpen && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
    })();
    const over2d = stageContainsClientPoint(clientX, clientY);
    hideCatalogDropPreviews();
    if (over2d) {
        const point = clientToCanvasPoint(clientX, clientY);
        const pose = probeCatalogDropPose(catalogPointerDrag.payload, point.x, point.y);
        const preview = ensureDropPreview2d();
        preview.hidden = false;
        preview.style.left = `${pose.x}px`;
        preview.style.top = `${pose.y}px`;
        preview.style.width = `${pose.width}px`;
        preview.style.height = `${pose.depth}px`;
        preview.style.transform = `rotate(${pose.rotation}deg)`;
        catalogPointerDrag.drop = { surface: '2d', pose, point };
        return;
    }
    if (over3d) {
        const point = lp3dViewer?.floorCanvasPointFromClient?.(clientX, clientY);
        if (!point) return;
        const pose = probeCatalogDropPose(catalogPointerDrag.payload, point.x, point.y);
        lp3dViewer?.showCatalogDropPreview?.(pose);
        catalogPointerDrag.drop = { surface: '3d', pose, point };
    }
}

function finishCatalogPointerDrop() {
    if (catalogGesturePlaced) return false;
    if (!catalogPointerDrag?.moved || !catalogPointerDrag.drop) return false;
    const { payload, drop } = catalogPointerDrag;
    const placed = placeCatalogPayload(payload, drop.pose);
    if (placed) catalogGesturePlaced = true;
    return placed;
}

function placeCatalogPayload(payload, pose) {
    if (!payload || !pose) return false;
    if (payload.kind === 'combo') {
        placeSeedCombo(payload.comboId, { x: pose.x, y: pose.y }, { topLeft: true });
        return true;
    }
    if (!payload.item) return false;
    const before = placedCabinets.length;
    addCabinet(payload.item, pose.x, pose.y);
    const cab = placedCabinets[placedCabinets.length - 1];
    if (cab && placedCabinets.length > before && Number.isFinite(pose.rotation)) {
        cab.rotation = pose.rotation;
        renderAllCabinets();
    }
    scheduleLp3dRebuild();
    notifyStudioUi();
    return placedCabinets.length > before;
}

function catalogPayloadFromDataTransfer(dataTransfer) {
    const raw = dataTransfer?.getData?.(CATALOG_DRAG_MIME)
        || dataTransfer?.getData?.('application/json')
        || '';
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed?.kind === 'combo' || parsed?.item) return parsed;
            if (parsed?.name) return { kind: 'item', item: parsed };
        } catch {
            // dataTransfer 在部分瀏覽器的 drop 當下可能是空的，改用拖曳開始時記下的資料
        }
    }
    return catalogHtmlDragPayload;
}

function clientPointOverRect(clientX, clientY, rect) {
    return !!rect && rect.width > 0 && rect.height > 0
        && clientX >= rect.left && clientX <= rect.right
        && clientY >= rect.top && clientY <= rect.bottom;
}

function resolveCatalogDropPose(payload, clientX, clientY) {
    const viewport = document.getElementById('lp-3d-viewport');
    const canvas3d = viewport?.querySelector('canvas');
    const overlay = document.getElementById('lp-3d-overlay');
    const overlayOpen = overlay && overlay.getAttribute('aria-hidden') !== 'true' && getComputedStyle(overlay).display !== 'none';
    const rect3d = canvas3d?.getBoundingClientRect();
    const over3d = overlayOpen && clientPointOverRect(clientX, clientY, rect3d);
    const over2d = stageContainsClientPoint(clientX, clientY);
    if (over2d && !over3d) {
        const point = clientToCanvasPoint(clientX, clientY);
        return { surface: '2d', pose: probeCatalogDropPose(payload, point.x, point.y), point };
    }
    if (over3d) {
        const point = lp3dViewer?.floorCanvasPointFromClient?.(clientX, clientY);
        if (point) return { surface: '3d', pose: probeCatalogDropPose(payload, point.x, point.y), point };
        const fallback = getViewCenterCanvasPoint();
        return { surface: '3d', pose: probeCatalogDropPose(payload, fallback.x, fallback.y), point: fallback };
    }
    if (over2d) {
        const point = clientToCanvasPoint(clientX, clientY);
        return { surface: '2d', pose: probeCatalogDropPose(payload, point.x, point.y), point };
    }
    return null;
}

function setCatalogDropHighlight(surface) {
    document.getElementById('canvas-wrapper')?.classList.toggle('ux-drop-ready', surface === '2d');
    document.getElementById('lp-3d-overlay')?.classList.toggle('ux-drop-ready', surface === '3d');
    document.getElementById('design-canvas')?.classList.toggle('ux-drop-ready', surface === '2d');
}

function clearCatalogDropHighlight() {
    setCatalogDropHighlight('');
}

function bindCatalogHtmlDrag(el, payloadFactory) {
    if (!el || el.dataset.catalogHtmlDrag === '1') return;
    el.dataset.catalogHtmlDrag = '1';
    el.draggable = true;
    el.addEventListener('dragstart', (event) => {
        const payload = payloadFactory();
        catalogHtmlDragPayload = payload;
        catalogHtmlDragActive = true;
        catalogPointerDrag = null;
        catalogClickSuppress = true;
        catalogGesturePlaced = false;
        const encoded = JSON.stringify(payload);
        event.dataTransfer?.setData(CATALOG_DRAG_MIME, encoded);
        event.dataTransfer?.setData('application/json', encoded);
        event.dataTransfer?.setData('text/plain', payload?.item?.name || payload?.label || 'catalog');
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
        document.body.classList.add('ux-catalog-dragging');
    });
    el.addEventListener('dragend', () => {
        catalogHtmlDragActive = false;
        catalogHtmlDragPayload = null;
        catalogClickSuppress = false;
        clearCatalogDropHighlight();
        hideCatalogDropPreviews();
        document.body.classList.remove('ux-catalog-dragging');
    });
}

function handleCatalogDragOver(event) {
    const files = event.dataTransfer?.files;
    const types = [...(event.dataTransfer?.types || [])];
    const isFileDrag = types.includes('Files') || (files && files.length);
    const isCatalogDrag = catalogHtmlDragActive || types.includes(CATALOG_DRAG_MIME) || types.includes('application/json');
    if (!isFileDrag && !isCatalogDrag) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (isFileDrag) {
        setCatalogDropHighlight(document.body.classList.contains('lp-3d-mode') && !document.body.classList.contains('lp-split-mode') ? '3d' : '2d');
        return;
    }
    const payload = catalogHtmlDragPayload;
    if (!payload) return;
    const drop = resolveCatalogDropPose(payload, event.clientX, event.clientY);
    if (!drop) {
        clearCatalogDropHighlight();
        hideCatalogDropPreviews();
        return;
    }
    setCatalogDropHighlight(drop.surface);
    catalogPointerDrag = catalogPointerDrag || { payload, moved: true, drop };
    catalogPointerDrag.payload = payload;
    catalogPointerDrag.drop = drop;
    updateCatalogDropPreview(event.clientX, event.clientY);
}

async function handleStudioDrop(event) {
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length) {
        event.preventDefault();
        event.stopPropagation();
        clearCatalogDropHighlight();
        await handleDroppedModelFiles(files, event.clientX, event.clientY);
        return;
    }
    const payload = catalogPayloadFromDataTransfer(event.dataTransfer);
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    if (now - lastStudioDropAt < 500) return;
    lastStudioDropAt = now;
    const drop = resolveCatalogDropPose(payload, event.clientX, event.clientY);
    clearCatalogDropHighlight();
    hideCatalogDropPreviews();
    catalogHtmlDragPayload = null;
    catalogHtmlDragActive = false;
    catalogClickSuppress = false;
    if (!drop) {
        showGlobalNotification('請把元件拖到 2D 或 3D 畫布上', 1800, 'info');
        return;
    }
    if (catalogGesturePlaced) return;
    if (placeCatalogPayload(payload, drop.pose)) catalogGesturePlaced = true;
}

function bindCatalogDropTarget(el) {
    if (!el || el.dataset.catalogDropBound === '1') return;
    el.dataset.catalogDropBound = '1';
    el.addEventListener('dragenter', handleCatalogDragOver);
    el.addEventListener('dragover', handleCatalogDragOver);
    el.addEventListener('dragleave', (event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        clearCatalogDropHighlight();
    });
    el.addEventListener('drop', handleStudioDrop);
}

function bindCatalogDropTargets() {
    [
        document.getElementById('design-canvas'),
        document.getElementById('canvas-wrapper'),
        document.getElementById('lp-3d-viewport'),
        document.getElementById('lp-3d-overlay'),
        document.getElementById('ux-import-glb'),
        document.getElementById('ux-import-model-plan'),
        document.querySelector('.ux-warehouse-row'),
    ].forEach(bindCatalogDropTarget);
    document.querySelectorAll('.ux-warehouse-row, .ux-glb-import-row').forEach(bindCatalogDropTarget);
    if (document.body.dataset.studioFileDropBound === '1') return;
    document.body.dataset.studioFileDropBound = '1';
    window.addEventListener('dragover', (event) => {
        const types = [...(event.dataTransfer?.types || [])];
        if (!types.includes('Files')) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('drop', async (event) => {
        const files = [...(event.dataTransfer?.files || [])];
        if (!files.length) return;
        event.preventDefault();
        clearCatalogDropHighlight();
        await handleDroppedModelFiles(files, event.clientX, event.clientY);
    });
}

let lastStudioDropAt = 0;
async function handleDroppedModelFiles(files, clientX, clientY) {
    const list = [...(files || [])];
    const skp = list.find((file) => detectModelKind(file.name, file.type) === 'skp');
    if (skp) {
        showGlobalNotification(SKP_IMPORT_HINT, 6200, 'warning');
        return;
    }
    const now = Date.now();
    if (now - lastStudioDropAt < 500) return;
    lastStudioDropAt = now;
    const model = list.find((file) => ['glb', 'gltf', 'dae', 'zip'].includes(detectModelKind(file.name, file.type)));
    if (!model) {
        showGlobalNotification('這個檔案無法匯入。請拖入 .glb、.gltf、.dae 或 .zip', 3200, 'warning');
        return;
    }
    showGlobalNotification('正在匯入模型…', 1600, 'info');
    await importGlbFile(model, { clientX, clientY });
}

function beginCatalogPointerDrag(event, payload) {
    if (event.button !== 0) return;
    catalogGesturePlaced = false;
    catalogPointerDrag = {
        payload,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        drop: null,
    };
}

function bindCatalogPointerDragSession() {
    if (document.body.dataset.catalogDragBound === '1') return;
    document.body.dataset.catalogDragBound = '1';
    window.addEventListener('pointermove', (event) => {
        if (!catalogPointerDrag) return;
        const dist = Math.hypot(event.clientX - catalogPointerDrag.startX, event.clientY - catalogPointerDrag.startY);
        if (!catalogPointerDrag.moved && dist < 6) return;
        catalogPointerDrag.moved = true;
        catalogClickSuppress = true;
        document.body.classList.add('ux-catalog-dragging');
        lp3dViewer?.setCatalogDragLock?.(true);
        const ghost = ensureCatalogDragGhost();
        const foot = catalogDragFootprint(catalogPointerDrag.payload);
        ghost.hidden = false;
        ghost.textContent = foot.name;
        ghost.style.left = `${event.clientX + 12}px`;
        ghost.style.top = `${event.clientY + 12}px`;
        updateCatalogDropPreview(event.clientX, event.clientY);
    });
    const endDrag = (event) => {
        if (!catalogPointerDrag) return;
        if (catalogHtmlDragActive) {
            catalogPointerDrag = null;
            catalogClickSuppress = false;
            return;
        }
        if (catalogPointerDrag.moved) {
            updateCatalogDropPreview(event.clientX, event.clientY);
            finishCatalogPointerDrop();
        }
        const ghost = document.getElementById('ux-catalog-drag-ghost');
        if (ghost) ghost.hidden = true;
        hideCatalogDropPreviews();
        document.body.classList.remove('ux-catalog-dragging');
        lp3dViewer?.setCatalogDragLock?.(false);
        catalogPointerDrag = null;
        setTimeout(() => { catalogClickSuppress = false; }, 0);
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
}

function bindEventListeners() {
    initLayoutPlanner3D();
    // 全域事件（含視窗外放開，避免 undo 手勢卡住）
    bindGlobalPointerEndForDrag();
    document.addEventListener('mousemove', handleGlobalMove);
    window.addEventListener('keydown', handleUndoRedoKeydown, true);
    window.addEventListener('keydown', handleGroupShortcutKeydown, true);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
            spacePanHeld = false;
            document.body.classList.remove('ux-space-pan');
        }
    });
    document.body.addEventListener('click', handleGlobalClick);

    // [v8.8 新增] 初始化縮放控制
    initZoomControls();

    // 畫布事件
    bindCatalogDropTargets();

    // [v8.5 優化] 底圖拖曳邏輯重構：移至畫布層級監聽，解決點不到圖的問題
    // 原本綁定在 bg-layer，但 bg-layer 可能因圖片位移而跑掉或太小
    stageCanvas.addEventListener('mousedown', (e) => {
        if (structureTool && e.button === 0 && !isDrawing && !isBgEditMode) {
            startStructureDraft(e);
            return;
        }
        if (isBgEditMode) {
            // 在底圖模式下，點擊畫布任何地方都可以拖曳底圖 (更直覺)
            e.preventDefault();
            e.stopPropagation();
            stageCanvas.focus({ preventScroll: true });
            historyGesture.begin();
            isDraggingBg = true;
            bgDragStart = { x: e.clientX, y: e.clientY };
            bgStartPos = { x: bgPosition.x, y: bgPosition.y };
            document.getElementById('bg-layer').style.cursor = 'grabbing';
        }
    });

    // [v8.16 修復] 綁定繪圖點擊事件，讓使用者可以放置頂點
    // 原本的程式碼中似乎遺漏了這個綁定，導致點擊畫布無反應
    stageCanvas.addEventListener('pointerdown', (e) => {
        if (!isDrawing || e.button !== 0) return;
        studioDrawPointer = { x: e.clientX, y: e.clientY };
    });
    stageCanvas.addEventListener('pointerup', (e) => {
        if (pendingOpeningKind && e.button === 0 && !isDrawing) {
            placePendingOpeningAt(e);
            return;
        }
        if (!isDrawing || e.button !== 0) return;
        handleDrawingClick(e);
        studioDrawPointer = null;
    });
    stageCanvas.addEventListener('click', (e) => {
        if (isDrawing) {
            e.preventDefault();
        }
    });

    // 工具箱 - 設定頁
    document.getElementById('bg-upload').addEventListener('change', handleBgUpload);
    document.getElementById('bg-edit-mode').addEventListener('change', (e) => toggleBgMode(e.target.checked));
    document.getElementById('bg-scale').addEventListener('input', (e) => updateBgScale(parseFloat(e.target.value)));
    document.getElementById('bg-scale-num').addEventListener('input', (e) => updateBgScale(parseFloat(e.target.value)));
    document.getElementById('save-canvas-as-image-btn').addEventListener('click', saveCanvasAsImage);
    document.getElementById('save-layout-btn').addEventListener('click', saveLayout);
    document.getElementById('layout-upload-label').addEventListener('click', () => document.getElementById('layout-upload').click());
    document.getElementById('layout-upload').addEventListener('change', loadLayout);
    const constructionAreaInput = document.getElementById('construction-area');
    if (constructionAreaInput) constructionAreaInput.addEventListener('change', () => saveState());
    document.getElementById('draw-ceiling-btn').addEventListener('click', () => startDrawing('ceiling'));
    document.getElementById('draw-floor-btn').addEventListener('click', () => startDrawing('floor'));
    document.getElementById('draw-wall-btn').addEventListener('click', () => startDrawing('wall'));
    document.getElementById('show-ceilings-toggle').addEventListener('change', () => {
        renderAllDrawnAreas();
        scheduleLp3dRebuild();
    });
    document.getElementById('show-floors-toggle').addEventListener('change', () => {
        renderAllDrawnAreas();
        scheduleLp3dRebuild();
    });
    if (document.getElementById('show-walls-toggle')) {
        document.getElementById('show-walls-toggle').addEventListener('change', () => {
            renderAllDrawnAreas();
            scheduleLp3dRebuild();
        });
    }

    // 分類圖層切換
    const layerList = document.getElementById('layer-visibility-list');
    if (layerList && !layerList.dataset.lpLayerBound) {
        layerList.dataset.lpLayerBound = '1';
        layerList.addEventListener('change', (e) => {
            const el = e.target;
            if (!el.classList.contains('layer-vis-toggle')) return;
            onLayerVisibilityToggle(el.dataset.group, el.checked);
            renderLayerVisibilityPanel();
        });
    }
    const layerShowAllBtn = document.getElementById('layer-show-all-btn');
    if (layerShowAllBtn) layerShowAllBtn.addEventListener('click', () => setAllLayerVisibility(true));
    const layerHideAllBtn = document.getElementById('layer-hide-all-btn');
    if (layerHideAllBtn) layerHideAllBtn.addEventListener('click', () => setAllLayerVisibility(false));

    document.getElementById('add-annotation-btn').addEventListener('click', addAnnotation);

    // [修正] 鎖定牆壁時，同時更新元件與繪圖區域
    if (document.getElementById('lock-walls-toggle')) document.getElementById('lock-walls-toggle').addEventListener('change', () => {
        renderAllCabinets();
        renderAllDrawnAreas();
    });
    // [修正] 鎖定繪圖區域時，使用 renderAllDrawnAreas 重繪以套用 pointer-events
    document.getElementById('lock-drawn-areas').addEventListener('change', (e) => {
        if (e.target.checked) deselectAllAreas();
        renderAllDrawnAreas();
    });
    // [您的要求] 綁定復原/重做按鈕事件
    document.getElementById('undo-btn').addEventListener('click', undo);
    document.getElementById('redo-btn').addEventListener('click', redo);

    // 工具箱 - Tab 切換
    document.getElementById('tab-btn-settings').addEventListener('click', () => switchTab('settings'));
    document.getElementById('tab-btn-components').addEventListener('click', () => switchTab('components'));

    // 資訊視窗
    const opacitySlider = document.getElementById('opacity-slider');
    opacitySlider.addEventListener('pointerdown', () => historyGesture.begin());
    opacitySlider.addEventListener('pointerup', () => historyGesture.end());
    opacitySlider.addEventListener('input', (e) => updateOpacity(e.target.value));
    document.getElementById('note-input').addEventListener('input', updateNote);
    // [您的要求] 為新的尺寸輸入框綁定 change 事件 (在失焦或按 Enter 時觸發)
    document.getElementById('selected-group-input').addEventListener('change', updateSelectedGroup); // [新增]
    document.getElementById('selected-width').addEventListener('change', handleDimensionChange);
    document.getElementById('selected-height').addEventListener('change', handleDimensionChange);
    // [修改] 為才數輸入框綁定事件
    document.getElementById('selected-cai-qty').addEventListener('change', handleCaiQtyChange);

    // [您的要求] 為資訊視窗中的新按鈕綁定事件
    document.getElementById('selected-rotate-btn').addEventListener('click', () => rotateSelectedCab());
    const wallLengthInput = document.getElementById('ux-wall-length-input');
    wallLengthInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            applyWallLengthEdit();
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            closeWallLengthEditor();
        }
    });
    wallLengthInput?.addEventListener('blur', () => {
        if (wallLengthEdit) applyWallLengthEdit();
    });
    // [新增] 綁定鏡像按鈕事件
    document.getElementById('selected-mirror-btn').addEventListener('click', () => mirrorSelectedCab());
    const groupBtn = document.getElementById('selected-group-btn');
    const ungroupBtn = document.getElementById('selected-ungroup-btn');
    if (groupBtn) groupBtn.addEventListener('click', () => groupSelectedCabinets());
    if (ungroupBtn) ungroupBtn.addEventListener('click', () => ungroupSelectedCabinets());
    // [您的要求] 綁定新的複製按鈕事件
    document.getElementById('selected-duplicate-btn').addEventListener('click', () => duplicateSelectedCab());
    document.getElementById('selected-delete-btn').addEventListener('click', () => deleteSelectedCabinets());

    // [新增] 綁定圖層移動按鈕事件
    document.getElementById('selected-layer-up-btn').addEventListener('click', () => moveSelectedCabLayer('up'));
    document.getElementById('selected-layer-down-btn').addEventListener('click', () => moveSelectedCabLayer('down'));


    // 預算明細 Modal
    document.getElementById('budget-modal-close-btn').addEventListener('click', closeBudgetModal);
    document.getElementById('export-csv-btn').addEventListener('click', exportBudgetAsCSV);
    document.getElementById('export-quote-json-btn')?.addEventListener('click', exportQuoteJson);
    const exportQuoteDraftBtn = document.getElementById('export-quote-draft-btn');
    if (exportQuoteDraftBtn && isLayoutPlannerUrlPreview()) {
        exportQuoteDraftBtn.addEventListener('click', exportQuoteDraftDetails);
    }
    const quoteDraftClose = document.getElementById('quote-export-draft-close');
    if (quoteDraftClose) quoteDraftClose.addEventListener('click', closeQuoteExportDraftModal);
    const quoteDraftJsonBtn = document.getElementById('quote-export-draft-json-btn');
    if (quoteDraftJsonBtn) quoteDraftJsonBtn.addEventListener('click', downloadQuoteExportDraftJson);
    const quoteDraftCsvBtn = document.getElementById('quote-export-draft-csv-btn');
    if (quoteDraftCsvBtn) quoteDraftCsvBtn.addEventListener('click', downloadQuoteExportDraftCsv);
    const budgetEditBtn = document.getElementById('budget-edit-toggle-btn');
    if (budgetEditBtn) budgetEditBtn.addEventListener('click', toggleBudgetEditMode);
    const budgetResetBtn = document.getElementById('budget-reset-auto-btn');
    if (budgetResetBtn) budgetResetBtn.addEventListener('click', resetQuotationToAuto);
    const budgetTableBody = document.getElementById('budget-table-body');
    if (budgetTableBody && !budgetTableBody.dataset.lpBudgetEditBound) {
        budgetTableBody.dataset.lpBudgetEditBound = '1';
        budgetTableBody.addEventListener('input', (e) => {
            const el = e.target;
            if (!el.classList.contains('budget-edit-input')) return;
            applyBudgetFieldEdit(el.dataset.lineKey, el.dataset.field, el.value);
        });
        budgetTableBody.addEventListener('focusin', (e) => {
            const el = e.target;
            if (!el.classList.contains('budget-edit-input')) return;
            el.dataset.lpCommitBaseline = el.value;
        });
        budgetTableBody.addEventListener('change', (e) => {
            const el = e.target;
            if (!el.classList.contains('budget-edit-input')) return;
            if (el.dataset.lpCommitBaseline !== undefined && el.dataset.lpCommitBaseline === el.value) return;
            commitBudgetFieldEdit(el.dataset.lineKey, el.dataset.field, el.value);
        });
        budgetTableBody.addEventListener('click', (e) => {
            const btn = e.target.closest('.budget-hide-row-btn');
            if (btn) hideQuotationRow(btn.dataset.lineKey);
        });
        budgetTableBody.addEventListener('input', (e) => {
            const el = e.target;
            if (!el.classList.contains('budget-unit-price-input')) return;
            setQuotationLineUnitPrice(el.dataset.lineKey, el.value, { commit: false });
        });
        budgetTableBody.addEventListener('change', (e) => {
            const el = e.target;
            if (!el.classList.contains('budget-unit-price-input')) return;
            setQuotationLineUnitPrice(el.dataset.lineKey, el.value, { commit: true });
        });
    }
    const printBtn = document.getElementById('print-budget-btn');
    if (printBtn) printBtn.addEventListener('click', () => window.print());

    // 最小化列
    document.getElementById('toggle-toolbox-btn').addEventListener('click', () => toggleWindow('toolbox-window'));
    document.getElementById('toggle-info-btn').addEventListener('click', () => toggleWindow('info-window'));
    document.getElementById('toggle-toolbox-btn-header').addEventListener('click', () => toggleWindow('toolbox-window'));
    document.getElementById('toggle-info-btn-header').addEventListener('click', () => toggleWindow('info-window'));

    // [新增] LINE 聯繫按鈕事件
    const contactBtn = document.getElementById('contact-designer-btn');
    if (contactBtn) contactBtn.addEventListener('click', openLineOfficialAccount);
    const modalContactBtn = document.getElementById('modal-contact-line-btn');
    if (modalContactBtn) modalContactBtn.addEventListener('click', openLineOfficialAccount);
    const mobileContactLineBtn = document.getElementById('mobile-contact-line-btn');
    if (mobileContactLineBtn) {
        mobileContactLineBtn.addEventListener('click', openLineOfficialAccount);
    }
    const mobileLineIdCopy = document.getElementById('mobile-line-id-copy');
    if (mobileLineIdCopy) {
        mobileLineIdCopy.addEventListener('click', copyLineId);
    }

    // [新增] 檔案下載按鈕事件（存在時綁定）
    const downloadDesignFilesBtn = document.getElementById('download-design-files-btn');
    if (downloadDesignFilesBtn) downloadDesignFilesBtn.addEventListener('click', downloadDesignFilesAsZip);
    const modalDownloadDesignFilesBtn = document.getElementById('modal-download-design-files-btn');
    if (modalDownloadDesignFilesBtn) modalDownloadDesignFilesBtn.addEventListener('click', downloadDesignFilesAsZip);

    // 聯繫 Modal 按鈕
    const openLineBtn = document.getElementById('open-line-btn');
    if (openLineBtn) openLineBtn.addEventListener('click', openLineOfficialAccount);
    const copyLineBtn = document.getElementById('copy-line-btn');
    if (copyLineBtn) copyLineBtn.addEventListener('click', copyLineId);

    // [新增] 說明 Modal 事件
    const helpBtn = document.getElementById('help-btn');
    if (helpBtn) helpBtn.addEventListener('click', openHelpModal);

    const helpCloseBtn = document.getElementById('help-modal-close-btn');
    if (helpCloseBtn) helpCloseBtn.addEventListener('click', closeHelpModal);

    // 點擊背景關閉說明 Modal
    const helpModal = document.getElementById('help-modal');
    if (helpModal) {
        helpModal.addEventListener('click', (e) => {
            if (e.target === helpModal) closeHelpModal();
        });
    }



    // 預算與估價
    document.getElementById('show-budget-modal-btn').addEventListener('click', showBudgetModal);

    const workspaceSizeSelect = document.getElementById('workspace-size-select');
    if (workspaceSizeSelect) {
        workspaceSizeSelect.addEventListener('change', (e) => {
            applyWorkspaceSize(e.target.value);
            autoSave(true);
        });
    }
    const uiLayoutSelect = document.getElementById('ui-layout-mode-select');
    if (uiLayoutSelect) {
        uiLayoutSelect.addEventListener('change', (ev) => applyUiLayoutMode(ev.target.value));
    }

    // 視窗拖曳（僅在「傳統浮動」模式由標題列啟用）
    initDraggable('toolbox-window');
    initDraggable('info-window');
}

// [牆壁繪製模式修正] 新增輔助函式：計算兩線段的交點
function getLineIntersection(p1, p2, p3, p4) {
    const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
    if (d === 0) return null; // 平行線

    const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d;
    const u = -((p1.x - p2.x) * (p1.y - p3.y) - (p1.y - p2.y) * (p1.x - p3.x)) / d;

    return {
        x: p1.x + t * (p2.x - p1.x),
        y: p1.y + t * (p2.y - p1.y)
    };
}

// [牆壁繪製模式修正] 新增輔助函式：計算多邊形的外擴點位
function offsetPolygon(points, distance) {
    const offsetSegments = [];
    const numPoints = points.length;

    // 1. 計算每條邊向外平移後的線段
    for (let i = 0; i < numPoints; i++) {
        const p1 = points[i];
        // 處理閉合路徑的最後一條邊
        const p2 = points[(i + 1) % numPoints];

        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len === 0) continue;

        // 計算垂直於邊的法向量 (Normal Vector)
        const nx = -dy / len;
        const ny = dx / len;

        // 將線段的兩個端點沿法向量方向平移
        offsetSegments.push({
            p1: { x: p1.x + nx * distance, y: p1.y + ny * distance },
            p2: { x: p2.x + nx * distance, y: p2.y + ny * distance }
        });
    }

    const newVertices = [];
    const numSegments = offsetSegments.length;

    // 2. 計算相鄰兩條平移線段的交點，形成新的頂點
    for (let i = 0; i < numSegments; i++) {
        // 當前線段與前一條線段
        const currentSeg = offsetSegments[i];
        const prevSeg = offsetSegments[(i + numSegments - 1) % numSegments];

        const intersection = getLineIntersection(prevSeg.p1, prevSeg.p2, currentSeg.p1, currentSeg.p2);

        if (intersection) {
            newVertices.push(intersection);
        } else {
            // 如果平行（例如畫了一個來回的直線），則直接使用當前線段的起點
            newVertices.push(currentSeg.p1);
        }
    }
    return newVertices;
}

// [牆壁繪製模式修正] 新增輔助函式：將點位陣列轉換為 SVG Path 的 'd' 屬性字串
function getPolygonPathData(points) {
    if (!points || points.length === 0) return "";
    const pathParts = points.map((p, i) => {
        return `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`;
    });
    return `${pathParts.join(' ')} Z`;
}

// [牆壁繪製模式修正] 新增核心函式：計算牆壁的完整路徑 (自動判斷方向)
function calculateWallPath(points, thickness) {
    if (!points || points.length < 2) return "";
    if (points.length === 2) {
        return getPolygonPathData(wallSegmentCorners(points[0], points[1], thickness || 15));
    }

    // 1. 判斷繪製方向 (順時針或逆時針)
    // 使用多邊形面積公式 (Shoelace formula) 的正負號來判斷
    // getPolygonCentroid 已經有計算面積的邏輯，我們直接利用它
    const centroid = getPolygonCentroid(points);
    const signedArea = centroid.area;

    // 2. 決定外擴方向
    // 在 Canvas/SVG 座標系中 (Y軸向下)：
    // 順時針 (CW) -> 面積 > 0 -> 法向量指向外 -> distance 應為正
    // 逆時針 (CCW) -> 面積 < 0 -> 法向量指向內 -> distance 應為負 (反轉法向量指向外)
    const dist = signedArea < 0 ? -thickness : thickness;

    // 3. 計算外圈座標
    const outerPoints = offsetPolygon(points, dist);

    // 4. 組合路徑
    const outerPath = getPolygonPathData(outerPoints);
    // 內圈 (原始路徑)
    // 為了配合 fill-rule="evenodd" 或是 "nonzero"，通常建議內外圈方向相反
    // 但對於 evenodd 來說，只要是兩個分離的迴圈，方向其實不影響挖洞效果
    const innerPath = getPolygonPathData(points);

    return `${outerPath} ${innerPath}`;
}



// ========== [新增] 自動儲存與防崩潰機制 ==========

const AUTO_SAVE_KEY = 'layoutPlanner_autosave_v1';
const AUTO_SAVE_INTERVAL = 60000; // 60秒自動儲存一次

function initAutoSave() {
    if (isLayoutPlannerUrlPreview()) return;
    // 1. 啟動定時器
    setInterval(autoSave, AUTO_SAVE_INTERVAL);

    // 2. 檢查是否有意外中斷的備份
    checkAndRestoreBackup();
}

function autoSave(silent = false) {
    if (isLayoutPlannerUrlPreview() || !studioLayoutReady) return;
    try {
        // 收集當前狀態
        const constructionAreaEl = document.getElementById('construction-area');
        const layoutData = {
            version: '2.0',
            timestamp: new Date().getTime(), // 使用 timestamp 方便比較
            prettyTime: new Date().toLocaleString(), // 易讀的時間格式
            placedCabinets: placedCabinets,
            drawnAreas: drawnAreas,
            placedAnnotations: placedAnnotations, // [新增]
            workspaceSize: getWorkspaceCanvasPx(),
            background: {
                position: bgPosition,
                scale: bgScale,
                src: document.getElementById('bg-img').src,
                opacity: bgOpacity,
            },
            constructionArea: constructionAreaEl ? constructionAreaEl.value : '',
            quotationManualOverrides: quotationManualOverrides,
            quoteExtras: quoteExtras,
            layerVisibility: layerVisibility,
            roomHeightCm,
            wallFinish,
            counterFinish,
            lightingMood,
            snapEnabled: studioSnapEnabled,
            studioCleared: studioCleared && placedCabinets.length === 0 && drawnAreas.length === 0,
        };

        localStorage.setItem(AUTO_SAVE_KEY, JSON.stringify(layoutData));

        if (!silent) {
            // 使用非侵入式的方式提示 (只顯示 1 秒)
            showGlobalNotification('☁️ 進度已自動備份', 1000, 'info');
        }
    } catch (e) {
        console.error('自動備份失敗 (可能是 LocalStorage 已滿):', e);
    }
}

function checkAndRestoreBackup() {
    // 獨立工作室改由 maybeLoadStudioDemoOnFirstOpen 處理本機進度／示範佈局，避免阻擋首次開啟。
}

const LP_PREVIEW_FIXTURE_RE = /^e2e\/fixtures\/[\w.-]+\.json$/;

function isLayoutPlannerUrlPreview() {
    return new URLSearchParams(window.location.search).get('lpPreview') === '1';
}

/** 測試預覽：?lpPreview=1&lpFixture=e2e/fixtures/….json&lp3d=walk|orbit */
async function maybeInitLayoutPlannerUrlPreview() {
    if (!isLayoutPlannerUrlPreview()) return;
    const params = new URLSearchParams(window.location.search);
    const fixture = params.get('lpFixture');
    if (!fixture || !LP_PREVIEW_FIXTURE_RE.test(fixture)) {
        showGlobalNotification('預覽：lpFixture 僅允許 e2e/fixtures/ 內的 JSON', 6000, 'error');
        return;
    }
    try {
        const res = await fetch(fixture, { cache: 'no-store' });
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const layoutData = await res.json();
        loadLayoutFromData(layoutData, { successMessage: false });
        showGlobalNotification('已載入 3D 示範佈局（測試預覽，不影響正式版）', 3500, 'info');
    } catch (err) {
        console.error('[LP preview]', err);
        showGlobalNotification(`預覽載入失敗：${err.message}`, 8000, 'error');
        return;
    }
    const lp3d = params.get('lp3d');
    if (lp3d !== 'walk' && lp3d !== 'orbit') return;
    try {
        await openLayoutPlanner3DForPreview(lp3d);
    } catch (err) {
        console.error('[LP preview 3D]', err);
        showGlobalNotification('3D 預覽開啟失敗', 6000, 'error');
    }
}

async function openLayoutPlanner3DForPreview(viewMode) {
    const overlay = document.getElementById('lp-3d-overlay');
    const toggleBtn = document.getElementById('toggle-3d-view-btn');
    const viewer = await ensureLp3dViewer();
    if (!lp3dMode) {
        lp3dMode = true;
        document.body.classList.add('lp-3d-mode');
        if (overlay) overlay.setAttribute('aria-hidden', 'false');
        if (toggleBtn) {
            toggleBtn.textContent = '📐 2D 平面';
            toggleBtn.title = '返回 2D 平面編輯';
        }
    }
    viewer.setViewMode(viewMode);
    viewer.open();
    viewer.rebuild();
    if (viewMode === 'orbit') viewer.applyOrbitPreset?.('top');
    const btnOrbit = document.getElementById('lp-3d-btn-orbit');
    const btnWalk = document.getElementById('lp-3d-btn-walk');
    btnOrbit?.classList.toggle('lp-3d-active', viewMode === 'orbit');
    btnWalk?.classList.toggle('lp-3d-active', viewMode === 'walk');
}

// 抽取原本 loadLayout 的核心邏輯，以便重用
function loadLayoutFromData(layoutData, options = {}) {
    const rawCabs = layoutData.placedCabinets || [];
    placedCabinets = rawCabs.map((cab) => {
        if (cab.data && cab.data.img && typeof cab.data.img === 'string' && cab.data.img.trim().startsWith('<svg')) {
            return { ...cab, data: { ...cab.data, img: normalizeSheetSvg(cab.data.img) } };
        }
        return cab;
    });
    drawnAreas = (layoutData.drawnAreas || []).map(normalizeDrawnAreaForImport);
    refreshWallPaths();
    placedAnnotations = layoutData.placedAnnotations || []; // [新增]
    quotationManualOverrides = layoutData.quotationManualOverrides || {};
    quoteExtras = Array.isArray(layoutData.quoteExtras)
        ? layoutData.quoteExtras.map((item, index) => normalizeQuoteExtra(item, index))
        : [];
    layerVisibility = layoutData.layerVisibility || {};

    if (layoutData.background) {
        bgPosition = layoutData.background.position || { x: 0, y: 0 };
        bgScale = layoutData.background.scale || 1.0;
        const trace = normalizeFloorplanTrace({
            opacity: layoutData.background.opacity ?? layoutData.bgOpacity,
            scale: bgScale,
            hasImage: true,
        });
        bgOpacity = trace.opacity;
        const bgImg = document.getElementById('bg-img');
        if (layoutData.background.src && layoutData.background.src.startsWith('data:image')) {
            layoutPlannerActiveBgDataUrl = layoutData.background.src;
            bgImg.src = layoutPlannerActiveBgDataUrl;
            bgImg.style.display = 'block';
            document.getElementById('bg-controls').classList.remove('opacity-50', 'pointer-events-none');
        }
    }

    const constructionAreaElLoad = document.getElementById('construction-area');
    if (constructionAreaElLoad) {
        constructionAreaElLoad.value = layoutData.constructionArea !== undefined ? layoutData.constructionArea : '';
    }
    const loadedHeight = Number(layoutData.roomHeightCm);
    roomHeightCm = loadedHeight > 0 ? loadedHeight : ROOM_HEIGHT_DEFAULT_CM;
    if (layoutData.wallFinish) wallFinish = layoutData.wallFinish;
    if (layoutData.counterFinish) counterFinish = layoutData.counterFinish;
    if (layoutData.lightingMood) lightingMood = lightingPresetById(layoutData.lightingMood).id;
    if (typeof layoutData.snapEnabled === 'boolean') studioSnapEnabled = layoutData.snapEnabled;
    studioCleared = layoutData.studioCleared === true
        && placedCabinets.length === 0
        && drawnAreas.length === 0
        && placedAnnotations.length === 0;

    const ws = layoutData.workspaceSize;
    const wsNum = parseInt(ws, 10);
    if (ws !== undefined && ws !== null && ws !== '' && Number.isFinite(wsNum) && wsNum >= 800 && wsNum <= 5600) {
        applyWorkspaceSize(wsNum, { skipZoomRefresh: true });
    } else {
        applyWorkspaceSize(2000, { skipZoomRefresh: true });
    }
    updateViewZoom(viewScale);

    renderAllCabinets();
    renderAllDrawnAreas();
    renderAllAnnotations(); // [新增]
    renderLayerVisibilityPanel();
    updateBgTransform();
    rebaseHistory();
    updateQuotation();
    deselectAll();
    deselectAllAreas();
    notifyStudioUi();

    if (options.successMessage !== false) {
        const msg = options.successMessage ?? '✅ 已成功還原備份進度';
        showGlobalNotification(msg, 3000, 'success');
    }
}

// ========== [新增] 檔案傳輸功能 ==========

// [新增] 下載設計檔案為 ZIP 格式（包含圖片、佈局、預算）
async function downloadDesignFilesAsZip() {
    showGlobalNotification('正在準備檔案...', 5000, 'info');

    try {
        const zip = new JSZip();
        const dateString = new Date().toISOString().slice(0, 10);

        // 1. 生成並加入設計圖片 (PNG)
        const previouslySelectedCabId = selectedCabId;
        const previouslySelectedAreaId = selectedAreaId;
        deselectAll();
        deselectAllAreas();
        const watermark = document.getElementById('canvas-watermark');
        watermark.style.display = 'flex';

        const canvasElement = document.getElementById('design-canvas');
        const canvas = await html2canvas(canvasElement, {
            logging: false,
            backgroundColor: '#ffffff',
            useCORS: true,
            scale: 1
        });

        const imageData = canvas.toDataURL('image/png').split(',')[1];
        zip.file(`設計圖面_${dateString}.png`, imageData, { base64: true });

        watermark.style.display = 'none';
        if (previouslySelectedCabId) selectCabinet(previouslySelectedCabId);
        if (previouslySelectedAreaId) selectArea(previouslySelectedAreaId);

        // 2. 加入佈局 JSON 檔案
        // [修正] 使用與 saveLayout 相同的資料結構，確保載入時格式正確
        const constructionAreaEl = document.getElementById('construction-area');
        const layoutData = {
            version: '2.0',
            timestamp: new Date().toISOString(),
            placedCabinets: placedCabinets,
            drawnAreas: drawnAreas,
            placedAnnotations: placedAnnotations, // [新增]
            workspaceSize: getWorkspaceCanvasPx(),
            background: {
                position: bgPosition,
                scale: bgScale,
                src: document.getElementById('bg-img').src,
                opacity: bgOpacity,
            },
            constructionArea: constructionAreaEl ? constructionAreaEl.value : '',
            quotationManualOverrides: quotationManualOverrides,
            quoteExtras: quoteExtras,
            layerVisibility: layerVisibility,
            roomHeightCm,
            wallFinish,
            counterFinish,
            lightingMood,
            snapEnabled: studioSnapEnabled,
        };
        zip.file(`佈局資料_${dateString}.json`, JSON.stringify(layoutData, null, 2));

        // 3. 加入預算 CSV 檔案
        const quotation = getQuotationForDisplay();
        const headers = ['項次', '項目', '單位', '數量', '單價', '小計', '備註'];
        let csvContent = headers.join(',') + '\n';
        let itemIndex = 1;

        quotation.lineItems.forEach(item => {
            if (item.isHeader) {
                csvContent += `,"${item.name}",,,,,\n`;
            } else {
                const row = [
                    itemIndex++,
                    `"${item.name.replace(/"/g, '""')}"`,
                    item.unit,
                    item.quantity,
                    Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : '',
                    item.totalPrice,
                    `"${quotationDisplaySpecNote(item).replace(/"/g, '""')}"`
                ];
                csvContent += row.join(',') + '\n';
            }
        });
        csvContent += `\n"","","","","未稅工程合計","${quotation.grandTotal}",""\n`;
        csvContent += `"","","","","5%發票稅","${quotation.tax?.tax || 0}",""\n`;
        csvContent += `"","","","","含稅合計","${quotation.tax?.taxed || quotation.grandTotal}","${TANXIN_TAX_NOTE}"\n`;

        const bom = new Uint8Array([0xEF, 0xBB, 0xBF]);
        zip.file(`預算明細_${dateString}.csv`, new Blob([bom, csvContent], { type: 'text/csv;charset=utf-8;' }));

        // 4. 生成 ZIP 並下載
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(zipBlob);
        link.download = `設計檔案_${dateString}.zip`;
        link.click();

        // 5. 提示使用者發送郵件
        showDesignFilesDownloadComplete(dateString);

    } catch (err) {
        console.error('檔案下載失敗:', err);
        showGlobalNotification(`檔案準備失敗: ${err.message}`, 8000, 'error');
    }
}

// [新增] 顯示檔案下載完成提示及發送郵件指導
function showDesignFilesDownloadComplete(dateString) {
    showGlobalNotification('✅ 檔案已下載！', 3000, 'success');

    // 建立郵件提示 Modal
    const modal = document.createElement('div');
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0,0,0,0.6);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 5000;
    `;

    const content = document.createElement('div');
    content.style.cssText = `
        background: white;
        border-radius: 12px;
        padding: 32px;
        max-width: 500px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.15);
    `;

    content.innerHTML = `
        <h2 style="font-size: 20px; font-weight: bold; margin-bottom: 16px;">📧 下一步：發送給設計師</h2>
        <p style="color: #4b5563; margin-bottom: 12px; line-height: 1.6;">
            您已成功下載設計檔案！現在請按照以下步驟發送給我們：
        </p>
        <ol style="color: #4b5563; margin-bottom: 20px; line-height: 1.8; padding-left: 20px;">
            <li><strong>開啟電子郵件客戶端</strong>（Gmail、Outlook 等）</li>
            <li><strong>收件人</strong>：<span style="color: #2563eb; font-weight: bold;">tanxintainan002@gmail.com</span></li>
            <li><strong>附加檔案</strong>：剛下載的 <code>設計檔案_${dateString}.zip</code></li>
            <li><strong>在郵件中說明</strong>您的設計需求、聯絡電話或地址</li>
            <li><strong>點擊傳送</strong>！</li>
        </ol>
        <div style="background: #f0f9ff; border-left: 4px solid #2563eb; padding: 12px; margin-bottom: 20px; border-radius: 4px;">
            <p style="font-size: 13px; color: #1e40af; margin: 0;">
                💡 <strong>提示：</strong> 我們通常會在 24 小時內回覆您的郵件，提供詳細的設計建議和施工報價。
            </p>
        </div>
        <div style="display: flex; gap: 12px;">
            <button id="email-copy-btn" style="flex: 1; background: #2563eb; color: white; padding: 12px; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 600; transition: background 0.2s;">
                📋 複製郵箱地址
            </button>
            <button id="email-close-btn" style="flex: 1; background: #e5e7eb; color: #1f2937; padding: 12px; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 600; transition: background 0.2s;">
                關閉
            </button>
        </div>
    `;

    modal.appendChild(content);
    document.body.appendChild(modal);

    // 事件處理
    document.getElementById('email-copy-btn').addEventListener('click', () => {
        navigator.clipboard.writeText('tanxintainan002@gmail.com').then(() => {
            showGlobalNotification('✅ 郵箱地址已複製！', 2000, 'success');
        }).catch(() => {
            showGlobalNotification('❌ 複製失敗，請手動複製：tanxintainan002@gmail.com', 3000, 'warning');
        });
    });

    document.getElementById('email-close-btn').addEventListener('click', () => {
        modal.remove();
    });
}

function zoomViewAtClientPoint(newScale, clientX, clientY) {
    const nextScale = Math.min(3, Math.max(0.2, newScale));
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper) return;
    const stage = wrapper.getBoundingClientRect();
    const oldScale = viewScale || 1;
    const sx = clientX - stage.left;
    const sy = clientY - stage.top;
    const worldX = (sx - viewPanX) / oldScale;
    const worldY = (sy - viewPanY) / oldScale;
    viewScale = nextScale;
    viewPanX = sx - worldX * nextScale;
    viewPanY = sy - worldY * nextScale;
    applyViewCamera();
}

function zoomViewAroundViewportCenter(nextScale) {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper) {
        updateViewZoom(nextScale);
        return;
    }
    const rect = wrapper.getBoundingClientRect();
    zoomViewAtClientPoint(nextScale, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function stepViewZoom(direction) {
    const factor = direction > 0 ? 1.18 : 1 / 1.18;
    const next = Math.min(3, Math.max(0.2, (viewScale || 1) * factor));
    zoomViewAroundViewportCenter(next);
    return Math.round((viewScale || 1) * 100);
}

function resetViewZoom() {
    zoomViewAroundViewportCenter(1);
    return 100;
}

function getViewCenterCanvasPoint() {
    const wrapper = document.getElementById('canvas-wrapper');
    const wrapRect = wrapper.getBoundingClientRect();
    return clientToCanvasPoint(wrapRect.left + wrapRect.width / 2, wrapRect.top + wrapRect.height / 2);
}

function placeCatalogItemAtViewCenter(item) {
    if (!item) return;
    const center = getViewCenterCanvasPoint();
    const tryPlace = (x, y) => {
        const probe = {
            id: 'probe',
            data: item,
            x,
            y,
            rotation: 0,
            currentW: item.width,
            currentH: item.depth,
            mirrored: false,
        };
        return !checkCollision(probe);
    };
    let x = center.x - item.width / 2;
    let y = center.y - item.depth / 2;
    if (!tryPlace(x, y)) {
        const offsets = [24, 48, 72, 96, 140];
        let placed = false;
        for (const off of offsets) {
            for (const [dx, dy] of [[off, 0], [0, off], [-off, 0], [0, -off], [off, off]]) {
                if (tryPlace(x + dx, y + dy)) {
                    x += dx;
                    y += dy;
                    placed = true;
                    break;
                }
            }
            if (placed) break;
        }
    }
    addCabinet(item, x, y);
}

function findCatalogItemByName(name) {
    const aliases = {
        單開門: ['單開門', '門片(90cm)', '門片'],
        大窗: ['大窗', '窗'],
        開門收納矮櫃: ['開門收納矮櫃', '半腰鞋櫃', '吊櫃'],
        開門收納高櫃: ['開門收納高櫃', '高櫃(D60)', '高櫃(D40)', '電器櫃(D60)'],
        開門高衣櫃: ['開門高衣櫃', '開門衣櫃'],
        流理臺: ['流理臺', '廚具', '廚房中島'],
        爐台: ['爐台'],
        電視櫃: ['電視櫃'],
        冰箱: ['冰箱'],
        結構柱: ['結構柱'],
    };
    const wanted = aliases[name] || [name];
    const all = Object.values(cabinetCategories).flat();
    for (const candidate of wanted) {
        const exact = all.find((item) => item.name === candidate);
        if (exact) return exact;
    }
    for (const candidate of wanted) {
        const partial = all.find((item) => String(item.name || '').includes(candidate) && !/櫃|窗簾|包外|比例尺/.test(item.name));
        if (partial) return partial;
    }
    return null;
}

function fallbackOpeningItem(name) {
    if (name === '結構柱') {
        return {
            name: '結構柱',
            width: 40,
            depth: 40,
            unitPrice: 0,
            pricingType: 'none',
            adjustable: 'both',
            height: 280,
            defaultOpacity: 95,
            group: '其他工程',
            img: '',
        };
    }
    if (name === '天花板大樑') return fallbackBeamItem();
    if (name === '大窗' || name === '窗') {
        return {
            name: '窗',
            width: 150,
            depth: 15,
            unitPrice: 0,
            pricingType: 'none',
            adjustable: 'width',
            defaultOpacity: 70,
            group: '門窗工程',
            img: '',
        };
    }
    if (name === '單開門' || name === '門') {
        return {
            name: '門片(90cm)',
            width: 90,
            depth: 15,
            unitPrice: 0,
            pricingType: 'fixed',
            adjustable: 'none',
            defaultOpacity: 90,
            group: '門片',
            img: '',
        };
    }
    return null;
}

function roomInteriorPoint() {
    const wall = drawnAreas.find((area) => area.type === 'wall' && area.points?.length >= 3);
    if (!wall) return getViewCenterCanvasPoint();
    const pts = wall.points;
    const sum = pts.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
    return { x: sum.x / pts.length, y: sum.y / pts.length };
}

function openingPlacementBlocked(cab, excludeId = null) {
    const bounds = axisAlignedBoundsFromPoints(getVertices(cab));
    return placedCabinets.some((other) => {
        if (!other || other.id === cab.id || other.id === excludeId) return false;
        const otherBounds = axisAlignedBoundsFromPoints(getVertices(other));
        return !(bounds.maxX <= otherBounds.minX || bounds.minX >= otherBounds.maxX
            || bounds.maxY <= otherBounds.minY || bounds.minY >= otherBounds.maxY);
    });
}

function placeOpeningOnNearestWall(item, kind, anchor = null) {
    const edges = collectWallSnapEdges(drawnAreas).filter((edge) => {
        const len = Math.hypot(edge.x2 - edge.x1, edge.y2 - edge.y1);
        return len >= Math.max(60, (item.width || 90) * 0.6);
    });
    if (!edges.length) {
        placeCatalogItemAtViewCenter(item);
        return;
    }
    const view = anchor || getViewCenterCanvasPoint();
    const interior = roomInteriorPoint();
    let best = null;
    for (const edge of edges) {
        const dx = edge.x2 - edge.x1;
        const dy = edge.y2 - edge.y1;
        const len2 = dx * dx + dy * dy || 1;
        let t = ((view.x - edge.x1) * dx + (view.y - edge.y1) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        const mx = edge.x1 + dx * t;
        const my = edge.y1 + dy * t;
        const dist = Math.hypot(mx - view.x, my - view.y);
        if (!best || dist < best.dist) best = { edge, mx, my, dist };
    }
    const horizontal = Math.abs(best.edge.x2 - best.edge.x1) >= Math.abs(best.edge.y2 - best.edge.y1);
    const depth = Math.min(item.depth || 15, 24);
    const width = item.width || 90;
    const rotation = horizontal ? 0 : 90;
    const baseCenterX = horizontal
        ? best.mx
        : best.mx + (interior.x >= best.mx ? depth / 2 : -depth / 2);
    const baseCenterY = horizontal
        ? best.my + (interior.y >= best.my ? depth / 2 : -depth / 2)
        : best.my;
    const wallLen = Math.hypot(best.edge.x2 - best.edge.x1, best.edge.y2 - best.edge.y1);
    const maxShift = Math.max(0, wallLen / 2 - width / 2 - 8);
    const shifts = [0];
    for (let step = 36; step <= maxShift; step += 36) shifts.push(step, -step);
    const placedItem = { ...item, width, depth };
    let placed = null;
    for (const shift of shifts) {
        const centerX = baseCenterX + (horizontal ? shift : 0);
        const centerY = baseCenterY + (horizontal ? 0 : shift);
        const x = centerX - width / 2;
        const y = centerY - depth / 2;
        const probe = {
            id: 'probe-opening',
            data: placedItem,
            x,
            y,
            rotation,
            currentW: width,
            currentH: depth,
            mirrored: false,
        };
        if (openingPlacementBlocked(probe)) continue;
        const before = placedCabinets.length;
        addCabinet(placedItem, x, y);
        const cab = placedCabinets[placedCabinets.length - 1];
        if (!cab || placedCabinets.length === before) continue;
        cab.currentW = width;
        cab.currentH = depth;
        cab.rotation = rotation;
        cab.model3dKind = kind;
        cab.x = x;
        cab.y = y;
        if (openingPlacementBlocked(cab, cab.id)) {
            placedCabinets = placedCabinets.filter((itemCab) => itemCab.id !== cab.id);
            continue;
        }
        placed = cab;
        break;
    }
    if (!placed) {
        deselectAll();
        renderAllCabinets();
        showGlobalNotification('這面牆附近放不下，請先移開物件', 2200, 'warning');
        return;
    }
    const cab = placed;
    renderAllCabinets();
    selectCabinet(cab.id);
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function clearWallDistanceGuides() {
    const layer = document.getElementById('ux-guide-layer');
    if (layer) layer.innerHTML = '';
}

function updateWallDistanceGuides(cab) {
    const layer = document.getElementById('ux-guide-layer');
    if (!layer || !cab) {
        clearWallDistanceGuides();
        return;
    }
    const bounds = axisAlignedBoundsFromPoints(getVertices(cab));
    const dist = computeDistanceToWalls(bounds, collectWallSnapEdges(drawnAreas));
    const parts = [];
    for (const side of ['left', 'right', 'top', 'bottom']) {
        const g = dist[side];
        if (!g || g.cm <= 0) continue;
        const mx = (g.x1 + g.x2) / 2;
        const my = (g.y1 + g.y2) / 2;
        parts.push(`<line x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" stroke="#0ea5e9" stroke-width="1.5" stroke-dasharray="4 3" />`);
        parts.push(`<text x="${mx}" y="${my - 6}" fill="#0369a1" font-size="13" font-weight="700" text-anchor="middle">${g.cm} cm</text>`);
    }
    layer.innerHTML = parts.join('');
}

function orientAndSnapCabinetToWall(cab, threshold = 90) {
    if (!cab) return false;
    const edges = collectWallSnapEdges(drawnAreas);
    const center = { x: cab.x + cab.currentW / 2, y: cab.y + cab.currentH / 2 };
    const hit = nearestWallEdgeToPoint(edges, center);
    if (!hit || hit.dist > threshold + Math.max(cab.currentW, cab.currentH) / 2) return false;
    const interior = roomInteriorPoint();
    cab.rotation = rotationForWallBack(hit.edge, interior);
    const bounds = axisAlignedBoundsFromPoints(getVertices(cab));
    const horizontal = Math.abs(hit.edge.x2 - hit.edge.x1) >= Math.abs(hit.edge.y2 - hit.edge.y1);
    if (horizontal) {
        cab.y += (interior.y >= hit.py ? hit.py + 2 : hit.py - 2) - (interior.y >= hit.py ? bounds.minY : bounds.maxY);
    } else {
        cab.x += (interior.x >= hit.px ? hit.px + 2 : hit.px - 2) - (interior.x >= hit.px ? bounds.minX : bounds.maxX);
    }
    return true;
}

function replaceSelectedCabinet(itemName) {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    const item = findCatalogItemByName(itemName);
    if (!cab || !item) return false;
    const keptFinish = cab.finish || cab.data?.finish;
    const keptHeight = cab.data?.height;
    const next = replaceCabinetCatalogItem(cab, item);
    Object.assign(cab, next);
    if (keptFinish) {
        cab.finish = keptFinish;
        if (cab.data) cab.data.finish = keptFinish;
    }
    if (keptHeight > 0) cab.data = { ...cab.data, height: keptHeight };
    if (checkCollision(cab, cab.id)) {
        showGlobalNotification('替換後尺寸較大，請再微調位置', 2200, 'warning');
    }
    renderAllCabinets();
    selectCabinet(cab.id);
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
    return true;
}

function placeSeedCombo(comboId, origin, options = {}) {
    const combo = seedComboById(comboId);
    if (!combo) return;
    const topLeft = options.topLeft && origin
        ? { x: origin.x, y: origin.y }
        : (() => {
            const center = origin || getViewCenterCanvasPoint();
            return { x: center.x - 140, y: center.y - 40 };
        })();
    const placements = buildSeedComboPlacements(combo, topLeft, findCatalogItemByName);
    const groupId = `combo-${Date.now()}`;
    const created = [];
    suppressAutoWallSnap = true;
    placements.forEach((placement) => {
        const before = placedCabinets.length;
        addCabinet(placement.item, placement.x, placement.y);
        const cab = placedCabinets[placedCabinets.length - 1];
        if (cab && placedCabinets.length > before) {
            cab.layoutGroupId = groupId;
            cab.rotation = placement.rotation || cab.rotation;
            created.push(cab);
        }
    });
    suppressAutoWallSnap = false;
    if (created.length) {
        renderAllCabinets();
        selectCabinet(created[0].id);
        saveState();
        showGlobalNotification(`已放入${combo.label}`, 2000, 'success');
    }
}

function snapSelectedToWall() {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    if (!cab) return;
    orientAndSnapCabinetToWall(cab, 220);
    const bounds = axisAlignedBoundsFromPoints(getVertices(cab));
    const snap = computeWallSnapDelta(bounds, collectWallSnapEdges(drawnAreas), 80);
    if (!snap.dx && !snap.dy) {
        showGlobalNotification('附近沒有可貼齊的牆', 1800, 'info');
        return;
    }
    cab.x += snap.dx;
    cab.y += snap.dy;
    if (checkCollision(cab, cab.id)) {
        cab.x -= snap.dx;
        cab.y -= snap.dy;
        showGlobalNotification('靠牆後會重疊，已取消', 2000, 'warning');
        return;
    }
    renderAllCabinets();
    selectCabinet(cab.id);
    saveState();
    scheduleLp3dRebuild();
}

function applyRoomPreset(kind) {
    const size = getWorkspaceCanvasPx();
    const thickness = parseInt(document.getElementById('wall-thickness-input')?.value, 10) || 15;
    const built = buildRoomPresetAreas(kind, size, thickness);
    placedCabinets = [];
    placedAnnotations = [];
    deselectAll();
    deselectAllAreas();
    drawnAreas = built.areas;
    refreshWallPaths();
    renderAllCabinets();
    renderAllDrawnAreas();
    renderAllAnnotations();
    updateQuotation();
    saveState();
    scheduleLp3dRebuild();
    fitViewToLayout();
    showGlobalNotification(`已套用${built.spec.name}，可直接調整尺寸或放入家具`, 2200, 'success');
    notifyStudioUi();
}

function clearStudioLayout() {
    placedCabinets = [];
    drawnAreas = [];
    placedAnnotations = [];
    deselectAll();
    deselectAllAreas();
    renderAllCabinets();
    renderAllDrawnAreas();
    renderAllAnnotations();
    updateQuotation();
    studioCleared = true;
    saveState();
    autoSave(true);
    fitViewToLayout();
    scheduleLp3dRebuild();
    showGlobalNotification('已清空，可以重新規劃', 1800, 'info');
}

async function importGlbFile(file, { replaceSelected = false, clientX, clientY } = {}) {
    if (!file) return;
    if (detectModelKind(file.name, file.type) === 'skp') {
        showGlobalNotification(SKP_IMPORT_HINT, 6200, 'warning');
        return;
    }
    let prepared;
    try {
        prepared = await prepareImportedModelFile(file);
    } catch (err) {
        const message = err?.message || '模型匯入失敗';
        showGlobalNotification(message, message === SKP_IMPORT_HINT ? 6200 : 2600, 'warning');
        return;
    }
    const selected = placedCabinets.find((c) => c.id === selectedCabId);
    const bounds = replaceSelected && selected
        ? {
            width: Math.max(20, Math.round(selected.currentW || prepared.bounds.width)),
            depth: Math.max(20, Math.round(selected.currentH || prepared.bounds.depth)),
            height: Math.max(20, Math.round(getCabinetHeightCm(selected) || prepared.bounds.height)),
        }
        : realisticInteriorSize(prepared.bounds);
    const payload = {
        glbData: prepared.field === 'glbData' ? prepared.dataUrl : '',
        colladaData: prepared.field === 'colladaData' ? prepared.dataUrl : '',
        colladaZipData: prepared.field === 'colladaZipData' ? prepared.dataUrl : '',
    };
    if (replaceSelected) {
        if (!selected) {
            showGlobalNotification('請先選取要替換的物件', 2000, 'info');
            return;
        }
        selected.glbData = payload.glbData;
        selected.colladaData = payload.colladaData;
        selected.colladaZipData = payload.colladaZipData;
        selected.data = { ...selected.data, ...payload };
        renderAllCabinets();
        saveState();
        scheduleLp3dRebuild();
        notifyStudioUi();
        showGlobalNotification('已替換為匯入的 3D 模型', 1800, 'success');
        return;
    }
    const item = {
        name: prepared.name || '匯入模型',
        group: '家具',
        width: bounds.width,
        depth: bounds.depth,
        height: bounds.height,
        ...payload,
        allowOverlap: false,
    };
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
        const drop = resolveCatalogDropPose({ kind: 'item', item }, clientX, clientY);
        if (drop) placeCatalogPayload({ kind: 'item', item }, drop.pose);
        else placeCatalogItemAtViewCenter(item);
    } else {
        placeCatalogItemAtViewCenter(item);
    }
    showGlobalNotification('已匯入模型，可在右側調整寬深高與旋轉', 2200, 'success');
}

function setSelectedCabinetStyle(style) {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    if (!cab) return;
    cab.cabinetStyle = style;
    cab.data = { ...cab.data, cabinetStyle: style };
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function setSelectedCabinetLed(on) {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    if (!cab) return;
    cab.cabinetLed = !!on;
    cab.data = { ...cab.data, cabinetLed: !!on };
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function setSelectedRailColor(color) {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    if (!cab) return;
    const next = ['white', 'black', 'champagne'].includes(color) ? color : 'white';
    cab.railColor = next;
    cab.data = { ...cab.data, railColor: next };
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function setSelectedFeatureStyle(style) {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    if (!cab) return;
    const allowed = ['artSlat', 'french', 'veneer', 'wainscot', 'artPanel'];
    const next = allowed.includes(style) ? style : 'artSlat';
    cab.featureStyle = next;
    cab.data = { ...cab.data, featureStyle: next };
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function setSelectedArtPaint(paint) {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    if (!cab) return;
    const allowed = ['artMilkTea', 'artConcrete', 'artMicro', 'artSage', 'artMist'];
    const next = allowed.includes(paint) ? paint : 'artMilkTea';
    cab.artPaint = next;
    cab.data = { ...cab.data, artPaint: next };
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function applyFinish(finish, scope) {
    if (scope === 'floor') {
        let applied = false;
        drawnAreas.forEach((area) => {
            if (area.type === 'floor') {
                area.finish = finish;
                applied = true;
            }
        });
        if (!applied) {
            showGlobalNotification('請先套用房型或畫好地板', 2000, 'info');
            return;
        }
    } else {
        const targets = scope === 'selected'
            ? getSelectedCabinetObjects()
            : (selectedCabId ? getSelectedCabinetObjects() : placedCabinets);
        if (!targets.length) {
            showGlobalNotification('請先選取櫃體，或先放入家具', 2000, 'info');
            return;
        }
        targets.forEach((cab) => {
            cab.finish = finish;
            if (cab.data) cab.data.finish = finish;
        });
        renderAllCabinets();
        const tintedLive = lp3dMode && lp3dViewer?.applyFixtureFinish
            && targets.every((cab) => lp3dViewer.applyFixtureFinish(cab.id, finish));
        saveState();
        if (!tintedLive) scheduleLp3dRebuild();
        notifyStudioUi();
        return;
    }
    saveState();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function updateSelectedDimensions({ width, depth, height, rotation }) {
    const cab = placedCabinets.find((c) => c.id === selectedCabId);
    if (!cab) return;
    if (Number.isFinite(width) && width > 0) cab.currentW = width;
    if (Number.isFinite(depth) && depth > 0) cab.currentH = depth;
    if (Number.isFinite(height) && height > 0) {
        cab.data = { ...cab.data, height };
    }
    if (Number.isFinite(rotation)) cab.rotation = ((rotation % 360) + 360) % 360;
    if (checkCollision(cab, cab.id)) {
        showGlobalNotification('尺寸修改後與其他物件重疊', 2000, 'warning');
    }
    const widthInput = document.getElementById('selected-width');
    const heightInput = document.getElementById('selected-height');
    if (widthInput) widthInput.value = cab.currentW;
    if (heightInput) heightInput.value = cab.currentH;
    applyCabinetVisualUpdate(cab);
    const svgHost = document.getElementById(cab.id)?.querySelector('.cab-svg-content');
    const planImg = cabPlanImage(cab);
    if (svgHost && planImg && planImg.trim().startsWith('<svg')) svgHost.innerHTML = planImg;
    lp3dViewer?.setFixtureLivePose?.(cab.id, {
        rotationDeg: cab.rotation || 0,
        widthCm: cab.currentW,
        depthCm: cab.currentH,
        heightCm: getCabinetHeightCm(cab),
    });
    saveState();
    updateQuotation();
    scheduleLp3dRebuild();
    notifyStudioUi();
}

function bindStudioCanvasNavigation() {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper || wrapper.dataset.uxNavBound) return;
    wrapper.dataset.uxNavBound = '1';
    const startPan = (e) => {
        studioPanState = {
            x: e.clientX,
            y: e.clientY,
            panX: viewPanX,
            panY: viewPanY,
            moved: false,
        };
        document.body.classList.add('ux-panning');
    };
    wrapper.addEventListener('mousedown', (e) => {
        if (isBgEditMode) return;
        if (isDrawing) return;
        const onCabinet = e.target.closest('.placed-cabinet');
        const onHandle = e.target.closest('.resize-handle') || e.target.closest('.rotate-handle');
        const panSurface = e.target === wrapper
            || e.target === canvas
            || e.target === stageCanvas
            || e.target.id === 'lp-2d-canvas'
            || e.target.id === 'lp-world'
            || e.target.id === 'bg-layer'
            || e.target.id === 'bg-img'
            || e.target.id === 'grid-layer'
            || !!e.target.closest('#bg-layer')
            || !!e.target.closest('#grid-layer');
        if (catalogPointerDrag) return;
        if (e.button === 1 || (e.button === 2 && !isDrawing) || (e.button === 0 && spacePanHeld)) {
            if (e.button === 2) e.preventDefault();
            startPan(e);
            return;
        }
        if (e.button === 0 && panSurface && !onCabinet && !onHandle && !spacePanHeld) {
            startMarquee(e);
        }
    });
    wrapper.addEventListener('dblclick', (e) => {
        if (isDrawing) {
            e.preventDefault();
            if (currentDrawingType === 'wall') finishWallChain();
            else if (currentDrawingPoints.length >= 3) finishDrawing();
            notifyStudioUi();
            return;
        }
        if (e.target.closest('.placed-cabinet')) return;
        fitViewToLayout();
    });
    window.addEventListener('mousemove', (e) => {
        if (marqueeState) updateMarquee(e);
        if (!studioPanState) return;
        const dx = e.clientX - studioPanState.x;
        const dy = e.clientY - studioPanState.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) studioPanState.moved = true;
        viewPanX = studioPanState.panX + dx;
        viewPanY = studioPanState.panY + dy;
        applyViewCamera();
    });
    window.addEventListener('mouseup', () => {
        if (marqueeState) finishMarquee();
        studioPanState = null;
        document.body.classList.remove('ux-panning');
    });
    wrapper.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!isDrawing) return;
        if (currentDrawingType === 'wall') finishWallChain();
        else if (currentDrawingPoints.length >= 3) finishDrawing();
        else cancelDrawing();
        lp3dViewer?.restoreOrbitInteraction?.();
        notifyStudioUi();
    });
    stageCanvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isDrawing) return;
        if (currentDrawingType === 'wall') finishWallChain();
        else if (currentDrawingPoints.length >= 3) finishDrawing();
        else cancelDrawing();
        lp3dViewer?.restoreOrbitInteraction?.();
        notifyStudioUi();
    });
}

let move3dGroup = null;

function bindStudio3dMove() {
    window.addEventListener('lp-3d-move', (ev) => {
        const { id, x, y, phase } = ev.detail || {};
        const cab = placedCabinets.find((c) => c.id === id);
        if (!cab) return;
        if (phase === 'start') {
            historyGesture.begin();
            if (!selectedCabIds.has(id)) selectCabinet(id);
            const members = getSelectedCabinetObjects();
            const list = members.some((item) => item.id === id) ? members : getLayoutGroupMembers(cab);
            move3dGroup = list.map((item) => ({ cab: item, startX: item.x, startY: item.y }));
            return;
        }
        if (phase === 'end') {
            move3dGroup = null;
            saveState();
            historyGesture.end();
            scheduleLp3dRebuild();
            return;
        }
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const units = move3dGroup || [{ cab, startX: cab.x, startY: cab.y }];
        const origin = units.find((unit) => unit.cab.id === id) || units[0];
        let nextX = x;
        let nextY = y;
        if (studioSnapEnabled && units.length === 1) {
            cab.x = x;
            cab.y = y;
            const bounds = axisAlignedBoundsFromPoints(getVertices(cab));
            const snap = computeWallSnapDelta(bounds, collectWallSnapEdges(drawnAreas), 18);
            nextX += snap.dx;
            nextY += snap.dy;
            cab.x = nextX;
            cab.y = nextY;
            if (checkCollision(cab, cab.id)) {
                nextX -= snap.dx;
                nextY -= snap.dy;
            }
        }
        const dx = nextX - origin.startX;
        const dy = nextY - origin.startY;
        units.forEach((unit) => {
            unit.cab.x = unit.startX + dx;
            unit.cab.y = unit.startY + dy;
            const el = document.getElementById(unit.cab.id);
            if (el) updateCabStyle(el, unit.cab);
            lp3dViewer?.setFixtureCanvasPose?.(unit.cab.id, unit.cab.x, unit.cab.y);
        });
        updateLayoutGroupFrame();
    });
}

// [v9.13 新增] 自動將視圖捲動到畫布中心
function centerView() {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper) return;
    const scale = viewScale || 1;
    const size = getWorkspaceCanvasPx();
    viewPanX = (wrapper.clientWidth - size * scale) / 2;
    viewPanY = (wrapper.clientHeight - size * scale) / 2;
    applyViewCamera();
}

function fitViewToLayout() {
    const wrapper = document.getElementById('canvas-wrapper');
    if (!wrapper || wrapper.clientWidth < 40 || wrapper.clientHeight < 40) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const absorb = (x, y) => {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    };
    for (const area of drawnAreas) {
        for (const p of area.points || []) absorb(p.x, p.y);
    }
    for (const cab of placedCabinets) {
        absorb(cab.x, cab.y);
        absorb(cab.x + cab.currentW, cab.y + cab.currentH);
    }
    if (!Number.isFinite(minX)) {
        const size = getWorkspaceCanvasPx();
        const scale = Math.max(0.2, Math.min(1.2, Math.max(
            wrapper.clientWidth / size,
            wrapper.clientHeight / size,
        )));
        updateViewZoom(scale);
        centerView();
        return;
    }
    const pad = 120;
    const contentW = Math.max(120, maxX - minX + pad * 2);
    const contentH = Math.max(120, maxY - minY + pad * 2);
    const scale = Math.max(0.2, Math.min(1.4, Math.min(
        (wrapper.clientWidth - 36) / contentW,
        (wrapper.clientHeight - 36) / contentH,
    )));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    viewScale = scale;
    viewPanX = wrapper.clientWidth / 2 - cx * scale;
    viewPanY = wrapper.clientHeight / 2 - cy * scale;
    applyViewCamera();
}

// 應用程式進入點
window.onload = () => {
    // 【核心修正】修正手機裝置偵測邏輯。
    // 舊邏輯 (window.innerWidth < 768) 在 iframe 中會因寬度不足而被誤判。
    // 新邏輯優先檢查 User Agent 是否包含 'Mobi' 關鍵字，這能更準確地判斷是否為真實的行動裝置，
    // 從而避免因 iframe 寬度造成的誤判。
    const isMobile = /Mobi/i.test(navigator.userAgent);
    if (isMobile) {
        // 如果是手機，則顯示提示訊息並停止後續所有程式碼的執行
        document.getElementById('mobile-warning').style.display = 'flex';
        // 隱藏所有其他介面元素
        document.querySelectorAll('body > *:not(#mobile-warning)').forEach(el => el.style.display = 'none');
        return; // 終止執行
    }

    // 只有在電腦版才會執行以下程式碼
    if (isLayoutPlannerUrlPreview()) {
        document.documentElement.classList.add('lp-url-preview');
    }
    bindEventListeners();
    window.__LP_TEST_HOOKS__ = {
        ...(window.__LP_TEST_HOOKS__ || {}),
        getQuotationOverrides: () => JSON.parse(JSON.stringify(quotationManualOverrides)),
        historyBackgroundSnapshots: () => history.map((h) => h.background),
        forceCabinetSelection: (ids) => {
            if (!Array.isArray(ids) || ids.length === 0) return;
            setCabinetSelection(ids, ids[ids.length - 1]);
        },
        setCabinetPricing: (id, unitPrice, pricingType) => {
            const cab = placedCabinets.find((c) => c.id === id);
            if (!cab) return false;
            cab.data.unitPrice = unitPrice;
            cab.data.pricingType = pricingType;
            updateQuotation();
            return true;
        },
    };
    window.__LP_STUDIO__ = {
        getSnapshot: () => ({
            workspaceSize: getWorkspaceCanvasPx(),
            placedCabinets,
            drawnAreas,
            layerVisibility,
        }),
        getViewer: () => lp3dViewer,
        open3d: async () => {
            if (lp3dMode) return lp3dViewer;
            document.getElementById('toggle-3d-view-btn')?.click();
            for (let i = 0; i < 40; i += 1) {
                if (lp3dViewer && lp3dMode) return lp3dViewer;
                await new Promise((r) => setTimeout(r, 50));
            }
            return lp3dViewer;
        },
        close3d: () => closeLayoutPlanner3D(),
        loadDemoLayout: () => loadStudioDemoLayout({ notify: true }),
        selectCabinet: (id, options = {}) => {
            if (!id) return;
            if (options.additive) {
                selectCabinet(id, { additive: true });
                return;
            }
            setCabinetSelection([id], id);
            selectCabinet(id);
        },
        groupSelected: () => groupSelectedCabinets(),
        ungroupSelected: () => ungroupSelectedCabinets(),
        deselectAll: () => deselectAll(),
        getLayoutSnapshot: () => ({
            drawnAreas: drawnAreas.map((area) => ({
                id: area.id,
                type: area.type,
                points: (area.points || []).map((p) => ({ x: p.x, y: p.y })),
                thickness: area.thickness,
                height: area.height,
            })),
        }),
        getUiState: () => ({
            selectedId: selectedCabId,
            selectedIds: [...selectedCabIds],
            selectionCount: selectedCabIds.size || (selectedCabId ? 1 : 0),
            selectionGrouped: selectionIsSingleGroup(),
            selectedAreaId,
            drawing: isDrawing ? currentDrawingType : null,
            pendingOpening: pendingOpeningKind,
            structureTool,
            viewScale,
            roomHeightCm,
            snapEnabled: studioSnapEnabled,
            lightingMood,
            wallFinish,
            counterFinish,
            quoteCount: quoteBadgeCount(getQuotationForDisplay().lineItems),
            floorplan: normalizeFloorplanTrace({
                opacity: bgOpacity,
                scale: bgScale,
                hasImage: !!(document.getElementById('bg-img')?.src || '').startsWith('data:image'),
            }),
        }),
        getRoomSize: () => measureRoomSize(drawnAreas, roomHeightCm),
        applyRoomDimensions,
        getSelectedArea: () => drawnAreas.find((area) => area.id === selectedAreaId) || null,
        getSelectedWallMetrics,
        updateSelectedWall,
        beginOpeningPlacement: (kind) => {
            pendingOpeningKind = kind === 'window' ? 'window' : 'door';
            if (isDrawing) cancelDrawing(true);
            lp3dViewer?.restoreOrbitInteraction?.();
            notifyStudioUi();
        },
        cancelStudioTool: () => {
            pendingOpeningKind = null;
            cancelStructureTool();
            if (isDrawing) cancelDrawing(true);
            lp3dViewer?.restoreOrbitInteraction?.();
            notifyStudioUi();
        },
        beginStructureTool,
        applyWallLengthEdit,
        closeWallLengthEditor,
        rotateSelectedBy: (delta) => {
            const targets = getSelectedCabinetObjects();
            if (!targets.length && selectedCabId) {
                const cab = placedCabinets.find((c) => c.id === selectedCabId);
                if (cab) targets.push(cab);
            }
            if (!targets.length) return;
            rotateCabinetsByDelta(targets, delta);
            renderAllCabinets();
            saveState();
            notifyStudioUi();
        },
        refreshStudioView: () => {
            renderAllCabinets();
            renderAllDrawnAreas();
            scheduleLp3dRebuild();
            notifyStudioUi();
        },
        deleteStudioSelection: () => {
            if (selectedCabId) {
                deleteSelectedCabinets();
                notifyStudioUi();
                return;
            }
            if (selectedAreaId) {
                deleteArea(selectedAreaId);
                notifyStudioUi();
            }
        },
        getSelectedCabinet: () => placedCabinets.find((c) => c.id === selectedCabId) || null,
        getSelectedPriceInfo,
        setSelectedUnitPrice,
        resetSelectedUnitPrice,
        applySelectedPriceToCatalog,
        setQuotationLineUnitPrice,
        getQuotationForDisplay,
        getCabinetHeightCm,
        placeNamedItem: (name) => {
            const item = findCatalogItemByName(name) || fallbackOpeningItem(name);
            if (!item) {
                showGlobalNotification(`找不到「${name}」`, 2000, 'warning');
                return;
            }
            const kind = inferStudioOpeningKind(item) || (name === '大窗' ? 'window' : name === '單開門' ? 'door' : null);
            if (kind) {
                pendingOpeningKind = kind;
                notifyStudioUi();
                showGlobalNotification(kind === 'window' ? '請點選要加窗的牆' : '請點選要加門的牆', 2200, 'info');
            } else placeCatalogItemAtViewCenter(item);
        },
        applyRoomPreset,
        clearLayout: clearStudioLayout,
        applyFinish,
        importGlbFile,
        handleDroppedModelFiles,
        setSelectedCabinetStyle,
        setSelectedCabinetLed,
        setSelectedRailColor,
        setSelectedFeatureStyle,
        setSelectedArtPaint,
        getSelectedCabinetStyle: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            return cab ? resolveCabinetStyle(cab) : 'champagne';
        },
        getSelectedCabinetLed: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            return cab ? resolveCabinetLed(cab) : false;
        },
        isSelectedSystemCabinet: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            return !!(cab && isSystemCabinetName(cab.data?.name, cab.data?.group));
        },
        getSelectedRailColor: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            return cab?.railColor || cab?.data?.railColor || 'white';
        },
        getSelectedFeatureStyle: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            return cab?.featureStyle || cab?.data?.featureStyle || '';
        },
        getSelectedArtPaint: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            return cab?.artPaint || cab?.data?.artPaint || 'artMilkTea';
        },
        getSelectedFeatureKind: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            const name = String(cab?.data?.name || '');
            if (/吊圖軌/.test(name)) return 'rail';
            if (/沙發背牆|藝術塗料造型牆/.test(name)) return 'feature';
            return '';
        },
        setHqLighting: (on) => {
            hqLighting = !!on;
            lp3dViewer?.setHqLighting?.(hqLighting);
        },
        getHqLighting: () => hqLighting,
        snapSelectedToWall,
        updateSelectedDimensions,
        fitView: fitViewToLayout,
        stepViewZoom,
        resetViewZoom,
        getViewScale: () => viewScale,
        mirrorSelected: () => {
            mirrorSelectedCab();
            scheduleLp3dRebuild();
            notifyStudioUi();
        },
        replaceSelectedCabinet,
        placeSeedCombo,
        beginCatalogPointerDrag,
        armCatalogHtmlDrag: (payload, dataTransfer) => {
            catalogHtmlDragPayload = payload;
            catalogHtmlDragActive = true;
            catalogPointerDrag = null;
            catalogClickSuppress = true;
            catalogGesturePlaced = false;
            const encoded = JSON.stringify(payload || {});
            dataTransfer?.setData(CATALOG_DRAG_MIME, encoded);
            dataTransfer?.setData('application/json', encoded);
            dataTransfer?.setData('text/plain', payload?.label || 'catalog');
            if (dataTransfer) dataTransfer.effectAllowed = 'copy';
        },
        consumeCatalogClickSuppress: () => {
            const suppressed = catalogClickSuppress;
            catalogClickSuppress = false;
            return suppressed;
        },
        getCatalogItems: () => Object.values(cabinetCategories).flat(),
        refreshOpeningCatalogLists: () => renderOpeningCatalogLists(),
        getQuoteSummary: () => {
            const quotation = getQuotationForDisplay();
            return {
                grandTotal: quotation.grandTotal,
                tax: quotation.tax,
                quoteExtras: JSON.parse(JSON.stringify(quoteExtras)),
                lineCount: quotation.lineItems.filter((item) => !item.isHeader).length,
            };
        },
        getPlacedCabinetsBrief: () => placedCabinets.map((cab) => ({
            id: cab.id,
            name: cab.data?.name,
            x: cab.x,
            y: cab.y,
            w: cab.currentW,
            d: cab.currentH,
            h: getCabinetHeightCm(cab),
            curvedSoffit: !!(cab.curvedSoffit || cab.data?.curvedSoffit),
        })),
        getSelectedElevationCm: () => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            if (!cab) return 0;
            if (Number.isFinite(Number(cab.data?.elevationCm))) return Math.max(0, Number(cab.data.elevationCm));
            const height = getCabinetHeightCm(cab);
            const category = resolveFixtureDisplayCategory(cab, 'cabinet');
            return resolveFixtureMountBaseCm(category, cab, height, roomHeightCm);
        },
        setSelectedElevationCm: (value, options = {}) => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            if (!cab) return false;
            const next = Math.max(0, Math.round(Number(value) || 0));
            cab.data = { ...cab.data, elevationCm: next };
            scheduleLp3dRebuild();
            notifyStudioUi();
            if (options.commit !== false) saveState();
            return true;
        },
        setSelectedBeamOptions: ({ flush, drop, curved, bottom } = {}) => {
            const cab = placedCabinets.find((c) => c.id === selectedCabId);
            if (!cab || !isCeilingBeamCab(cab)) return;
            if (typeof curved === 'boolean') {
                cab.data.curvedSoffit = curved;
                cab.curvedSoffit = curved;
            }
            if (typeof flush === 'boolean') cab.data.beamFlush = flush;
            if (Number.isFinite(drop)) cab.data.beamDrop = Math.max(0, drop);
            if (Number.isFinite(bottom)) {
                const height = getCabinetHeightCm(cab);
                cab.data.beamFlush = false;
                cab.data.beamDrop = Math.max(0, roomHeightCm - height - bottom);
            }
            if (cab.data.beamFlush !== false) cab.data.beamDrop = 0;
            renderAllCabinets();
            selectCabinet(cab.id);
            saveState();
            scheduleLp3dRebuild();
            notifyStudioUi();
        },
        setSnapEnabled: (on) => {
            studioSnapEnabled = !!on;
            notifyStudioUi();
        },
        isSnapEnabled: () => studioSnapEnabled,
        setFloorplanOpacity: (opacity) => {
            bgOpacity = normalizeFloorplanTrace({ opacity, scale: bgScale }).opacity;
            updateBgTransform();
        },
        setFloorplanScale: (scale) => {
            const next = normalizeFloorplanTrace({ opacity: bgOpacity, scale }).scale;
            bgScale = next;
            const scaleEl = document.getElementById('bg-scale');
            if (scaleEl) scaleEl.value = String(next);
            updateBgTransform();
        },
        beginHistoryGesture: () => historyGesture.begin(),
        endHistoryGesture: () => historyGesture.end(),
        setWallFinish: (finish) => {
            if (!WALL_FINISHES[finish]) return;
            if (wallFinish === finish) return;
            wallFinish = finish;
            saveState();
            scheduleLp3dRebuild();
            notifyStudioUi();
        },
        setCounterFinish: (finish) => {
            if (!COUNTER_FINISHES[finish]) return;
            if (counterFinish === finish) return;
            counterFinish = finish;
            saveState();
            scheduleLp3dRebuild();
            notifyStudioUi();
        },
        setLightingMood: (mood) => {
            const next = lightingPresetById(mood).id;
            if (lightingMood === next) return;
            lightingMood = next;
            lp3dViewer?.setLightingMood?.(lightingMood);
            saveState();
            notifyStudioUi();
        },
        setCutawayEnabled: (on) => {
            cutawayEnabled = !!on;
            lp3dViewer?.setCutawayEnabled?.(cutawayEnabled);
        },
        setCeilingVisible: (on) => {
            const src = document.getElementById('show-ceilings-toggle');
            if (src) {
                src.checked = !!on;
                src.dispatchEvent(new Event('change'));
            }
            lp3dViewer?.setCeilingVisible?.(!!on);
        },
        getDesignState: () => ({
            lightingMood,
            wallFinish,
            counterFinish,
            snapEnabled: studioSnapEnabled,
            cutawayEnabled,
            bgOpacity,
            bgScale,
        }),
    };
    bindStudioCanvasNavigation();
    bindStudio3dMove();
    bind2dStageResize();
    initWorkspaceAndUiFromStorage();

    // [修改] 初始化視窗狀態：預設打開工具箱和預算視窗，隱藏對應的最小化按鈕
    document.getElementById('toolbox-window').style.display = 'flex';
    document.getElementById('info-window').style.display = 'flex';
    document.getElementById('toggle-toolbox-btn').classList.add('hidden');
    document.getElementById('toggle-info-btn').classList.add('hidden');

    loadTanxinQuoteCatalog();
    bindCatalogPointerDragSession();
    bindCatalogDropTargets();
    loadLocalCatalog().then((count) => {
        if (!count) return loadFromSheets();
        return count;
    });
    switchTab('components'); // 工作室預設顯示兩欄元件庫
    saveState(); // [您的要求] 儲存初始狀態

    // [v7.0 新增] 啟動自動儲存機制
    initAutoSave();
    
    maybeInitLayoutPlannerUrlPreview();
    Promise.resolve(maybeLoadStudioDemoOnFirstOpen()).finally(() => {
        rebaseHistory();
        studioLayoutReady = true;
        requestAnimationFrame(() => {
            fitViewToLayout();
            applyGridLayerVisibility();
        });
        setTimeout(() => fitViewToLayout(), 160);
        autoSave(true);
    });
};

// [v9.8 新增] 僅更新資訊面板的價格顯示 (不重繪 DOM，防止焦點跳離)
function updateSelectedPriceDisplay(id) {
    let target = placedCabinets.find(c => c.id === id);
    if (!target) target = placedAnnotations.find(a => a.id === id);
    if (!target) return; // 區域通常沒有單價顯示，或邏輯不同

    const priceEl = document.getElementById('selected-price');
    if (!priceEl) return;

    let priceText = '此項目不計價';
    const price = calculatePrice(target);

    if (target.data.pricingType !== 'none') {
        if (target.data.pricingType === 'width') {
            priceText = `單價: $${target.data.unitPrice.toLocaleString()} / 尺 | 總價: $${price.toLocaleString()}`;
        } else if (target.data.pricingType === 'cai' || target.data.pricingType === 'area') {
            priceText = `單價: $${target.data.unitPrice.toLocaleString()} / 才 | 總價: $${price.toLocaleString()}`;
        } else if (target.data.pricingType === 'cm') {
            priceText = `單價: $${target.data.unitPrice.toLocaleString()} / cm | 總價: $${price.toLocaleString()}`;
        } else {
            priceText = `總價: $${price.toLocaleString()}`;
        }
    }
    priceEl.innerText = priceText;
}

// [新增] 全域函式：更新元件副屬性 (供 HTML onchange 呼叫)
window.updateCabinetAddon = function(id, index, value) {
    const cab = placedCabinets.find(c => c.id === id);
    if (!cab || !cab.addons) return;
    
    cab.addons[index] = parseInt(value) || 0;
    
    saveState();
    updateQuotation();
    // [v9.8 修正] 僅更新價格，不重繪面板
    updateSelectedPriceDisplay(id);
};

// [v9.4 新增] 全域函式：更新區域預設副屬性
window.updateAreaAddon = function(id, index, value) {
    const area = drawnAreas.find(a => a.id === id);
    if (!area || !area.addons) return;
    
    area.addons[index] = parseInt(value) || 0;
    
    saveState();
    updateQuotation();
    // 區域沒有顯示單價在面板上，所以不需要 updateSelectedPriceDisplay
};

// [新增] 全域函式：新增自訂副屬性
window.addCustomAddon = function(id) {
    // [v9.3 修正] 同時支援 Cabinet 和 DrawnArea
    let target = placedCabinets.find(c => c.id === id);
    let isArea = false;
    let isAnnotation = false;
    if (!target) {
        target = drawnAreas.find(a => a.id === id);
        if (target) isArea = true;
    }
    // [修正] 支援標註
    if (!target) {
        target = placedAnnotations.find(a => a.id === id);
        if (target) isAnnotation = true;
    }
    if (!target) return;
    
    if (!target.customAddons) target.customAddons = [];
    
    // [修正] 若為標註且是第一筆，預設名稱為「基本費用」
    const isAnno = target.id.startsWith('anno-');
    const defaultName = (isAnno && target.customAddons.length === 0) ? '基本費用' : '';
    
    target.customAddons.push({ name: defaultName, unit: '', price: 0, qty: 1, category: '' });
    saveState();
    
    if (isArea) selectArea(id);
    else if (isAnnotation) selectAnnotation(id);
    else selectCabinet(id);
};

// [新增] 全域函式：更新自訂副屬性
window.updateCustomAddon = function(id, index, field, value) {
    // [v9.3 修正] 同時支援 Cabinet 和 DrawnArea
    let target = placedCabinets.find(c => c.id === id);
    let isArea = false;
    let isAnnotation = false;
    if (!target) {
        target = drawnAreas.find(a => a.id === id);
        if (target) isArea = true;
    }
    // [修正] 支援標註
    if (!target) {
        target = placedAnnotations.find(a => a.id === id);
        if (target) isAnnotation = true;
    }
    if (!target || !target.customAddons[index]) return;
    
    if (field === 'price' || field === 'qty') {
        target.customAddons[index][field] = parseFloat(value) || 0;
    } else {
        target.customAddons[index][field] = value;
    }
    saveState();
    updateQuotation();
    
    // [v9.8 修正] 僅更新價格，不重繪面板 (防止輸入時焦點跳離)
    if (!isArea) updateSelectedPriceDisplay(id);
};

// [新增] 全域函式：移除自訂副屬性
window.removeCustomAddon = function(id, index) {
    // [v9.3 修正] 同時支援 Cabinet 和 DrawnArea
    let target = placedCabinets.find(c => c.id === id);
    let isArea = false;
    let isAnnotation = false;
    if (!target) {
        target = drawnAreas.find(a => a.id === id);
        if (target) isArea = true;
    }
    // [修正] 支援標註
    if (!target) {
        target = placedAnnotations.find(a => a.id === id);
        if (target) isAnnotation = true;
    }
    if (!target || !target.customAddons) return;
    
    target.customAddons.splice(index, 1);
    saveState();
    updateQuotation();
    if (isArea) selectArea(id);
    else if (isAnnotation) selectAnnotation(id);
    else selectCabinet(id);
};