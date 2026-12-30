/**
 * 圓弧牆、拱門與包柱：2D 平面符號與 3D 曲面造型。
 */

import {
    makePbrMaterial,
    makePlasterMaterial,
    makeWoodMaterial,
    makeMarbleMaterial,
} from './LP_3D_materials.js?v=34';

export const CURVED_WALL_NAMES = [
    '圓弧轉角牆',
    '弧形造型牆',
    '圓弧拱門',
    '弧形包柱',
    '弧形半高隔間牆',
];

export function isCurvedWallName(name) {
    return /圓弧轉角牆|弧形造型牆|圓弧拱門|弧形包柱|弧形半高隔間/.test(String(name || ''));
}

export function isArchwayName(name) {
    return /圓弧拱門|拱形門洞/.test(String(name || ''));
}

export function curvedWallPlanSvg(name, width, depth) {
    const w = Math.max(24, Number(width) || 90);
    const d = Math.max(12, Number(depth) || 16);
    const stroke = '#334155';
    const fill = '#f4efe6';
    let body = '';
    if (/圓弧轉角牆/.test(name)) {
        body = `
            <path d="M2 ${d - 2} L2 ${d * 0.42} A ${w * 0.56} ${d * 0.56} 0 0 1 ${w * 0.58} 2 L${w - 2} 2 L${w - 2} ${d * 0.28} A ${w * 0.34} ${d * 0.34} 0 0 0 ${d * 0.28} ${d - 2} Z"
                fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
    } else if (/弧形造型牆/.test(name)) {
        body = `
            <path d="M2 ${d - 2} Q ${w / 2} ${-d * 0.15} ${w - 2} ${d - 2} L${w - 2} ${d * 0.42} Q ${w / 2} ${d * 0.08} 2 ${d * 0.42} Z"
                fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
            <path d="M8 ${d * 0.55} Q ${w / 2} ${d * 0.22} ${w - 8} ${d * 0.55}" fill="none" stroke="#f5c16c" stroke-width="1.4"/>`;
    } else if (/圓弧拱門/.test(name)) {
        const pier = Math.max(6, w * 0.16);
        body = `
            <rect x="1" y="1" width="${w - 2}" height="${d - 2}" fill="#f8fafc" stroke="${stroke}" stroke-width="1.4"/>
            <path d="M${pier} ${d - 1} L${pier} ${d * 0.55} A ${(w - pier * 2) / 2} ${d * 0.7} 0 0 1 ${w - pier} ${d * 0.55} L${w - pier} ${d - 1}"
                fill="none" stroke="${stroke}" stroke-width="1.6"/>
            <rect x="${pier}" y="${d * 0.62}" width="${w - pier * 2}" height="${d * 0.36}" fill="#ffffff"/>`;
    } else if (/弧形包柱/.test(name)) {
        body = `
            <ellipse cx="${w / 2}" cy="${d / 2}" rx="${w / 2 - 2}" ry="${d / 2 - 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
            <ellipse cx="${w / 2}" cy="${d / 2}" rx="${w / 2 - 7}" ry="${d / 2 - 7}" fill="none" stroke="#c4a574" stroke-width="1.2"/>`;
    } else {
        body = `
            <path d="M2 ${d - 2} Q ${w / 2} 1 ${w - 2} ${d - 2} L${w - 6} ${d - 2} Q ${w / 2} ${d * 0.38} 6 ${d - 2} Z"
                fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 ${w} ${d}">${body}</svg>`;
}

function wallMaterial(THREE, finish) {
    if (finish === 'slat' || finish === 'walnut') return makeWoodMaterial(THREE, false, finish === 'walnut' ? 'walnut' : 'oak');
    if (finish === 'oak') return makeWoodMaterial(THREE, true, 'oak');
    if (finish === 'travertine' || finish === 'stone') return makeMarbleMaterial(THREE);
    if (finish === 'microcement' || finish === 'gray') {
        return makePbrMaterial(THREE, { color: finish === 'gray' ? 0x9ca3af : 0xcbbba8, roughness: 0.86, metalness: 0 });
    }
    if (finish === 'art' || finish === 'warm') {
        return makePbrMaterial(THREE, { color: 0xe4d3c0, roughness: 0.9, metalness: 0 });
    }
    if (finish === 'white') return makePlasterMaterial(THREE, 0xf4f1ea);
    return makePlasterMaterial(THREE, 0xf3efe8);
}

function addMesh(group, THREE, geo, material, y = 0) {
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.y = y;
    group.add(mesh);
    return mesh;
}

function extrudeShape(THREE, shape, depth, height) {
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: false,
        curveSegments: 28,
        steps: 1,
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
}

export function buildCurvedWallGroup(THREE, fix) {
    const group = new THREE.Group();
    const name = String(fix.name || fix.label || '');
    const w = fix.widthCm;
    const d = fix.depthCm;
    const h = fix.heightCm;
    const base = fix.baseYCm ?? 0;
    const mat = wallMaterial(THREE, fix.finish || 'plaster');
    group.userData.lp3dModelKind = 'curvedWall';

    if (/圓弧轉角牆/.test(name)) {
        const outer = Math.max(w, d);
        const thick = Math.max(8, Math.min(w, d) * 0.22);
        const shape = new THREE.Shape();
        shape.absarc(0, 0, outer, 0, Math.PI / 2, false);
        shape.lineTo(0, outer - thick);
        shape.absarc(0, 0, Math.max(4, outer - thick), Math.PI / 2, 0, true);
        shape.closePath();
        const geo = extrudeShape(THREE, shape, thick, h);
        const mesh = addMesh(group, THREE, geo, mat, base);
        mesh.position.set(-w / 2, base, d / 2);
        return group;
    }

    if (/弧形造型牆/.test(name)) {
        const shape = new THREE.Shape();
        const bulge = Math.max(36, d * 1.6);
        shape.moveTo(-w / 2, -d / 2);
        shape.quadraticCurveTo(0, -d / 2 - bulge, w / 2, -d / 2);
        shape.lineTo(w / 2, d / 2);
        shape.quadraticCurveTo(0, d / 2 - bulge * 0.35, -w / 2, d / 2);
        shape.closePath();
        const geo = extrudeShape(THREE, shape, d, h);
        addMesh(group, THREE, geo, mat, base);
        const led = makePbrMaterial(THREE, {
            color: 0xffe2b0,
            roughness: 0.35,
            emissive: 0xffc98a,
            emissiveIntensity: 0.85,
        });
        const strip = new THREE.Mesh(new THREE.TorusGeometry(Math.max(12, w * 0.42), 1.3, 8, 36, Math.PI), led);
        strip.rotation.x = Math.PI / 2;
        strip.position.set(0, base + h * 0.72, d * 0.15);
        group.add(strip);
        return group;
    }

    if (/圓弧拱門/.test(name)) {
        const shape = new THREE.Shape();
        shape.moveTo(-w / 2, 0);
        shape.lineTo(w / 2, 0);
        shape.lineTo(w / 2, h);
        shape.lineTo(-w / 2, h);
        shape.closePath();
        const openingW = Math.max(40, w * 0.62);
        const radius = openingW / 2;
        const spring = Math.max(radius + 8, h * 0.52);
        const hole = new THREE.Path();
        hole.moveTo(-radius, 0.2);
        hole.lineTo(-radius, spring);
        hole.absarc(0, spring, radius, Math.PI, 0, true);
        hole.lineTo(radius, 0.2);
        hole.closePath();
        shape.holes.push(hole);
        const geo = new THREE.ExtrudeGeometry(shape, {
            depth: Math.max(8, d),
            bevelEnabled: false,
            curveSegments: 28,
        });
        geo.translate(0, 0, -Math.max(8, d) / 2);
        addMesh(group, THREE, geo, mat, base);
        group.userData.lp3dArchway = true;
        return group;
    }

    if (/弧形包柱/.test(name)) {
        const radius = Math.max(8, Math.min(w, d) / 2);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, h, 32), mat);
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        shaft.position.y = base + h / 2;
        group.add(shaft);
        const slatMat = makeWoodMaterial(THREE, false, 'oak');
        const count = 18;
        for (let i = 0; i < count; i += 1) {
            const a = (i / count) * Math.PI * 2;
            const slat = new THREE.Mesh(new THREE.BoxGeometry(2.2, h - 8, 1.4), slatMat);
            slat.position.set(Math.cos(a) * (radius + 0.8), base + h / 2, Math.sin(a) * (radius + 0.8));
            slat.rotation.y = -a;
            slat.castShadow = true;
            group.add(slat);
        }
        return group;
    }

    const shape = new THREE.Shape();
    const bulge = Math.max(28, d * 1.8);
    shape.moveTo(-w / 2, 0);
    shape.quadraticCurveTo(0, -bulge, w / 2, 0);
    shape.lineTo(w / 2, Math.max(8, d * 0.55));
    shape.quadraticCurveTo(0, Math.max(8, d * 0.55) - bulge * 0.45, -w / 2, Math.max(8, d * 0.55));
    shape.closePath();
    const geo = extrudeShape(THREE, shape, d, h);
    addMesh(group, THREE, geo, mat, base);
    const cap = makeMarbleMaterial(THREE);
    const capMesh = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, Math.max(10, d)), cap);
    // 蓋板底面略高於牆頂，避免與牆頂共面閃爍
    capMesh.position.y = base + h + 1.6 + 0.12;
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    group.add(capMesh);
    return group;
}
