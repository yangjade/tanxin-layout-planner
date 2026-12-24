/**
 * 3D Warehouse / 本機模型匯入：GLB、glTF、COLLADA .dae、含貼圖的 .zip。
 */

import * as THREE from 'three';
import { ColladaLoader } from './vendor/three/examples/jsm/loaders/ColladaLoader.js';
import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { normalizeLoadedRoot } from './LP_glbLoader.js?v=21';

const colladaCache = new Map();

function basename(path) {
    return String(path || '').split(/[\\/]/).pop().split('?')[0];
}

function dataUrlToArrayBuffer(dataUrl) {
    const comma = String(dataUrl).indexOf(',');
    const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

function arrayBufferToDataUrl(buffer, mime) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:${mime};base64,${btoa(binary)}`;
}

export const SKP_IMPORT_HINT = '.skp 為 SketchUp 專屬格式，瀏覽器無法直接讀取。請在 3D Warehouse 下載選單改選 <strong>Collada File（.zip / .dae）</strong> 或 <strong>GLB</strong> 後即可直接拖入！';

export function detectModelKind(fileName, mime = '') {
    const name = String(fileName || '').toLowerCase();
    if (name.endsWith('.skp') || mime.includes('sketchup')) return 'skp';
    if (name.endsWith('.zip') || mime === 'application/zip') return 'zip';
    if (name.endsWith('.dae') || mime.includes('collada')) return 'dae';
    if (name.endsWith('.gltf') || mime === 'model/gltf+json') return 'gltf';
    if (name.endsWith('.glb') || mime === 'model/gltf-binary') return 'glb';
    return '';
}

export function realisticInteriorSize(bounds) {
    const width = Math.max(1, bounds.width || 80);
    const depth = Math.max(1, bounds.depth || 80);
    const height = Math.max(1, bounds.height || 80);
    const longest = Math.max(width, depth, height);
    let scale = 1;
    if (longest < 8) scale = 100;
    else if (longest > 800) scale = 0.1;
    const fitted = {
        width: Math.max(20, Math.round(width * scale)),
        depth: Math.max(20, Math.round(depth * scale)),
        height: Math.max(20, Math.round(height * scale)),
    };
    const maxSide = Math.max(fitted.width, fitted.depth, fitted.height);
    if (maxSide > 320) {
        const s = 280 / maxSide;
        fitted.width = Math.max(20, Math.round(fitted.width * s));
        fitted.depth = Math.max(20, Math.round(fitted.depth * s));
        fitted.height = Math.max(20, Math.round(fitted.height * s));
    }
    return fitted;
}

function boundsFromObject(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    box.getSize(size);
    return {
        width: Math.max(1, size.x),
        depth: Math.max(1, size.z),
        height: Math.max(1, size.y),
    };
}

function upgradeColladaMaterials(root) {
    root.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const next = mats.map((mat) => {
            if (!mat || mat.isMeshStandardMaterial) return mat;
            const std = new THREE.MeshStandardMaterial({
                color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
                map: mat.map || null,
                transparent: !!mat.transparent,
                opacity: mat.opacity ?? 1,
                roughness: 0.72,
                metalness: 0.04,
            });
            if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
            return std;
        });
        obj.material = Array.isArray(obj.material) ? next : next[0];
    });
}

async function unpackZip(buffer) {
    const JSZip = globalThis.JSZip;
    if (!JSZip) throw new Error('JSZip unavailable');
    const zip = await JSZip.loadAsync(buffer);
    const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
    const daeName = names.find((name) => name.toLowerCase().endsWith('.dae'));
    if (!daeName) throw new Error('ZIP 裡找不到 .dae');
    const daeText = await zip.file(daeName).async('string');
    const blobUrls = {};
    for (const name of names) {
        if (name === daeName) continue;
        if (!/\.(png|jpe?g|webp|gif|bmp|tga)$/i.test(name)) continue;
        const blob = await zip.file(name).async('blob');
        blobUrls[basename(name).toLowerCase()] = URL.createObjectURL(blob);
    }
    return { daeText, blobUrls, daeName };
}

function colladaLoaderWithBlobs(blobUrls) {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
        const key = basename(url).toLowerCase();
        return blobUrls[key] || url;
    });
    return new ColladaLoader(manager);
}

export async function parseColladaText(daeText, blobUrls = {}) {
    const loader = colladaLoaderWithBlobs(blobUrls);
    const collada = loader.parse(daeText, '');
    const scene = collada.scene || collada;
    upgradeColladaMaterials(scene);
    return scene;
}

export async function loadImportedModelRoot(source) {
    if (!source) throw new Error('missing model source');
    if (colladaCache.has(source)) return colladaCache.get(source).clone(true);

    if (typeof source === 'string' && source.startsWith('data:application/zip')) {
        const unpacked = await unpackZip(dataUrlToArrayBuffer(source));
        const scene = await parseColladaText(unpacked.daeText, unpacked.blobUrls);
        colladaCache.set(source, scene);
        return scene.clone(true);
    }
    if (typeof source === 'string' && (
        source.startsWith('data:model/vnd.collada+xml')
        || source.startsWith('data:text/xml')
        || source.startsWith('data:application/xml')
        || /\.dae($|\?)/i.test(source)
    )) {
        const text = source.startsWith('data:')
            ? new TextDecoder().decode(dataUrlToArrayBuffer(source))
            : await (await fetch(source)).text();
        const scene = await parseColladaText(text, {});
        colladaCache.set(source, scene);
        return scene.clone(true);
    }
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(source);
    const scene = gltf.scene || gltf.scenes?.[0];
    if (!scene) throw new Error('glTF scene missing');
    return scene;
}

export async function loadNormalizedImportedModel(THREE, source, size) {
    const root = await loadImportedModelRoot(source);
    return normalizeLoadedRoot(THREE, root, size, { preserveAspect: true });
}

export async function prepareImportedModelFile(file) {
    const kind = detectModelKind(file?.name, file?.type);
    if (kind === 'skp') throw new Error(SKP_IMPORT_HINT);
    if (!kind) throw new Error('請選擇 .glb、.gltf、.dae 或 .zip');
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength > 12 * 1024 * 1024) {
        throw new Error('模型請小於 12 MB，以維持本機離線儲存');
    }

    if (kind === 'glb' || kind === 'gltf') {
        const mime = kind === 'gltf' ? 'model/gltf+json' : 'model/gltf-binary';
        const dataUrl = arrayBufferToDataUrl(buffer, mime);
        let bounds = { width: 80, depth: 80, height: 80 };
        try {
            const root = await loadImportedModelRoot(dataUrl);
            bounds = realisticInteriorSize(boundsFromObject(root));
        } catch {
            bounds = { width: 80, depth: 80, height: 80 };
        }
        return {
            kind,
            name: String(file.name || '匯入模型').replace(/\.(glb|gltf)$/i, ''),
            dataUrl,
            bounds,
            field: 'glbData',
        };
    }

    let daeText = '';
    let blobUrls = {};
    let dataUrl = '';
    if (kind === 'zip') {
        const unpacked = await unpackZip(buffer);
        daeText = unpacked.daeText;
        blobUrls = unpacked.blobUrls;
        dataUrl = arrayBufferToDataUrl(buffer, 'application/zip');
    } else {
        daeText = new TextDecoder().decode(buffer);
        dataUrl = arrayBufferToDataUrl(buffer, 'model/vnd.collada+xml');
    }
    const root = await parseColladaText(daeText, blobUrls);
    const bounds = realisticInteriorSize(boundsFromObject(root));
    return {
        kind,
        name: String(file.name || '匯入模型').replace(/\.(dae|zip)$/i, ''),
        dataUrl,
        bounds,
        field: kind === 'zip' ? 'colladaZipData' : 'colladaData',
    };
}

export function resolveImportedModelSource(fix) {
    if (!fix) return null;
    if (typeof fix.colladaZipData === 'string' && fix.colladaZipData.startsWith('data:')) return fix.colladaZipData;
    if (typeof fix.colladaData === 'string' && fix.colladaData.startsWith('data:')) return fix.colladaData;
    return null;
}
