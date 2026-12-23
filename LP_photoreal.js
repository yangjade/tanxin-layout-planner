/**
 * 離線擬真渲染：多重取樣柔和陰影累積 + 曝光／色溫／對比／柔光。
 */

function clampByte(v) {
    return Math.max(0, Math.min(255, v));
}

export function applyPhotorealAdjustments(imageData, opts = {}) {
    const exposure = Number(opts.exposure ?? 1);
    const warmth = Number(opts.warmth ?? 0);
    const contrast = Number(opts.contrast ?? 1);
    const bloom = Number(opts.bloom ?? 0.18);
    const src = imageData.data;
    const w = imageData.width;
    const h = imageData.height;
    const out = new ImageData(w, h);
    const dst = out.data;
    const warmR = 1 + warmth * 0.18;
    const warmB = 1 - warmth * 0.18;
    for (let i = 0; i < src.length; i += 4) {
        let r = src[i] / 255;
        let g = src[i + 1] / 255;
        let b = src[i + 2] / 255;
        r = ((r - 0.5) * contrast + 0.5) * exposure * warmR;
        g = ((g - 0.5) * contrast + 0.5) * exposure;
        b = ((b - 0.5) * contrast + 0.5) * exposure * warmB;
        dst[i] = clampByte(r * 255);
        dst[i + 1] = clampByte(g * 255);
        dst[i + 2] = clampByte(b * 255);
        dst[i + 3] = 255;
    }
    if (bloom > 0.01) {
        const glow = new Uint8ClampedArray(dst.length);
        for (let y = 1; y < h - 1; y += 1) {
            for (let x = 1; x < w - 1; x += 1) {
                const i = (y * w + x) * 4;
                const lum = (dst[i] + dst[i + 1] + dst[i + 2]) / 3;
                if (lum < 188) continue;
                for (let oy = -2; oy <= 2; oy += 1) {
                    for (let ox = -2; ox <= 2; ox += 1) {
                        const j = ((y + oy) * w + (x + ox)) * 4;
                        const fall = 1 - Math.hypot(ox, oy) / 3.2;
                        if (fall <= 0) continue;
                        glow[j] += dst[i] * fall * 0.08;
                        glow[j + 1] += dst[i + 1] * fall * 0.07;
                        glow[j + 2] += dst[i + 2] * fall * 0.05;
                    }
                }
            }
        }
        for (let i = 0; i < dst.length; i += 4) {
            dst[i] = clampByte(dst[i] + glow[i] * bloom);
            dst[i + 1] = clampByte(dst[i + 1] + glow[i + 1] * bloom);
            dst[i + 2] = clampByte(dst[i + 2] + glow[i + 2] * bloom);
        }
    }
    return out;
}

function ensureModal() {
    let modal = document.getElementById('ux-photoreal-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'ux-photoreal-modal';
    modal.hidden = true;
    modal.innerHTML = `
        <div class="ux-photoreal-card" role="dialog" aria-label="擬真渲染視窗">
            <div class="ux-photoreal-head">
                <strong>擬真渲染視窗</strong>
                <button type="button" id="ux-photoreal-close">關閉</button>
            </div>
            <div class="ux-photoreal-toolbar">
                <label>解析度
                    <select id="ux-photoreal-res">
                        <option value="1080">1080p（1920×1080）</option>
                        <option value="2k">2K（2560×1440）</option>
                    </select>
                </label>
                <button type="button" id="ux-photoreal-rerender">重新算圖</button>
                <button type="button" id="ux-photoreal-download">下載高畫質 PNG</button>
            </div>
            <div class="ux-photoreal-progress"><span id="ux-photoreal-progress-bar"></span></div>
            <div id="ux-photoreal-status">準備算圖</div>
            <div class="ux-photoreal-body">
                <canvas id="ux-photoreal-canvas" width="960" height="540"></canvas>
                <div class="ux-photoreal-sliders">
                    <label>曝光 <input type="range" id="ux-photoreal-exposure" min="0.6" max="1.6" step="0.02" value="0.96"></label>
                    <label>色溫 <input type="range" id="ux-photoreal-warmth" min="-1" max="1" step="0.02" value="0.12"></label>
                    <label>對比度 <input type="range" id="ux-photoreal-contrast" min="0.8" max="1.4" step="0.02" value="1.12"></label>
                    <label>柔光氛圍 <input type="range" id="ux-photoreal-bloom" min="0" max="0.6" step="0.02" value="0.12"></label>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    return modal;
}

function readAdjustments() {
    return {
        exposure: Number(document.getElementById('ux-photoreal-exposure')?.value || 1),
        warmth: Number(document.getElementById('ux-photoreal-warmth')?.value || 0),
        contrast: Number(document.getElementById('ux-photoreal-contrast')?.value || 1),
        bloom: Number(document.getElementById('ux-photoreal-bloom')?.value || 0),
    };
}

function paintAdjusted(baseImage) {
    const canvas = document.getElementById('ux-photoreal-canvas');
    if (!canvas || !baseImage) return;
    const adjusted = applyPhotorealAdjustments(baseImage, readAdjustments());
    canvas.width = adjusted.width;
    canvas.height = adjusted.height;
    canvas.getContext('2d').putImageData(adjusted, 0, 0);
}

async function accumulateRender(viewer, width, height, onProgress) {
    const ctx = viewer.getPhotorealContext?.();
    if (!ctx?.renderer || !ctx.scene || !ctx.camera) throw new Error('3D 場景尚未就緒');
    const { renderer, scene, camera, sunLight, composer, ssaoPass } = ctx;
    const prev = {
        pixelRatio: renderer.getPixelRatio(),
        width: renderer.domElement.width,
        height: renderer.domElement.height,
        aspect: camera.aspect,
        shadowSize: sunLight?.shadow?.mapSize?.x || 2048,
        labels: viewer.getLabelsVisible?.(),
        exposure: renderer.toneMappingExposure,
        composerW: composer?.width,
        composerH: composer?.height,
    };
    viewer.setLabelsVisible?.(false);
    viewer.setSelectionHelperCaptureHidden?.(true);
    const origin = camera.position.clone();
    const sunOrigin = sunLight ? sunLight.position.clone() : null;
    try {
        renderer.setPixelRatio(1);
        renderer.setSize(width, height, false);
        composer?.setSize?.(width, height);
        ssaoPass?.setSize?.(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        if (sunLight?.shadow) {
            sunLight.shadow.mapSize.set(4096, 4096);
            sunLight.shadow.map?.dispose?.();
            sunLight.shadow.map = null;
        }
        renderer.toneMappingExposure = prev.exposure;

        const samples = width >= 2500 ? 6 : 8;
        const accum = new Float32Array(width * height * 4);
        const readCanvas = document.createElement('canvas');
        readCanvas.width = width;
        readCanvas.height = height;
        const readCtx = readCanvas.getContext('2d', { willReadFrequently: true });

        for (let s = 0; s < samples; s += 1) {
            const jx = ((s % 3) - 1) * 0.35;
            const jy = ((Math.floor(s / 3) % 3) - 1) * 0.28;
            camera.position.set(origin.x + jx, origin.y + jy, origin.z);
            if (sunLight && sunOrigin) {
                sunLight.position.set(
                    sunOrigin.x + ((s % 5) - 2) * 8,
                    sunOrigin.y,
                    sunOrigin.z + ((s % 4) - 1.5) * 7,
                );
            }
            if (composer && viewer.getHqLighting?.() !== false) composer.render();
            else renderer.render(scene, camera);
            readCtx.drawImage(renderer.domElement, 0, 0, width, height);
            const frame = readCtx.getImageData(0, 0, width, height).data;
            for (let i = 0; i < frame.length; i += 1) accum[i] += frame[i];
            onProgress?.((s + 1) / samples);
            await new Promise((r) => requestAnimationFrame(r));
        }

        const image = new ImageData(width, height);
        for (let i = 0; i < accum.length; i += 1) image.data[i] = Math.round(accum[i] / samples);
        return image;
    } finally {
        camera.position.copy(origin);
        if (sunLight && sunOrigin) sunLight.position.copy(sunOrigin);
        renderer.setPixelRatio(prev.pixelRatio);
        const mount = renderer.domElement.parentElement;
        const restoreW = Math.max(mount?.clientWidth || prev.width, 1);
        const restoreH = Math.max(mount?.clientHeight || prev.height, 1);
        renderer.setSize(restoreW, restoreH);
        composer?.setSize?.(restoreW, restoreH);
        ssaoPass?.setSize?.(restoreW, restoreH);
        camera.aspect = prev.aspect;
        camera.updateProjectionMatrix();
        renderer.toneMappingExposure = prev.exposure;
        if (sunLight?.shadow) {
            sunLight.shadow.mapSize.set(prev.shadowSize, prev.shadowSize);
            sunLight.shadow.map?.dispose?.();
            sunLight.shadow.map = null;
        }
        if (prev.labels != null) viewer.setLabelsVisible?.(prev.labels);
        viewer.setSelectionHelperCaptureHidden?.(false);
    }
}

let lastBaseImage = null;
let rendering = false;

export async function openPhotorealStudio(viewer) {
    const modal = ensureModal();
    modal.hidden = false;
    const status = document.getElementById('ux-photoreal-status');
    const bar = document.getElementById('ux-photoreal-progress-bar');
    const run = async () => {
        if (rendering) return;
        rendering = true;
        try {
            if (status) status.textContent = '多重取樣算圖中…';
            if (bar) bar.style.width = '4%';
            const res = document.getElementById('ux-photoreal-res')?.value || '1080';
            const width = res === '2k' ? 2560 : 1920;
            const height = res === '2k' ? 1440 : 1080;
            lastBaseImage = await accumulateRender(viewer, width, height, (p) => {
                if (bar) bar.style.width = `${Math.round(p * 100)}%`;
                if (status) status.textContent = `算圖進度 ${Math.round(p * 100)}%`;
            });
            paintAdjusted(lastBaseImage);
            if (status) status.textContent = `完成 ${width}×${height} 擬真出圖`;
            if (bar) bar.style.width = '100%';
            modal.dataset.renderDone = '1';
        } catch (err) {
            if (status) status.textContent = `算圖失敗：${err?.message || err}`;
            modal.dataset.renderDone = '0';
        } finally {
            rendering = false;
        }
    };

    if (!modal.dataset.bound) {
        modal.dataset.bound = '1';
        document.getElementById('ux-photoreal-close')?.addEventListener('click', () => {
            modal.hidden = true;
        });
        document.getElementById('ux-photoreal-rerender')?.addEventListener('click', () => run());
        document.getElementById('ux-photoreal-download')?.addEventListener('click', () => {
            const canvas = document.getElementById('ux-photoreal-canvas');
            if (!canvas) return;
            canvas.toBlob((blob) => {
                if (!blob) return;
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `tanxin-photoreal-${Date.now()}.png`;
                a.click();
                URL.revokeObjectURL(a.href);
            }, 'image/png');
        });
        ['ux-photoreal-exposure', 'ux-photoreal-warmth', 'ux-photoreal-contrast', 'ux-photoreal-bloom'].forEach((id) => {
            document.getElementById(id)?.addEventListener('input', () => paintAdjusted(lastBaseImage));
        });
        modal._runPhotoreal = run;
    }
    modal._runPhotoreal = run;
    await run();
    return modal;
}
