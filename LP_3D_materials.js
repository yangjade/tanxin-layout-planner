/**
 * 程式產生的室內 PBR 貼圖（木紋、灰泥、磁磚、布料、金屬）
 * 無外部圖檔依賴；jsdom 無 canvas 時退回純色材質。
 */

const textureCache = new Map();
let floorTextureAnisotropy = 8;

export function applyFloorTextureAnisotropy(renderer) {
    const max = typeof renderer?.capabilities?.getMaxAnisotropy === 'function'
        ? renderer.capabilities.getMaxAnisotropy()
        : 1;
    floorTextureAnisotropy = Math.min(16, Math.max(1, max || 1));
    for (const entry of textureCache.values()) {
        const maps = entry?.map ? [entry.map, entry.normalMap, entry.roughnessMap] : [entry];
        maps.forEach((tex) => {
            if (tex?.isTexture && tex.userData?.lpFloorTexture) {
                tex.anisotropy = floorTextureAnisotropy;
                tex.needsUpdate = true;
            }
        });
    }
    return floorTextureAnisotropy;
}

function canUseCanvas() {
    if (typeof document === 'undefined') return false;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(String(navigator.userAgent || ''))) return false;
    try {
        const c = document.createElement('canvas');
        if (!c || typeof c.getContext !== 'function') return false;
        return !!c.getContext('2d');
    } catch {
        return false;
    }
}

function hashNoise(x, y, seed) {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return n - Math.floor(n);
}

function makeCanvas(size) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
}

function canvasToTexture(THREE, canvas, repeatX, repeatY, colorSpace, floorTexture = false) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = floorTexture ? floorTextureAnisotropy : 8;
    tex.userData = tex.userData || {};
    if (floorTexture) tex.userData.lpFloorTexture = true;
    if (colorSpace) tex.colorSpace = colorSpace;
    else tex.colorSpace = THREE.SRGBColorSpace || tex.colorSpace;
    tex.needsUpdate = true;
    return tex;
}

function luminanceAt(data, size, x, y) {
    const xx = ((x % size) + size) % size;
    const yy = ((y % size) + size) % size;
    const i = (yy * size + xx) * 4;
    return (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
}

function mapsFromAlbedoCanvas(THREE, albedoCanvas, repeatX, repeatY, opts = {}) {
    const size = albedoCanvas.width;
    const src = albedoCanvas.getContext('2d').getImageData(0, 0, size, size).data;
    const normalCanvas = makeCanvas(size);
    const roughCanvas = makeCanvas(size);
    const nctx = normalCanvas.getContext('2d');
    const rctx = roughCanvas.getContext('2d');
    const nimg = nctx.createImageData(size, size);
    const rimg = rctx.createImageData(size, size);
    const strength = opts.normalStrength ?? 2.4;
    const roughBase = opts.roughness ?? 0.62;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const dx = luminanceAt(src, size, x + 1, y) - luminanceAt(src, size, x - 1, y);
            const dy = luminanceAt(src, size, x, y + 1) - luminanceAt(src, size, x, y - 1);
            let nx = -dx * strength;
            let ny = -dy * strength;
            let nz = 1;
            const len = Math.hypot(nx, ny, nz) || 1;
            nx /= len;
            ny /= len;
            nz /= len;
            const i = (y * size + x) * 4;
            nimg.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
            nimg.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            nimg.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            nimg.data[i + 3] = 255;
            const lum = luminanceAt(src, size, x, y);
            const rough = Math.max(0.08, Math.min(0.98, roughBase + (0.5 - lum) * (opts.roughnessContrast ?? 0.28)));
            const rv = Math.round(rough * 255);
            rimg.data[i] = rv;
            rimg.data[i + 1] = rv;
            rimg.data[i + 2] = rv;
            rimg.data[i + 3] = 255;
        }
    }
    nctx.putImageData(nimg, 0, 0);
    rctx.putImageData(rimg, 0, 0);
    const linear = THREE.NoColorSpace || THREE.LinearSRGBColorSpace || '';
    return {
        map: canvasToTexture(THREE, albedoCanvas, repeatX, repeatY, THREE.SRGBColorSpace),
        normalMap: canvasToTexture(THREE, normalCanvas, repeatX, repeatY, linear),
        roughnessMap: canvasToTexture(THREE, roughCanvas, repeatX, repeatY, linear),
    };
}

function paintWood(ctx, size, base, grain, seed) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 1) {
        const wave = Math.sin((y + seed) * 0.11) * 8 + Math.sin((y + seed) * 0.027) * 16;
        const shade = 0.82 + hashNoise(y, seed, 3) * 0.22;
        ctx.strokeStyle = grain;
        ctx.globalAlpha = 0.12 + hashNoise(y, 2, seed) * 0.16;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= size; x += 6) {
            ctx.lineTo(x, y + Math.sin((x + wave) * 0.055) * 1.15);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (y % 9 === 0) {
            ctx.fillStyle = `rgba(90, 55, 28, ${0.03 + (1 - shade) * 0.06})`;
            ctx.fillRect(0, y, size, 1);
        }
    }
    for (let i = 0; i < 18; i += 1) {
        const kx = hashNoise(i, seed, 9) * size;
        const ky = hashNoise(i, seed, 11) * size;
        ctx.fillStyle = 'rgba(70, 40, 18, 0.12)';
        ctx.beginPath();
        ctx.ellipse(kx, ky, 3 + hashNoise(i, 1, seed) * 5, 1.4, 0.4, 0, Math.PI * 2);
        ctx.fill();
    }
}

function paintMatteBoard(ctx, size, base, seed) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const n = (hashNoise(i, i * 0.07, seed) - 0.5) * 10;
        d[i] = Math.max(0, Math.min(255, d[i] + n));
        d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
        d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.8));
    }
    ctx.putImageData(img, 0, 0);
    ctx.globalAlpha = 0.05;
    for (let y = 0; y < size; y += 3) {
        ctx.fillStyle = y % 6 === 0 ? '#ffffff' : '#000000';
        ctx.fillRect(0, y, size, 1);
    }
    ctx.globalAlpha = 1;
}

const ART_PAINT = {
    artMilkTea: { base: '#d9c3a4', mid: '#c4a888', dark: '#a88868', light: '#efe0cc' },
    artConcrete: { base: '#c5c2bb', mid: '#a8a59e', dark: '#8d8a84', light: '#ddd9d2' },
    artMicro: { base: '#efe8dc', mid: '#ddd4c6', dark: '#c8bba8', light: '#f7f3ec' },
    artSage: { base: '#c5cfc4', mid: '#aeb9ad', dark: '#8f9c90', light: '#e4ebe3' },
    artMist: { base: '#c5ced4', mid: '#aeb8c0', dark: '#8e9aa3', light: '#e4ebef' },
};

function paintArtCoat(ctx, size, palette) {
    ctx.fillStyle = palette.base;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 46; i += 1) {
        const x = hashNoise(i, 2, 4) * size;
        const y = hashNoise(i, 5, 8) * size;
        const rx = 28 + hashNoise(i, 1, 3) * 70;
        const ry = 16 + hashNoise(i, 7, 2) * 42;
        ctx.fillStyle = i % 2 === 0 ? palette.mid : palette.light;
        ctx.globalAlpha = 0.28 + hashNoise(i, 3, 6) * 0.22;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, hashNoise(i, 4, 1) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 70; i += 1) {
        const x0 = hashNoise(i, 8, 2) * size;
        const y0 = hashNoise(i, 9, 5) * size;
        ctx.strokeStyle = i % 3 === 0 ? palette.dark : palette.light;
        ctx.globalAlpha = 0.22 + hashNoise(i, 2, 9) * 0.2;
        ctx.lineWidth = 1.2 + hashNoise(i, 6, 1) * 2.4;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(
            x0 + 18 + hashNoise(i, 1, 7) * 36,
            y0 + (hashNoise(i, 3, 4) - 0.5) * 22,
            x0 + 40 + hashNoise(i, 5, 2) * 50,
            y0 + (hashNoise(i, 8, 6) - 0.5) * 16,
        );
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const n = (hashNoise(i, i * 0.11, 12) - 0.5) * 12;
        d[i] = Math.max(0, Math.min(255, d[i] + n));
        d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
        d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
}

function paintPlaster(ctx, size, base) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const n = (hashNoise(i, i * 0.13, 5) - 0.5) * 14;
        d[i] = Math.max(0, Math.min(255, d[i] + n));
        d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
        d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
}

function paintTile(ctx, size, grout, tile) {
    ctx.fillStyle = grout;
    ctx.fillRect(0, 0, size, size);
    const cells = 4;
    const gap = 4;
    const cell = size / cells;
    for (let y = 0; y < cells; y += 1) {
        for (let x = 0; x < cells; x += 1) {
            const n = hashNoise(x, y, 4) * 10;
            ctx.fillStyle = tile;
            ctx.fillRect(x * cell + gap, y * cell + gap, cell - gap * 2, cell - gap * 2);
            ctx.fillStyle = `rgba(255,255,255,${0.04 + n / 200})`;
            ctx.fillRect(x * cell + gap, y * cell + gap, cell - gap * 2, 6);
        }
    }
}

function paintFabric(ctx, size, base) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
        for (let x = 0; x < size; x += 2) {
            const n = hashNoise(x, y, 6);
            ctx.fillStyle = n > 0.55 ? 'rgba(255,255,255,0.07)' : 'rgba(70, 52, 38, 0.05)';
            ctx.fillRect(x, y, 2, 2);
        }
    }
    ctx.globalAlpha = 0.10;
    for (let y = 0; y < size; y += 4) {
        ctx.fillStyle = y % 8 === 0 ? '#000' : '#fff';
        ctx.fillRect(0, y, size, 1);
    }
    ctx.globalAlpha = 1;
}

function paintHerringbone(ctx, size, walnut = false) {
    ctx.fillStyle = walnut ? '#6a4328' : '#c9a274';
    ctx.fillRect(0, 0, size, size);
    const plankW = 28;
    const plankH = 92;
    for (let row = -2; row < size / (plankW * 0.72) + 3; row += 1) {
        for (let col = -2; col < size / (plankH * 0.55) + 3; col += 1) {
            const odd = (row + col) % 2 === 0;
            ctx.save();
            const cx = col * plankH * 0.52 + (odd ? 0 : plankW * 0.7);
            const cy = row * plankW * 0.78;
            ctx.translate(cx, cy);
            ctx.rotate(odd ? Math.PI / 4 : -Math.PI / 4);
            const tone = 0.9 + hashNoise(row, col, walnut ? 12 : 5) * 0.16;
            const r = Math.round((walnut ? 122 : 198) * tone);
            const g = Math.round((walnut ? 78 : 154) * tone);
            const b = Math.round((walnut ? 46 : 98) * tone);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(0, 0, plankH, plankW - 1.6);
            ctx.strokeStyle = 'rgba(72, 44, 22, 0.35)';
            ctx.strokeRect(0.6, 0.6, plankH - 1.2, plankW - 2.6);
            ctx.restore();
        }
    }
}

function paintTravertine(ctx, size) {
    ctx.fillStyle = '#e7dcc8';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 1) {
        const wave = Math.sin(y * 0.07) * 8 + Math.sin(y * 0.019) * 14;
        ctx.strokeStyle = `rgba(168, 146, 112, ${0.08 + hashNoise(y, 3, 4) * 0.12})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= size; x += 10) ctx.lineTo(x, y + Math.sin((x + wave) * 0.03) * 1.4);
        ctx.stroke();
    }
    for (let i = 0; i < 40; i += 1) {
        ctx.fillStyle = `rgba(150, 128, 96, ${0.08 + hashNoise(i, 2, 8) * 0.12})`;
        ctx.beginPath();
        ctx.ellipse(hashNoise(i, 4, 1) * size, hashNoise(i, 7, 2) * size, 4 + hashNoise(i, 1, 3) * 8, 1.6, 0.3, 0, Math.PI * 2);
        ctx.fill();
    }
}

function paintBoucle(ctx, size, base) {
    paintFabric(ctx, size, base);
    for (let i = 0; i < 220; i += 1) {
        const x = hashNoise(i, 1, 14) * size;
        const y = hashNoise(i, 2, 15) * size;
        ctx.fillStyle = hashNoise(i, 3, 16) > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(90, 70, 50, 0.10)';
        ctx.beginPath();
        ctx.arc(x, y, 1.1 + hashNoise(i, 4, 17) * 1.4, 0, Math.PI * 2);
        ctx.fill();
    }
}

function paintMarble(ctx, size) {
    ctx.fillStyle = '#efeae2';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 28; i += 1) {
        const x0 = hashNoise(i, 2, 3) * size;
        const y0 = hashNoise(i, 5, 7) * size;
        ctx.strokeStyle = `rgba(120, 116, 108, ${0.22 + hashNoise(i, 1, 9) * 0.28})`;
        ctx.lineWidth = 1.1 + hashNoise(i, 4, 2) * 2.2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(
            x0 + 40 + hashNoise(i, 3, 1) * 50,
            y0 + 18,
            x0 + 80,
            y0 - 24 - hashNoise(i, 6, 4) * 30,
            x0 + 120 + hashNoise(i, 8, 5) * 40,
            y0 + 36,
        );
        ctx.stroke();
    }
    ctx.globalAlpha = 0.08;
    for (let y = 0; y < size; y += 5) {
        ctx.fillStyle = y % 10 === 0 ? '#fff' : '#d6d3cd';
        ctx.fillRect(0, y, size, 1);
    }
    ctx.globalAlpha = 1;
}

function paintOakPlanks(ctx, size) {
    ctx.fillStyle = '#c9a274';
    ctx.fillRect(0, 0, size, size);
    const plankH = 42;
    const plankW = 168;
    for (let row = 0, y = 0; y < size; y += plankH, row += 1) {
        const offset = (row % 2) * (plankW / 2);
        for (let x = -plankW; x < size + plankW; x += plankW) {
            const px = x + offset;
            const tone = 0.94 + hashNoise(row, x, 4) * 0.12;
            const r = Math.round(198 * tone);
            const g = Math.round(154 * tone);
            const b = Math.round(98 * tone);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(px + 1.2, y + 1.2, plankW - 2.4, plankH - 2.4);
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(92, 58, 28, 0.28)';
            ctx.strokeRect(px + 1.2, y + 1.2, plankW - 2.4, plankH - 2.4);
            ctx.strokeStyle = 'rgba(120, 78, 40, 0.16)';
            for (let gy = y + 4; gy < y + plankH - 3; gy += 3) {
                const wobble = Math.sin((gy + px) * 0.08) * 1.2;
                ctx.beginPath();
                ctx.moveTo(px + 4, gy);
                ctx.bezierCurveTo(px + plankW * 0.35, gy + wobble, px + plankW * 0.7, gy - wobble, px + plankW - 4, gy);
                ctx.stroke();
            }
            if (hashNoise(row, x, 8) > 0.72) {
                ctx.fillStyle = 'rgba(92, 58, 28, 0.08)';
                ctx.beginPath();
                ctx.ellipse(px + plankW * 0.4, y + plankH * 0.5, 7, 2.2, 0.2, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.fillStyle = 'rgba(96, 60, 30, 0.55)';
        ctx.fillRect(0, y, size, 1.4);
    }
}

function paintMetal(ctx, size) {
    const g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, '#d4d4d8');
    g.addColorStop(0.5, '#a1a1aa');
    g.addColorStop(1, '#e4e4e7');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    ctx.globalAlpha = 0.15;
    for (let y = 0; y < size; y += 2) {
        ctx.fillStyle = y % 4 === 0 ? '#fff' : '#71717a';
        ctx.fillRect(0, y, size, 1);
    }
    ctx.globalAlpha = 1;
}

/**
 * @param {typeof import('three')} THREE
 * @param {'wood'|'woodLight'|'plaster'|'tile'|'fabric'|'metal'|'stone'} kind
 * @param {{ repeatX?: number, repeatY?: number }} [opts]
 */
export function getProceduralTexture(THREE, kind, opts = {}) {
    if (!THREE || !canUseCanvas()) return null;
    const repeatX = opts.repeatX ?? 2;
    const repeatY = opts.repeatY ?? 2;
    const key = `${kind}:${repeatX}:${repeatY}`;
    if (textureCache.has(key)) return textureCache.get(key);

    const maps = getProceduralPbrMaps(THREE, kind, { repeatX, repeatY });
    const tex = maps?.map || null;
    textureCache.set(key, tex);
    return tex;
}

export function getProceduralPbrMaps(THREE, kind, opts = {}) {
    if (!THREE || !canUseCanvas()) return null;
    const repeatX = opts.repeatX ?? 2;
    const repeatY = opts.repeatY ?? 2;
    const key = `pbr:${kind}:${repeatX}:${repeatY}`;
    if (textureCache.has(key)) return textureCache.get(key);

    const size = (kind === 'oakPlank' || kind === 'herringbone' || kind === 'walnutHerringbone') ? 512 : 256;
    const canvas = makeCanvas(size);
    const ctx = canvas.getContext('2d');
    if (kind === 'wood') paintWood(ctx, size, '#c4a574', '#8a5a32', 2);
    else if (kind === 'woodLight') paintWood(ctx, size, '#e8d3b0', '#b08958', 7);
    else if (kind === 'whiteOak') paintWood(ctx, size, '#e6d3b4', '#c4a57a', 11);
    else if (kind === 'matteWhite') paintMatteBoard(ctx, size, '#f4f0e8', 3);
    else if (kind === 'matteGray') paintMatteBoard(ctx, size, '#c5c2bb', 5);
    else if (kind === 'matteMilk') paintMatteBoard(ctx, size, '#e4d3c0', 7);
    else if (kind === 'matteSage') paintMatteBoard(ctx, size, '#c5cfc4', 9);
    else if (kind === 'matteCharcoal') paintMatteBoard(ctx, size, '#5c6166', 13);
    else if (ART_PAINT[kind]) paintArtCoat(ctx, size, ART_PAINT[kind]);
    else if (kind === 'oakPlank') paintOakPlanks(ctx, size);
    else if (kind === 'herringbone') paintHerringbone(ctx, size, false);
    else if (kind === 'walnutHerringbone') paintHerringbone(ctx, size, true);
    else if (kind === 'plaster') paintPlaster(ctx, size, '#f5f3ef');
    else if (kind === 'tile') paintTile(ctx, size, '#cfcbc6', '#f7f6f4');
    else if (kind === 'fabric') paintBoucle(ctx, size, '#d6d3c9');
    else if (kind === 'metal') paintMetal(ctx, size);
    else if (kind === 'marble') paintMarble(ctx, size);
    else if (kind === 'travertine') paintTravertine(ctx, size);
    else paintTile(ctx, size, '#a8a29e', '#e7e5e4');

    const art = !!ART_PAINT[kind];
    const matte = kind.startsWith('matte');
    const rough = kind === 'fabric' ? 0.9
        : kind === 'tile' ? 0.34
            : kind === 'marble' || kind === 'travertine' ? 0.28
                : kind === 'metal' ? 0.3
                    : art ? 0.78
                        : matte ? 0.66
                            : 0.5;
    const maps = mapsFromAlbedoCanvas(THREE, canvas, repeatX, repeatY, {
        roughness: rough,
        normalStrength: kind === 'tile' ? 3.4 : kind === 'fabric' ? 1.8 : art ? 3.1 : matte ? 1.4 : 2.6,
        roughnessContrast: kind === 'tile' ? 0.42 : art ? 0.34 : 0.26,
    });
    textureCache.set(key, maps);
    return maps;
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} opts
 */
export function makePbrMaterial(THREE, opts = {}) {
    const params = {
        color: opts.color ?? 0xffffff,
        roughness: opts.roughness ?? 0.72,
        metalness: opts.metalness ?? 0.04,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        map: opts.map ?? null,
        normalMap: opts.normalMap ?? null,
        roughnessMap: opts.roughnessMap ?? null,
        polygonOffset: opts.polygonOffset ?? false,
        polygonOffsetFactor: opts.polygonOffsetFactor ?? 0,
        polygonOffsetUnits: opts.polygonOffsetUnits ?? 0,
        depthWrite: opts.depthWrite ?? true,
    };
    if (opts.side != null) params.side = opts.side;
    const mat = new THREE.MeshStandardMaterial(params);
    if (opts.normalScale != null && mat.normalScale) mat.normalScale.set(opts.normalScale, opts.normalScale);
    else if (opts.normalMap && mat.normalScale) mat.normalScale.set(0.55, 0.55);
    if (opts.emissive != null) mat.emissive = new THREE.Color(opts.emissive);
    if (opts.emissiveIntensity != null) mat.emissiveIntensity = opts.emissiveIntensity;
    if (opts.envMapIntensity != null) mat.envMapIntensity = opts.envMapIntensity;
    return mat;
}

function pbrFromKind(THREE, kind, repeatX, repeatY, extra = {}) {
    const maps = getProceduralPbrMaps(THREE, kind, { repeatX, repeatY });
    return makePbrMaterial(THREE, {
        ...extra,
        map: maps?.map || extra.map || null,
        normalMap: maps?.normalMap || null,
        roughnessMap: maps?.roughnessMap || null,
    });
}

export function makeWoodMaterial(THREE, light = false, finish = 'oak') {
    if (finish === 'white') {
        return pbrFromKind(THREE, 'matteWhite', 1.6, 1.6, {
            color: 0xf7f3ec, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.42, normalScale: 0.28,
        });
    }
    if (finish === 'gray') {
        return pbrFromKind(THREE, 'matteGray', 1.6, 1.6, {
            color: 0xd5d1c9, roughness: 0.64, metalness: 0.03, envMapIntensity: 0.4, normalScale: 0.3,
        });
    }
    if (finish === 'milkTea') {
        return pbrFromKind(THREE, 'matteMilk', 1.5, 1.5, {
            color: 0xf0e2d2, roughness: 0.6, metalness: 0.02, envMapIntensity: 0.4, normalScale: 0.26,
        });
    }
    if (finish === 'morandi') {
        return pbrFromKind(THREE, 'matteSage', 1.5, 1.5, {
            color: 0xdce4db, roughness: 0.63, metalness: 0.02, envMapIntensity: 0.38, normalScale: 0.26,
        });
    }
    if (finish === 'charcoal') {
        return pbrFromKind(THREE, 'matteCharcoal', 1.5, 1.5, {
            color: 0x8d9298, roughness: 0.58, metalness: 0.04, envMapIntensity: 0.36, normalScale: 0.24,
        });
    }
    if (finish === 'whiteOak') {
        return pbrFromKind(THREE, 'whiteOak', light ? 2.6 : 2.2, light ? 2.6 : 2.2, {
            color: light ? 0xf3e6d2 : 0xf7f1e6,
            roughness: light ? 0.48 : 0.54,
            metalness: 0.03,
            envMapIntensity: 0.72,
            normalScale: 0.38,
        });
    }
    const walnut = finish === 'walnut';
    return pbrFromKind(THREE, light && !walnut ? 'woodLight' : 'wood', light ? 2.6 : 2.3, light ? 2.6 : 2.3, {
        color: walnut ? 0x7a4e2c : (light ? 0xefe0c6 : 0xf4f0ea),
        roughness: walnut ? 0.46 : (light ? 0.48 : 0.54),
        metalness: 0.03,
        envMapIntensity: 0.78,
        normalScale: 0.46,
    });
}

export function makeArtPaintMaterial(THREE, finish = 'artMilkTea') {
    const kind = ART_PAINT[finish] ? finish : 'artMilkTea';
    const tint = {
        artMilkTea: 0xf3e6d4,
        artConcrete: 0xe7e4de,
        artMicro: 0xf7f3ec,
        artSage: 0xe7eee6,
        artMist: 0xe7eef2,
    }[kind];
    return pbrFromKind(THREE, kind, 1.8, 1.8, {
        color: tint,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.32,
        normalScale: 0.62,
    });
}

export function makePlasterMaterial(THREE, color = 0xf5f3ef) {
    return pbrFromKind(THREE, 'plaster', 3, 2, {
        color,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.4,
    });
}

function makeFloorCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

function floorLuminanceAt(data, width, height, x, y) {
    const xx = ((x % width) + width) % width;
    const yy = ((y % height) + height) % height;
    const i = (yy * width + xx) * 4;
    return (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
}

function floorMapsFromCanvas(THREE, albedoCanvas, repeatX, repeatY, opts = {}) {
    const width = albedoCanvas.width;
    const height = albedoCanvas.height;
    const src = albedoCanvas.getContext('2d').getImageData(0, 0, width, height).data;
    const normalCanvas = makeFloorCanvas(width, height);
    const roughCanvas = makeFloorCanvas(width, height);
    const nctx = normalCanvas.getContext('2d');
    const rctx = roughCanvas.getContext('2d');
    const nimg = nctx.createImageData(width, height);
    const rimg = rctx.createImageData(width, height);
    const strength = opts.normalStrength ?? 0.55;
    const roughHi = opts.roughnessMap ?? 0.97;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const dx = floorLuminanceAt(src, width, height, x + 1, y) - floorLuminanceAt(src, width, height, x - 1, y);
            const dy = floorLuminanceAt(src, width, height, x, y + 1) - floorLuminanceAt(src, width, height, x, y - 1);
            let nx = -dx * strength;
            let ny = -dy * strength;
            let nz = 1;
            const len = Math.hypot(nx, ny, nz) || 1;
            nx /= len;
            ny /= len;
            nz /= len;
            const i = (y * width + x) * 4;
            nimg.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
            nimg.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            nimg.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            nimg.data[i + 3] = 255;
            const lum = floorLuminanceAt(src, width, height, x, y);
            const rough = Math.max(0.9, Math.min(1, roughHi + (0.5 - lum) * 0.04));
            const rv = Math.round(rough * 255);
            rimg.data[i] = rv;
            rimg.data[i + 1] = rv;
            rimg.data[i + 2] = rv;
            rimg.data[i + 3] = 255;
        }
    }
    nctx.putImageData(nimg, 0, 0);
    rctx.putImageData(rimg, 0, 0);
    const linear = THREE.NoColorSpace || THREE.LinearSRGBColorSpace || '';
    return {
        map: canvasToTexture(THREE, albedoCanvas, repeatX, repeatY, THREE.SRGBColorSpace, true),
        normalMap: canvasToTexture(THREE, normalCanvas, repeatX, repeatY, linear, true),
        roughnessMap: canvasToTexture(THREE, roughCanvas, repeatX, repeatY, linear, true),
    };
}

function paintCalmGrain(ctx, x, y, w, h, ink, seed) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    for (let i = 0; i < 7; i += 1) {
        const gy = y + 3 + ((i + 0.5) / 7) * (h - 6);
        ctx.strokeStyle = ink;
        ctx.globalAlpha = 0.045 + hashNoise(i, seed, 4) * 0.03;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 2, gy);
        ctx.bezierCurveTo(
            x + w * 0.32,
            gy + Math.sin((seed + i) * 1.7) * 0.8,
            x + w * 0.68,
            gy - Math.sin((seed + i) * 1.3) * 0.7,
            x + w - 2,
            gy + Math.sin(seed + i) * 0.4,
        );
        ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
}

function paintWidePlankFloor(ctx, width, height, palette) {
    const rows = 8;
    const plankH = height / rows;
    ctx.fillStyle = palette.seam;
    ctx.fillRect(0, 0, width, height);
    for (let row = 0; row < rows; row += 1) {
        const y = row * plankH;
        const offset = (row % 2) * (width / 2);
        for (let k = -1; k <= 1; k += 1) {
            const x = offset + k * width;
            const tone = palette.tones[(row + k + 4) % palette.tones.length];
            ctx.fillStyle = tone;
            ctx.fillRect(x + 0.8, y + 0.8, width - 1.6, plankH - 1.6);
            paintCalmGrain(ctx, x + 2, y + 2, width - 4, plankH - 4, palette.grain, row * 11 + k * 3);
        }
    }
}

function paintHerringboneFloor(ctx, width, height, walnut) {
    const px = width / 180;
    ctx.fillStyle = walnut ? '#6d4a32' : '#d8c2a4';
    ctx.fillRect(0, 0, width, height);
    const plankL = 42 * px;
    const plankW = 9 * px;
    const tones = walnut
        ? ['#7a5438', '#735036', '#80583c', '#6e4c34']
        : ['#e0c8aa', '#dcc3a4', '#e4ccb0', '#d7be9e'];
    let n = 0;
    for (let row = -2; row < height / (plankW * 0.78) + 3; row += 1) {
        for (let col = -2; col < width / (plankL * 0.72) + 3; col += 1) {
            const odd = (row + col) % 2 === 0;
            ctx.save();
            ctx.translate(col * plankL * 0.7, row * plankW * 0.82);
            ctx.rotate(odd ? Math.PI / 4 : -Math.PI / 4);
            ctx.fillStyle = tones[n % tones.length];
            ctx.fillRect(0.6, 0.6, plankL - 1.2, plankW - 1.2);
            ctx.restore();
            n += 1;
        }
    }
}

function paintSoftTileFloor(ctx, width, height) {
    ctx.fillStyle = '#d5d2cc';
    ctx.fillRect(0, 0, width, height);
    const cells = 2;
    const gap = Math.max(2, width * 0.012);
    const cell = width / cells;
    const tones = ['#eceae6', '#e7e5e1', '#efeeea', '#e9e7e3'];
    for (let y = 0; y < cells; y += 1) {
        for (let x = 0; x < cells; x += 1) {
            ctx.fillStyle = tones[(x + y * 2) % tones.length];
            ctx.fillRect(x * cell + gap, y * cell + gap, cell - gap * 2, cell - gap * 2);
        }
    }
}

function paintMicrocementFloor(ctx, width, height) {
    ctx.fillStyle = '#c8c4be';
    ctx.fillRect(0, 0, width, height);
    const img = ctx.getImageData(0, 0, width, height);
    const d = img.data;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const n = (hashNoise(x * 0.07, y * 0.07, 5) - 0.5) * 7
                + (hashNoise(x * 0.015, y * 0.02, 9) - 0.5) * 5;
            const i = (y * width + x) * 4;
            d[i] = Math.max(0, Math.min(255, d[i] + n));
            d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
            d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.9));
        }
    }
    ctx.putImageData(img, 0, 0);
}

function paintSoftMarbleFloor(ctx, width, height) {
    ctx.fillStyle = '#f3f0ea';
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 9; i += 1) {
        const x0 = hashNoise(i, 2, 3) * width;
        const y0 = hashNoise(i, 5, 7) * height;
        ctx.strokeStyle = `rgba(168, 164, 156, ${0.07 + hashNoise(i, 1, 9) * 0.06})`;
        ctx.lineWidth = 1.1 + hashNoise(i, 4, 2) * 1.2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(
            x0 + width * 0.18,
            y0 + height * 0.06,
            x0 + width * 0.36,
            y0 - height * 0.08,
            x0 + width * 0.55,
            y0 + height * 0.1,
        );
        ctx.stroke();
    }
}

function getFloorPbrMaps(THREE, kind) {
    if (!THREE || !canUseCanvas()) return null;
    const key = `floor:${kind}:${floorTextureAnisotropy}`;
    if (textureCache.has(key)) return textureCache.get(key);
    let canvas;
    let repeat;
    let normalStrength = 0.5;
    if (kind === 'oakWide' || kind === 'walnutWide') {
        canvas = makeFloorCanvas(700, 760);
        repeat = { x: 1 / 140, y: 1 / 152 };
        const palette = kind === 'walnutWide'
            ? {
                seam: '#5c4030',
                grain: '#4a3224',
                tones: ['#8a6244', '#846044', '#906848', '#7e5a40'],
            }
            : {
                seam: '#c2aa8c',
                grain: '#b08962',
                tones: ['#d7bc96', '#d1b48c', '#dcbf9a', '#ccb086'],
            };
        paintWidePlankFloor(canvas.getContext('2d'), canvas.width, canvas.height, palette);
        normalStrength = 0.42;
    } else if (kind === 'herringbone' || kind === 'walnutHerringbone') {
        canvas = makeFloorCanvas(720, 720);
        repeat = { x: 1 / 180, y: 1 / 180 };
        paintHerringboneFloor(canvas.getContext('2d'), canvas.width, canvas.height, kind === 'walnutHerringbone');
        normalStrength = 0.4;
    } else if (kind === 'tile') {
        canvas = makeFloorCanvas(512, 512);
        repeat = { x: 1 / 120, y: 1 / 120 };
        paintSoftTileFloor(canvas.getContext('2d'), canvas.width, canvas.height);
        normalStrength = 0.7;
    } else if (kind === 'microcement') {
        canvas = makeFloorCanvas(512, 512);
        repeat = { x: 1 / 220, y: 1 / 220 };
        paintMicrocementFloor(canvas.getContext('2d'), canvas.width, canvas.height);
        normalStrength = 0.28;
    } else {
        canvas = makeFloorCanvas(512, 512);
        repeat = { x: 1 / 240, y: 1 / 240 };
        paintSoftMarbleFloor(canvas.getContext('2d'), canvas.width, canvas.height);
        normalStrength = 0.32;
    }
    const maps = floorMapsFromCanvas(THREE, canvas, repeat.x, repeat.y, { normalStrength });
    textureCache.set(key, maps);
    return maps;
}

function makeFloorPbr(THREE, kind, opts) {
    const maps = getFloorPbrMaps(THREE, kind);
    return makePbrMaterial(THREE, {
        color: 0xffffff,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        map: maps?.map || null,
        normalMap: maps?.normalMap || null,
        roughnessMap: maps?.roughnessMap || null,
        normalScale: 0.15,
        ...opts,
    });
}

const PHOTO_FLOOR_SPECS = {
    oak: { key: 'oak', tileCm: 152, roughness: 0.78, normalScale: 0.55 },
    herringbone: { key: 'herringbone', tileCm: 340, roughness: 0.76, normalScale: 0.5 },
    walnut: { key: 'walnut', tileCm: 168, roughness: 0.74, normalScale: 0.55 },
    gray: { key: 'microcement', tileCm: 240, roughness: 0.84, normalScale: 0.42 },
    microcement: { key: 'microcement', tileCm: 240, roughness: 0.84, normalScale: 0.42 },
    marble: { key: 'stone', tileCm: 240, roughness: 0.72, normalScale: 0.38 },
    tile: { key: 'stone', tileCm: 240, roughness: 0.72, normalScale: 0.38 },
};

const photoFloorLoads = new Map();
let floorPhotoReady = Promise.resolve();

function canLoadPhotoFloors() {
    return typeof document !== 'undefined'
        && typeof Image !== 'undefined'
        && !(typeof navigator !== 'undefined' && /jsdom/i.test(String(navigator.userAgent || '')));
}

function configureFloorTexture(THREE, tex, tileCm, colorSpace) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / tileCm, 1 / tileCm);
    tex.anisotropy = floorTextureAnisotropy;
    tex.colorSpace = colorSpace;
    tex.userData = tex.userData || {};
    tex.userData.lpFloorTexture = true;
    tex.needsUpdate = true;
    return tex;
}

function loadPhotoTexture(THREE, url, tileCm, colorSpace) {
    return new Promise((resolve, reject) => {
        const loader = new THREE.TextureLoader();
        loader.load(
            url,
            (tex) => resolve(configureFloorTexture(THREE, tex, tileCm, colorSpace)),
            undefined,
            reject,
        );
    });
}

function ensurePhotoFloorMaps(THREE, finish) {
    const spec = PHOTO_FLOOR_SPECS[finish] || PHOTO_FLOOR_SPECS.oak;
    if (!THREE || !canLoadPhotoFloors()) return Promise.resolve(null);
    if (photoFloorLoads.has(spec.key)) return photoFloorLoads.get(spec.key);
    const linear = THREE.NoColorSpace || THREE.LinearSRGBColorSpace || '';
    const base = `./images/floors/${spec.key}`;
    const job = Promise.all([
        loadPhotoTexture(THREE, `${base}_diff.jpg`, spec.tileCm, THREE.SRGBColorSpace),
        loadPhotoTexture(THREE, `${base}_nor_gl.jpg`, spec.tileCm, linear),
        loadPhotoTexture(THREE, `${base}_rough.jpg`, spec.tileCm, linear),
    ]).then(([map, normalMap, roughnessMap]) => {
        const maps = { map, normalMap, roughnessMap, spec };
        textureCache.set(`photo-floor:${spec.key}`, maps);
        return maps;
    }).catch((err) => {
        console.warn('[LP] 地板實拍貼圖載入失敗', spec.key, err);
        return null;
    });
    photoFloorLoads.set(spec.key, job);
    floorPhotoReady = Promise.all([...photoFloorLoads.values()]).then(() => undefined);
    return job;
}

export function waitForFloorPhotoMaps() {
    if (canLoadPhotoFloors()) {
        // Kick the default oak maps even if no material has been built yet.
        return floorPhotoReady;
    }
    return Promise.resolve();
}

export function preloadFloorPhotoMaps(THREE) {
    if (!THREE || !canLoadPhotoFloors()) return Promise.resolve();
    const jobs = ['oak', 'herringbone', 'walnut', 'gray', 'marble'].map((finish) => ensurePhotoFloorMaps(THREE, finish));
    floorPhotoReady = Promise.all(jobs).then(() => undefined);
    return floorPhotoReady;
}

function applyPhotoMaps(mat, maps) {
    if (!mat || !maps) return;
    mat.map = maps.map;
    mat.normalMap = maps.normalMap;
    mat.roughnessMap = maps.roughnessMap;
    mat.color = mat.color || null;
    if (mat.color) mat.color.set(0xffffff);
    mat.needsUpdate = true;
}

export function makeFloorMaterial(THREE, finish = 'oak') {
    const spec = PHOTO_FLOOR_SPECS[finish] || PHOTO_FLOOR_SPECS.oak;
    let mat;
    if (finish === 'tile') {
        mat = makeFloorPbr(THREE, 'tile', {
            roughness: spec.roughness,
            envMapIntensity: 0.18,
            normalScale: 0.16,
        });
    } else if (finish === 'gray' || finish === 'microcement') {
        mat = makeFloorPbr(THREE, 'microcement', {
            roughness: spec.roughness,
            envMapIntensity: 0.16,
            normalScale: 0.12,
        });
    } else if (finish === 'marble') {
        mat = makeFloorPbr(THREE, 'marble', {
            roughness: spec.roughness,
            envMapIntensity: 0.18,
            normalScale: 0.12,
        });
    } else if (finish === 'herringbone') {
        mat = makeFloorPbr(THREE, 'herringbone', {
            roughness: spec.roughness,
            envMapIntensity: 0.2,
            normalScale: 0.15,
        });
    } else if (finish === 'walnut') {
        mat = makeFloorPbr(THREE, 'walnutWide', {
            roughness: spec.roughness,
            envMapIntensity: 0.2,
            normalScale: 0.15,
        });
    } else {
        mat = makeFloorPbr(THREE, 'oakWide', {
            roughness: spec.roughness,
            envMapIntensity: 0.2,
            normalScale: 0.15,
        });
    }
    mat.roughness = spec.roughness;
    mat.metalness = 0;
    mat.envMapIntensity = Math.min(mat.envMapIntensity ?? 0.2, 0.22);
    const cached = textureCache.get(`photo-floor:${spec.key}`);
    if (cached?.map) {
        applyPhotoMaps(mat, cached);
        mat.normalScale?.set?.(spec.normalScale, spec.normalScale);
    } else if (canLoadPhotoFloors()) {
        ensurePhotoFloorMaps(THREE, finish).then((maps) => {
            if (!maps) return;
            applyPhotoMaps(mat, maps);
            mat.normalScale?.set?.(spec.normalScale, spec.normalScale);
        });
    }
    return mat;
}

export function makeMarbleMaterial(THREE) {
    return pbrFromKind(THREE, 'marble', 1.4, 1.4, {
        color: 0xf7f4ef,
        roughness: 0.28,
        metalness: 0.04,
        envMapIntensity: 0.95,
    });
}

export function makeTravertineMaterial(THREE) {
    return pbrFromKind(THREE, 'travertine', 1.5, 1.5, {
        color: 0xf0e6d4,
        roughness: 0.42,
        metalness: 0.03,
        envMapIntensity: 0.8,
    });
}

export function makeTileMaterial(THREE) {
    return pbrFromKind(THREE, 'tile', 3, 3, {
        color: 0xffffff,
        roughness: 0.38,
        metalness: 0.06,
    });
}

export function makeFabricMaterial(THREE, color = 0xe8e4dc) {
    return pbrFromKind(THREE, 'fabric', 3, 3, {
        color,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.45,
    });
}

export function makeMetalMaterial(THREE, color = 0xc0c4c8) {
    const map = getProceduralTexture(THREE, 'metal', { repeatX: 1, repeatY: 2 });
    return makePbrMaterial(THREE, {
        color,
        map,
        roughness: 0.28,
        metalness: 0.72,
    });
}

export function makeGlassMaterial(THREE) {
    const mat = makePbrMaterial(THREE, {
        color: 0xd7eef6,
        roughness: 0.06,
        metalness: 0.18,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
    });
    mat.envMapIntensity = 1.15;
    return mat;
}

export function makeBrassMaterial(THREE) {
    return makeMetalMaterial(THREE, 0xc6a15b);
}

export function disposeProceduralTextures() {
    for (const tex of textureCache.values()) {
        try {
            if (tex?.map) {
                tex.map.dispose?.();
                tex.normalMap?.dispose?.();
                tex.roughnessMap?.dispose?.();
            } else {
                tex.dispose?.();
            }
        } catch { /* ignore */ }
    }
    textureCache.clear();
    photoFloorLoads.clear();
}
