/**
 * 本機 GLB 載入：快取、尺寸正規化、失敗時由呼叫端退回程式模型。
 */

import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { sanitizeFixtureDisplayName } from './LP_designpro.js?v=17';
import { makeFabricMaterial, makeWoodMaterial, makeMetalMaterial } from './LP_3D_materials.js?v=17';

export const HERO_GLB_DIR = './modules/InteriorDesigned/models';

/** 英雄家具名稱 → 本機 GLB 檔名 */
export const HERO_GLB_BY_NAME = {
    'L型沙發': 'l-sofa.glb',
    'L型沙發(右貴妃)': 'l-sofa.glb',
    '三人沙發': 'sofa-3.glb',
    '單人沙發': 'lounge-chair.glb',
    '單人休閒椅': 'lounge-chair.glb',
    '餐桌': 'dining-table.glb',
    '岩板長餐桌': 'dining-table.glb',
    '實木餐桌': 'dining-table.glb',
    '餐椅': 'dining-chair.glb',
    '5尺床': 'double-bed.glb',
    '6尺床': 'double-bed.glb',
    '7尺床': 'double-bed.glb',
    '雙人床': 'double-bed.glb',
    '圓形茶几': 'round-coffee.glb',
    '落地燈': 'floor-lamp.glb',
    '大型室內盆栽（琴葉榕）': 'plant.glb',
    '大型室內盆栽': 'plant.glb',
    '餐桌吊燈': 'pendant.glb',
    '獨立蛋型浴缸': 'bathtub.glb',
    '浴缸': 'bathtub.glb',
    '獨立浴缸': 'bathtub.glb',
    '馬桶': 'toilet.glb',
    '免治馬桶': 'toilet.glb',
    '洗手台': 'basin.glb',
    '雙人浴櫃洗手台': 'basin.glb',
    '浴櫃面盆': 'basin.glb',
    '冰箱': 'fridge.glb',
    '對開雙門大冰箱': 'fridge.glb',
    '雙門冰箱': 'fridge.glb',
    '人體工學辦公椅': 'office-chair.glb',
    '人體工學椅': 'office-chair.glb',
    '辦公椅': 'office-chair.glb',
    '梳妝台（含鏡）': 'vanity-dresser.glb',
    '梳妝台含鏡': 'vanity-dresser.glb',
    '單人床': 'single-bed.glb',
    '3尺床': 'single-bed.glb',
    '3.5尺床': 'single-bed.glb',
    '雙人床頭櫃': 'nightstand.glb',
    '床頭櫃': 'nightstand.glb',
    '書桌D60': 'desk.glb',
    '書桌D40': 'desk.glb',
    '120cm書桌': 'desk.glb',
    '150cm書桌': 'desk.glb',
    '書桌': 'desk.glb',
    '辦公桌': 'desk.glb',
    '洗衣機': 'washer.glb',
    '滾筒洗衣機': 'washer.glb',
    '中島D90 W180': 'kitchen-island.glb',
    '中島': 'kitchen-island.glb',
    '廚房中島': 'kitchen-island.glb',
};

const gltfCache = new Map();
let sharedLoader = null;

function getLoader() {
    if (!sharedLoader) sharedLoader = new GLTFLoader();
    return sharedLoader;
}

export function heroGlbFileForName(name) {
    const raw = String(name || '').trim();
    if (!raw) return null;
    if (HERO_GLB_BY_NAME[raw]) return HERO_GLB_BY_NAME[raw];
    const clean = sanitizeFixtureDisplayName(raw);
    return HERO_GLB_BY_NAME[clean] || null;
}

export function heroGlbUrlForName(name) {
    const file = heroGlbFileForName(name);
    return file ? `${HERO_GLB_DIR}/${file}` : null;
}

export function resolveFixtureGlbSource(fix) {
    if (!fix || fix.kind === 'door' || fix.kind === 'window' || fix.kind === 'wallSegment') return null;
    if (typeof fix.glbData === 'string' && fix.glbData.startsWith('data:')) return fix.glbData;
    if (typeof fix.glbUrl === 'string' && fix.glbUrl) return fix.glbUrl;
    return heroGlbUrlForName(fix.name || fix.label || '');
}

export function listHeroGlbFiles() {
    return [...new Set(Object.values(HERO_GLB_BY_NAME))];
}

/**
 * 讀取 GLB JSON chunk 的 POSITION min/max，估算寬深高（公分，假設模型單位為公分或任意，之後會正規化）。
 * @param {ArrayBuffer} buffer
 */
export function readGlbBounds(buffer) {
    const fallback = { width: 80, depth: 80, height: 80 };
    if (!buffer || buffer.byteLength < 20) return fallback;
    const view = new DataView(buffer);
    if (view.getUint32(0, true) !== 0x46546c67) return fallback;
    const jsonLen = view.getUint32(12, true);
    const jsonType = view.getUint32(16, true);
    if (jsonType !== 0x4e4f534a) return fallback;
    const jsonBytes = new Uint8Array(buffer, 20, jsonLen);
    let json;
    try {
        json = JSON.parse(new TextDecoder().decode(jsonBytes));
    } catch {
        return fallback;
    }
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const mesh of json.meshes || []) {
        for (const prim of mesh.primitives || []) {
            const accIndex = prim.attributes?.POSITION;
            const acc = json.accessors?.[accIndex];
            if (!acc?.min || !acc?.max) continue;
            minX = Math.min(minX, acc.min[0]);
            minY = Math.min(minY, acc.min[1]);
            minZ = Math.min(minZ, acc.min[2]);
            maxX = Math.max(maxX, acc.max[0]);
            maxY = Math.max(maxY, acc.max[1]);
            maxZ = Math.max(maxZ, acc.max[2]);
        }
    }
    if (![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)) return fallback;
    return {
        width: Math.max(10, Math.round(maxX - minX)),
        height: Math.max(10, Math.round(maxY - minY)),
        depth: Math.max(10, Math.round(maxZ - minZ)),
    };
}

export function arrayBufferToDataUrl(buffer, mime = 'model/gltf-binary') {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:${mime};base64,${btoa(binary)}`;
}

/**
 * 將載入模型縮放到指定寬深高，底部貼地、XZ 置中，並開啟陰影。
 * @param {typeof import('three')} THREE
 * @param {import('three').Object3D} root
 * @param {{ widthCm: number, depthCm: number, heightCm: number }} size
 */
export function normalizeLoadedRoot(THREE, root, size, options = {}) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const dim = new THREE.Vector3();
    box.getSize(dim);
    const sx = (size.widthCm || 80) / Math.max(dim.x, 0.001);
    const sy = (size.heightCm || 80) / Math.max(dim.y, 0.001);
    const sz = (size.depthCm || 80) / Math.max(dim.z, 0.001);
    if (options.preserveAspect) {
        // Keep artist proportions. Fit the footprint so a tall plant is not stretched into the catalog box.
        const s = Math.min(sx, sz);
        root.scale.x *= s;
        root.scale.y *= s;
        root.scale.z *= s;
    } else {
        root.scale.x *= sx;
        root.scale.y *= sy;
        root.scale.z *= sz;
    }
    root.updateMatrixWorld(true);
    const fitted = new THREE.Box3().setFromObject(root);
    const center = new THREE.Vector3();
    fitted.getCenter(center);
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y -= fitted.min.y;
    root.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((mat) => {
                if (!mat) return;
                if (mat.envMapIntensity == null) mat.envMapIntensity = 0.85;
                if (mat.alphaTest > 0 || mat.transparent || mat.alphaMap) {
                    mat.side = THREE.DoubleSide;
                    mat.needsUpdate = true;
                }
                enrichGlbMaterial(THREE, mat);
            });
        }
    });
    root.userData.lp3dGlbRoot = true;
    return root;
}

function enrichGlbMaterial(THREE, mat) {
    if (!mat.color || mat.map) return;
    const { r, g, b } = mat.color;
    const wood = r > 0.22 && r < 0.72 && g > 0.14 && g < 0.52 && b < 0.28 && (r - b) > 0.14;
    const fabric = !wood && r > 0.28 && r < 0.82 && g > 0.22 && g < 0.72 && b < g + 0.02 && (r - b) > 0.06;
    const metal = mat.metalness > 0.35;
    if (fabric) {
        const fab = makeFabricMaterial(THREE, mat.color.getHex());
        mat.map = fab.map;
        mat.normalMap = fab.normalMap;
        mat.roughnessMap = fab.roughnessMap;
        mat.roughness = 0.88;
        mat.needsUpdate = true;
        fab.dispose();
    } else if (wood) {
        const woodMat = makeWoodMaterial(THREE, false, 'walnut');
        mat.map = woodMat.map;
        mat.normalMap = woodMat.normalMap;
        mat.roughnessMap = woodMat.roughnessMap;
        mat.needsUpdate = true;
        woodMat.dispose();
    } else if (metal) {
        const metalMat = makeMetalMaterial(THREE, mat.color.getHex());
        mat.map = metalMat.map;
        mat.normalMap = metalMat.normalMap;
        mat.roughnessMap = metalMat.roughnessMap;
        mat.needsUpdate = true;
        metalMat.dispose();
    }
}

async function loadSceneClone(url) {
    if (gltfCache.has(url)) {
        const cached = gltfCache.get(url);
        return cached.clone(true);
    }
    const gltf = await getLoader().loadAsync(url);
    const scene = gltf.scene || gltf.scenes?.[0];
    if (!scene) throw new Error('GLB scene missing');
    gltfCache.set(url, scene);
    return scene.clone(true);
}

/**
 * @param {typeof import('three')} THREE
 * @param {string} url
 * @param {{ widthCm: number, depthCm: number, heightCm: number }} size
 */
export async function loadNormalizedGlb(THREE, url, size) {
    const root = await loadSceneClone(url);
    const hero = typeof url === 'string' && url.includes('/InteriorDesigned/models/');
    return normalizeLoadedRoot(THREE, root, size, { preserveAspect: hero });
}

export function clearGlbCache() {
    gltfCache.clear();
}
