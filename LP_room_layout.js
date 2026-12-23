/**
 * 房間尺寸、牆段長度與拖拉縮放（純函式，可單元測試）
 */

export const ROOM_HEIGHT_DEFAULT_CM = 280;

export const ROOM_PRESETS = {
    living: { id: 'living', label: '矩形客廳 450×360', name: '矩形客廳', w: 450, d: 360, shape: 'rect' },
    suite: { id: 'suite', label: '套房 500×400', name: '套房', w: 500, d: 400, shape: 'rect' },
    long: { id: 'long', label: '長型空間 600×320', name: '長型空間', w: 600, d: 320, shape: 'rect' },
    lshape: { id: 'lshape', label: 'L 型空間', name: 'L 型空間', w: 520, d: 420, shape: 'L' },
};

export function snapCm(value, { shiftKey = false, stepCm = 5 } = {}) {
    const step = shiftKey ? 1 : (stepCm === 10 ? 10 : 5);
    if (!Number.isFinite(value)) return 0;
    return Math.round(value / step) * step;
}

export function wallSnapOptions({ shiftKey = false, altKey = false } = {}) {
    if (shiftKey) return { shiftKey: true, stepCm: 1 };
    return { shiftKey: false, stepCm: altKey ? 10 : 5 };
}

export function polygonBounds(points) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of points || []) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
    }
    if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, depth: 0 };
    return { minX, minY, maxX, maxY, width: maxX - minX, depth: maxY - minY };
}

export function polygonAreaAbs(points) {
    if (!points || points.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) / 2;
}

export function primaryRoomArea(drawnAreas) {
    const candidates = (drawnAreas || []).filter((area) => (
        (area?.type === 'wall' || area?.type === 'floor') && Array.isArray(area.points) && area.points.length >= 3
    ));
    if (!candidates.length) return null;
    const walls = candidates.filter((area) => area.type === 'wall');
    const pool = walls.length ? walls : candidates;
    return pool.slice().sort((a, b) => polygonAreaAbs(b.points) - polygonAreaAbs(a.points))[0];
}

export function measureRoomSize(drawnAreas, roomHeightCm = ROOM_HEIGHT_DEFAULT_CM) {
    const area = primaryRoomArea(drawnAreas);
    const height = roomHeightCm > 0 ? Math.round(roomHeightCm) : ROOM_HEIGHT_DEFAULT_CM;
    if (!area) return { width: 0, depth: 0, height, areaId: null };
    const bounds = polygonBounds(area.points);
    return {
        width: Math.round(bounds.width),
        depth: Math.round(bounds.depth),
        height,
        areaId: area.id,
    };
}

function rectPoints(x0, y0, w, d) {
    return [
        { x: x0, y: y0 },
        { x: x0 + w, y: y0 },
        { x: x0 + w, y: y0 + d },
        { x: x0, y: y0 + d },
    ];
}

function lPoints(x0, y0, w, d) {
    const cutW = Math.round(w * 0.46);
    const cutD = Math.round(d * 0.48);
    return [
        { x: x0, y: y0 },
        { x: x0 + w, y: y0 },
        { x: x0 + w, y: y0 + d - cutD },
        { x: x0 + w - cutW, y: y0 + d - cutD },
        { x: x0 + w - cutW, y: y0 + d },
        { x: x0, y: y0 + d },
    ];
}

export function buildRoomPresetAreas(kind, workspaceSize, thickness = 15, stamp = Date.now()) {
    const spec = ROOM_PRESETS[kind] || ROOM_PRESETS.living;
    const x0 = Math.round(workspaceSize / 2 - spec.w / 2);
    const y0 = Math.round(workspaceSize / 2 - spec.d / 2);
    const points = spec.shape === 'L' ? lPoints(x0, y0, spec.w, spec.d) : rectPoints(x0, y0, spec.w, spec.d);
    const areaInPing = Math.ceil(polygonAreaAbs(points) / 30000);
    return {
        spec,
        areas: [
            {
                id: `area-wall-${stamp}`,
                type: 'wall',
                points: points.map((p) => ({ ...p })),
                thickness,
                areaInPing: 0,
                note: spec.name,
            },
            {
                id: `area-floor-${stamp}`,
                type: 'floor',
                points: points.map((p) => ({ ...p })),
                areaInPing,
                note: spec.name,
                customAddons: [],
                linkedComponent: { name: '超耐磨木地板', group: '地板工程', unitPrice: 3950, addonsConfig: [] },
                addons: [],
                finish: 'oak',
            },
        ],
    };
}

function clonePoints(points) {
    return (points || []).map((p) => ({ x: p.x, y: p.y }));
}

export function resizeRoomToSize(drawnAreas, nextWidth, nextDepth) {
    const width = Math.max(80, Math.round(nextWidth));
    const depth = Math.max(80, Math.round(nextDepth));
    const primary = primaryRoomArea(drawnAreas);
    if (!primary) return drawnAreas;
    const bounds = polygonBounds(primary.points);
    if (bounds.width < 1 || bounds.depth < 1) return drawnAreas;
    const sx = width / bounds.width;
    const sy = depth / bounds.depth;
    const mapPoint = (p) => ({
        x: Math.round(bounds.minX + (p.x - bounds.minX) * sx),
        y: Math.round(bounds.minY + (p.y - bounds.minY) * sy),
    });
    return (drawnAreas || []).map((area) => {
        if (!Array.isArray(area.points) || area.points.length < 2) return area;
        const areaBounds = polygonBounds(area.points);
        const overlaps = !(
            areaBounds.maxX < bounds.minX - 2
            || areaBounds.minX > bounds.maxX + 2
            || areaBounds.maxY < bounds.minY - 2
            || areaBounds.minY > bounds.maxY + 2
        );
        if (!overlaps && area.id !== primary.id) return area;
        const points = area.points.map(mapPoint);
        const next = { ...area, points };
        if (area.type === 'floor' || area.type === 'ceiling') {
            next.areaInPing = Math.ceil(polygonAreaAbs(points) / 30000);
        }
        return next;
    });
}

export function createRectRoomAreas(width, depth, workspaceSize, thickness = 15, stamp = Date.now()) {
    const w = Math.max(80, Math.round(width));
    const d = Math.max(80, Math.round(depth));
    const x0 = Math.round(workspaceSize / 2 - w / 2);
    const y0 = Math.round(workspaceSize / 2 - d / 2);
    const points = rectPoints(x0, y0, w, d);
    return [
        {
            id: `area-wall-${stamp}`,
            type: 'wall',
            points: clonePoints(points),
            thickness,
            areaInPing: 0,
            note: '自訂空間',
        },
        {
            id: `area-floor-${stamp}`,
            type: 'floor',
            points: clonePoints(points),
            areaInPing: Math.ceil((w * d) / 30000),
            note: '自訂空間',
            customAddons: [],
            linkedComponent: { name: '超耐磨木地板', group: '地板工程', unitPrice: 3950, addonsConfig: [] },
            addons: [],
            finish: 'oak',
        },
    ];
}

export function wallEdgeCount(points) {
    if (!points || points.length < 2) return 0;
    return points.length >= 3 ? points.length : points.length - 1;
}

export function wallSegments(area) {
    const points = area?.points || [];
    const count = wallEdgeCount(points);
    const segments = [];
    for (let i = 0; i < count; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const lengthCm = Math.round(Math.hypot(b.x - a.x, b.y - a.y));
        segments.push({
            areaId: area.id,
            edgeIndex: i,
            x1: a.x,
            y1: a.y,
            x2: b.x,
            y2: b.y,
            lengthCm,
            midX: (a.x + b.x) / 2,
            midY: (a.y + b.y) / 2,
        });
    }
    return segments;
}

export function nearestWallEdge(points, x, y) {
    const count = wallEdgeCount(points);
    let best = null;
    for (let i = 0; i < count; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy || 1;
        let t = ((x - a.x) * dx + (y - a.y) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        const px = a.x + dx * t;
        const py = a.y + dy * t;
        const dist = Math.hypot(x - px, y - py);
        if (!best || dist < best.dist) best = { edgeIndex: i, dist, px, py };
    }
    return best;
}

function edgeNormal(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: -dy / len, y: dx / len, len };
}

export function offsetWallEdge(points, edgeIndex, dx, dy, snapOpts = {}) {
    const next = clonePoints(points);
    const count = wallEdgeCount(next);
    if (edgeIndex < 0 || edgeIndex >= count) return next;
    const i1 = edgeIndex;
    const i2 = (edgeIndex + 1) % next.length;
    const normal = edgeNormal(next[i1], next[i2]);
    const projected = dx * normal.x + dy * normal.y;
    const snapped = snapCm(projected, snapOpts);
    next[i1] = { x: next[i1].x + normal.x * snapped, y: next[i1].y + normal.y * snapped };
    next[i2] = { x: next[i2].x + normal.x * snapped, y: next[i2].y + normal.y * snapped };
    return next;
}

function isAxisAlignedRect(points) {
    if (!points || points.length !== 4) return false;
    for (let i = 0; i < 4; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % 4];
        const axis = Math.abs(a.x - b.x) < 1.5 || Math.abs(a.y - b.y) < 1.5;
        if (!axis) return false;
    }
    return true;
}

export function setWallEdgeLength(points, edgeIndex, nextLengthCm) {
    const length = Math.max(40, Math.round(nextLengthCm));
    const next = clonePoints(points);
    const count = wallEdgeCount(next);
    if (edgeIndex < 0 || edgeIndex >= count) return next;
    const i1 = edgeIndex;
    const i2 = (edgeIndex + 1) % next.length;
    const a = next[i1];
    const b = next[i2];
    if (isAxisAlignedRect(next)) {
        const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
        if (horizontal) {
            const dir = b.x >= a.x ? 1 : -1;
            const targetX = a.x + dir * length;
            const oldX = b.x;
            next.forEach((p) => {
                if (Math.abs(p.x - oldX) < 1.5) p.x = targetX;
            });
        } else {
            const dir = b.y >= a.y ? 1 : -1;
            const targetY = a.y + dir * length;
            const oldY = b.y;
            next.forEach((p) => {
                if (Math.abs(p.y - oldY) < 1.5) p.y = targetY;
            });
        }
        return next;
    }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const current = Math.hypot(dx, dy) || 1;
    next[i2] = {
        x: a.x + (dx / current) * length,
        y: a.y + (dy / current) * length,
    };
    return next;
}

export function syncMatchingAreaPoints(drawnAreas, sourcePoints, previousPoints) {
    if (!previousPoints?.length) return drawnAreas;
    const prevKey = previousPoints.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join('|');
    return (drawnAreas || []).map((area) => {
        if (!Array.isArray(area.points) || area.points.length !== previousPoints.length) return area;
        const key = area.points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join('|');
        if (key !== prevKey) return area;
        const points = clonePoints(sourcePoints);
        const next = { ...area, points };
        if (area.type === 'floor' || area.type === 'ceiling') {
            next.areaInPing = Math.ceil(polygonAreaAbs(points) / 30000);
        }
        return next;
    });
}

export function wallEdgeCursor(points, edgeIndex) {
    const count = wallEdgeCount(points);
    if (!points || edgeIndex < 0 || edgeIndex >= count) return 'move';
    const a = points[edgeIndex];
    const b = points[(edgeIndex + 1) % points.length];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx >= dy * 2) return 'ns-resize';
    if (dy >= dx * 2) return 'ew-resize';
    return 'move';
}

export function snapDraggedWallVertex(x, y, points, index, snapOpts = {}) {
    let nx = snapCm(x, snapOpts);
    let ny = snapCm(y, snapOpts);
    const count = points?.length || 0;
    if (count >= 2 && index >= 0 && index < count) {
        const neighbors = [];
        if (count === 2) neighbors.push(points[index === 0 ? 1 : 0]);
        else {
            neighbors.push(points[(index - 1 + count) % count]);
            neighbors.push(points[(index + 1) % count]);
        }
        for (const n of neighbors) {
            if (Math.abs(nx - n.x) <= 8) nx = n.x;
            if (Math.abs(ny - n.y) <= 8) ny = n.y;
        }
    }
    return { x: nx, y: ny };
}

export function propagateSharedWallPoints(drawnAreas, moves, tolerance = 1.6) {
    if (!moves?.length) return drawnAreas;
    return (drawnAreas || []).map((area) => {
        if (!Array.isArray(area.points) || !area.points.length) return area;
        let changed = false;
        const points = area.points.map((p) => {
            const hit = moves.find((move) => Math.hypot(p.x - move.from.x, p.y - move.from.y) <= tolerance);
            if (!hit) return { x: p.x, y: p.y };
            changed = true;
            return { x: hit.to.x, y: hit.to.y };
        });
        if (!changed) return area;
        const next = { ...area, points };
        if (area.type === 'floor' || area.type === 'ceiling') {
            next.areaInPing = Math.ceil(polygonAreaAbs(points) / 30000);
        }
        return next;
    });
}

export function dimensionLabelPoint(segment, points, offsetCm = 22) {
    const bounds = polygonBounds(points);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const normal = edgeNormal({ x: segment.x1, y: segment.y1 }, { x: segment.x2, y: segment.y2 });
    let nx = normal.x;
    let ny = normal.y;
    if ((cx - segment.midX) * nx + (cy - segment.midY) * ny > 0) {
        nx = -nx;
        ny = -ny;
    }
    return { x: segment.midX + nx * offsetCm, y: segment.midY + ny * offsetCm };
}
