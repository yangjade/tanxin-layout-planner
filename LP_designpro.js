/**
 * DesignPro 風格工作流的純函式：套餐、鏡像、替換、描圖、燈光與報價徽章。
 */

export const LIGHTING_PRESETS = {
    daylight: {
        id: 'daylight',
        label: '明亮日光',
        background: 0xe8eef4,
        exposure: 1.16,
        environmentIntensity: 0.86,
        hemiSky: 0xf4f7fb,
        hemiGround: 0xb7c0c8,
        hemiIntensity: 0.62,
        ambient: 0xf7f8fa,
        ambientIntensity: 0.16,
        sun: 0xfff4e4,
        sunIntensity: 1.85,
        fill: 0xe7eef6,
        fillIntensity: 0.34,
        ceiling: 0xfff6ea,
        ceilingIntensity: 0.42,
        window: 0xf4f8ff,
        windowIntensity: 0.46,
    },
    warm: {
        id: 'warm',
        label: '溫馨暖光',
        background: 0xe7e0d6,
        exposure: 1.08,
        environmentIntensity: 0.72,
        hemiSky: 0xfff1dc,
        hemiGround: 0xa89078,
        hemiIntensity: 0.48,
        ambient: 0xfff6ea,
        ambientIntensity: 0.12,
        sun: 0xffd7a8,
        sunIntensity: 1.62,
        fill: 0xf3efe6,
        fillIntensity: 0.28,
        ceiling: 0xffe6c8,
        ceilingIntensity: 0.62,
        window: 0xfff4e4,
        windowIntensity: 0.38,
    },
    night: {
        id: 'night',
        label: '柔和夜燈',
        background: 0x1c1917,
        exposure: 0.78,
        environmentIntensity: 0.28,
        hemiSky: 0x3f3a36,
        hemiGround: 0x1c1917,
        hemiIntensity: 0.22,
        ambient: 0xffe2c4,
        ambientIntensity: 0.08,
        sun: 0xffc48a,
        sunIntensity: 0.28,
        fill: 0x6b5344,
        fillIntensity: 0.12,
        ceiling: 0xffc98a,
        ceilingIntensity: 0.92,
        window: 0xffb978,
        windowIntensity: 0.34,
    },
};

export const SEED_COMBOS = [
    {
        id: 'entry-shoe',
        label: '玄關落塵鞋櫃組',
        members: [
            { name: '玄關鞋櫃', dx: 0, dy: 0 },
            { name: '懸空鞋櫃', dx: 124, dy: 0 },
            { name: '玄關穿鞋椅櫃', dx: 228, dy: 0 },
        ],
    },
    {
        id: 'tv-wall',
        label: '電視牆系統櫃組',
        members: [
            { name: '電視系統矮櫃', dx: 0, dy: 0 },
            { name: '玻璃展示高櫃', dx: 204, dy: 0 },
            { name: '壁掛電視', dx: 30, dy: -18 },
        ],
    },
    {
        id: 'living-l-sofa',
        label: '客廳L型沙發組',
        members: [
            { name: '客廳大地毯', dx: 0, dy: 0 },
            { name: 'L型沙發(右貴妃)', dx: 16, dy: 36 },
            { name: '圓形茶几', dx: 96, dy: 78 },
            { name: '落地燈', dx: 300, dy: 20 },
        ],
    },
    {
        id: 'dining-six',
        label: '餐廳六人桌椅組',
        members: [
            { name: '6人座餐桌', dx: 48, dy: 52 },
            { name: '餐椅', dx: 58, dy: 0 },
            { name: '餐椅', dx: 118, dy: 0 },
            { name: '餐椅', dx: 178, dy: 0 },
            { name: '餐椅', dx: 58, dy: 148, rotation: 180 },
            { name: '餐椅', dx: 118, dy: 148, rotation: 180 },
            { name: '餐椅', dx: 178, dy: 148, rotation: 180 },
        ],
    },
    {
        id: 'kitchen-run',
        label: '一字型廚具組',
        members: [
            { name: '流理臺', dx: 0, dy: 0 },
            { name: 'IH雙口爐', dx: 186, dy: 8 },
            { name: '抽油煙機', dx: 178, dy: 4 },
            { name: '對開雙門大冰箱', dx: 268, dy: 0 },
        ],
    },
    {
        id: 'master-bed-wardrobe',
        label: '主臥床組＋衣櫃組',
        members: [
            { name: '6尺床', dx: 54, dy: 0 },
            { name: '雙人床頭櫃', dx: 0, dy: 8 },
            { name: '雙人床頭櫃', dx: 238, dy: 8 },
            { name: '推拉門衣櫃', dx: 0, dy: 210 },
        ],
    },
    {
        id: 'tanxin-living-tv',
        label: '添心招牌客廳電視牆組',
        members: [
            { name: '大理石紋電視牆', dx: 0, dy: 0 },
            { name: '添心懸浮電視櫃', dx: 16, dy: 16 },
            { name: '玻璃展示高櫃', dx: 252, dy: 0 },
            { name: '木格柵造型牆', dx: 350, dy: 0 },
        ],
    },
    {
        id: 'tanxin-entry-mirror',
        label: '添心玄關鏡面收納組',
        members: [
            { name: '玄關懸空感應燈鞋櫃', dx: 0, dy: 0 },
            { name: '中空茶鏡餐邊櫃', dx: 152, dy: 0 },
            { name: '玻璃展示高櫃', dx: 344, dy: 0 },
        ],
    },
];

export const WALL_FINISHES = {
    plaster: { id: 'plaster', label: '暖白牆', color: 0xf3efe8 },
    warm: { id: 'warm', label: '奶茶牆', color: 0xe7d7c5 },
    gray: { id: 'gray', label: '淺灰牆', color: 0xd5d8dc },
    sage: { id: 'sage', label: '鼠尾草', color: 0xd5ddd4 },
    artMilkTea: { id: 'artMilkTea', label: '奶茶司曼特', color: 0xd9c3a4 },
    artConcrete: { id: 'artConcrete', label: '清水模灰泥', color: 0xc5c2bb },
    artMicro: { id: 'artMicro', label: '微水泥暖白', color: 0xefe8dc },
    artSage: { id: 'artSage', label: '莫蘭迪灰綠', color: 0xc5cfc4 },
    artMist: { id: 'artMist', label: '霧灰藍藝術塗料', color: 0xc5ced4 },
};

export const COUNTER_FINISHES = {
    stone: { id: 'stone', label: '淺色石材', color: 0xf4f0e8 },
    walnut: { id: 'walnut', label: '胡桃檯面', color: 0x8a5a32 },
    white: { id: 'white', label: '白色檯面', color: 0xf8fafc },
    gray: { id: 'gray', label: '灰石檯面', color: 0x9ca3af },
};

export function lightingPresetById(id) {
    return LIGHTING_PRESETS[id] || LIGHTING_PRESETS.warm;
}

export function seedComboById(id) {
    return SEED_COMBOS.find((combo) => combo.id === id) || null;
}

/** 門、窗、隔間、屏風、結構柱：側欄「門窗隔間」要看得到。衣櫃與包外門片維持櫃體。 */
export function isTanxinOpeningCatalogItem(item) {
    const name = String(item?.name || '');
    const group = String(item?.group || '');
    if (!name || /櫃|窗簾|包外|臥榻/.test(name)) return false;
    if (group === '門窗工程') return true;
    return /推拉門|折疊門|單開門|雙開門|子母門|玄關大門|大門|門片\(|拉門|大窗|小窗|落地窗|氣密窗|窗$|屏風|隔間牆|輕隔間|結構柱/.test(name);
}

export function catalogDrawerForItem(item) {
    const group = String(item?.group || '');
    if (group === '系統櫃' || group === '櫃體') return 'cabinet';
    if (group === '添心招牌') {
        if (/茶几|燈|屏風|拉門/.test(String(item?.name || ''))) return 'furniture';
        return 'cabinet';
    }
    if (/門窗|比例尺/.test(group)) return 'cabinet';
    if (/水電|其他|木作|油漆|保護|地板/.test(group)) return 'cabinet';
    return 'furniture';
}

export function furnitureCategoryForItem(item) {
    const name = String(item?.name || '');
    const group = String(item?.group || '');
    const hay = `${name} ${group}`;
    if (group === '衛浴設備' || /馬桶|洗手|浴缸|淋浴|衛浴|洗衣槽|鏡櫃|毛巾架/.test(hay)) return '衛浴';
    if (group === '家電' || (/冰箱|洗衣|烘衣|爐台|爐|油煙|烤箱|微波|洗碗|烘碗|冷氣|立扇|除濕|掃地|家電/.test(hay) && !/電視櫃|系統櫃|電器櫃/.test(hay))) return '家電';
    if (/燈|地毯|掛畫|盆栽|全身鏡|壁掛電視/.test(hay)) return '軟裝燈飾';
    if (/書桌|辦公|電腦桌|螢幕|抽屜櫃/.test(hay)) return '書房';
    if (/床|衣櫃|床頭|梳妝|化妝|五斗|臥榻|掛衣|床尾/.test(hay)) return '臥室';
    if (/餐桌|餐椅|餐邊|廚|流理|中島|吧檯|長凳|高腳椅/.test(hay)) return '餐廚';
    return '客廳';
}

export function cabinetCategoryForItem(item) {
    const name = String(item?.name || '');
    if (isTanxinOpeningCatalogItem(item)) return '門窗隔間';
    if (/玄關|鞋櫃|穿鞋/.test(name)) return '玄關';
    if (/廚|流理|中島|吊櫃/.test(name)) return '廚房收納';
    if (/衣櫃|污衣/.test(name)) return '臥室';
    return '客餐廳';
}

/** 2D 建築平面符號：推拉雙軌、折疊鋸齒、開門弧、落地窗中梃。 */
export function openingPlanSymbolSvg(item) {
    const name = String(item?.name || '');
    const w = Math.max(24, Number(item?.width) || 90);
    const d = Math.max(10, Number(item?.depth) || 15);
    const stroke = '#334155';
    let body = '';
    if (/圓弧轉角牆|弧形造型牆|圓弧拱門|弧形包柱|弧形半高隔間/.test(name)) {
        const fill = '#f4efe6';
        if (/圓弧轉角牆/.test(name)) {
            body = `<path d="M2 ${d - 2} L2 ${d * 0.42} A ${w * 0.56} ${d * 0.56} 0 0 1 ${w * 0.58} 2 L${w - 2} 2 L${w - 2} ${d * 0.28} A ${w * 0.34} ${d * 0.34} 0 0 0 ${d * 0.28} ${d - 2} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
        } else if (/弧形造型牆/.test(name)) {
            body = `<path d="M2 ${d - 2} Q ${w / 2} ${-d * 0.15} ${w - 2} ${d - 2} L${w - 2} ${d * 0.42} Q ${w / 2} ${d * 0.08} 2 ${d * 0.42} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
            <path d="M8 ${d * 0.55} Q ${w / 2} ${d * 0.22} ${w - 8} ${d * 0.55}" fill="none" stroke="#f5c16c" stroke-width="1.4"/>`;
        } else if (/圓弧拱門/.test(name)) {
            const pier = Math.max(6, w * 0.16);
            body = `<rect x="1" y="1" width="${w - 2}" height="${d - 2}" fill="#f8fafc" stroke="${stroke}" stroke-width="1.4"/>
            <path d="M${pier} ${d - 1} L${pier} ${d * 0.55} A ${(w - pier * 2) / 2} ${d * 0.7} 0 0 1 ${w - pier} ${d * 0.55} L${w - pier} ${d - 1}" fill="none" stroke="${stroke}" stroke-width="1.6"/>
            <rect x="${pier}" y="${d * 0.62}" width="${w - pier * 2}" height="${d * 0.36}" fill="#ffffff"/>`;
        } else if (/弧形包柱/.test(name)) {
            body = `<ellipse cx="${w / 2}" cy="${d / 2}" rx="${w / 2 - 2}" ry="${d / 2 - 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
            <ellipse cx="${w / 2}" cy="${d / 2}" rx="${Math.max(4, w / 2 - 7)}" ry="${Math.max(4, d / 2 - 7)}" fill="none" stroke="#c4a574" stroke-width="1.2"/>`;
        } else {
            body = `<path d="M2 ${d - 2} Q ${w / 2} 1 ${w - 2} ${d - 2} L${w - 6} ${d - 2} Q ${w / 2} ${d * 0.38} 6 ${d - 2} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
        }
    } else if (/推拉|拉門/.test(name) && !/櫃/.test(name)) {
        const glass = /霧玻|玻璃|黑框/.test(name);
        const fill = glass ? '#d7eef8' : '#e7d3b0';
        body = `
            <rect x="1" y="1" width="${w - 2}" height="${d - 2}" fill="#f8fafc" stroke="${stroke}" stroke-width="1.4"/>
            <rect x="3" y="2" width="${w * 0.58}" height="${Math.max(3, d * 0.38)}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>
            <rect x="${w * 0.38}" y="${d * 0.48}" width="${w * 0.58}" height="${Math.max(3, d * 0.38)}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>
            <path d="M${w * 0.18} ${d * 0.22} H${w * 0.42} M${w * 0.36} ${d * 0.12} L${w * 0.44} ${d * 0.22} L${w * 0.36} ${d * 0.32}" fill="none" stroke="#1d4ed8" stroke-width="1.3"/>
            <path d="M${w * 0.82} ${d * 0.7} H${w * 0.56} M${w * 0.62} ${d * 0.58} L${w * 0.54} ${d * 0.7} L${w * 0.62} ${d * 0.82}" fill="none" stroke="#1d4ed8" stroke-width="1.3"/>`;
    } else if (/折疊/.test(name)) {
        const step = w / 4;
        body = `<rect x="1" y="1" width="${w - 2}" height="${d - 2}" fill="#fff7ed" stroke="${stroke}" stroke-width="1.4"/>
            <path d="M2 ${d - 2} L${step} 2 L${step * 2} ${d - 2} L${step * 3} 2 L${w - 2} ${d - 2}" fill="none" stroke="#9a3412" stroke-width="1.6"/>`;
    } else if (/雙開/.test(name)) {
        const r = Math.max(w * 0.46, d * 2);
        body = `<path d="M2 ${d - 1} H${w - 2}" stroke="${stroke}" stroke-width="1.6"/>
            <path d="M2 ${d - 1} V${d - 1 - Math.min(d, 8)}" stroke="${stroke}" stroke-width="1.6"/>
            <path d="M${w - 2} ${d - 1} V${d - 1 - Math.min(d, 8)}" stroke="${stroke}" stroke-width="1.6"/>
            <path d="M2 ${d - 1} A${r} ${r} 0 0 1 ${2 + r} ${d - 1 - r}" fill="none" stroke="#64748b" stroke-width="1.2" stroke-dasharray="3 2"/>
            <path d="M${w - 2} ${d - 1} A${r} ${r} 0 0 0 ${w - 2 - r} ${d - 1 - r}" fill="none" stroke="#64748b" stroke-width="1.2" stroke-dasharray="3 2"/>`;
    } else if (/窗|落地窗|氣密/.test(name)) {
        const floor = /落地窗/.test(name);
        body = `<rect x="1" y="1" width="${w - 2}" height="${d - 2}" fill="${floor ? '#e0f2fe' : '#f0f9ff'}" stroke="${stroke}" stroke-width="1.6"/>
            <path d="M${w / 2} 2 V${d - 2} M2 ${d / 2} H${w - 2}" stroke="#0369a1" stroke-width="${floor ? 1.6 : 1.2}"/>
            <path d="M4 ${d / 2} H${w - 4}" stroke="#7dd3fc" stroke-width="2.2"/>`;
    } else if (/隔間/.test(name)) {
        body = `<rect x="1" y="${d * 0.28}" width="${w - 2}" height="${d * 0.44}" fill="#e7e5e4" stroke="#57534e" stroke-width="1.4"/>
            <path d="M4 ${d / 2} H${w - 4}" stroke="#a8a29e" stroke-width="1"/>`;
    } else if (/結構柱/.test(name)) {
        body = `<rect x="2" y="2" width="${w - 4}" height="${d - 4}" fill="#d6d3d1" stroke="#44403c" stroke-width="1.6"/>
            <path d="M4 4 L${w - 4} ${d - 4} M${w - 4} 4 L4 ${d - 4}" stroke="#78716c" stroke-width="1.2"/>`;
    } else if (/屏風|格柵/.test(name)) {
        body = `<rect x="1" y="1" width="${w - 2}" height="${d - 2}" fill="#efe6d6" stroke="#8a5a32"/>
            ${Array.from({ length: Math.max(3, Math.floor(w / 10)) }, (_, i) => `<rect x="${4 + i * 8}" y="2" width="3" height="${d - 4}" fill="#c4a574"/>`).join('')}`;
    } else if (/門/.test(name)) {
        const r = Math.max(w - 6, d * 2);
        body = `<path d="M3 ${d - 1} H${w - 2}" stroke="${stroke}" stroke-width="1.6"/>
            <path d="M3 ${d - 1} V2" stroke="${stroke}" stroke-width="1.8"/>
            <path d="M3 ${d - 1} A${r} ${r} 0 0 1 ${3 + r} ${d - 1 - r}" fill="none" stroke="#64748b" stroke-width="1.2" stroke-dasharray="3 2"/>`;
    }
    if (!body) return '';
    return `<svg width="100%" height="100%" viewBox="0 0 ${w} ${Math.max(d, 18)}" preserveAspectRatio="none" overflow="visible">${body}</svg>`;
}

export function mirrorCabinetState(cab) {
    return { ...cab, mirrored: !cab?.mirrored };
}

export function replaceCabinetCatalogItem(cab, item) {
    if (!cab || !item) return cab;
    const width = Number(item.width) || cab.currentW;
    const depth = Number(item.depth) || cab.currentH;
    const cx = cab.x + (cab.currentW || width) / 2;
    const cy = cab.y + (cab.currentH || depth) / 2;
    return {
        ...cab,
        data: { ...item },
        currentW: width,
        currentH: depth,
        x: cx - width / 2,
        y: cy - depth / 2,
        rotation: cab.rotation || 0,
        mirrored: !!cab.mirrored,
        finish: cab.finish || item.finish,
    };
}

export function buildSeedComboPlacements(combo, origin = { x: 0, y: 0 }, catalogLookup = () => null) {
    if (!combo?.members?.length) return [];
    return combo.members.map((member, index) => {
        const item = catalogLookup(member.name) || {
            name: member.name,
            width: member.width || 90,
            depth: member.depth || 45,
            group: '系統櫃',
        };
        return {
            item,
            x: origin.x + (member.dx || 0),
            y: origin.y + (member.dy || 0),
            rotation: member.rotation || 0,
            index,
        };
    });
}

export function normalizeFloorplanTrace(input = {}) {
    const opacity = Number(input.opacity);
    const scale = Number(input.scale);
    return {
        opacity: Number.isFinite(opacity) ? Math.max(10, Math.min(100, Math.round(opacity))) : 55,
        scale: Number.isFinite(scale) ? Math.max(0.2, Math.min(3, scale)) : 1,
        calibrated: !!input.calibrated,
        hasImage: !!input.hasImage,
    };
}

export function quoteBadgeCount(lineItems) {
    return (lineItems || []).filter((item) => item && !item.isHeader).length;
}

export function rotationForWallBack(edge, interior) {
    if (!edge) return 0;
    const horizontal = Math.abs(edge.x2 - edge.x1) >= Math.abs(edge.y2 - edge.y1);
    const midX = (edge.x1 + edge.x2) / 2;
    const midY = (edge.y1 + edge.y2) / 2;
    if (horizontal) return interior.y >= midY ? 0 : 180;
    return interior.x >= midX ? 270 : 90;
}

export function nearestWallEdgeToPoint(edges, point) {
    let best = null;
    for (const edge of edges || []) {
        const dx = edge.x2 - edge.x1;
        const dy = edge.y2 - edge.y1;
        const len2 = dx * dx + dy * dy || 1;
        let t = ((point.x - edge.x1) * dx + (point.y - edge.y1) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        const px = edge.x1 + dx * t;
        const py = edge.y1 + dy * t;
        const dist = Math.hypot(point.x - px, point.y - py);
        if (!best || dist < best.dist) best = { edge, dist, px, py };
    }
    return best;
}

/** 顯示用名稱修正；不改寫存檔或報價 JSON 裡的原始名稱。 */
export function sanitizeFixtureDisplayName(name) {
    return String(name || '')
        .replace(/[lL]\s*行沙發/g, 'L型沙發')
        .replace(/[lL]\s*型/g, 'L型');
}

/** 右側材質色塊對應的 2D／3D 顏色。舊存檔沒有 finish 時維持 oak。 */
export const FIXTURE_FINISH_COLORS = {
    oak: { fabric: 0xc4a484, fabricAccent: 0xd7c0a4, wood: 0xd7b48a, plan: '#c4a484', planStroke: '#8d6e63', planAccent: '#e7d3b0' },
    walnut: { fabric: 0x6b4226, fabricAccent: 0x8a5a32, wood: 0x6b4226, plan: '#6b4226', planStroke: '#3f2414', planAccent: '#8a5a32' },
    white: { fabric: 0xf4f1ea, fabricAccent: 0xffffff, wood: 0xf4f1ea, plan: '#f4f1ea', planStroke: '#94a3b8', planAccent: '#ffffff' },
    gray: { fabric: 0x9ca3af, fabricAccent: 0xc5cad1, wood: 0xb8bec6, plan: '#9ca3af', planStroke: '#4b5563', planAccent: '#d1d5db' },
    whiteOak: { fabric: 0xe6d3b4, fabricAccent: 0xf3e6d2, wood: 0xe6d3b4, plan: '#e6d3b4', planStroke: '#a4845c', planAccent: '#f3e6d2' },
    milkTea: { fabric: 0xe4d3c0, fabricAccent: 0xf0e2d2, wood: 0xe4d3c0, plan: '#e4d3c0', planStroke: '#a89078', planAccent: '#f0e2d2' },
    morandi: { fabric: 0xc5cfc4, fabricAccent: 0xdce4db, wood: 0xc5cfc4, plan: '#c5cfc4', planStroke: '#7d8b80', planAccent: '#dce4db' },
    charcoal: { fabric: 0x5c6166, fabricAccent: 0x8d9298, wood: 0x5c6166, plan: '#5c6166', planStroke: '#2f3438', planAccent: '#8d9298' },
};

export function fixtureFinishPalette(finish) {
    return FIXTURE_FINISH_COLORS[finish] || FIXTURE_FINISH_COLORS.oak;
}

const REPLACE_NAME_ALIASES = {
    地毯: '客廳大地毯',
    大地毯: '客廳大地毯',
};

/** 替換款式下拉要對上的目錄名稱；示範配置裡的「地毯」對到客廳大地毯。 */
export function catalogNameForReplaceSelect(currentName, optionNames = []) {
    const current = String(currentName || '').trim();
    const names = optionNames.map((name) => String(name || ''));
    if (!current) return '';
    if (names.includes(current)) return current;
    const alias = REPLACE_NAME_ALIASES[current];
    if (alias && names.includes(alias)) return alias;
    const partial = names.find((name) => name.includes(current) || current.includes(name));
    return partial || current;
}

const PLAN_KEEP_FILL = /^(#fff|#ffffff|#f8fafc|#f4efe6|#fffaf3|white|none)$/i;

/** 把平面 SVG 的主色改成目前材質，保留白色枕頭與高光。 */
export function recolorPlanSvg(svg, finish) {
    if (!svg || !finish) return svg;
    const palette = fixtureFinishPalette(finish);
    return String(svg)
        .replace(/fill="([^"]+)"/g, (full, value) => (PLAN_KEEP_FILL.test(value) ? full : `fill="${palette.plan}"`))
        .replace(/stroke="([^"]+)"/g, (full, value) => (PLAN_KEEP_FILL.test(value) ? full : `stroke="${palette.planStroke}"`));
}

export const CUTAWAY_PLANE_EPS_CM = 1.5;
export const WALL_FACING_HYSTERESIS = 0.08;

export function wallFacingCamera(wallMid, roomCenter, camera, previouslyFacing = false, hysteresis = WALL_FACING_HYSTERESIS) {
    const wx = wallMid.x - roomCenter.x;
    const wz = wallMid.z - roomCenter.z;
    const cx = camera.x - roomCenter.x;
    const cz = camera.z - roomCenter.z;
    const wLen = Math.hypot(wx, wz) || 1;
    const cLen = Math.hypot(cx, cz) || 1;
    const facing = (wx * cx + wz * cz) / (wLen * cLen);
    if (previouslyFacing) return facing > -Math.abs(hysteresis);
    return facing > Math.abs(hysteresis);
}

export function cutawayClipPlanesForRoom(bounds, eps = CUTAWAY_PLANE_EPS_CM) {
    const minX = Number(bounds?.minX) || 0;
    const maxX = Number(bounds?.maxX) || 0;
    const minZ = Number(bounds?.minZ) || 0;
    const maxZ = Number(bounds?.maxZ) || 0;
    const inset = Number.isFinite(eps) ? eps : CUTAWAY_PLANE_EPS_CM;
    return [
        { id: 'minZ', mid: { x: (minX + maxX) / 2, z: minZ }, normal: { x: 0, y: 0, z: 1 }, constant: -(minZ + inset) },
        { id: 'maxZ', mid: { x: (minX + maxX) / 2, z: maxZ }, normal: { x: 0, y: 0, z: -1 }, constant: maxZ - inset },
        { id: 'minX', mid: { x: minX, z: (minZ + maxZ) / 2 }, normal: { x: 1, y: 0, z: 0 }, constant: -(minX + inset) },
        { id: 'maxX', mid: { x: maxX, z: (minZ + maxZ) / 2 }, normal: { x: -1, y: 0, z: 0 }, constant: maxX - inset },
    ];
}

export function cutawaySignature(active, sideIds = []) {
    return active ? [...sideIds].join(',') : 'off';
}

export function shouldRefreshCutawayMaterials(prevKey, nextKey) {
    return prevKey !== nextKey;
}

export function shouldRecompileCutawayMaterials(prevPlaneCount, nextPlaneCount) {
    return Number(prevPlaneCount) !== Number(nextPlaneCount);
}
