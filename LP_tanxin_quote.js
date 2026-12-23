/**
 * 添心設計原始報價：計價公式、工程項目加總、未稅與 5% 營業稅。
 */

export const TANXIN_TAX_RATE = 0.05;
export const TANXIN_TAX_NOTE = '以上價格為現金未稅價，5%營業稅金外加';
export const TANXIN_UNTAXED_LABEL = '未稅工程合計';
export const TANXIN_TAX_LABEL = '5%發票稅';

export function cmToTanxinFeet(cm) {
    const rawFeet = Number(cm) / 30;
    if (!Number.isFinite(rawFeet)) return 0;
    return Math.ceil(rawFeet * 2) / 2;
}

export function priceTanxinCatalogItem(item, size = {}) {
    const unitPrice = Number(item?.unitPrice) || 0;
    const pricingType = item?.pricingType || 'fixed';
    const width = Number(size.width ?? item?.width) || 0;
    const depth = Number(size.depth ?? item?.depth) || 0;
    const caiQty = Number(size.caiQty) || 0;
    if (pricingType === 'fixed' || pricingType === 'number') return unitPrice;
    if (pricingType === 'width') return unitPrice * cmToTanxinFeet(width);
    if (pricingType === 'depth') return unitPrice * cmToTanxinFeet(depth);
    if (pricingType === 'area') return unitPrice * cmToTanxinFeet(width) * cmToTanxinFeet(depth);
    if (pricingType === 'cai') return unitPrice * caiQty;
    if (pricingType === 'cm') return unitPrice * width;
    return 0;
}

export function quoteUnitForPricingType(pricingType) {
    if (pricingType === 'number') return '個';
    if (pricingType === 'fixed' || pricingType === 'none') return '式';
    if (pricingType === 'cai' || pricingType === 'area') return '才';
    if (pricingType === 'cm') return '公分';
    return '尺';
}

export function normalizeQuoteExtra(raw, index = 0) {
    const quantity = Number(raw?.quantity);
    const unitPrice = Number(raw?.unitPrice);
    return {
        id: String(raw?.id || `extra-${index + 1}`),
        catalogId: String(raw?.catalogId || ''),
        name: String(raw?.name || '').trim(),
        group: String(raw?.group || '其他工程'),
        unit: String(raw?.unit || '式'),
        unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
        quantity: Number.isFinite(quantity) ? quantity : 1,
        note: String(raw?.note || ''),
    };
}

export function quoteExtraTotal(extra) {
    const item = normalizeQuoteExtra(extra);
    return Math.round(item.quantity * item.unitPrice * 100) / 100;
}

export function computeTanxinQuoteTotals(untaxedTotal, taxRate = TANXIN_TAX_RATE) {
    const untaxed = Math.round((Number(untaxedTotal) || 0) * 1000) / 1000;
    const tax = Math.round(untaxed * taxRate * 1000) / 1000;
    return {
        untaxed,
        taxRate,
        tax,
        taxed: Math.round((untaxed + tax) * 1000) / 1000,
        taxNote: TANXIN_TAX_NOTE,
        untaxedLabel: TANXIN_UNTAXED_LABEL,
        taxLabel: TANXIN_TAX_LABEL,
    };
}

export function flattenTanxinQuoteCatalog(catalog) {
    const categories = Array.isArray(catalog?.categories) ? catalog.categories : [];
    return categories.flatMap((category) => (category.items || []).map((item) => ({
        ...item,
        group: category.id,
        categoryLabel: category.label || category.id,
    })));
}

export function findTanxinQuoteItem(catalog, name) {
    return flattenTanxinQuoteCatalog(catalog).find((item) => item.name === name) || null;
}
