/**
 * 系統櫃門片／LED 預設（無 Three.js，可供單元測試與報價相容層使用）
 */

export const CABINET_STYLE_OPTIONS = [
    { id: 'push', label: '無把手拉溝' },
    { id: 'black', label: '霧黑長把' },
    { id: 'champagne', label: '香檳金長把' },
    { id: 'steel', label: '拉絲不鏽鋼長把' },
    { id: 'glass', label: '鋁框茶玻門' },
    { id: 'slat', label: '木格柵門' },
];

const CABINET_STYLE_IDS = new Set(CABINET_STYLE_OPTIONS.map((o) => o.id));

export function isSystemCabinetName(name, group = '') {
    const hay = `${name || ''} ${group || ''}`;
    return /系統櫃|收納|矮櫃|高櫃|衣櫃|電視櫃|書櫃|鞋櫃|餐邊|展示|吊櫃|廚|中島|流理|五斗|床頭櫃|玻璃展示/.test(hay);
}

export function defaultCabinetStyle(name) {
    const n = String(name || '');
    if (/玻璃展示|餐邊/.test(n)) return 'glass';
    if (/格柵/.test(n)) return 'slat';
    return 'champagne';
}

export function defaultCabinetLed(name) {
    return /展示櫃|書櫃|餐邊櫃|開放層板|玻璃展示|開放書櫃|餐邊電器櫃/.test(String(name || ''));
}

export function resolveCabinetStyle(cabOrFix) {
    const raw = cabOrFix?.cabinetStyle ?? cabOrFix?.data?.cabinetStyle;
    if (CABINET_STYLE_IDS.has(raw)) return raw;
    return defaultCabinetStyle(cabOrFix?.name || cabOrFix?.label || cabOrFix?.data?.name || '');
}

export function resolveCabinetLed(cabOrFix) {
    if (typeof cabOrFix?.cabinetLed === 'boolean') return cabOrFix.cabinetLed;
    if (typeof cabOrFix?.data?.cabinetLed === 'boolean') return cabOrFix.data.cabinetLed;
    return defaultCabinetLed(cabOrFix?.name || cabOrFix?.label || cabOrFix?.data?.name || '');
}
