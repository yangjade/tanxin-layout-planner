/**
 * 櫃體／家具類別與多件式 3D 造型（Three.js mesh group）
 */

import {
    makeWoodMaterial,
    makeFabricMaterial,
    makeMetalMaterial,
    makeGlassMaterial,
    makeTileMaterial,
    makePbrMaterial,
    makeBrassMaterial,
    makePlasterMaterial,
    makeMarbleMaterial,
    makeArtPaintMaterial,
} from './LP_3D_materials.js?v=33';
import { sanitizeFixtureDisplayName, fixtureFinishPalette } from './LP_designpro.js?v=33';
import { buildCurvedWallGroup, isCurvedWallName } from './LP_curved_walls.js?v=33';

/** @typedef {'wardrobe'|'tvCabinet'|'tv'|'kitchen'|'cooktop'|'bed'|'sofa'|'desk'|'toilet'|'basin'|'bathtub'|'shower'|'bathroom'|'fridge'|'washer'|'appliance'|'cabinet'|'door'|'window'|'wallSegment'|'rug'|'chair'|'light'|'switch'|'outlet'|'fan'|'stairs'|'column'|'plant'|'floorLamp'|'pendantLight'|'ceilingLight'|'trackLight'|'wallLight'|'wallAc'|'rangeHood'|'vanityDresser'|'mirror'|'wallArt'|'slatScreen'|'glassCabinet'|'roundTable'|'nestedTable'|'stackedWasher'|'officeChair'|'bench'|'ottoman'|'dishwasher'|'oven'|'microwave'|'waterDispenser'|'dehumidifier'|'robotVac'|'dryer'|'towelRack'|'laundrySink'|'coatRack'|'monitor'|'wallTv'|'wallCabinet'|'bookshelf'|'shoeCabinet'|'benchCabinet'|'dresser'|'nightstand'|'tvFeatureWall'|'floatingTvConsole'|'floatingShoe'|'mirrorSideboard'|'glassScreen'|'frostedSlider'|'stoneCoffee'|'boxLight'|'partition'|'curvedCorner'|'curvedAccent'|'archway'|'curvedColumn'|'curvedHalfWall'|'ceilingBeam'} FixtureDisplayCategory */

export const LP_3D_CATEGORY_COLORS = {
    wardrobe: 0x7c3aed,
    tvCabinet: 0x334155,
    tv: 0x1d4e68,
    kitchen: 0xea580c,
    cooktop: 0x44403c,
    bed: 0xfbbf24,
    sofa: 0x65a30d,
    desk: 0x2563eb,
    toilet: 0xf8fafc,
    basin: 0xe2e8f0,
    bathtub: 0xf1f5f9,
    shower: 0xbae6fd,
    bathroom: 0x06b6d4,
    fridge: 0xcbd5e1,
    washer: 0xe2e8f0,
    appliance: 0x71717a,
    cabinet: 0xb45309,
    door: 0x78350f,
    window: 0x38bdf8,
    wallSegment: 0x475569,
    rug: 0xb08968,
    chair: 0x8b7355,
    light: 0xfde68a,
    switch: 0xf8fafc,
    outlet: 0xf8fafc,
    fan: 0xd6d3d1,
    stairs: 0xa8a29e,
    column: 0xd6d3d1,
    ceilingBeam: 0xe8e2d6,
    plant: 0x4d7c0f,
    floorLamp: 0xf59e0b,
    pendantLight: 0xfbbf24,
    ceilingLight: 0xfde68a,
    trackLight: 0xfacc15,
    wallLight: 0xfcd34d,
    wallAc: 0xe2e8f0,
    rangeHood: 0x94a3b8,
    vanityDresser: 0xd6d3d1,
    mirror: 0x93c5fd,
    wallArt: 0xa8a29e,
    slatScreen: 0xb45309,
    glassCabinet: 0x67e8f9,
    roundTable: 0xd6d3d1,
    nestedTable: 0xe7e5e4,
    stackedWasher: 0xcbd5e1,
    officeChair: 0x64748b,
    bench: 0xa8a29e,
    ottoman: 0xd6d3d1,
    dishwasher: 0x94a3b8,
    oven: 0x78716c,
    microwave: 0xa8a29e,
    waterDispenser: 0x7dd3fc,
    dehumidifier: 0xbae6fd,
    robotVac: 0x64748b,
    dryer: 0xe2e8f0,
    towelRack: 0xcbd5e1,
    laundrySink: 0xe2e8f0,
    coatRack: 0xb45309,
    monitor: 0x334155,
    wallTv: 0x1d4e68,
    wallCabinet: 0xb45309,
    bookshelf: 0xa16207,
    shoeCabinet: 0xb45309,
    benchCabinet: 0xa8a29e,
    dresser: 0xb45309,
    nightstand: 0xb45309,
    tvFeatureWall: 0xe7e5e4,
    floatingTvConsole: 0xd6d3d1,
    floatingShoe: 0xd6d3d1,
    mirrorSideboard: 0xc4b5a0,
    glassScreen: 0x94a3b8,
    frostedSlider: 0x64748b,
    stoneCoffee: 0xe7e5e4,
    boxLight: 0x1f2937,
    curvedCorner: 0xe7e0d4,
    curvedAccent: 0xe8dfd2,
    archway: 0xf3efe8,
    curvedColumn: 0xd7c4a4,
    curvedHalfWall: 0xe4ddd2,
};

/**
 * @param {{ data?: { name?: string, group?: string } }} cab
 * @param {'wallSegment'|'door'|'window'|'cabinet'} kind
 * @returns {FixtureDisplayCategory}
 */
export function resolveFixtureDisplayCategory(cab, kind) {
    if (kind === 'wallSegment') return 'wallSegment';
    if (kind === 'door') return 'door';
    if (kind === 'window') return 'window';
    const name = String(cab?.data?.name || '');
    const group = String(cab?.data?.group || '');
    const hay = `${name} ${group}`;
    if (/圓弧轉角牆/.test(hay)) return 'curvedCorner';
    if (/弧形造型牆|圓弧電視背牆/.test(hay)) return 'curvedAccent';
    if (/圓弧拱門|拱形門洞/.test(hay)) return 'archway';
    if (/弧形包柱|圓弧格柵柱/.test(hay)) return 'curvedColumn';
    if (/弧形半高隔間/.test(hay)) return 'curvedHalfWall';
    if (/天花板大樑|天花板樑|包樑/.test(hay)) return 'ceilingBeam';
    if (/大理石紋電視牆|圓弧導角|清水模電視牆|樂土|木格柵造型牆|電視牆/.test(hay) && !/電視櫃/.test(hay)) return 'tvFeatureWall';
    if (/懸浮電視櫃/.test(hay)) return 'floatingTvConsole';
    if (/感應燈鞋櫃|懸空感應/.test(hay)) return 'floatingShoe';
    if (/茶鏡餐邊|中空茶鏡/.test(hay)) return 'mirrorSideboard';
    if (/長虹|霧玻屏風/.test(hay)) return 'glassScreen';
    if (/霧玻拉門/.test(hay)) return 'frostedSlider';
    if (/收納茶几/.test(hay)) return 'stoneCoffee';
    if (/盒燈/.test(hay)) return 'boxLight';
    if (/木格柵|屏風/.test(hay)) return 'slatScreen';
    if (/吊圖軌/.test(hay)) return 'pictureRail';
    if (/沙發背牆/.test(hay)) return 'sofaFeatureWall';
    if (/藝術塗料造型牆/.test(hay)) return 'artFeatureWall';
    if (/玻璃展示/.test(hay)) return 'glassCabinet';
    if (/盆栽/.test(hay)) return 'plant';
    if (/落地燈/.test(hay)) return 'floorLamp';
    if (/吊燈/.test(hay)) return 'pendantLight';
    if (/軌道燈/.test(hay)) return 'trackLight';
    if (/壁燈/.test(hay)) return 'wallLight';
    if (/吸頂燈/.test(hay)) return 'ceilingLight';
    if (/崁燈/.test(hay)) return 'light';
    if (/隔間牆|輕隔間/.test(hay)) return 'partition';
    if (/包管|排水|油漆|藝術漆|保護工程|細清|修補|天花板|木地板|背牆|比例尺|門片/.test(hay)) return 'cabinet';
    if (/嵌燈/.test(hay)) return 'light';
    if (/冷氣/.test(hay)) return 'wallAc';
    if (/油煙/.test(hay)) return 'rangeHood';
    if (/梳妝|化妝台/.test(hay)) return 'vanityDresser';
    if (/全身鏡|鏡櫃/.test(hay)) return 'mirror';
    if (/掛畫/.test(hay)) return 'wallArt';
    if (/子母茶几|子母雙圓茶几/.test(hay)) return 'nestedTable';
    if (/圓形茶几|圓餐桌|圓桌|邊几/.test(hay)) return 'roundTable';
    if (/洗脫烘|堆疊/.test(hay)) return 'stackedWasher';
    if (/辦公椅|人體工學/.test(hay)) return 'officeChair';
    if (/腳凳/.test(hay)) return 'ottoman';
    if (/床尾椅|長凳|臥榻|穿鞋椅櫃/.test(hay)) return /穿鞋椅櫃/.test(hay) ? 'benchCabinet' : 'bench';
    if (/洗碗|烘碗/.test(hay)) return 'dishwasher';
    if (/烤箱/.test(hay)) return 'oven';
    if (/微波/.test(hay)) return 'microwave';
    if (/飲水/.test(hay)) return 'waterDispenser';
    if (/除濕/.test(hay)) return 'dehumidifier';
    if (/掃地/.test(hay)) return 'robotVac';
    if (/烘衣機/.test(hay)) return 'dryer';
    if (/毛巾架/.test(hay)) return 'towelRack';
    if (/洗衣槽/.test(hay)) return 'laundrySink';
    if (/掛衣/.test(hay)) return 'coatRack';
    if (/螢幕/.test(hay)) return 'monitor';
    if (/壁掛電視/.test(hay)) return 'wallTv';
    if (/吊櫃/.test(hay)) return 'wallCabinet';
    if (/書櫃/.test(hay)) return 'bookshelf';
    if (/鞋櫃/.test(hay)) return 'shoeCabinet';
    if (/五斗櫃/.test(hay)) return 'dresser';
    if (/床頭櫃/.test(hay)) return 'nightstand';
    if (/衣櫃|衣櫥|衣帽/.test(hay)) return 'wardrobe';
    if (/電視櫃|電視牆|電視系統/.test(hay)) return 'tvCabinet';
    if (/電視/.test(hay)) return 'tv';
    if (/貴妃椅|沙發/.test(hay)) return 'sofa';
    if (/地毯/.test(hay)) return 'rug';
    if (/椅/.test(hay) && !/沙發/.test(hay)) return 'chair';
    if (/床/.test(hay)) return 'bed';
    if (/書桌|辦公桌|餐桌|茶几|電腦桌/.test(hay)) return 'desk';
    if (/爐台|瓦斯爐|電磁爐|IH/.test(hay)) return 'cooktop';
    if (/廚|中島|流理|水槽|廚具|廚房/.test(hay)) return 'kitchen';
    if (/馬桶/.test(hay)) return 'toilet';
    if (/洗手台|洗手臺|面盆|浴櫃/.test(hay)) return 'basin';
    if (/浴缸/.test(hay)) return 'bathtub';
    if (/淋浴|乾濕分離/.test(hay)) return 'shower';
    if (/冰箱/.test(hay)) return 'fridge';
    if (/洗衣|烘衣/.test(hay)) return 'washer';
    if (/開關/.test(hay)) return 'switch';
    if (/插座/.test(hay)) return 'outlet';
    if (/吊扇|立扇|風扇/.test(hay)) return 'fan';
    if (/樓梯/.test(hay)) return 'stairs';
    if (/結構柱|柱子/.test(hay)) return 'column';
    if (/系統櫃|收納|矮櫃|高櫃|櫃/.test(hay)) return 'cabinet';
    return 'cabinet';
}

/**
 * @param {FixtureDisplayCategory} category
 * @param {{ data?: { height?: number } }} cab
 * @param {number} defaultCabinetH
 */
export function resolveFixtureDisplayHeightCm(category, cab, defaultCabinetH) {
    const custom = cab?.data?.height;
    if (custom > 0) return custom;
    const name = String(cab?.data?.name || '');
    if (/頂天/.test(name)) return 240;
    if (/^餐邊櫃$|^餐邊電器櫃$|電器櫃/.test(name) && !/茶鏡/.test(name)) return 180;
    if (/吊櫃/.test(name)) return 72;
    if (/高櫃/.test(name)) return 210;
    if (/矮櫃/.test(name)) return 76;
    if (category === 'roundTable') return /餐桌|圓桌/.test(name) ? 75 : 42;
    if (category === 'fridge' && /對開/.test(name)) return 182;
    switch (category) {
        case 'wardrobe': return 240;
        case 'kitchen': return 90;
        case 'bed': return 45;
        case 'sofa': return /貴妃/.test(name) ? 78 : 85;
        case 'desk': return 75;
        case 'tvCabinet': return 48;
        case 'tv': return 82;
        case 'cooktop': return 90;
        case 'rug': return 2;
        case 'chair': return /高腳|吧檯/.test(name) ? 96 : 82;
        case 'toilet': return 80;
        case 'basin': return 86;
        case 'bathtub': return 58;
        case 'shower': return 200;
        case 'bathroom': return 85;
        case 'fridge': return 178;
        case 'washer': return 85;
        case 'appliance': return 90;
        case 'light': return 6;
        case 'plant': return 160;
        case 'floorLamp': return 158;
        case 'pendantLight': return 42;
        case 'ceilingLight': return 10;
        case 'trackLight': return 8;
        case 'wallLight': return 18;
        case 'wallAc': return 30;
        case 'rangeHood': return 68;
        case 'vanityDresser': return 76;
        case 'mirror': return /鏡櫃/.test(name) ? 70 : 170;
        case 'wallArt': return 64;
        case 'slatScreen': return 240;
        case 'glassCabinet': return 200;
        case 'pictureRail': return 240;
        case 'sofaFeatureWall': return 270;
        case 'artFeatureWall': return 270;
        case 'nestedTable': return 42;
        case 'stackedWasher': return 180;
        case 'officeChair': return 108;
        case 'bench': return 44;
        case 'ottoman': return 40;
        case 'dishwasher': return 85;
        case 'oven': return 60;
        case 'microwave': return 32;
        case 'waterDispenser': return 98;
        case 'dehumidifier': return 54;
        case 'robotVac': return 16;
        case 'dryer': return 85;
        case 'towelRack': return 78;
        case 'laundrySink': return 86;
        case 'coatRack': return 168;
        case 'monitor': return 46;
        case 'wallTv': return 78;
        case 'wallCabinet': return 72;
        case 'bookshelf': return 180;
        case 'shoeCabinet': return /懸空/.test(name) ? 72 : 110;
        case 'benchCabinet': return 46;
        case 'dresser': return 82;
        case 'nightstand': return 50;
        case 'switch': return 12;
        case 'outlet': return 12;
        case 'fan': return 28;
        case 'stairs': return 260;
        case 'column': return 280;
        case 'ceilingBeam': return 45;
        case 'tvFeatureWall': return 240;
        case 'floatingTvConsole': return 42;
        case 'floatingShoe': return 78;
        case 'mirrorSideboard': return 210;
        case 'glassScreen': return 220;
        case 'frostedSlider': return 220;
        case 'stoneCoffee': return 40;
        case 'boxLight': return 8;
        case 'partition': return 240;
        case 'curvedCorner': return 280;
        case 'curvedAccent': return 260;
        case 'archway': return 240;
        case 'curvedColumn': return 280;
        case 'curvedHalfWall': return 110;
        default: return defaultCabinetH;
    }
}

const CEILING_MOUNT = new Set(['light', 'ceilingLight', 'pendantLight', 'trackLight', 'boxLight']);
const WALL_MOUNT = new Set(['wallAc', 'rangeHood', 'wallArt', 'wallTv', 'wallLight', 'wallCabinet', 'mirror', 'towelRack']);

/**
 * @param {FixtureDisplayCategory} category
 * @param {{ data?: { name?: string } }} cab
 * @param {number} heightCm
 * @param {number} wallHeightCm
 */
export function resolveFixtureMountBaseCm(category, cab, heightCm, wallHeightCm) {
    const name = String(cab?.data?.name || '');
    const wallH = wallHeightCm > 0 ? wallHeightCm : 280;
    if (category === 'ceilingBeam') {
        const drop = cab?.data?.beamFlush === false ? Math.max(0, Number(cab?.data?.beamDrop) || 0) : 0;
        return Math.max(0, wallH - heightCm - drop);
    }
    if (Number.isFinite(Number(cab?.data?.elevationCm))) {
        return Math.max(0, Number(cab.data.elevationCm));
    }
    if (category === 'pictureRail') return Math.max(0, wallH - heightCm);
    if (CEILING_MOUNT.has(category)) return Math.max(0, wallH - heightCm - 2);
    if (category === 'wallAc') return 210;
    if (category === 'rangeHood') return 160;
    if (category === 'wallArt') return 120;
    if (category === 'wallTv') return 96;
    if (category === 'wallLight') return 150;
    if (category === 'wallCabinet') return 148;
    if (category === 'mirror') return /鏡櫃/.test(name) ? 112 : 0;
    if (category === 'towelRack') return 108;
    if (category === 'shoeCabinet' && /懸空/.test(name)) return 28;
    if (category === 'floatingTvConsole') return 12;
    if (category === 'floatingShoe') return 22;
    if (WALL_MOUNT.has(category)) return 120;
    return 0;
}

function enableShadow(mesh) {
    if (!mesh) return mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}

function addBox(group, THREE, w, h, d, material, y, zOff = 0) {
    const m = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
    m.position.set(0, y + h / 2, zOff);
    group.add(m);
    return m;
}

function addBoxAt(group, THREE, w, h, d, material, x, y, z) {
    const m = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
    m.position.set(x, y + h / 2, z);
    group.add(m);
    return m;
}

function addHandle(group, THREE, x, y, z, vertical = true, style = 'champagne') {
    if (style === 'push') {
        const groove = enableShadow(new THREE.Mesh(
            new THREE.BoxGeometry(vertical ? 1.1 : 16, vertical ? 18 : 1.1, 0.7),
            makePbrMaterial(THREE, { color: 0x1a1d22, roughness: 0.42, metalness: 0.55 }),
        ));
        groove.position.set(x, y, z);
        groove.userData.lp3dHandle = true;
        group.add(groove);
        return groove;
    }
    const long = style === 'black' || style === 'champagne' || style === 'steel' || style === 'glass';
    const mat = style === 'black' || style === 'glass'
        ? makeMetalMaterial(THREE, 0x1f1f22)
        : style === 'steel'
            ? makeMetalMaterial(THREE, 0xc5c9ce)
            : makeBrassMaterial(THREE);
    const handle = enableShadow(new THREE.Mesh(
        new THREE.BoxGeometry(
            vertical ? (long ? 1.15 : 1.35) : (long ? 14.5 : 8.4),
            vertical ? (long ? 22 : 16) : 1.15,
            1.35,
        ),
        mat,
    ));
    handle.position.set(x, y, z);
    handle.userData.lp3dHandle = true;
    group.add(handle);
    const postSpan = vertical ? 7.2 : 5.2;
    [-1, 1].forEach((side) => {
        const post = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 1.15), mat));
        post.position.set(
            vertical ? x : x + side * postSpan,
            vertical ? y + side * postSpan : y,
            z - 0.85,
        );
        post.userData.lp3dHandle = true;
        group.add(post);
    });
    return handle;
}

function doorCountForWidth(w) {
    if (w <= 60) return 1;
    if (w <= 120) return 2;
    if (w <= 180) return 3;
    return 4;
}

function makeCabinetGlassMaterial(THREE) {
    const mat = new THREE.MeshPhysicalMaterial({
        color: 0x8ea39a,
        roughness: 0.08,
        metalness: 0.06,
        clearcoat: 0.82,
        clearcoatRoughness: 0.1,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        envMapIntensity: 1.15,
    });
    return mat;
}

function addCylinder(group, THREE, rTop, rBot, h, material, x, y, z) {
    const mesh = enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 18), material));
    mesh.position.set(x, y + h / 2, z);
    group.add(mesh);
    return mesh;
}

function addSphere(group, THREE, radius, material, x, y, z, sx = 1, sy = 1, sz = 1) {
    const mesh = enableShadow(new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 12), material));
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
}

function addTorus(group, THREE, radius, tube, material, x, y, z, arc = Math.PI * 2) {
    const mesh = enableShadow(new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 28, arc), material));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
}

function addCurvedFaucet(group, THREE, chrome, x, y, z) {
    const stem = addCylinder(group, THREE, 1.15, 1.25, 16, chrome, x, y, z);
    stem.userData.lp3dFaucet = true;
    const neck = addTorus(group, THREE, 5.2, 1.05, chrome, x, y + 16, z + 5.2, Math.PI);
    neck.rotation.y = Math.PI / 2;
    neck.rotation.z = Math.PI;
    neck.userData.lp3dFaucet = true;
    const spout = addCylinder(group, THREE, 0.95, 1.05, 4.2, chrome, x, y + 12.2, z + 10.2);
    spout.userData.lp3dFaucet = true;
    return stem;
}

function makePorcelainMaterial(THREE) {
    return makePbrMaterial(THREE, { color: 0xf7f4ef, roughness: 0.16, metalness: 0.04 });
}

function roundedRectShape(THREE, w, h, radius) {
    const r = Math.max(0.4, Math.min(radius, w / 2 - 0.2, h / 2 - 0.2));
    const x = -w / 2;
    const y = -h / 2;
    const shape = new THREE.Shape();
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    return shape;
}

function addSoftBox(group, THREE, w, h, d, material, x, y, z, radius = 3.2) {
    const shape = roundedRectShape(THREE, w, h, radius);
    const bevel = Math.min(1.1, radius * 0.35);
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(1, d - bevel * 2),
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
    });
    geo.translate(0, 0, -(d - bevel * 2) / 2);
    const mesh = enableShadow(new THREE.Mesh(geo, material));
    mesh.position.set(x, y + h / 2, z);
    group.add(mesh);
    return mesh;
}

let contactShadowTexture = null;

function getContactShadowTexture(THREE) {
    if (contactShadowTexture) return contactShadowTexture;
    if (typeof document === 'undefined') return null;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        const gradient = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
        gradient.addColorStop(0, 'rgba(62, 48, 38, 0.58)');
        gradient.addColorStop(0.55, 'rgba(62, 48, 38, 0.24)');
        gradient.addColorStop(1, 'rgba(62, 48, 38, 0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 128, 128);
        const tex = new THREE.CanvasTexture(canvas);
        tex.needsUpdate = true;
        contactShadowTexture = tex;
        return tex;
    } catch {
        return null;
    }
}

const CONTACT_SHADOW_SKIP = new Set([
    'door', 'window', 'light', 'switch', 'outlet', 'rug', 'fan', 'wallSegment',
    'ceilingLight', 'pendantLight', 'trackLight', 'wallLight', 'wallAc', 'rangeHood',
    'wallArt', 'wallTv', 'wallCabinet', 'towelRack', 'boxLight',
    'pictureRail', 'sofaFeatureWall', 'artFeatureWall',
]);

function attachFurnitureContactShadow(THREE, group, fix) {
    const cat = fix.displayCategory || group.userData.lp3dModelKind;
    if (CONTACT_SHADOW_SKIP.has(cat)) return;
    if (cat === 'mirror' && /鏡櫃/.test(String(fix.name || fix.label || ''))) return;
    const map = getContactShadowTexture(THREE);
    const mat = new THREE.MeshBasicMaterial({
        map: map || null,
        color: map ? 0xffffff : 0x3e3026,
        transparent: true,
        opacity: map ? 0.9 : 0.18,
        depthWrite: false,
    });
    const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.max(12, fix.widthCm * 1.18), Math.max(12, fix.depthCm * 1.18)),
        mat,
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.25;
    mesh.renderOrder = 1;
    mesh.userData.lp3dContactShadow = true;
    group.add(mesh);
}

function addCabinetLedStrips(group, THREE, w, h, d, base, toeH, bodyH) {
    const led = makePbrMaterial(THREE, {
        color: 0xffe2b0,
        roughness: 0.22,
        emissive: 0xffc078,
        emissiveIntensity: 4.2,
    });
    led.toneMapped = false;
    const glow = makePbrMaterial(THREE, {
        color: 0xffe0b8,
        roughness: 0.7,
        emissive: 0xffc48a,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
    });
    const shelves = Math.max(2, Math.min(4, Math.round(bodyH / 42)));
    for (let i = 1; i <= shelves; i += 1) {
        const y = base + toeH + (bodyH * i) / (shelves + 1);
        addBox(group, THREE, w - 10, 1.4, 2.2, led, y - 1.6, d / 2 - 4.2);
        addBox(group, THREE, w - 14, 6.5, d * 0.36, glow, y - 4.2, d * 0.08);
    }
    const lamp = new THREE.PointLight(0xffc48a, 1.55, Math.max(180, h * 1.05), 1.45);
    lamp.position.set(0, base + toeH + bodyH * 0.58, d * 0.08);
    lamp.userData.lp3dCabinetLed = true;
    group.add(lamp);
}

function addPaneledCabinet(group, THREE, w, h, d, base, opts = {}) {
    const toeH = (opts.floating || opts.noToe) ? 0 : 9;
    const topH = opts.counter ? 3.2 : 2.4;
    const bodyH = Math.max(12, h - toeH - topH);
    const finish = opts.finish || 'oak';
    const style = opts.cabinetStyle || 'champagne';
    const carcassMat = makeWoodMaterial(THREE, false, finish === 'oak' ? 'walnut' : finish);
    const doorMat = makeWoodMaterial(THREE, true, finish);
    const reveal = makePbrMaterial(THREE, { color: 0x241c18, roughness: 0.86, metalness: 0.02 });
    const carcassD = Math.max(8, d - 2.4);
    const glassWallClear = 0.8;
    const carcassZ = style === 'glass'
        ? (-d / 2 + glassWallClear) + carcassD / 2
        : -0.35;
    const carcassFront = carcassZ + carcassD / 2;
    const carcassRear = carcassZ - carcassD / 2;
    if (!opts.floating && !opts.noToe) {
        const toe = addBox(group, THREE, Math.max(8, w - 7), toeH, Math.max(6, carcassD - 7), reveal, base, carcassZ - 3.2);
        toe.userData.lp3dCabinetBody = true;
    } else if (opts.floating) {
        const glow = makePbrMaterial(THREE, {
            color: 0xffe2b0, roughness: 0.3, emissive: 0xffc078, emissiveIntensity: 1.4,
        });
        addBox(group, THREE, w - 10, 1.0, 1.4, glow, base + 1.2, d / 2 - 4);
    }
    const sideT = 1.8;
    const backT = 1.6;
    const backInset = 1.0;
    const backZ = carcassRear + backInset + backT / 2;
    const topBottom = base + h - topH;
    const carcassH = Math.max(8, topBottom - (base + toeH) - 0.45);
    const backH = Math.max(6, carcassH - 0.8);
    const back = addBox(group, THREE, w - sideT * 2 - 0.8, backH, backT, carcassMat, base + toeH + 0.35, backZ);
    back.userData.lp3dCabinetBody = true;
    back.userData.lp3dCabinetBack = true;
    const left = addBoxAt(group, THREE, sideT, carcassH, carcassD, carcassMat, -w / 2 + sideT / 2, base + toeH, carcassZ);
    left.userData.lp3dCabinetBody = true;
    const right = addBoxAt(group, THREE, sideT, carcassH, carcassD, carcassMat, w / 2 - sideT / 2, base + toeH, carcassZ);
    right.userData.lp3dCabinetBody = true;
    const backFront = backZ + backT / 2;
    const bottomRear = backFront + 0.8;
    const bottomFront = carcassFront - 1.2;
    const bottomD = Math.max(6, bottomFront - bottomRear);
    const bottomZ = (bottomFront + bottomRear) / 2;
    const bottom = addBox(group, THREE, w - sideT * 2 - 1.0, 1.6, bottomD, carcassMat, base + toeH + 0.3, bottomZ);
    bottom.userData.lp3dCabinetBody = true;
    const topDepth = style === 'glass' ? Math.max(8, d - 1.6) : d + (opts.overhang || 1.6);
    const topZ = style === 'glass' ? (-d / 2 + glassWallClear) + topDepth / 2 : 0;
    const top = addBox(
        group, THREE, w + (opts.overhang || 1.6), topH, topDepth,
        opts.counterMat || makeWoodMaterial(THREE, true, finish),
        topBottom, topZ,
    );
    top.userData.lp3dCabinetTop = true;
    if (h > 170) {
        const crownH = 1.0;
        const crownDepth = Math.max(8, topDepth - 2.8);
        const crownZ = topZ - 0.2;
        const crown = addBox(
            group, THREE, Math.max(8, w - 3.2), crownH, crownDepth, reveal,
            topBottom - 0.28 - crownH, crownZ,
        );
        crown.userData.lp3dCabinetReveal = true;
    }

    const doorCount = opts.doors ?? doorCountForWidth(w);
    const gap = 0.28;
    const doorW = Math.max(8, (w - gap * (doorCount + 1)) / Math.max(doorCount, 1));
    const doorT = 1.6;
    const doorZ = carcassFront + 0.85 + doorT / 2;
    const aluminum = makePbrMaterial(THREE, { color: 0x1c242c, roughness: 0.28, metalness: 0.82 });
    const smoked = makeCabinetGlassMaterial(THREE);
    const shelfMat = makeWoodMaterial(THREE, true, finish === 'white' || finish === 'gray' ? 'oak' : finish);
    const glassShelfYs = [];
    const tallSplit = h > 168 && doorCount > 0 && !opts.drawers;
    const lowerH = tallSplit ? Math.min(78, bodyH * 0.38) : Math.max(8, bodyH - 1.2);
    const upperH = tallSplit ? Math.max(8, bodyH - lowerH - gap - 1.2) : 0;

    const addSolidDoor = (x, y, dw, dh) => {
        const panel = addBoxAt(group, THREE, dw, dh, doorT, doorMat, x, y, doorZ);
        panel.userData.lp3dCabinetDoor = true;
        const inset = addBoxAt(group, THREE, Math.max(4, dw - 1.6), Math.max(4, dh - 1.6), 0.35, doorMat, x, y + 0.8, doorZ + doorT / 2 + 0.28);
        inset.userData.lp3dCabinetDoor = true;
    };

    const addGlassDoor = (x, y, dw, dh) => {
        const frameT = 2.3;
        const rail = (yy) => {
            const mesh = addBoxAt(group, THREE, dw, frameT, doorT, aluminum, x, yy, doorZ);
            mesh.userData.lp3dCabinetFrame = true;
        };
        rail(y);
        rail(y + dh - frameT);
        const stileH = Math.max(4, dh - frameT * 2 - 0.8);
        const stileY = y + frameT + 0.4;
        const leftStile = addBoxAt(group, THREE, frameT, stileH, doorT, aluminum, x - dw / 2 + frameT / 2, stileY, doorZ);
        const rightStile = addBoxAt(group, THREE, frameT, stileH, doorT, aluminum, x + dw / 2 - frameT / 2, stileY, doorZ);
        leftStile.userData.lp3dCabinetFrame = true;
        rightStile.userData.lp3dCabinetFrame = true;
        const glassClear = 1.2;
        const glassT = 0.5;
        const glass = addBoxAt(
            group, THREE,
            Math.max(4, dw - (frameT + glassClear) * 2),
            Math.max(4, dh - (frameT + glassClear) * 2),
            glassT, smoked, x, y + frameT + glassClear,
            doorZ + doorT / 2 + 1.2 + glassT / 2,
        );
        glass.userData.lp3dCabinetDoor = true;
        glass.userData.lp3dGlassPane = true;
        glass.castShadow = false;
        glass.renderOrder = 3;
    };

    const placeHandle = (x, y, dw, index, count, vertical) => {
        if (style === 'slat') return;
        const handleX = count === 1 ? x + dw * 0.32 : x + (index < count / 2 ? dw * 0.34 : -dw * 0.34);
        const glassFront = doorZ + doorT / 2 + 1.2 + 0.5;
        const handleZ = style === 'glass'
            ? glassFront + 2.7
            : doorZ + doorT / 2 + (style === 'push' ? 0.55 : 1.15);
        addHandle(group, THREE, handleX, y, handleZ, vertical, style === 'glass' ? 'glass' : style);
    };

    if (style !== 'glass' && doorCount > 0) {
        const revealZ = doorZ - doorT / 2 - 0.45;
        const backing = addBox(group, THREE, w - 2.4, Math.max(8, bodyH - 0.6), 0.45, reveal, base + toeH + 0.3, revealZ);
        backing.userData.lp3dCabinetDoor = true;
    }
    if (doorCount <= 0) {
        const shelves = Math.max(3, Math.min(5, Math.round(bodyH / 36)));
        for (let i = 1; i <= shelves; i += 1) {
            const shelfY = base + toeH + (bodyH * i) / (shelves + 1);
            const shelf = addBox(group, THREE, w - 8, 1.6, Math.max(10, carcassD - 8), shelfMat, shelfY, carcassZ - 0.6);
            shelf.userData.lp3dGlassShelf = true;
            glassShelfYs.push(shelfY);
            addBox(group, THREE, w - 8.4, 0.35, 0.4, carcassMat, shelfY + 1.6, carcassZ + Math.max(10, carcassD - 8) / 2 - 0.8);
        }
        addCabinetDecor(group, THREE, w, d, glassShelfYs, carcassZ, false);
    } else if (opts.drawers && opts.openBay) {
        const bayW = Math.min(52, Math.max(28, w * 0.3));
        const sideW = Math.max(18, (w - bayW - gap * 4) / 2);
        const rows = Math.max(2, Math.min(3, Math.round(bodyH / 16)));
        const dh = (bodyH - gap * (rows + 1)) / rows;
        [-1, 1].forEach((side) => {
            const x = side * (bayW / 2 + gap + sideW / 2);
            for (let r = 0; r < rows; r += 1) {
                const y = base + toeH + gap + r * (dh + gap);
                addSolidDoor(x, y, sideW, dh);
                placeHandle(x, y + dh * 0.5, sideW, 0, 1, false);
            }
        });
        const bayH = Math.max(10, bodyH - 4);
        const bayBack = addBox(group, THREE, bayW - 1.2, bayH, 0.8, reveal, base + toeH + 2, carcassFront - 1.6);
        bayBack.userData.lp3dCabinetDoor = true;
        addBox(group, THREE, bayW - 4, 1.4, Math.max(8, carcassD - 10), shelfMat, base + toeH + bayH * 0.42, carcassZ - 0.4);
        const led = makePbrMaterial(THREE, { color: 0xffe2b0, roughness: 0.28, emissive: 0xffc078, emissiveIntensity: 1.7 });
        addBox(group, THREE, bayW - 6, 0.9, 1.2, led, base + toeH + bayH - 2.2, carcassFront - 2.4);
        addBox(group, THREE, Math.min(20, bayW - 10), 3.6, 7, makePbrMaterial(THREE, { color: 0x1f2933, roughness: 0.42 }), base + toeH + 4.2, carcassZ + 1.2);
    } else if (opts.drawers) {
        const rows = Math.max(2, Math.min(4, Math.round(bodyH / 18)));
        const dh = (bodyH - gap * (rows + 1)) / rows;
        for (let r = 0; r < rows; r += 1) {
            const y = base + toeH + gap + r * (dh + gap);
            addSolidDoor(0, y, w - gap * 2, dh);
            placeHandle(0, y + dh * 0.5, w - gap * 2, 0, 1, false);
        }
    } else {
        const rows = tallSplit ? 2 : 1;
        for (let row = 0; row < rows; row += 1) {
            const dh = row === 0 ? lowerH : upperH;
            const y = base + toeH + 0.6 + (row === 0 ? 0 : lowerH + gap);
            for (let i = 0; i < doorCount; i += 1) {
                const x = -w / 2 + gap + doorW / 2 + i * (doorW + gap);
                if (style === 'glass') addGlassDoor(x, y, doorW, dh);
                else if (style === 'slat') {
                    const backing = addBoxAt(group, THREE, doorW, dh, 0.7, reveal, x, y, doorZ - 0.35);
                    backing.userData.lp3dCabinetDoor = true;
                    const slatCount = Math.max(5, Math.round(doorW / 4.2));
                    const slatW = Math.max(1.4, (doorW - 1.2) / slatCount - 0.35);
                    for (let s = 0; s < slatCount; s += 1) {
                        const sx = x - doorW / 2 + 0.7 + slatW / 2 + s * (slatW + 0.35);
                        const slat = addBoxAt(group, THREE, slatW, dh - 0.6, 1.15, doorMat, sx, y + 0.3, doorZ + 0.35);
                        slat.userData.lp3dCabinetDoor = true;
                    }
                } else addSolidDoor(x, y, doorW, dh);
                placeHandle(x, y + dh * 0.5, doorW, i, doorCount, dh > 70);
            }
        }
        if (style === 'glass') {
            const linerT = 0.6;
            const linerZ = backZ + backT / 2 + 1.0 + linerT / 2;
            addBox(group, THREE, w - 10, bodyH - 8, linerT, makePbrMaterial(THREE, { color: 0x3b2a22, roughness: 0.78 }), base + toeH + 3.2, linerZ);
            const shelfD = Math.max(12, carcassD - 12);
            const shelfZ = carcassZ - 1.2;
            const shelfT = 2.2;
            [0.34, 0.62].forEach((t) => {
                const shelfY = base + toeH + bodyH * t;
                glassShelfYs.push(shelfY);
                const shelf = addBox(group, THREE, w - 10, shelfT, shelfD, shelfMat, shelfY, shelfZ);
                shelf.userData.lp3dGlassShelf = true;
                addBox(group, THREE, w - 10.4, 0.4, 0.45, carcassMat, shelfY + shelfT, shelfZ + shelfD / 2 - 0.3);
            });
            if (w > 70) {
                addBoxAt(group, THREE, 1.5, bodyH - 10, shelfD - 1, carcassMat, 0, base + toeH + 3, shelfZ);
            }
            addCabinetDecor(group, THREE, w, d, glassShelfYs, carcassZ, /衣/.test(String(opts.name || '')));
        }
    }
    if (opts.cabinetLed && (style === 'glass' || doorCount <= 0)) {
        addGlassCabinetLedStrips(group, THREE, w, d, glassShelfYs, carcassZ);
    } else if (opts.cabinetLed) {
        addCabinetLedStrips(group, THREE, w, h, d, base, toeH, bodyH);
    }
    return { toeH, bodyH, topH };
}

function addCabinetDecor(group, THREE, w, d, shelfYs, carcassZ, wardrobe) {
    if (!shelfYs.length) return;
    const shelfT = 2.2;
    if (wardrobe) {
        addBox(group, THREE, Math.max(16, w - 22), 1.1, 1.1, makeMetalMaterial(THREE, 0xc5c9ce), shelfYs[shelfYs.length - 1] + 16, carcassZ - 0.2);
        [-0.22, 0, 0.22].forEach((t, i) => {
            addBoxAt(group, THREE, 8, 22, 3.2, makePbrMaterial(THREE, { color: i === 1 ? 0xd6c2a8 : 0x8d9aa6, roughness: 0.78 }), t * w, shelfYs[shelfYs.length - 1] - 8, carcassZ - 1.2);
        });
        return;
    }
    const bookColors = [0x8c4a3a, 0x3f5c6e, 0xc4a574, 0x6b705c];
    bookColors.forEach((color, i) => {
        addBoxAt(group, THREE, 2.2, 12 + (i % 2) * 2, 7, makePbrMaterial(THREE, { color, roughness: 0.7 }), -w * 0.28 + i * 2.6, shelfYs[0] + shelfT + 0.4, carcassZ - 1.4);
    });
    addCylinder(group, THREE, 3.2, 2.6, 11, makePbrMaterial(THREE, { color: 0xe7e1d6, roughness: 0.42 }), w * 0.22, shelfYs[Math.min(1, shelfYs.length - 1)] + shelfT + 0.4, carcassZ - 1.2);
    addBoxAt(group, THREE, 10, 6, 8, makePbrMaterial(THREE, { color: 0xd9c7a4, roughness: 0.66 }), w * 0.08, shelfYs[0] + shelfT + 0.4, carcassZ - 1.6);
}

function buildShoeCabinet(group, THREE, w, h, d, base, fix, itemName) {
    const finish = fix.finish || 'oak';
    const wood = makeWoodMaterial(THREE, true, finish);
    const reveal = makePbrMaterial(THREE, { color: 0x241c18, roughness: 0.86 });
    const led = makePbrMaterial(THREE, { color: 0xffe2b0, roughness: 0.28, emissive: 0xffc078, emissiveIntensity: 1.5 });
    const floatH = 12;
    addBox(group, THREE, w - 8, 1.1, 1.3, led, base + 2.2, d / 2 - 4);
    addBox(group, THREE, w - 6, 2.2, d - 4, reveal, base + floatH, -0.4);
    const nicheH = Math.max(16, h * 0.22);
    const upperH = Math.max(28, h - floatH - nicheH - 8);
    addPaneledCabinet(group, THREE, w, upperH, d, base + floatH + nicheH, {
        finish,
        cabinetStyle: fix.cabinetStyle,
        cabinetLed: false,
        name: itemName,
        noToe: true,
    });
    addBox(group, THREE, w - 4, nicheH, 1.4, wood, base + floatH + 1, -d / 2 + 1.6);
    addBoxAt(group, THREE, 1.8, nicheH, d - 3, wood, -w / 2 + 1.2, base + floatH, -0.2);
    addBoxAt(group, THREE, 1.8, nicheH, d - 3, wood, w / 2 - 1.2, base + floatH, -0.2);
    addBox(group, THREE, w - 8, 1.4, d - 8, wood, base + floatH + nicheH - 1.6, 0);
    addBox(group, THREE, w - 12, 1.0, 1.2, led, base + floatH + nicheH - 3.2, d / 2 - 5);
    addBoxAt(group, THREE, 16, 6, 8, makePbrMaterial(THREE, { color: 0xd6c2a8, roughness: 0.7 }), -w * 0.18, base + 3.2, 2);
    addBoxAt(group, THREE, 16, 6, 8, makePbrMaterial(THREE, { color: 0x8d9aa6, roughness: 0.7 }), w * 0.16, base + 3.2, 2);
    if (fix.cabinetLed) {
        const lamp = new THREE.PointLight(0xffc48a, 0.9, 140, 1.5);
        lamp.position.set(0, base + floatH + nicheH * 0.6, 0);
        lamp.userData.lp3dCabinetLed = true;
        group.add(lamp);
    }
}

function buildSideboardCabinet(group, THREE, w, h, d, base, fix) {
    const finish = fix.finish || 'oak';
    const lowerH = Math.max(36, h * 0.46);
    const nicheH = Math.max(18, h * 0.22);
    addPaneledCabinet(group, THREE, w, lowerH, d, base, {
        drawers: true,
        counter: true,
        counterMat: makeMarbleMaterial(THREE),
        finish,
        cabinetStyle: fix.cabinetStyle === 'glass' ? 'champagne' : (fix.cabinetStyle || 'champagne'),
        cabinetLed: false,
    });
    const wood = makeWoodMaterial(THREE, true, finish);
    const led = makePbrMaterial(THREE, { color: 0xffe2b0, roughness: 0.28, emissive: 0xffc078, emissiveIntensity: 1.45 });
    addBox(group, THREE, w - 4, nicheH, 1.4, wood, base + lowerH, -d / 2 + 1.5);
    addBox(group, THREE, w - 10, 1.0, 1.2, led, base + lowerH + nicheH - 2.4, d / 2 - 4.5);
    addBoxAt(group, THREE, 8, 5, 0.6, makePbrMaterial(THREE, { color: 0xf8fafc, roughness: 0.4 }), w * 0.28, base + lowerH + 6, -d / 2 + 2.4);
    const upperH = Math.max(24, h - lowerH - nicheH);
    addPaneledCabinet(group, THREE, w, upperH, Math.max(24, d - 6), base + lowerH + nicheH, {
        finish,
        cabinetStyle: fix.cabinetStyle || 'glass',
        cabinetLed: fix.cabinetLed !== false,
        name: '餐邊櫃',
        noToe: true,
    });
}

function addGlassCabinetLedStrips(group, THREE, w, d, shelfYs, carcassZ) {
    const led = makePbrMaterial(THREE, {
        color: 0xffe2b0,
        roughness: 0.22,
        emissive: 0xffc078,
        emissiveIntensity: 6.4,
    });
    led.toneMapped = false;
    shelfYs.forEach((shelfY) => {
        // 燈條完全落在層板下方，前後緣都縮在層板範圍內，避免共面
        const strip = addBox(group, THREE, w - 16, 1.1, 1.5, led, shelfY - 2.1, carcassZ - 0.4);
        strip.userData.lp3dCabinetLed = true;
    });
    const lamp = new THREE.PointLight(0xffc48a, 1.35, Math.max(160, d * 4), 1.45);
    lamp.position.set(0, (shelfYs[0] || 80) + 8, carcassZ);
    lamp.userData.lp3dCabinetLed = true;
    group.add(lamp);
}

/**
 * 俯視貼地門／窗標記（立體 mesh 在斜視／walk 時顯示）
 * @param {typeof import('three')} THREE
 * @param {THREE.Group} group
 * @param {{ displayCategory?: string, widthCm: number, depthCm: number }} fix
 */
export function attachDoorWindowPlanMarker(THREE, group, fix) {
    const cat = fix.displayCategory;
    if (cat !== 'door' && cat !== 'window') return;
    const w = fix.widthCm;
    const d = fix.depthCm;
    const color = LP_3D_CATEGORY_COLORS[cat] ?? LP_3D_CATEGORY_COLORS.door;
    const material = new THREE.MeshBasicMaterial({
        color,
        transparent: cat === 'window',
        opacity: cat === 'window' ? 0.55 : 0.92,
    });
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.92, 1.8, Math.max(d, 6)),
        material,
    );
    mesh.position.set(0, 1.0, 0);
    mesh.renderOrder = 7;
    mesh.visible = false;
    mesh.userData.lp3dPlanMarker = true;
    group.add(mesh);
}

const FINISH_TINT_SKIP = new Set([
    'plant', 'light', 'floorLamp', 'pendantLight', 'ceilingLight', 'trackLight', 'wallLight',
    'tv', 'wallTv', 'fridge', 'washer', 'stackedWasher', 'appliance', 'cooktop', 'rangeHood',
    'wallAc', 'fan', 'switch', 'outlet', 'toilet', 'basin', 'bathtub', 'shower', 'bathroom',
    'dishwasher', 'oven', 'microwave', 'waterDispenser', 'dehumidifier', 'robotVac', 'dryer',
    'glassScreen', 'frostedSlider', 'glassCabinet', 'boxLight', 'monitor',
    'pictureRail', 'sofaFeatureWall', 'artFeatureWall',
]);

const WALL_SPECIAL_FINISH = new Set([
    'art', 'plaster', 'microcement', 'travertine', 'slat', 'warm', 'stone',
    'artMilkTea', 'artConcrete', 'artMicro', 'artSage', 'artMist',
]);

export function fixtureFinishTintAllowed(displayCategory, finish) {
    return !!finish && !FINISH_TINT_SKIP.has(displayCategory || '') && !WALL_SPECIAL_FINISH.has(finish);
}

function materialList(material) {
    if (!material) return [];
    return Array.isArray(material) ? material : [material];
}

function shouldTintFinishMaterial(mat) {
    if (!mat?.color) return false;
    if ((mat.metalness || 0) > 0.35) return false;
    if (mat.transparent && (mat.opacity ?? 1) < 0.72) return false;
    const emissiveLit = !!(mat.emissive && mat.emissive.getHex() !== 0 && (mat.emissiveIntensity || 0) > 0.2);
    if (emissiveLit) return false;
    const hex = mat.color.getHex();
    if (hex <= 0x2c2c2c) return false;
    return true;
}

/**
 * 把程式模型或 GLB 的布料／木作／烤漆面改成右側色塊顏色。
 * GLB 快取會共用材質，所以載入後的模型要先 clone。
 */
export function applyFinishToObject3D(THREE, root, finish, options = {}) {
    if (!root || !finish) return root;
    const palette = fixtureFinishPalette(finish);
    const cloneMaterials = !!options.cloneMaterials;
    root.traverse((obj) => {
        if (!obj.isMesh || obj.userData?.lp3dContactShadow) return;
        const mats = materialList(obj.material);
        if (!mats.length) return;
        const next = mats.map((mat) => {
            const target = cloneMaterials && mat?.clone ? mat.clone() : mat;
            if (!shouldTintFinishMaterial(target)) return target;
            const fabric = (target.roughness || 0) >= 0.74;
            target.color.setHex(fabric ? palette.fabric : palette.wood);
            target.userData = target.userData || {};
            target.userData.lp3dFinishTint = finish;
            target.needsUpdate = true;
            return target;
        });
        obj.material = Array.isArray(obj.material) ? next : next[0];
    });
    root.userData.lp3dFinishTint = finish;
    return root;
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} fix — descriptor fixture（含 displayCategory）
 */
export function buildFixtureMeshGroup(THREE, fix) {
    const group = buildFixtureModelGroup(THREE, fix);
    const finish = fix?.finish || '';
    const cat = fix?.displayCategory || '';
    if (finish && !FINISH_TINT_SKIP.has(cat) && !WALL_SPECIAL_FINISH.has(finish)) {
        applyFinishToObject3D(THREE, group, finish);
    }
    if (fix?.displayCategory !== 'ceilingBeam') attachFurnitureContactShadow(THREE, group, fix);
    return group;
}

function buildSakuraE8891(group, THREE, w, h, d, base) {
    const shell = makePbrMaterial(THREE, { color: 0x1a1d22, roughness: 0.62, metalness: 0.38 });
    const glass = makePbrMaterial(THREE, {
        color: 0x0b1220,
        roughness: 0.08,
        metalness: 0.22,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
    });
    const cavity = makePbrMaterial(THREE, { color: 0x111827, roughness: 0.7, metalness: 0.15 });
    const rail = makeMetalMaterial(THREE, 0x9ca3af);
    const chrome = makeMetalMaterial(THREE, 0xd6d3d1);
    const panel = makePbrMaterial(THREE, { color: 0x05070b, roughness: 0.18, metalness: 0.45 });
    const amber = makePbrMaterial(THREE, { color: 0xf59e0b, roughness: 0.3, metalness: 0.1 });
    addBox(group, THREE, w, h, d - 1.2, shell, base, -0.4);
    addBox(group, THREE, w - 8, h - 16, d - 10, cavity, base + 6, -1.2);
    addBoxAt(group, THREE, w - 14, 0.7, 1.1, rail, 0, base + 16, d / 2 - 8);
    addBoxAt(group, THREE, w - 14, 0.7, 1.1, rail, 0, base + 24, d / 2 - 8);
    const door = addBox(group, THREE, w - 3, h - 12, 1.1, glass, base + 3, d / 2 - 0.4);
    door.renderOrder = 4;
    addBox(group, THREE, w - 2, 8.5, 1.4, panel, base + h - 9.2, d / 2 - 0.2);
    addBoxAt(group, THREE, 16, 1.6, 0.4, amber, -10, base + h - 5.4, d / 2 + 0.6);
    addBoxAt(group, THREE, 3.2, 1.6, 0.4, amber, 8, base + h - 5.4, d / 2 + 0.6);
    addBoxAt(group, THREE, 3.2, 1.6, 0.4, amber, 13, base + h - 5.4, d / 2 + 0.6);
    addBox(group, THREE, w * 0.72, 1.5, 2.2, chrome, base + h - 14, d / 2 + 1.1);
    addBox(group, THREE, 18, 1.1, 0.35, makePbrMaterial(THREE, { color: 0xe5e7eb, roughness: 0.4, metalness: 0.5 }), base + 1.4, d / 2 + 0.2);
}

function buildSakuraE3625A(group, THREE, w, h, d, base) {
    const steel = makeMetalMaterial(THREE, 0xd6d3d1);
    const dark = makePbrMaterial(THREE, { color: 0x111827, roughness: 0.22, metalness: 0.28 });
    const glass = makePbrMaterial(THREE, {
        color: 0x0f172a,
        roughness: 0.1,
        metalness: 0.2,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
    });
    const tray = makeMetalMaterial(THREE, 0xe5e7eb);
    const led = makePbrMaterial(THREE, { color: 0x22c55e, roughness: 0.25, metalness: 0.1 });
    addBox(group, THREE, w, h, d - 1.4, steel, base, -0.5);
    addBox(group, THREE, w - 6, h - 8, d - 8, dark, base + 3, -1);
    addBox(group, THREE, w - 12, 1.4, d - 16, tray, base + 10, 0);
    const door = addBox(group, THREE, w - 4, h - 10, 1.1, glass, base + 3, d / 2 - 0.3);
    door.renderOrder = 4;
    addBox(group, THREE, w - 2, 5.5, 1.6, steel, base + h - 6, d / 2 - 0.1);
    addBox(group, THREE, w * 0.42, 1.1, 1.2, dark, base + h - 3.2, d / 2 + 0.5);
    addBoxAt(group, THREE, 2.2, 2.2, 0.6, led, w / 2 - 6, base + h - 3.4, d / 2 + 0.7);
}

function defaultFeatureStyle(name, explicit) {
    if (explicit) return explicit;
    const n = String(name || '');
    if (/法式|線板/.test(n)) return 'french';
    if (/木皮|鍍鈦|金屬收邊/.test(n)) return 'veneer';
    if (/半腰|護牆/.test(n)) return 'wainscot';
    if (/藝術塗料造型牆/.test(n)) return 'artPanel';
    return 'artSlat';
}

function buildPictureRail(group, THREE, w, h, d, base, fix) {
    const color = fix.railColor || 'white';
    const metal = color === 'black'
        ? makeMetalMaterial(THREE, 0x2a2d31)
        : color === 'champagne'
            ? makeBrassMaterial(THREE)
            : makeMetalMaterial(THREE, 0xf4f1ea);
    const wire = makeMetalMaterial(THREE, 0xc5c9ce);
    const railH = 2.2;
    const railD = Math.max(1.6, Math.min(2.4, d * 0.45));
    const railY = base + h - railH;
    addBox(group, THREE, w, railH, railD, metal, railY, 0);
    addBox(group, THREE, 1.4, railH - 0.4, railD + 0.5, metal, railY + 0.15, 0.15);
    addBoxAt(group, THREE, 1.8, railH + 0.35, railD + 0.45, metal, -w / 2 - 0.35, railY - 0.12, 0.12);
    addBoxAt(group, THREE, 1.8, railH + 0.35, railD + 0.45, metal, w / 2 + 0.35, railY - 0.12, 0.12);
    const drops = w > 160 ? [-0.32, 0, 0.32] : [-0.28, 0.28];
    const hangY = base + Math.max(36, h * 0.42);
    drops.forEach((t) => {
        const x = t * w;
        const wireH = Math.max(24, h - railH - 8);
        addCylinder(group, THREE, 0.32, 0.32, wireH, wire, x, base + 8, d / 2 + 1.1);
        addBoxAt(group, THREE, 1.8, 1.2, 1.2, metal, x, railY - 1.5, d / 2 + 0.8);
        addBoxAt(group, THREE, 2.4, 3.2, 0.9, metal, x, hangY + 30, d / 2 + 1.2);
        addBoxAt(group, THREE, 0.9, 2.0, 2.0, metal, x, hangY + 28.4, d / 2 + 1.8);
    });
    const art = makePbrMaterial(THREE, { color: 0xd7c4a4, roughness: 0.62 });
    const frame = makeWoodMaterial(THREE, false, 'walnut');
    addBoxAt(group, THREE, Math.min(46, w * 0.24), 34, 1.5, frame, 0, hangY, d / 2 + 2.2);
    addBoxAt(group, THREE, Math.min(40, w * 0.2), 28, 0.6, art, 0, hangY + 3, d / 2 + 3.0);
}

function buildSofaFeatureWall(group, THREE, w, h, d, base, fix, itemName) {
    const style = defaultFeatureStyle(itemName, fix.featureStyle);
    const paint = makeArtPaintMaterial(THREE, fix.artPaint || 'artMilkTea');
    const cream = makePbrMaterial(THREE, { color: 0xf3efe6, roughness: 0.58, metalness: 0.02 });
    const milk = makePbrMaterial(THREE, { color: 0xe7d7c4, roughness: 0.56, metalness: 0.02 });
    const oak = makeWoodMaterial(THREE, true, 'oak');
    const walnut = makeWoodMaterial(THREE, false, 'walnut');
    const titanium = makeMetalMaterial(THREE, 0xc6b48a);
    const blackTi = makeMetalMaterial(THREE, 0x2c3136);
    const glow = makePbrMaterial(THREE, {
        color: 0xffe2b0,
        roughness: 0.34,
        emissive: 0xffc078,
        emissiveIntensity: 1.15,
    });
    const depth = Math.max(4, Math.min(8, d));
    const faceZ = depth * 0.18;
    addBox(group, THREE, w, h, Math.max(2.4, depth * 0.55), paint, base, -depth * 0.12);

    if (style === 'artPanel') {
        addBox(group, THREE, w - 8, h - 10, 0.7, paint, base + 5, faceZ);
        addBox(group, THREE, w - 16, 1.1, 1.2, glow, base + 3.2, faceZ + 0.8);
        addBox(group, THREE, w - 16, 1.1, 1.2, glow, base + h - 5.2, faceZ + 0.8);
        return;
    }

    if (style === 'french') {
        addBox(group, THREE, w - 4, h - 4, 0.6, cream, base + 2, faceZ);
        const frames = [
            [-w * 0.24, w * 0.42],
            [w * 0.24, w * 0.42],
        ];
        frames.forEach(([cx, fw]) => {
            const fh = h * 0.72;
            const fy = base + h * 0.14;
            addBoxAt(group, THREE, fw, 2.2, 1.1, milk, cx, fy + fh - 2.2, faceZ + 0.7);
            addBoxAt(group, THREE, fw, 2.2, 1.1, milk, cx, fy, faceZ + 0.7);
            addBoxAt(group, THREE, 2.2, fh - 5.2, 0.85, milk, cx - fw / 2 + 1.1, fy + 2.6, faceZ + 0.95);
            addBoxAt(group, THREE, 2.2, fh - 5.2, 0.85, milk, cx + fw / 2 - 1.1, fy + 2.6, faceZ + 0.95);
            addBoxAt(group, THREE, fw - 10, 1.4, 0.8, cream, cx, fy + fh * 0.5, faceZ + 1.15);
        });
        addBox(group, THREE, w - 10, 2.4, 1.2, milk, base + h - 6, faceZ + 0.55);
        addBox(group, THREE, w - 10, 2.4, 1.2, milk, base + 3.2, faceZ + 0.55);
        return;
    }

    if (style === 'veneer') {
        const panelW = (w - 10) / 3;
        for (let i = 0; i < 3; i += 1) {
            const x = -w / 2 + 5 + panelW / 2 + i * panelW;
            addBoxAt(group, THREE, panelW - 1.4, h - 8, 0.8, i === 1 ? walnut : oak, x, base + 4, faceZ);
        }
        [-1, 1].forEach((side) => {
            addBoxAt(group, THREE, 1.1, h - 10, 1.0, side < 0 ? titanium : blackTi, side * (w / 2 - 3.2), base + 5, faceZ + 0.7);
        });
        addBoxAt(group, THREE, 1.0, h - 12, 0.9, titanium, -panelW / 2, base + 6, faceZ + 0.85);
        addBoxAt(group, THREE, 1.0, h - 12, 0.9, titanium, panelW / 2, base + 6, faceZ + 0.85);
        addBox(group, THREE, w - 12, 1.1, 1.2, glow, base + h - 4.4, faceZ + 1.0);
        addBox(group, THREE, w - 12, 1.1, 1.2, glow, base + 2.4, faceZ + 1.0);
        return;
    }

    if (style === 'wainscot') {
        const dado = Math.min(118, h * 0.42);
        addBox(group, THREE, w - 6, h - dado - 6, 0.7, paint, base + dado + 3, faceZ);
        addBox(group, THREE, w - 4, dado, 0.8, oak, base + 2, faceZ + 0.15);
        const count = Math.max(8, Math.floor((w - 16) / 7.2));
        const slatW = 2.4;
        const gap = ((w - 16) - count * slatW) / Math.max(1, count - 1);
        for (let i = 0; i < count; i += 1) {
            const x = -w / 2 + 8 + slatW / 2 + i * (slatW + gap);
            addBoxAt(group, THREE, slatW, dado - 8, 1.3, walnut, x, base + 6, faceZ + 0.85);
        }
        addBox(group, THREE, w - 6, 2.2, 1.4, oak, base + dado, faceZ + 0.7);
        addCylinder(group, THREE, 8, 8, 2.2, oak, -w / 2 + 10, base + dado - 2, faceZ + 0.4);
        addCylinder(group, THREE, 8, 8, 2.2, oak, w / 2 - 10, base + dado - 2, faceZ + 0.4);
        addBox(group, THREE, w - 14, 1.1, 1.2, glow, base + dado + 2.6, faceZ + 1.05);
        return;
    }

    const slatZone = Math.min(w * 0.34, 110);
    addBox(group, THREE, w - slatZone - 8, h - 10, 0.7, paint, base + 5, faceZ);
    addBoxAt(group, THREE, slatZone - 4, h - 8, 0.7, walnut, -w / 2 + slatZone / 2 + 2, base + 4, faceZ + 0.1);
    const slatCount = Math.max(6, Math.floor((slatZone - 10) / 6.4));
    for (let i = 0; i < slatCount; i += 1) {
        const x = -w / 2 + 8 + i * 6.4;
        addBoxAt(group, THREE, 2.6, h - 14, 1.35, oak, x, base + 7, faceZ + 0.9);
    }
    addBoxAt(group, THREE, 1.2, h - 16, 1.2, glow, -w / 2 + slatZone + 1.5, base + 8, faceZ + 1.05);
    addBox(group, THREE, w - 14, 1.1, 1.2, glow, base + h - 4.6, faceZ + 1.0);
    addBox(group, THREE, w - 14, 1.1, 1.2, glow, base + 2.6, faceZ + 1.0);
}

function buildFixtureModelGroup(THREE, fix) {
    const group = new THREE.Group();
    const cat = fix.displayCategory || 'cabinet';
    const w = fix.widthCm;
    const h = fix.heightCm;
    const d = fix.depthCm;
    const base = fix.baseYCm ?? fix.baseY ?? 0;
    const itemName = sanitizeFixtureDisplayName(fix.name || fix.label || '');
    group.userData.lp3dModelKind = cat;

    if (/E8891/.test(itemName)) {
        buildSakuraE8891(group, THREE, w, h, d, base);
        return group;
    }
    if (/E3625A/.test(itemName)) {
        buildSakuraE3625A(group, THREE, w, h, d, base);
        return group;
    }

    if (cat === 'door') {
        const sliding = /推拉|拉門/.test(itemName) && !/櫃/.test(itemName);
        const folding = /折疊/.test(itemName);
        const doubleLeaf = /雙開|子母/.test(itemName);
        const glassDoor = /霧玻|玻璃|黑框/.test(itemName);
        const frame = glassDoor ? makeMetalMaterial(THREE, 0x1f2933) : makeWoodMaterial(THREE, false, 'walnut');
        const leafMat = glassDoor ? makeGlassMaterial(THREE) : makeWoodMaterial(THREE, false);
        if (glassDoor) {
            leafMat.opacity = 0.42;
            leafMat.color = new THREE.Color(0xe8eef2);
            leafMat.depthWrite = false;
        }
        const jambD = Math.max(4, Math.min(d * 0.78, Math.max(4, d - 1.2)));
        addBoxAt(group, THREE, 5.2, h + 2, jambD + 1.2, frame, -w / 2 + 1.6, base, 0);
        addBoxAt(group, THREE, 5.2, h + 2, jambD + 1.2, frame, w / 2 - 1.6, base, 0);
        addBox(group, THREE, w + 3.2, 5.2, jambD + 1.2, frame, base + h - 4.4);
        if (sliding) {
            addBox(group, THREE, w - 4, 2.2, Math.max(3.2, d * 0.7), frame, base + 0.2);
            addBox(group, THREE, w - 4, 2.4, Math.max(3.2, d * 0.7), frame, base + h - 3.2);
            const panelW = Math.max(10, w * 0.56);
            const left = addBoxAt(group, THREE, panelW, h - 8, glassDoor ? 1.1 : 2.4, leafMat, -w * 0.16, base + 3.2, 1.1);
            left.userData.lp3dDoorLeaf = true;
            addBoxAt(group, THREE, panelW, h - 8, glassDoor ? 1.1 : 2.4, leafMat, w * 0.16, base + 3.2, -1.1);
            addBox(group, THREE, 1.4, h - 12, 1.6, frame, base + 5, 1.8);
            return group;
        }
        if (folding) {
            const leaves = 4;
            const leafW = Math.max(6, (w - 10) / leaves);
            for (let i = 0; i < leaves; i += 1) {
                const leaf = addBoxAt(group, THREE, leafW - 1.2, h - 8, 1.8, leafMat, -w / 2 + 6 + leafW * (i + 0.5), base + 3, (i % 2 === 0 ? 1.4 : -1.4));
                if (i === 0) leaf.userData.lp3dDoorLeaf = true;
                leaf.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.42;
            }
            return group;
        }
        const leafD = Math.min(3.2, Math.max(1.6, d * 0.24));
        if (doubleLeaf) {
            const half = Math.max(8, (w - 12) / 2);
            const left = addBoxAt(group, THREE, half, h - 6, leafD, leafMat, -half / 2 - 1, base + 0.8, 0);
            left.userData.lp3dDoorLeaf = true;
            const right = addBoxAt(group, THREE, half, h - 6, leafD, leafMat, half / 2 + 1, base + 0.8, 0);
            right.userData.lp3dDoorLeaf = true;
            addHandle(group, THREE, -4, base + h * 0.48, leafD / 2 + 1.2, false);
            addHandle(group, THREE, 4, base + h * 0.48, leafD / 2 + 1.2, false);
            return group;
        }
        const leaf = addBox(group, THREE, Math.max(8, w - 9), h - 6, leafD, leafMat, base + 0.8);
        leaf.userData.lp3dDoorLeaf = true;
        const panelMat = makeWoodMaterial(THREE, false);
        const panelT = 0.7;
        const panelZ = leafD / 2 + 0.7 + panelT / 2;
        addBox(group, THREE, Math.max(6, w * 0.52), h * 0.30, panelT, panelMat, base + h * 0.58, panelZ);
        addBox(group, THREE, Math.max(6, w * 0.52), h * 0.32, panelT, panelMat, base + h * 0.16, panelZ);
        addHandle(group, THREE, w * 0.28, base + h * 0.48, panelZ + panelT / 2 + 1.0, false);
        return group;
    }

    if (cat === 'window') {
        const floorWindow = /落地窗/.test(itemName);
        const airtight = /氣密/.test(itemName);
        const frame = airtight || floorWindow ? makeMetalMaterial(THREE, 0x334155) : makeWoodMaterial(THREE, true);
        const frameEdge = airtight || floorWindow ? makeMetalMaterial(THREE, 0x1f2933) : makeWoodMaterial(THREE, false, 'walnut');
        const glass = makeGlassMaterial(THREE);
        glass.opacity = floorWindow ? 0.38 : 0.5;
        glass.color = new THREE.Color(0xc5e4f2);
        const frameD = Math.max(4, Math.min(d * 0.72, Math.max(4, d - 1.4)));
        const mullionD = Math.min(2.8, Math.max(1.6, d * 0.28));
        const sill = floorWindow ? 2.2 : 5.2;
        addBox(group, THREE, w, sill, frameD, frameEdge, base);
        addBox(group, THREE, w, 4.2, frameD, frame, base + h - 4.2);
        addBoxAt(group, THREE, 4.2, h, frameD, frame, -w / 2 + 2.1, base, 0);
        addBoxAt(group, THREE, 4.2, h, frameD, frame, w / 2 - 2.1, base, 0);
        addBox(group, THREE, 3.2, h - 10, mullionD, frameEdge, base + 5);
        addBox(group, THREE, w - 10, 3.0, mullionD, frameEdge, base + h * 0.5);
        if (floorWindow) addBox(group, THREE, w - 10, 2.4, mullionD, frameEdge, base + h * 0.28);
        addBox(group, THREE, w - 11, h - 12, 0.9, glass, base + 6);
        const sky = makePbrMaterial(THREE, {
            color: 0xd7ecf8,
            roughness: 0.4,
            emissive: 0xb9dcff,
            emissiveIntensity: 0.55,
        });
        addBox(group, THREE, w - 12, h - 13, 0.4, sky, base + 6.4, -Math.max(1.2, frameD * 0.28));
        if (!floorWindow) {
            const sheer = makePbrMaterial(THREE, {
                color: 0xf7f1e6,
                roughness: 0.86,
                transparent: true,
                opacity: 0.38,
                depthWrite: false,
            });
            addBoxAt(group, THREE, 8, h - 8, 1.1, sheer, -w / 2 + 8, base + 4, frameD * 0.42);
            addBoxAt(group, THREE, 8, h - 8, 1.1, sheer, w / 2 - 8, base + 4, frameD * 0.42);
        }
        addBox(group, THREE, w + 2, floorWindow ? 1.6 : 2.8, Math.min(d * 0.9, frameD + 1.2), frameEdge, base - 1.2);
        return group;
    }

    if (isCurvedWallName(itemName) || cat === 'curvedCorner' || cat === 'curvedAccent' || cat === 'archway' || cat === 'curvedColumn' || cat === 'curvedHalfWall') {
        const curved = buildCurvedWallGroup(THREE, { ...fix, name: itemName });
        while (curved.children.length) group.add(curved.children[0]);
        group.userData.lp3dModelKind = cat;
        group.userData.lp3dArchway = cat === 'archway';
        return group;
    }

    if (cat === 'partition') {
        const board = makePbrMaterial(THREE, { color: 0xf4f1ea, roughness: 0.72 });
        const edge = makeWoodMaterial(THREE, false, 'oak');
        addBox(group, THREE, w, h, Math.max(4, d * 0.72), board, base);
        addBoxAt(group, THREE, 3.2, h, Math.max(4.4, d * 0.8), edge, -w / 2 + 1.6, base, 0);
        addBoxAt(group, THREE, 3.2, h, Math.max(4.4, d * 0.8), edge, w / 2 - 1.6, base, 0);
        addBox(group, THREE, w, 3.2, Math.max(4.4, d * 0.8), edge, base + h - 3.2);
        return group;
    }

    if (cat === 'tvFeatureWall') {
        const marble = makeMarbleMaterial(THREE);
        const plaster = makePlasterMaterial(THREE, 0xd9d3c7);
        const art = makePbrMaterial(THREE, { color: 0xcfc8bb, roughness: 0.92 });
        const titanium = makeMetalMaterial(THREE, 0x1f2933);
        const oak = makeWoodMaterial(THREE, true);
        const glow = makePbrMaterial(THREE, {
            color: 0xffe2b0,
            roughness: 0.38,
            emissive: 0xffd7a0,
            emissiveIntensity: 0.72,
        });
        const curved = /圓弧|藏光/.test(itemName);
        const artPaint = /清水模|樂土/.test(itemName);
        const slat = /格柵/.test(itemName);
        const face = slat ? oak : (artPaint ? art : (curved ? marble : marble));
        addBox(group, THREE, w, h, Math.max(3.2, d * 0.72), face, base, -d * 0.08);
        if (slat) {
            const gap = 3.8;
            const slatW = 2.8;
            const count = Math.max(6, Math.floor((w - 8) / (slatW + gap)));
            const span = count * slatW + (count - 1) * gap;
            for (let i = 0; i < count; i += 1) {
                const x = -span / 2 + slatW / 2 + i * (slatW + gap);
                addBoxAt(group, THREE, slatW, h - 8, 1.6, oak, x, base + 4, d * 0.28);
            }
            addBox(group, THREE, 78, h - 18, 1.8, makeWoodMaterial(THREE, false, 'walnut'), base + 8, d * 0.34);
            addBoxAt(group, THREE, 1.4, 18, 1.2, titanium, 28, base + h * 0.46, d * 0.42);
        } else if (artPaint) {
            addBox(group, THREE, w - 10, h - 12, 0.8, plaster, base + 6, d * 0.22);
        } else {
            const strips = Math.max(3, Math.round(w / 48));
            for (let i = 0; i < strips; i += 1) {
                const x = -w / 2 + (i + 1) * (w / (strips + 1));
                addBoxAt(group, THREE, 1.5, h - 10, 1.1, titanium, x, base + 5, d * 0.3);
            }
            if (curved) {
                addBox(group, THREE, w - 16, 2.2, 1.4, glow, base + 8, d * 0.34);
                addBox(group, THREE, w - 16, 2.2, 1.4, glow, base + h - 12, d * 0.34);
                addBoxAt(group, THREE, 2.2, h - 20, 1.4, glow, -w / 2 + 8, base + 10, d * 0.34);
                addBoxAt(group, THREE, 2.2, h - 20, 1.4, glow, w / 2 - 8, base + 10, d * 0.34);
                addBoxAt(group, THREE, 10, h, Math.max(4, d * 0.8), marble, -w / 2 + 4, base, 0);
                addBoxAt(group, THREE, 10, h, Math.max(4, d * 0.8), marble, w / 2 - 4, base, 0);
            }
        }
        return group;
    }

    if (cat === 'floatingTvConsole') {
        const body = makePbrMaterial(THREE, { color: 0xf4f1ea, roughness: 0.42 });
        const stone = makeMarbleMaterial(THREE);
        const dark = makePbrMaterial(THREE, { color: 0x1f2933, roughness: 0.28, metalness: 0.22 });
        const glow = makePbrMaterial(THREE, {
            color: 0xffd7a0,
            roughness: 0.32,
            emissive: 0xffc98a,
            emissiveIntensity: 1.35,
        });
        const toe = 12;
        addBox(group, THREE, w, 2.2, d - 2, stone, base + h - 2.2);
        addBox(group, THREE, w - 2, h - toe - 2.4, d - 1.2, body, base + toe);
        addBoxAt(group, THREE, w * 0.28, h - toe - 6, 1.4, body, -w * 0.32, base + toe + 2, d / 2 - 0.2);
        addBoxAt(group, THREE, w * 0.28, h - toe - 6, 1.4, body, w * 0.32, base + toe + 2, d / 2 - 0.2);
        addBox(group, THREE, w * 0.28, h - toe - 10, 1.2, dark, base + toe + 4, d / 2 + 0.2);
        addBox(group, THREE, w - 10, 1.8, 2.2, glow, base + 1.4, d * 0.22);
        addBoxAt(group, THREE, 8, h - toe, d - 2, body, -w / 2 + 3, base + toe, 0);
        addBoxAt(group, THREE, 8, h - toe, d - 2, body, w / 2 - 3, base + toe, 0);
        return group;
    }

    if (cat === 'floatingShoe') {
        const body = makePbrMaterial(THREE, { color: 0xf7f4ee, roughness: 0.4 });
        const wood = makeWoodMaterial(THREE, true);
        const glow = makePbrMaterial(THREE, {
            color: 0xffe2b0,
            roughness: 0.4,
            emissive: 0xffd7a0,
            emissiveIntensity: 0.7,
        });
        addBox(group, THREE, w, 10, d, body, base + 22);
        addBox(group, THREE, w - 4, 16, d - 4, wood, base + 32);
        addBox(group, THREE, w, h - 52, d, body, base + 50);
        addBox(group, THREE, w - 10, 1.3, 1.4, glow, base + 20.4, d * 0.2);
        addBoxAt(group, THREE, w * 0.42, 8, 1.2, body, -w * 0.22, base + 24, d / 2 - 0.2);
        addBoxAt(group, THREE, w * 0.42, 8, 1.2, body, w * 0.22, base + 24, d / 2 - 0.2);
        return group;
    }

    if (cat === 'mirrorSideboard') {
        const wood = makeWoodMaterial(THREE, true);
        const body = makePbrMaterial(THREE, { color: 0xf3efe6, roughness: 0.4 });
        const mirror = makePbrMaterial(THREE, { color: 0xd7e6ef, roughness: 0.05, metalness: 0.62 });
        const glow = makePbrMaterial(THREE, {
            color: 0xffe2b0,
            roughness: 0.38,
            emissive: 0xffd7a0,
            emissiveIntensity: 0.68,
        });
        addBox(group, THREE, w, 42, d, wood, base);
        addBox(group, THREE, w, 72, d * 0.72, body, base + 78, -d * 0.08);
        const doorW = (w - 10) / 3;
        for (let i = 0; i < 3; i += 1) {
            addBoxAt(group, THREE, doorW - 2, 66, 1.5, body, -w / 2 + 5 + doorW / 2 + i * doorW, base + 81, d * 0.28);
        }
        addBox(group, THREE, w - 8, 70, 1.2, mirror, base + 86, -d / 2 + 1.4);
        addBox(group, THREE, w - 10, 1.4, 1.3, glow, base + 76, d * 0.12);
        addBox(group, THREE, w - 10, 1.4, 1.3, glow, base + 150, d * 0.12);
        addBox(group, THREE, w, 4, d, wood, base + 42);
        return group;
    }

    if (cat === 'glassScreen' || cat === 'frostedSlider') {
        const frame = makeMetalMaterial(THREE, 0x1f2933);
        const glass = makeGlassMaterial(THREE);
        glass.opacity = cat === 'frostedSlider' ? 0.42 : 0.36;
        glass.color = new THREE.Color(0xe8eef2);
        glass.depthWrite = false;
        addBox(group, THREE, w, 4.2, d, frame, base);
        addBox(group, THREE, w, 4.2, d, frame, base + h - 4.2);
        addBoxAt(group, THREE, 4.2, h, d, frame, -w / 2 + 2.1, base, 0);
        addBoxAt(group, THREE, 4.2, h, d, frame, w / 2 - 2.1, base, 0);
        if (cat === 'glassScreen') {
            addBox(group, THREE, 3.2, h - 8, d * 0.7, frame, base + 4);
            addBox(group, THREE, w - 10, 3.2, d * 0.7, frame, base + h * 0.5);
            addBox(group, THREE, w * 0.46, h - 12, 0.8, glass, base + 6, 0.4);
            addBoxAt(group, THREE, w * 0.42, h * 0.42, 0.8, glass, w * 0.22, base + h * 0.52, -0.4);
        } else {
            addBox(group, THREE, w * 0.52, h - 10, 0.9, glass, base + 5, 0.6);
            addBox(group, THREE, w * 0.52, h - 10, 0.9, glass, base + 5, -0.8);
            addBox(group, THREE, w - 6, 1.6, 1.8, frame, base + h - 7, 0);
        }
        return group;
    }

    if (cat === 'stoneCoffee') {
        const stone = makeMarbleMaterial(THREE);
        const body = makePbrMaterial(THREE, { color: 0xe7e1d6, roughness: 0.46 });
        addBox(group, THREE, w + 2, 5.2, d + 2, stone, base + h - 5.2);
        addBox(group, THREE, w - 6, h - 10, d - 6, body, base + 4);
        addBox(group, THREE, w - 16, 1.2, d - 16, makeWoodMaterial(THREE, true), base + 10);
        addBox(group, THREE, w - 8, 1.1, d - 8, makePbrMaterial(THREE, { color: 0x3f3a36, roughness: 0.55 }), base + 2.2);
        addBoxAt(group, THREE, 4, h - 6, 4, body, -w / 2 + 8, base, d / 2 - 8);
        addBoxAt(group, THREE, 4, h - 6, 4, body, w / 2 - 8, base, d / 2 - 8);
        addBoxAt(group, THREE, 4, h - 6, 4, body, -w / 2 + 8, base, -d / 2 + 8);
        addBoxAt(group, THREE, 4, h - 6, 4, body, w / 2 - 8, base, -d / 2 + 8);
        return group;
    }

    if (cat === 'boxLight') {
        const frame = makeMetalMaterial(THREE, 0x1f2933);
        const glow = makePbrMaterial(THREE, {
            color: 0xf8f1d8,
            roughness: 0.36,
            emissive: 0xf6e7b2,
            emissiveIntensity: 0.7,
        });
        addBox(group, THREE, w, h, d, frame, base);
        addBoxAt(group, THREE, w * 0.38, h - 1.6, d - 3, glow, -w * 0.22, base + 0.6, 0);
        addBoxAt(group, THREE, w * 0.38, h - 1.6, d - 3, glow, w * 0.22, base + 0.6, 0);
        return group;
    }

    if (cat === 'tvCabinet') {
        addPaneledCabinet(group, THREE, w, h, d, base, {
            drawers: true,
            openBay: true,
            counter: true,
            overhang: 2.2,
            finish: fix.finish || 'oak',
            counterMat: makeMarbleMaterial(THREE),
            cabinetStyle: fix.cabinetStyle === 'glass' ? 'champagne' : fix.cabinetStyle,
            cabinetLed: false,
            floating: /懸浮/.test(itemName),
        });
        const tvW = Math.min(Math.max(72, w * 0.7), 148);
        const tvH = 62;
        const bezel = makePbrMaterial(THREE, { color: 0x3f3a36, roughness: 0.38, metalness: 0.42 });
        const screen = makePbrMaterial(THREE, {
            color: 0x1d4e68,
            roughness: 0.16,
            metalness: 0.28,
            emissive: 0x16384c,
            emissiveIntensity: 0.42,
        });
        const bezelD = 3.2;
        const bezelZ = -d * 0.06;
        addBox(group, THREE, tvW, tvH, bezelD, bezel, base + h + 8, bezelZ);
        const screenT = 0.7;
        const screenZ = bezelZ + bezelD / 2 + 0.7 + screenT / 2;
        addBox(group, THREE, tvW - 3.6, tvH - 3.6, screenT, screen, base + h + 9.8, screenZ);
        addBox(group, THREE, tvW - 10, 7, 0.35, makePbrMaterial(THREE, { color: 0x7eb6cc, roughness: 0.12, metalness: 0.2, emissive: 0x24586c, emissiveIntensity: 0.28 }), base + h + tvH - 8, screenZ + screenT / 2 + 0.7 + 0.18);
        addBox(group, THREE, 18, 2.2, 9, makeMetalMaterial(THREE, 0x44403c), base + h + 3.4);
        addBox(group, THREE, Math.min(78, tvW * 0.62), 2.4, 4.2, makeMetalMaterial(THREE, 0x3f3a36), base + h + 5.6, d * 0.08);
        addBoxAt(group, THREE, 8, 14, 8, makePbrMaterial(THREE, { color: 0xe7d3b0, roughness: 0.55 }), w * 0.36, base + h, 2);
        addCylinder(group, THREE, 3.4, 2.6, 11, makePbrMaterial(THREE, { color: 0x6b8f71, roughness: 0.7 }), -w * 0.34, base + h, 2);
        addCylinder(group, THREE, 2.2, 2.8, 7, makePbrMaterial(THREE, { color: 0xc4a484, roughness: 0.62 }), -w * 0.26, base + h, -2);
        addBox(group, THREE, w * 0.82, 1.1, 1.2, makePbrMaterial(THREE, {
            color: 0xffd296,
            roughness: 0.4,
            emissive: 0xffd296,
            emissiveIntensity: 0.7,
        }), base + h - 5.2, d / 2 + 2.2);
        return group;
    }

    if (cat === 'wardrobe' || cat === 'cabinet') {
        const tall = h > 160 || cat === 'wardrobe';
        const sliding = /推拉/.test(itemName);
        addPaneledCabinet(group, THREE, w, h, d, base, {
            doors: sliding ? 2 : undefined,
            counter: !tall,
            overhang: tall ? 1.2 : 2,
            finish: fix.finish || 'oak',
            cabinetStyle: fix.cabinetStyle,
            cabinetLed: fix.cabinetLed,
            name: itemName,
        });
        if (sliding) {
            const rail = makeMetalMaterial(THREE, 0x8b949c);
            addBox(group, THREE, w - 6, 1.4, 1.6, rail, base + h - 8, d / 2 + 1.6);
            addBox(group, THREE, w - 6, 1.4, 1.6, rail, base + 10, d / 2 + 1.6);
        }
        if (/轉角/.test(itemName)) {
            addBoxAt(group, THREE, Math.min(28, w * 0.28), h - 10, d * 0.42, makeWoodMaterial(THREE, true), w / 2 - 8, base + 6, -d * 0.18);
        }
        if (tall) {
            const side = makeWoodMaterial(THREE, true);
            addBoxAt(group, THREE, 0.8, h - 16, d * 0.78, side, w / 2 + 1.1, base + 8, 0);
            addBoxAt(group, THREE, 0.8, h - 16, d * 0.78, side, -w / 2 - 1.1, base + 8, 0);
            addBoxAt(group, THREE, 0.45, h - 22, 0.7, makeWoodMaterial(THREE, false, 'walnut'), w / 2 + 1.7, base + 12, 0);
            addBoxAt(group, THREE, 0.45, h - 22, 0.7, makeWoodMaterial(THREE, false, 'walnut'), -w / 2 - 1.7, base + 12, 0);
            addBox(group, THREE, w * 0.7, 1.0, 1.1, makePbrMaterial(THREE, {
                color: 0xffd296,
                roughness: 0.42,
                emissive: 0xffd296,
                emissiveIntensity: 0.62,
            }), base + h - 8, d / 2 + 1.4);
        }
        return group;
    }

    if (cat === 'kitchen') {
        const counter = fix.counterFinish === 'walnut'
            ? makeWoodMaterial(THREE, false, 'walnut')
            : makeMarbleMaterial(THREE);
        if (fix.counterFinish === 'gray') counter.color = new THREE.Color(0xd5d1cb);
        addPaneledCabinet(group, THREE, w, h, d, base, {
            doors: doorCountForWidth(w),
            counter: true,
            overhang: 2.8,
            finish: fix.finish || 'oak',
            counterMat: counter,
            cabinetStyle: fix.cabinetStyle,
            cabinetLed: fix.cabinetLed,
        });
        if (/中島/.test(itemName) && fix.counterFinish !== 'walnut') {
            const marble = makeMarbleMaterial(THREE);
            const fallH = Math.max(18, h - 8);
            addBoxAt(group, THREE, 2.4, fallH, d + 2.2, marble, -w / 2 - 2.8, base + 4, 0);
            addBoxAt(group, THREE, 2.4, fallH, d + 2.2, marble, w / 2 + 2.8, base + 4, 0);
        }
        if (/中島|流理|水槽|廚具|廚房/.test(itemName)) {
            const sinkW = Math.min(42, w * 0.36);
            const sinkD = Math.min(30, d * 0.48);
            addBox(group, THREE, sinkW, 1.2, sinkD, makeMetalMaterial(THREE, 0xc5ced6), base + h + 0.7);
            addBox(group, THREE, sinkW - 4.2, 0.8, sinkD - 4.2, makePbrMaterial(THREE, { color: 0x6f8794, roughness: 0.22, metalness: 0.34 }), base + h + 0.85);
            addCurvedFaucet(group, THREE, makeMetalMaterial(THREE, 0xd6d3d1), 0, base + h + 1.8, -Math.min(6, d * 0.12));
        }
        return group;
    }

    if (cat === 'sofa') {
        const fabric = makeFabricMaterial(THREE, 0xc4b09a);
        const cushion = makeFabricMaterial(THREE, 0xf3eadc);
        const pillow = makeFabricMaterial(THREE, 0x8d6e63);
        const sage = makeFabricMaterial(THREE, 0x8ea08a);
        const leg = makeMetalMaterial(THREE, 0x3f3a36);
        if (/貴妃/.test(itemName) && !/L型/.test(itemName)) {
            const fabric = makeFabricMaterial(THREE, 0xc4b09a);
            const cushion = makeFabricMaterial(THREE, 0xf3eadc);
            const leg = makeMetalMaterial(THREE, 0x3f3a36);
            addBox(group, THREE, w - 16, 12, d - 14, fabric, base + 8);
            addSoftBox(group, THREE, w - 18, 12, d - 16, cushion, 0, base + 20, 2, 3.4);
            addSoftBox(group, THREE, 16, 36, d - 18, fabric, -w / 2 + 10, base + 18, 0, 4.5);
            addSoftBox(group, THREE, w * 0.42, 28, 10, fabric, w * 0.12, base + 32, -d / 2 + 10, 3.2);
            [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
                addCylinder(group, THREE, 1.6, 1.2, 8.4, leg, sx * (w / 2 - 12), base, sz * (d / 2 - 10));
            });
            group.userData.lp3dSofaChaise = true;
            return group;
        }
        const isL = /L型/.test(itemName) || d > 140;
        const seatDepth = isL ? Math.min(d * 0.58, d - 36) : d;
        const baseD = seatDepth - 10;
        addBox(group, THREE, w - 36, 11, baseD, fabric, base + 9, isL ? -d / 2 + seatDepth / 2 : 0);
        addSoftBox(group, THREE, w - 18, 9, baseD - 4, cushion, 0, base + 19, isL ? -d / 2 + seatDepth / 2 : 0, 3.4);
        const back = addSoftBox(group, THREE, w - 22, 36, 14, fabric, 0, base + 28, -d / 2 + 9, 4);
        back.rotation.x = -0.08;
        addSoftBox(group, THREE, 16, 34, seatDepth - 6, fabric, -w / 2 + 8, base + 20, isL ? -d / 2 + seatDepth / 2 : 0, 5.2);
        addSphere(group, THREE, 8.5, fabric, -w / 2 + 8, base + 48, (isL ? -d / 2 + seatDepth / 2 : 0) + seatDepth * 0.28, 1.05, 0.72, 1.15);
        if (!isL) {
            addSoftBox(group, THREE, 16, 34, seatDepth - 6, fabric, w / 2 - 8, base + 20, 0, 5.2);
            addSphere(group, THREE, 8.5, fabric, w / 2 - 8, base + 48, seatDepth * 0.28, 1.05, 0.72, 1.15);
        }
        const seats = w > 170 ? 3 : (w > 110 ? 2 : 1);
        const seatW = (w - 40) / seats;
        for (let i = 0; i < seats; i += 1) {
            const x = -w / 2 + 20 + seatW / 2 + i * seatW;
            addSoftBox(group, THREE, seatW - 2.4, 12, seatDepth - 28, cushion, x, base + 28, (isL ? -d / 2 + seatDepth / 2 : 0) + 3, 3.6);
            const backCushion = addSoftBox(group, THREE, seatW - 4, 26, 9, cushion, x, base + 40, -d / 2 + 18, 3.2);
            backCushion.rotation.x = -0.12;
        }
        const pillowA = addSoftBox(group, THREE, 22, 18, 8, pillow, -w * 0.22, base + 40, -d * 0.08, 3);
        pillowA.rotation.z = 0.18;
        pillowA.rotation.y = 0.2;
        const pillowB = addSoftBox(group, THREE, 18, 16, 8, sage, w * 0.18, base + 39, -d * 0.06, 3);
        pillowB.rotation.z = -0.16;
        pillowB.rotation.y = -0.15;
        const legZ = isL ? -d / 2 + 12 : d / 2 - 10;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            addCylinder(group, THREE, 1.7, 1.2, 9.2, leg, sx * (w / 2 - 14), base, sz < 0 ? -d / 2 + 14 : legZ);
        });
        if (isL) {
            const chaiseW = Math.min(96, w * 0.4);
            const chaiseD = Math.max(48, d - seatDepth + 8);
            const chaiseX = w / 2 - chaiseW / 2 - 4;
            const chaiseZ = d / 2 - chaiseD / 2;
            addBoxAt(group, THREE, chaiseW - 10, 11, chaiseD - 10, fabric, chaiseX, base + 9, chaiseZ);
            addSoftBox(group, THREE, chaiseW - 10, 12, chaiseD - 12, cushion, chaiseX, base + 19, chaiseZ, 3.6);
            addSoftBox(group, THREE, 16, 30, chaiseD - 14, fabric, w / 2 - 8, base + 20, chaiseZ, 5);
            addSphere(group, THREE, 8.2, fabric, w / 2 - 8, base + 46, chaiseZ + chaiseD * 0.22, 1.05, 0.7, 1.1);
            addCylinder(group, THREE, 1.7, 1.2, 9.2, leg, chaiseX - chaiseW * 0.28, base, d / 2 - 14);
            addCylinder(group, THREE, 1.7, 1.2, 9.2, leg, chaiseX + chaiseW * 0.22, base, d / 2 - 14);
            group.userData.lp3dSofaChaise = true;
        }
        return group;
    }

    if (cat === 'bed') {
        const frame = makeWoodMaterial(THREE, false, 'walnut');
        const sheet = makeFabricMaterial(THREE, 0xf7f3ec);
        const duvet = makeFabricMaterial(THREE, 0x8ea4b5);
        const pillow = makeFabricMaterial(THREE, 0xfffaf3);
        addBox(group, THREE, w + 4, 8, d + 4, frame, base);
        addSoftBox(group, THREE, w - 4, 14, d - 6, sheet, 0, base + 8.7, 0, 3);
        addSoftBox(group, THREE, w - 10, 7, d * 0.62, duvet, 0, base + 23.5, d * 0.12, 2.6);
        const head = makeFabricMaterial(THREE, 0xcbb7a4);
        addSoftBox(group, THREE, w + 6, 64, 12, head, 0, base + 16, -d / 2 - 7.2, 3.5);
        const channels = Math.max(4, Math.round(w / 28));
        for (let i = 0; i < channels; i += 1) {
            const x = -w / 2 + (i + 0.5) * (w / channels);
            addBoxAt(group, THREE, 1.1, 52, 1.2, makeFabricMaterial(THREE, 0xb7a08c), x, base + 22, -d / 2 + 0.2);
        }
        const pillows = w < 130 ? 1 : 2;
        if (pillows === 1) {
            const p = addSoftBox(group, THREE, w * 0.46, 12, 28, pillow, 0, base + 23, -d * 0.28, 4);
            p.rotation.x = -0.18;
        } else {
            const p1 = addSoftBox(group, THREE, w * 0.3, 12, 28, pillow, -w * 0.22, base + 23, -d * 0.28, 4);
            const p2 = addSoftBox(group, THREE, w * 0.3, 12, 28, pillow, w * 0.22, base + 23, -d * 0.28, 4);
            p1.rotation.z = 0.08;
            p2.rotation.z = -0.08;
            p1.rotation.x = -0.16;
            p2.rotation.x = -0.16;
        }
        const bolster = addCylinder(group, THREE, 6, 6, w * 0.42, makeFabricMaterial(THREE, 0xd7c4b0), 0, base + 24, -d * 0.16);
        bolster.rotation.z = Math.PI / 2;
        bolster.position.y = base + 30;
        if (w >= 140) {
            const stand = makeWoodMaterial(THREE, true);
            addBoxAt(group, THREE, 36, 42, 32, stand, -w / 2 - 22, base, -d / 2 + 20);
            addBoxAt(group, THREE, 36, 42, 32, stand, w / 2 + 22, base, -d / 2 + 20);
            addBoxAt(group, THREE, 28, 12, 1.2, makeWoodMaterial(THREE, true), -w / 2 - 22, base + 22, -d / 2 + 37.4);
            addBoxAt(group, THREE, 28, 12, 1.2, makeWoodMaterial(THREE, true), w / 2 + 22, base + 22, -d / 2 + 37.4);
            addHandle(group, THREE, -w / 2 - 22, base + 28, -d / 2 + 39.1, false);
            addHandle(group, THREE, w / 2 + 22, base + 28, -d / 2 + 39.1, false);
        }
        return group;
    }

    if (cat === 'desk') {
        const top = makeWoodMaterial(THREE, true);
        const edge = makeWoodMaterial(THREE, false);
        const leg = makeMetalMaterial(THREE, 0x3f3f46);
        const topMesh = addSoftBox(group, THREE, w, 3.4, d, top, 0, base + h - 3.4, 0, 1.4);
        topMesh.userData.lp3dCabinetTop = true;
        addBox(group, THREE, w - 4, 1.2, d - 4, edge, base + h - 5.4);
        const insetX = Math.max(7, w * 0.08);
        const insetZ = Math.max(6, d * 0.12);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            addCylinder(group, THREE, 1.5, 2.3, h - 4.4, leg, sx * (w / 2 - insetX), base, sz * (d / 2 - insetZ));
        });
        addCylinder(group, THREE, 4.2, 3.2, 12, makePorcelainMaterial(THREE), w * 0.18, base + h, -d * 0.08);
        addCylinder(group, THREE, 7.5, 7.5, 1.1, makeWoodMaterial(THREE, true), -w * 0.12, base + h, d * 0.06);
        return group;
    }

    if (cat === 'chair') {
        const seat = makeFabricMaterial(THREE, 0x9a8164);
        const frame = makeWoodMaterial(THREE, false, 'walnut');
        addSoftBox(group, THREE, w * 0.86, 5, d * 0.8, seat, 0, base + 42, 0, 2.4);
        const back = addSoftBox(group, THREE, w * 0.78, 34, 4.2, seat, 0, base + 48.0, -d * 0.4 - 2.4, 2.2);
        back.rotation.x = -0.14;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            addCylinder(group, THREE, 1.25, 1.7, 42, frame, sx * w * 0.32, base, sz * d * 0.28);
        });
        return group;
    }

    if (cat === 'rug') {
        const rug = makeFabricMaterial(THREE, 0xb08968);
        const rugH = Math.max(1.2, h);
        if (/圓/.test(itemName)) {
            addCylinder(group, THREE, Math.min(w, d) / 2, Math.min(w, d) / 2, rugH, rug, 0, base, 0);
            addCylinder(group, THREE, Math.min(w, d) * 0.38, Math.min(w, d) * 0.38, 0.35, makeFabricMaterial(THREE, 0xc4a484), 0, base + rugH + 0.15, 0);
        } else {
            addBox(group, THREE, w, rugH, d, rug, base);
            addBox(group, THREE, w * 0.84, 0.35, d * 0.8, makeFabricMaterial(THREE, 0xc4a484), base + rugH + 0.2);
        }
        return group;
    }

    if (cat === 'toilet') {
        const porcelain = makePorcelainMaterial(THREE);
        const seat = makePbrMaterial(THREE, { color: 0xf4f0ea, roughness: 0.32, metalness: 0.02 });
        const bowlInner = makePbrMaterial(THREE, { color: 0xd9e3ea, roughness: 0.22, metalness: 0.02 });
        const chrome = makeMetalMaterial(THREE, 0xd6d3d1);
        const bowlZ = d * 0.08;
        addCylinder(group, THREE, w * 0.2, w * 0.3, 26, porcelain, 0, base, bowlZ);
        addSphere(group, THREE, 1, porcelain, 0, base + 30, bowlZ, w * 0.4, 11, d * 0.27);
        addSphere(group, THREE, 1, bowlInner, 0, base + 34.5, bowlZ + 1, w * 0.24, 3.2, d * 0.16);
        const seatRing = addTorus(group, THREE, Math.min(w * 0.34, d * 0.2), 2.15, seat, 0, base + 37.6, bowlZ);
        seatRing.rotation.x = Math.PI / 2;
        seatRing.scale.set(1, 1.28, 1);
        const lid = addSphere(group, THREE, 1, makePbrMaterial(THREE, { color: 0xe7e1d8, roughness: 0.34 }), 0, base + 54, -d * 0.02, w * 0.28, 1.5, d * 0.18);
        lid.rotation.x = -1.15;
        addBox(group, THREE, w * 0.82, 36, d * 0.26, porcelain, base + 28, -d / 2 + d * 0.15);
        addBox(group, THREE, w * 0.86, 2.6, d * 0.28, porcelain, base + 64, -d / 2 + d * 0.15);
        addCylinder(group, THREE, 2.3, 2.3, 1.5, chrome, -3.1, base + 66.4, -d / 2 + d * 0.15);
        addCylinder(group, THREE, 2.3, 2.3, 1.5, chrome, 3.1, base + 66.4, -d / 2 + d * 0.15);
        return group;
    }

    if (cat === 'basin') {
        const vanity = makeWoodMaterial(THREE, true);
        const ceramic = makePorcelainMaterial(THREE);
        const basinInner = makePbrMaterial(THREE, { color: 0x6f93a6, roughness: 0.22, metalness: 0.04 });
        const chrome = makeMetalMaterial(THREE, 0xd6d3d1);
        const vanityD = Math.max(8, d - 2.4);
        const vanityFront = vanityD / 2;
        addBox(group, THREE, w, h - 10, vanityD, vanity, base);
        const doorMat = makeWoodMaterial(THREE, true);
        const doorT = 1.6;
        const doorZ = vanityFront + 0.7 + doorT / 2;
        addBoxAt(group, THREE, w * 0.44, h - 20, doorT, doorMat, -w * 0.24, base + 7, doorZ);
        addBoxAt(group, THREE, w * 0.44, h - 20, doorT, doorMat, w * 0.24, base + 7, doorZ);
        addHandle(group, THREE, -w * 0.08, base + (h - 10) * 0.55, doorZ + doorT / 2 + 1.0, false);
        addHandle(group, THREE, w * 0.08, base + (h - 10) * 0.55, doorZ + doorT / 2 + 1.0, false);
        addBox(group, THREE, w + 3, 4.2, d + 2.2, ceramic, base + h - 10);
        const bowlY = base + h - 5.2;
        addSphere(group, THREE, 1, basinInner, 0, bowlY, 1.4, w * 0.32, 3.6, d * 0.26);
        const rim = addTorus(group, THREE, Math.min(w * 0.31, d * 0.27), 1.8, ceramic, 0, bowlY + 2.4, 1.4);
        rim.rotation.x = Math.PI / 2;
        rim.scale.set(1.15, 0.8, 1);
        addCurvedFaucet(group, THREE, chrome, 0, base + h - 5.4, -d * 0.22);
        const mirror = makePbrMaterial(THREE, { color: 0xc5dcea, roughness: 0.06, metalness: 0.55 });
        const mirrorH = Math.min(58, h * 0.68);
        addBox(group, THREE, w * 0.86, mirrorH, 2.2, mirror, base + h + 8, -d / 2 - 0.4);
        addBox(group, THREE, w * 0.92, 2.6, 3.2, makeMetalMaterial(THREE, 0xb7c2c9), base + h + 6.6, -d / 2 - 0.4);
        addBox(group, THREE, w * 0.92, 2.6, 3.2, makeMetalMaterial(THREE, 0xb7c2c9), base + h + 8 + mirrorH, -d / 2 - 0.4);
        return group;
    }

    if (cat === 'bathtub') {
        const porcelain = makePorcelainMaterial(THREE);
        const inner = makePbrMaterial(THREE, { color: 0x7ea3b4, roughness: 0.26, metalness: 0.03 });
        const chrome = makeMetalMaterial(THREE, 0xd6d3d1);
        const water = makePbrMaterial(THREE, {
            color: 0x6eafc4,
            roughness: 0.1,
            metalness: 0.04,
            transparent: true,
            opacity: 0.78,
        });
        const wallT = 5.2;
        const wallH = Math.max(28, h - 6);
        addBox(group, THREE, w, 7, d, porcelain, base);
        addBox(group, THREE, w - wallT * 2 - 1.4, 2.2, d - wallT * 2 - 1.4, inner, base + 7.6);
        addBox(group, THREE, w, wallH, wallT, porcelain, base + 7, d / 2 - wallT / 2);
        addBox(group, THREE, w, wallH, wallT, porcelain, base + 7, -d / 2 + wallT / 2);
        addBoxAt(group, THREE, wallT, wallH, d - wallT * 2, porcelain, -w / 2 + wallT / 2, base + 7, 0);
        addBoxAt(group, THREE, wallT, wallH, d - wallT * 2, porcelain, w / 2 - wallT / 2, base + 7, 0);
        const rimY = base + 7 + wallH + 0.7;
        addBox(group, THREE, w + 1.5, 3.4, wallT + 1.4, porcelain, rimY, d / 2 - wallT / 2);
        addBox(group, THREE, w + 1.5, 3.4, wallT + 1.4, porcelain, rimY, -d / 2 + wallT / 2);
        addBoxAt(group, THREE, wallT + 1.4, 3.4, d + 1.5, porcelain, -w / 2 + wallT / 2, rimY, 0);
        addBoxAt(group, THREE, wallT + 1.4, 3.4, d + 1.5, porcelain, w / 2 - wallT / 2, rimY, 0);
        addBox(group, THREE, w - wallT * 2 - 1, 3.2, d - wallT * 2 - 1, water, base + wallH - 4);
        addBoxAt(group, THREE, 1.2, wallH - 8, d - wallT * 2 - 2, inner, -w / 2 + wallT + 0.4, base + 8, 0);
        addBoxAt(group, THREE, 1.2, wallH - 8, d - wallT * 2 - 2, inner, w / 2 - wallT - 0.4, base + 8, 0);
        addCurvedFaucet(group, THREE, chrome, -w * 0.32, base + 6 + wallH + 1, -d * 0.02);
        addCylinder(group, THREE, 2.4, 2.4, 0.7, chrome, 0, base + 8.2, d * 0.08);
        return group;
    }

    if (cat === 'shower') {
        const tray = makePorcelainMaterial(THREE);
        const frame = makeMetalMaterial(THREE, 0xb8c0c6);
        const glass = makeGlassMaterial(THREE);
        glass.opacity = 0.46;
        glass.color = new THREE.Color(0xb9d7e6);
        const enclosureH = Math.max(180, h);
        addBox(group, THREE, w, 5.5, d, tray, base);
        addBox(group, THREE, w - 8, 1.1, d - 8, makeTileMaterial(THREE), base + 5.5);
        addBoxAt(group, THREE, 2.4, enclosureH, 2.4, frame, -w / 2 + 1.4, base + 5.5, d / 2 - 1.4);
        addBoxAt(group, THREE, 2.4, enclosureH, 2.4, frame, w / 2 - 1.4, base + 5.5, d / 2 - 1.4);
        addBoxAt(group, THREE, 2.4, enclosureH, 2.4, frame, w / 2 - 1.4, base + 5.5, -d / 2 + 1.4);
        addBox(group, THREE, w, 2.4, 2.4, frame, base + 5.5 + enclosureH - 2.4, d / 2 - 1.4);
        addBoxAt(group, THREE, 2.4, 2.4, d, frame, w / 2 - 1.4, base + 5.5 + enclosureH - 2.4, 0);
        addBox(group, THREE, w - 6, enclosureH - 8, 1.05, glass, base + 8, d / 2 - 1.5);
        addBoxAt(group, THREE, 1.05, enclosureH - 8, d - 6, glass, w / 2 - 1.5, base + 8, 0);
        addCylinder(group, THREE, 8.2, 8.2, 1.5, frame, 0, base + enclosureH - 18, -d * 0.16);
        addCylinder(group, THREE, 1.15, 1.15, 22, frame, 0, base + enclosureH - 40, -d * 0.16);
        addBox(group, THREE, 10, 4.2, 2.4, frame, base + 112, -d / 2 + 2.2);
        addCylinder(group, THREE, 1.5, 1.5, 2.2, frame, -3.2, base + 114, -d / 2 + 3.4);
        addCylinder(group, THREE, 1.5, 1.5, 2.2, frame, 3.2, base + 114, -d / 2 + 3.4);
        return group;
    }

    if (cat === 'fridge') {
        const bodyMat = makeMetalMaterial(THREE, 0xd5dbe1);
        const doorMat = makeMetalMaterial(THREE, 0xe4e9ee);
        const seam = makePbrMaterial(THREE, { color: 0x8b949c, roughness: 0.4, metalness: 0.35 });
        const capH = 3.2;
        const bodyH = Math.max(12, h - capH);
        const bodyD = Math.max(8, d - 2.4);
        const bodyZ = -1.2;
        const bodyFront = bodyZ + bodyD / 2;
        const body = addBox(group, THREE, w, bodyH, bodyD, bodyMat, base, bodyZ);
        body.userData.lp3dCabinetBody = true;
        addBox(group, THREE, w, capH, d, seam, base + bodyH, 0);
        const doorT = 2.0;
        const doorZ = d / 2 - 1.1;
        const doorGap = 1.4;
        const doorSide = 2.0;
        const doorW = Math.max(8, (w - doorSide * 2 - doorGap) / 2);
        const doorH = Math.max(12, bodyH - 10);
        const doorY = base + 8.2;
        addBoxAt(group, THREE, doorW, doorH, doorT, doorMat, -(doorGap / 2 + doorW / 2), doorY, doorZ);
        addBoxAt(group, THREE, doorW, doorH, doorT, doorMat, doorGap / 2 + doorW / 2, doorY, doorZ);
        const stripT = 0.8;
        addBox(group, THREE, 1.2, doorH, stripT, seam, doorY, bodyFront + 0.7 + stripT / 2);
        const kickT = 1.2;
        addBox(group, THREE, w - 4, 6, kickT, seam, base + 1.0, bodyFront + 0.7 + kickT / 2);
        const handleZ = doorZ + doorT / 2 + 1.1;
        addHandle(group, THREE, -w * 0.07, base + h * 0.52, handleZ, true);
        addHandle(group, THREE, w * 0.07, base + h * 0.52, handleZ, true);
        return group;
    }

    if (cat === 'washer') {
        const bodyMat = makePbrMaterial(THREE, { color: 0xf4f1ea, roughness: 0.38, metalness: 0.08 });
        const panelH = 10;
        const bodyH = Math.max(12, h - panelH);
        const bodyD = Math.max(8, d - 1.8);
        const bodyZ = -0.9;
        const bodyFront = bodyZ + bodyD / 2;
        const body = addBox(group, THREE, w, bodyH, bodyD, bodyMat, base, bodyZ);
        body.userData.lp3dCabinetBody = true;
        addBox(group, THREE, w, panelH, bodyD, makePbrMaterial(THREE, { color: 0xe7e2d8, roughness: 0.42 }), base + bodyH, bodyZ);
        const doorR = Math.min(w, h) * 0.28;
        const ringTube = 1.7;
        const ringZ = bodyFront + 0.7 + ringTube;
        const ring = addTorus(group, THREE, doorR, ringTube, makeMetalMaterial(THREE, 0xc5ced6), 0, base + h * 0.4, ringZ);
        const drum = addCylinder(group, THREE, doorR * 0.78, doorR * 0.78, 1.6, makePbrMaterial(THREE, { color: 0x1f2933, roughness: 0.16, metalness: 0.4 }), 0, base + h * 0.4 - 0.8, bodyFront + 0.7 + 0.8);
        drum.rotation.x = Math.PI / 2;
        drum.position.y = base + h * 0.4;
        ring.userData.lp3dWasherDoor = true;
        const controlT = 1.0;
        addBox(group, THREE, w * 0.46, 2.4, controlT, makePbrMaterial(THREE, { color: 0x334155, roughness: 0.3 }), base + h - 6.2, bodyFront + 0.7 + controlT / 2);
        addCylinder(group, THREE, 1.5, 1.5, 1.3, makeMetalMaterial(THREE, 0x94a3b8), w * 0.28, base + h - 5.4, bodyFront + 0.7 + 0.65);
        return group;
    }

    if (cat === 'cooktop') {
        addPaneledCabinet(group, THREE, w, h, d, base, {
            doors: 2,
            counter: true,
            overhang: 1.4,
            finish: fix.finish || 'oak',
            counterMat: makePbrMaterial(THREE, { color: 0x1f2933, roughness: 0.28, metalness: 0.2 }),
            cabinetStyle: fix.cabinetStyle,
            cabinetLed: fix.cabinetLed,
        });
        const burner = makeMetalMaterial(THREE, 0x111827);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            addCylinder(group, THREE, 6.2, 6.2, 1.1, burner, sx * w * 0.2, base + h, sz * d * 0.18);
        });
        group.userData.lp3dModelKind = 'cooktop';
        return group;
    }

    if (cat === 'tv') {
        const bezel = makePbrMaterial(THREE, { color: 0x3f3a36, roughness: 0.38, metalness: 0.42 });
        const screen = makePbrMaterial(THREE, {
            color: 0x1d4e68,
            roughness: 0.16,
            metalness: 0.28,
            emissive: 0x16384c,
            emissiveIntensity: 0.42,
        });
        const bezelD = Math.max(3.2, d * 0.45);
        addBox(group, THREE, w, Math.max(42, h - 16), bezelD, bezel, base + 16);
        const screenT = 0.8;
        addBox(group, THREE, w - 4, Math.max(36, h - 22), screenT, screen, base + 19, bezelD / 2 + 0.7 + screenT / 2);
        addBox(group, THREE, 16, 2.2, Math.min(12, d), makeMetalMaterial(THREE, 0x44403c), base + 12);
        addBox(group, THREE, 28, 12, Math.min(10, d * 0.7), makeMetalMaterial(THREE, 0x3f3a36), base);
        group.userData.lp3dModelKind = 'tv';
        return group;
    }

    if (cat === 'light') {
        addCylinder(group, THREE, w * 0.42, w * 0.42, Math.max(2.4, h), makePbrMaterial(THREE, { color: 0xf8f1d8, roughness: 0.35, emissive: 0xf6e7b2, emissiveIntensity: 0.35 }), 0, base, 0);
        group.userData.lp3dModelKind = 'light';
        return group;
    }

    if (cat === 'switch' || cat === 'outlet') {
        const plateD = Math.max(1.6, d * 0.4);
        addBox(group, THREE, w, h, plateD, makePbrMaterial(THREE, { color: 0xf8fafc, roughness: 0.4 }), base + 90);
        if (cat === 'switch') addBox(group, THREE, w * 0.42, h * 0.42, 1.2, makePbrMaterial(THREE, { color: 0xe7e5e4, roughness: 0.35 }), base + 90 + h * 0.28, plateD / 2 + 0.7 + 0.6);
        else {
            addCylinder(group, THREE, 1.1, 1.1, 1.2, makePbrMaterial(THREE, { color: 0x44403c, roughness: 0.4 }), -w * 0.16, base + 94, 1);
            addCylinder(group, THREE, 1.1, 1.1, 1.2, makePbrMaterial(THREE, { color: 0x44403c, roughness: 0.4 }), w * 0.16, base + 94, 1);
        }
        group.userData.lp3dModelKind = cat;
        return group;
    }

    if (cat === 'fan') {
        const metal = makeMetalMaterial(THREE, 0xd6d3d1);
        if (/立扇/.test(itemName)) {
            addCylinder(group, THREE, w * 0.28, w * 0.32, 3.2, metal, 0, base, 0);
            addCylinder(group, THREE, 1.4, 1.6, h - 18, metal, 0, base + 3.2, 0);
            addCylinder(group, THREE, 5.2, 5.2, 6, metal, 0, base + h - 16, 0);
            for (let i = 0; i < 3; i += 1) {
                const blade = addBox(group, THREE, w * 0.38, 1.1, 8, makePbrMaterial(THREE, { color: 0xe7e5e4, roughness: 0.45 }), base + h - 14);
                blade.rotation.y = (Math.PI * 2 * i) / 3;
                blade.position.x = Math.cos((Math.PI * 2 * i) / 3) * w * 0.16;
                blade.position.z = Math.sin((Math.PI * 2 * i) / 3) * w * 0.16;
            }
            group.userData.lp3dModelKind = 'fan';
            return group;
        }
        addCylinder(group, THREE, 4, 5, 10, metal, 0, base + h, 0);
        for (let i = 0; i < 4; i += 1) {
            const blade = addBox(group, THREE, w * 0.42, 1.2, 10, makeWoodMaterial(THREE, true), base + h + 2);
            blade.rotation.y = (Math.PI / 2) * i;
            blade.position.x = Math.cos((Math.PI / 2) * i) * w * 0.18;
            blade.position.z = Math.sin((Math.PI / 2) * i) * w * 0.18;
        }
        group.userData.lp3dModelKind = 'fan';
        return group;
    }

    if (cat === 'column') {
        const plaster = makePlasterMaterial(THREE, 0xe7e2d8);
        const shaft = addBox(group, THREE, w, Math.max(8, h - 12), d, plaster, base + 6);
        shaft.userData.lp3dCabinetBody = true;
        addBox(group, THREE, w + 4, 6, d + 4, makePbrMaterial(THREE, { color: 0xd6d3d1, roughness: 0.7 }), base);
        addBox(group, THREE, w + 4, 6, d + 4, makePbrMaterial(THREE, { color: 0xd6d3d1, roughness: 0.7 }), base + h - 6);
        group.userData.lp3dModelKind = 'column';
        group.userData.lp3dStructuralColumn = true;
        return group;
    }

    if (cat === 'ceilingBeam') {
        const plaster = makePlasterMaterial(THREE, 0xd9d0c3);
        const concrete = makePbrMaterial(THREE, { color: 0xd9d3c7, roughness: 0.78, metalness: 0.02 });
        const mat = /混凝土|清水/.test(itemName) ? concrete : plaster;
        if (fix.curvedSoffit) {
            const radius = Math.min(w, d, h) * 0.28;
            const body = addBox(group, THREE, w, Math.max(8, h - radius), d, mat, base + radius);
            body.userData.lp3dCabinetBody = true;
            const alongX = w >= d;
            const cylLen = alongX ? w : d;
            const cyl = enableShadow(new THREE.Mesh(
                new THREE.CylinderGeometry(radius, radius, cylLen, 18, 1, false, 0, Math.PI),
                mat,
            ));
            cyl.rotation.z = alongX ? Math.PI / 2 : 0;
            cyl.rotation.x = alongX ? 0 : Math.PI / 2;
            cyl.position.set(0, base + radius, 0);
            group.add(cyl);
            const left = enableShadow(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, cylLen, 12), mat));
            left.rotation.z = alongX ? Math.PI / 2 : 0;
            left.rotation.x = alongX ? 0 : Math.PI / 2;
            left.position.set(alongX ? 0 : -(d / 2 - radius), base + radius, alongX ? -(d / 2 - radius) : 0);
            group.add(left);
            const right = left.clone();
            right.position.set(alongX ? 0 : (d / 2 - radius), base + radius, alongX ? (d / 2 - radius) : 0);
            group.add(right);
        } else {
            const beam = addBox(group, THREE, w, h, d, mat, base);
            beam.userData.lp3dCabinetBody = true;
        }
        group.userData.lp3dModelKind = 'ceilingBeam';
        group.userData.lp3dCeilingBeam = true;
        return group;
    }

    if (cat === 'stairs') {
        const stepMat = makeWoodMaterial(THREE, true);
        const steps = 12;
        const stepD = d / steps;
        const stepH = h / steps;
        for (let i = 0; i < steps; i += 1) {
            addBox(group, THREE, w, stepH, stepD, stepMat, base + i * stepH, -d / 2 + stepD / 2 + i * stepD);
        }
        group.userData.lp3dModelKind = 'stairs';
        return group;
    }

    if (cat === 'bathroom') {
        const porcelain = makePorcelainMaterial(THREE);
        addCylinder(group, THREE, w * 0.28, w * 0.34, 28, porcelain, 0, base, 0);
        addBox(group, THREE, w * 0.7, 28, d * 0.28, porcelain, base + 28, -d * 0.22);
        group.userData.lp3dModelKind = 'bathroom';
        return group;
    }

    if (cat === 'appliance') {
        const bodyD = Math.max(8, d - 1.8);
        const bodyZ = -0.9;
        const bodyFront = bodyZ + bodyD / 2;
        const body = addBox(group, THREE, w, h, bodyD, makeMetalMaterial(THREE, 0xd6d3d1), base, bodyZ);
        body.userData.lp3dCabinetBody = true;
        const panelT = 1.2;
        const panelZ = bodyFront + 0.7 + panelT / 2;
        addBox(group, THREE, w * 0.7, h * 0.28, panelT, makePbrMaterial(THREE, { color: 0x3f4c5a, roughness: 0.28, metalness: 0.35 }), base + h * 0.58, panelZ);
        addHandle(group, THREE, w * 0.28, base + h * 0.42, panelZ + panelT / 2 + 1.0, false);
        return group;
    }

    if (cat === 'plant') {
        const pot = makePbrMaterial(THREE, { color: 0xd6c2a8, roughness: 0.62, metalness: 0.04 });
        const soil = makePbrMaterial(THREE, { color: 0x5c4636, roughness: 0.92 });
        const trunk = makeWoodMaterial(THREE, false, 'walnut');
        const leaf = makePbrMaterial(THREE, { color: 0x3f7d4e, roughness: 0.78 });
        const leafLite = makePbrMaterial(THREE, { color: 0x6aa36a, roughness: 0.74 });
        addCylinder(group, THREE, w * 0.28, w * 0.34, 28, pot, 0, base, 0);
        addCylinder(group, THREE, w * 0.24, w * 0.24, 3.2, soil, 0, base + 26.4, 0);
        addCylinder(group, THREE, 2.1, 2.8, h * 0.42, trunk, 0, base + 28, 0);
        const crown = base + 28 + h * 0.38;
        [[0, 0, 1], [-0.28, 0.12, 0.82], [0.26, -0.1, 0.78], [0.08, 0.26, 0.7], [-0.12, -0.24, 0.74], [0.18, 0.16, 0.62]].forEach(([sx, sz, sc], i) => {
            addSphere(group, THREE, Math.min(w, d) * 0.28 * sc, i % 2 ? leafLite : leaf, sx * w, crown + i * 3.2, sz * d, 1.15, 0.72, 0.9);
        });
        return group;
    }

    if (cat === 'floorLamp') {
        const metal = makeBrassMaterial(THREE);
        const shade = makePbrMaterial(THREE, {
            color: 0xf3e6c8,
            roughness: 0.72,
            emissive: 0xffd7a0,
            emissiveIntensity: 0.48,
        });
        addCylinder(group, THREE, w * 0.38, w * 0.42, 4.2, makeMetalMaterial(THREE, 0x3f3a36), 0, base, 0);
        addCylinder(group, THREE, 1.8, 1.8, h - 36, metal, 0, base + 4.2, 0);
        addCylinder(group, THREE, w * 0.42, w * 0.48, 28, shade, 0, base + h - 32, 0);
        addCylinder(group, THREE, w * 0.22, w * 0.22, 1.4, makePbrMaterial(THREE, { color: 0xfff4dc, roughness: 0.4, emissive: 0xffe2b0, emissiveIntensity: 0.85 }), 0, base + h - 33.6, 0);
        return group;
    }

    if (cat === 'pendantLight' || cat === 'ceilingLight' || cat === 'trackLight' || cat === 'wallLight' || cat === 'light') {
        const metal = makeMetalMaterial(THREE, 0x3f3a36);
        const glow = makePbrMaterial(THREE, {
            color: 0xf8f1d8,
            roughness: 0.38,
            emissive: 0xf6e7b2,
            emissiveIntensity: 0.55,
        });
        if (cat === 'pendantLight') {
            addCylinder(group, THREE, 3.2, 3.2, 1.6, metal, 0, base + h - 1.6, 0);
            addCylinder(group, THREE, 0.7, 0.7, Math.max(8, h * 0.42), metal, 0, base + h * 0.5, 0);
            addCylinder(group, THREE, w * 0.34, w * 0.42, h * 0.38, glow, 0, base, 0);
            addCylinder(group, THREE, w * 0.16, w * 0.16, 1.1, makePbrMaterial(THREE, { color: 0xfff6df, roughness: 0.35, emissive: 0xffe2b0, emissiveIntensity: 0.7 }), 0, base + 1.2, 0);
        } else if (cat === 'trackLight') {
            addBox(group, THREE, w, 2.2, Math.max(3.2, d), metal, base + h - 2.2);
            const heads = Math.max(2, Math.round(w / 36));
            for (let i = 0; i < heads; i += 1) {
                const x = -w / 2 + (i + 0.5) * (w / heads);
                addCylinder(group, THREE, 3.2, 3.6, 6.4, glow, x, base, 0);
            }
        } else if (cat === 'wallLight') {
            addBox(group, THREE, w, h, Math.max(2.4, d * 0.45), metal, base, -d * 0.2);
            addBox(group, THREE, w * 0.72, h * 0.62, 2.2, glow, base + h * 0.18, d * 0.15);
        } else {
            addCylinder(group, THREE, w * 0.42, w * 0.42, Math.max(2.4, h), glow, 0, base, 0);
            addCylinder(group, THREE, w * 0.18, w * 0.18, 1.4, metal, 0, base + h, 0);
            addCylinder(group, THREE, w * 0.28, w * 0.28, 0.8, makePbrMaterial(THREE, { color: 0xfff6df, roughness: 0.35, emissive: 0xffe2b0, emissiveIntensity: 0.65 }), 0, base + 0.4, 0);
        }
        group.userData.lp3dModelKind = cat;
        return group;
    }

    if (cat === 'wallAc') {
        const body = makePbrMaterial(THREE, { color: 0xf8fafc, roughness: 0.32, metalness: 0.08 });
        const vent = makePbrMaterial(THREE, { color: 0x334155, roughness: 0.4, metalness: 0.2 });
        addBox(group, THREE, w, h, d * 0.72, body, base, -d * 0.08);
        addBox(group, THREE, w * 0.92, h * 0.28, 1.3, vent, base + 3.2, d * 0.28);
        addBox(group, THREE, w * 0.7, 1.1, 1.1, makePbrMaterial(THREE, { color: 0x94a3b8, roughness: 0.35 }), base + h * 0.62, d * 0.3);
        return group;
    }

    if (cat === 'rangeHood') {
        const steel = makeMetalMaterial(THREE, 0xc5ced6);
        const dark = makeMetalMaterial(THREE, 0x64748b);
        addBox(group, THREE, w, 8, d, steel, base);
        addBox(group, THREE, w * 0.86, 2.2, d * 0.7, dark, base + 1.2, 0);
        addBox(group, THREE, Math.min(28, w * 0.34), Math.max(18, h - 10), Math.min(22, d * 0.42), steel, base + 8, -d * 0.12);
        return group;
    }

    if (cat === 'vanityDresser') {
        const wood = makeWoodMaterial(THREE, true);
        const mirror = makePbrMaterial(THREE, { color: 0xc5dcea, roughness: 0.06, metalness: 0.55 });
        const glow = makePbrMaterial(THREE, { color: 0xffe2b8, roughness: 0.4, emissive: 0xffd7a0, emissiveIntensity: 0.55 });
        addBox(group, THREE, w, 8, d, wood, base);
        addBox(group, THREE, w, 4, d, makeWoodMaterial(THREE, false), base + h - 4);
        addBoxAt(group, THREE, w * 0.42, h - 16, 1.4, wood, -w * 0.24, base + 8, d / 2 - 0.2);
        addBoxAt(group, THREE, w * 0.42, h - 16, 1.4, wood, w * 0.24, base + 8, d / 2 - 0.2);
        addHandle(group, THREE, -w * 0.08, base + h * 0.48, d / 2 + 1.1, false);
        addHandle(group, THREE, w * 0.08, base + h * 0.48, d / 2 + 1.1, false);
        const mirrorH = 52;
        addBox(group, THREE, w * 0.62, mirrorH, 2.2, glow, base + h + 4, -d / 2 + 2.2);
        addBox(group, THREE, w * 0.54, mirrorH - 6, 1.4, mirror, base + h + 7, -d / 2 + 3.4);
        return group;
    }

    if (cat === 'mirror') {
        const frame = makeMetalMaterial(THREE, 0xb7a48a);
        const glass = makePbrMaterial(THREE, { color: 0xd7e6ef, roughness: 0.05, metalness: 0.62 });
        addBox(group, THREE, w, h, Math.max(2.2, d * 0.7), frame, base);
        addBox(group, THREE, w - 4, h - 4, 1.1, glass, base + 2, 0.8);
        addBox(group, THREE, w * 0.42, 1.2, 0.5, makePbrMaterial(THREE, { color: 0xf8fafc, roughness: 0.08, metalness: 0.4 }), base + h * 0.62, 1.6);
        if (!/鏡櫃/.test(itemName)) {
            addBoxAt(group, THREE, 3.2, 8, Math.max(8, d + 6), frame, -w / 2 + 4, base, 0);
            addBoxAt(group, THREE, 3.2, 8, Math.max(8, d + 6), frame, w / 2 - 4, base, 0);
        }
        return group;
    }

    if (cat === 'wallArt') {
        const frame = makeWoodMaterial(THREE, false, 'walnut');
        addBox(group, THREE, w, h, Math.max(2.4, d), frame, base);
        addBox(group, THREE, w - 6, h - 6, 1.1, makePbrMaterial(THREE, { color: 0xe7d7c3, roughness: 0.7 }), base + 3, 0.9);
        addBox(group, THREE, w * 0.42, h * 0.28, 0.6, makePbrMaterial(THREE, { color: 0x8ea4b5, roughness: 0.55 }), base + h * 0.42, 1.6);
        return group;
    }

    if (cat === 'slatScreen') {
        const oak = makeWoodMaterial(THREE, true);
        const gap = 4.6;
        const slatW = 3.2;
        const count = Math.max(4, Math.floor((w - 4) / (slatW + gap)));
        const span = count * slatW + (count - 1) * gap;
        addBox(group, THREE, w, h - 2, 1.1, makePbrMaterial(THREE, { color: 0x5c4636, roughness: 0.82 }), base + 1, -d / 2 + 0.7);
        addBox(group, THREE, w, 3.2, d, oak, base);
        addBox(group, THREE, w, 3.2, d, oak, base + h - 3.2);
        for (let i = 0; i < count; i += 1) {
            const x = -span / 2 + slatW / 2 + i * (slatW + gap);
            addBoxAt(group, THREE, slatW, h - 6.4, Math.max(1.8, d * 0.42), oak, x, base + 3.2, d * 0.12);
        }
        return group;
    }

    if (cat === 'glassCabinet') {
        addPaneledCabinet(group, THREE, w, h, d, base, {
            counter: false,
            overhang: 1.2,
            finish: fix.finish || 'oak',
            cabinetStyle: fix.cabinetStyle || 'glass',
            cabinetLed: fix.cabinetLed !== false,
            name: itemName,
        });
        return group;
    }

    if (cat === 'roundTable' || cat === 'nestedTable') {
        const topMat = /岩板|大理石/.test(itemName) || cat === 'nestedTable' ? makeMarbleMaterial(THREE) : makeWoodMaterial(THREE, true);
        const leg = makeMetalMaterial(THREE, 0x3f3a36);
        const r = Math.min(w, d) / 2;
        addCylinder(group, THREE, r, r, 3.2, topMat, 0, base + h - 3.2, 0);
        addCylinder(group, THREE, r * 0.92, r * 0.92, 1.1, makeWoodMaterial(THREE, false), 0, base + h - 4.6, 0);
        for (let i = 0; i < 3; i += 1) {
            const a = (Math.PI * 2 * i) / 3 + 0.4;
            addCylinder(group, THREE, 1.3, 2.1, h - 4.4, leg, Math.cos(a) * r * 0.42, base, Math.sin(a) * r * 0.42);
        }
        if (cat === 'nestedTable') {
            addCylinder(group, THREE, r * 0.62, r * 0.62, 2.8, makeWoodMaterial(THREE, true), r * 0.42, base + h - 16, r * 0.18);
            addCylinder(group, THREE, 2.2, 2.8, h - 18, leg, r * 0.42, base, r * 0.18);
        }
        return group;
    }

    if (cat === 'stackedWasher') {
        const body = makePbrMaterial(THREE, { color: 0xf4f1ea, roughness: 0.38, metalness: 0.08 });
        const drum = makePbrMaterial(THREE, { color: 0x1f2933, roughness: 0.16, metalness: 0.4 });
        addBox(group, THREE, w, h, d - 1.6, body, base, -0.6);
        [0.28, 0.68].forEach((t) => {
            const ring = addTorus(group, THREE, Math.min(w, h) * 0.16, 1.5, makeMetalMaterial(THREE, 0xc5ced6), 0, base + h * t, d / 2 - 0.2);
            ring.rotation.x = 0;
            const face = addCylinder(group, THREE, Math.min(w, h) * 0.12, Math.min(w, h) * 0.12, 1.4, drum, 0, base + h * t - 0.7, d / 2 - 0.9);
            face.rotation.x = Math.PI / 2;
            face.position.y = base + h * t;
        });
        return group;
    }

    if (cat === 'officeChair') {
        const mesh = makeFabricMaterial(THREE, 0x64748b);
        const seat = makeFabricMaterial(THREE, 0x475569);
        const metal = makeMetalMaterial(THREE, 0x3f3a36);
        addCylinder(group, THREE, 2.2, 2.2, 28, metal, 0, base + 8, 0);
        for (let i = 0; i < 5; i += 1) {
            const a = (Math.PI * 2 * i) / 5;
            const arm = addBox(group, THREE, 22, 1.6, 3.2, metal, base + 4);
            arm.rotation.y = a;
            arm.position.x = Math.cos(a) * 10;
            arm.position.z = Math.sin(a) * 10;
            addCylinder(group, THREE, 1.6, 1.6, 2.2, metal, Math.cos(a) * 20, base, Math.sin(a) * 20);
        }
        addSoftBox(group, THREE, w * 0.72, 6, d * 0.68, seat, 0, base + 40, 0, 2.2);
        const back = addSoftBox(group, THREE, w * 0.62, 42, 4, mesh, 0, base + 48, -d * 0.28, 2);
        back.rotation.x = -0.12;
        addBoxAt(group, THREE, 3.2, 16, 18, metal, -w * 0.34, base + 42, 0);
        addBoxAt(group, THREE, 3.2, 16, 18, metal, w * 0.34, base + 42, 0);
        return group;
    }

    if (cat === 'bench' || cat === 'ottoman' || cat === 'benchCabinet') {
        const fabric = makeFabricMaterial(THREE, 0xc4b09a);
        const wood = makeWoodMaterial(THREE, true);
        const seatH = cat === 'ottoman' ? 8 : 10;
        if (cat === 'benchCabinet') {
            addBox(group, THREE, w, h - 8, d, wood, base);
            addSoftBox(group, THREE, w - 4, 8, d - 4, fabric, 0, base + h - 8, 0, 2.2);
        } else {
            addSoftBox(group, THREE, w - 4, seatH, d - 4, fabric, 0, base + h - seatH, 0, 2.4);
            [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
                addCylinder(group, THREE, 1.4, 1.8, h - seatH, wood, sx * (w / 2 - 8), base, sz * (d / 2 - 7));
            });
        }
        return group;
    }

    if (cat === 'dishwasher' || cat === 'oven' || cat === 'microwave' || cat === 'waterDispenser' || cat === 'dehumidifier' || cat === 'robotVac' || cat === 'dryer') {
        const body = makeMetalMaterial(THREE, cat === 'oven' || cat === 'microwave' ? 0xd6d3d1 : 0xe5e7eb);
        const panel = makePbrMaterial(THREE, { color: 0x334155, roughness: 0.28, metalness: 0.32 });
        if (cat === 'robotVac') {
            addCylinder(group, THREE, w * 0.42, w * 0.46, 8, body, 0, base, 0);
            addBox(group, THREE, w * 0.7, h, d * 0.7, makePbrMaterial(THREE, { color: 0xf8fafc, roughness: 0.35 }), base, -d * 0.05);
            addCylinder(group, THREE, 4.2, 4.2, 2.2, panel, 0, base + 8.4, 0);
            return group;
        }
        addBox(group, THREE, w, h, d - 1.6, body, base, -0.6);
        addBox(group, THREE, w * 0.78, Math.max(6, h * 0.22), 1.2, panel, base + h * 0.62, d / 2 - 0.1);
        if (cat === 'oven' || cat === 'microwave') {
            addBox(group, THREE, w * 0.62, h * 0.42, 1.1, makePbrMaterial(THREE, { color: 0x1f2937, roughness: 0.2, metalness: 0.3 }), base + h * 0.22, d / 2 - 0.05);
        }
        if (cat === 'waterDispenser') {
            addCylinder(group, THREE, 6, 6, 16, makeGlassMaterial(THREE), 0, base + h, 0);
        }
        addHandle(group, THREE, w * 0.28, base + h * 0.42, d / 2 + 0.9, false);
        return group;
    }

    if (cat === 'towelRack') {
        const metal = makeMetalMaterial(THREE, 0xd6d3d1);
        addBoxAt(group, THREE, 2.2, h, 2.2, metal, -w / 2 + 2, base, 0);
        addBoxAt(group, THREE, 2.2, h, 2.2, metal, w / 2 - 2, base, 0);
        for (let i = 0; i < 4; i += 1) {
            addBox(group, THREE, w - 4, 1.3, 1.3, metal, base + 10 + i * ((h - 18) / 3));
        }
        return group;
    }

    if (cat === 'laundrySink') {
        const ceramic = makePorcelainMaterial(THREE);
        addBox(group, THREE, w, h - 8, d, makePbrMaterial(THREE, { color: 0xf1f5f9, roughness: 0.4 }), base);
        addBox(group, THREE, w - 8, 6, d - 8, ceramic, base + h - 10);
        addBox(group, THREE, w - 14, 3, d - 14, makePbrMaterial(THREE, { color: 0x7ea3b4, roughness: 0.25 }), base + h - 8);
        addCurvedFaucet(group, THREE, makeMetalMaterial(THREE, 0xd6d3d1), 0, base + h - 4, -d * 0.22);
        return group;
    }

    if (cat === 'coatRack') {
        const wood = makeWoodMaterial(THREE, false, 'walnut');
        addBox(group, THREE, w, 3, d, wood, base);
        addBox(group, THREE, 3.2, h, 3.2, wood, base, 0);
        addBox(group, THREE, w * 0.8, 2.2, 2.2, wood, base + h - 8);
        return group;
    }

    if (cat === 'monitor') {
        const bezel = makePbrMaterial(THREE, { color: 0x1f2937, roughness: 0.32, metalness: 0.3 });
        addBox(group, THREE, w, h - 8, 2.4, bezel, base + 8);
        addBox(group, THREE, w - 3, h - 12, 0.7, makePbrMaterial(THREE, { color: 0x1d4e68, roughness: 0.16, emissive: 0x16384c, emissiveIntensity: 0.35 }), base + 10, 1.4);
        addBox(group, THREE, 10, 8, 6, makeMetalMaterial(THREE, 0x44403c), base);
        return group;
    }

    if (cat === 'wallTv') {
        const bezel = makePbrMaterial(THREE, { color: 0x1f2937, roughness: 0.34, metalness: 0.35 });
        addBox(group, THREE, w, h, Math.max(3.2, d * 0.7), bezel, base);
        addBox(group, THREE, w - 4, h - 4, 0.8, makePbrMaterial(THREE, { color: 0x1d4e68, roughness: 0.16, emissive: 0x16384c, emissiveIntensity: 0.4 }), base + 2, 1.5);
        return group;
    }

    if (cat === 'pictureRail') {
        buildPictureRail(group, THREE, w, h, d, base, fix);
        return group;
    }

    if (cat === 'sofaFeatureWall' || cat === 'artFeatureWall') {
        buildSofaFeatureWall(group, THREE, w, h, d, base, fix, itemName);
        return group;
    }

    if (cat === 'shoeCabinet') {
        buildShoeCabinet(group, THREE, w, h, d, base, fix, itemName);
        return group;
    }

    if (cat === 'wallCabinet' || cat === 'bookshelf' || cat === 'dresser' || cat === 'nightstand') {
        const tall = cat === 'bookshelf' || h > 140;
        addPaneledCabinet(group, THREE, w, h, d, base, {
            doors: cat === 'bookshelf' ? 0 : undefined,
            counter: !tall,
            overhang: 1.4,
            finish: fix.finish || 'oak',
            cabinetStyle: fix.cabinetStyle,
            cabinetLed: fix.cabinetLed,
            name: itemName,
        });
        return group;
    }

    if (/餐邊|電器櫃/.test(itemName)) {
        buildSideboardCabinet(group, THREE, w, h, d, base, fix);
        return group;
    }

    addPaneledCabinet(group, THREE, w, h, d, base, {
        doors: doorCountForWidth(w),
        counter: h < 120,
        overhang: 1.6,
        finish: fix.finish || 'oak',
        cabinetStyle: fix.cabinetStyle,
        cabinetLed: fix.cabinetLed,
    });
    return group;
}

/**
 * @param {typeof import('three')} THREE
 * @param {string} text
 * @param {number} [accentHex]
 */
export function createLabelSprite(THREE, text, accentHex = 0xb45309) {
    const label = String(text || '').slice(0, 24);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const fontSize = 30;
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    const metrics = ctx.measureText(label);
    const pad = 14;
    canvas.width = Math.ceil(metrics.width + pad * 2);
    canvas.height = fontSize + pad * 2;
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    const accent = `#${(accentHex >>> 0).toString(16).padStart(6, '0')}`;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    const r = 8;
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(0, 0, cw, ch, r);
    else ctx.rect(0, 0, cw, ch);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, pad, fontSize + pad / 2 - 2);

    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    const matSprite = new THREE.SpriteMaterial({
        map: tex,
        depthTest: false,
        transparent: true,
        sizeAttenuation: true,
    });
    const sprite = new THREE.Sprite(matSprite);
    sprite.scale.set(1, 1, 1);
    sprite.renderOrder = 999;
    sprite.userData.lp3dCabinetLabel = true;
    return sprite;
}
