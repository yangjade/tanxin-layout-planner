import * as THREE from 'three';
import { OrbitControls } from './vendor/three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from './vendor/three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/three/examples/jsm/postprocessing/RenderPass.js';
import { SSAOPass } from './vendor/three/examples/jsm/postprocessing/SSAOPass.js';
import { OutputPass } from './vendor/three/examples/jsm/postprocessing/OutputPass.js';
import { loadNormalizedGlb, resolveFixtureGlbSource } from './LP_glbLoader.js?v=34';
import { loadNormalizedImportedModel, resolveImportedModelSource } from './LP_model_import.js?v=34';
import { Brush, Evaluator, SUBTRACTION } from './vendor/three-bvh-csg/index.module.js';
import {
    buildLayout3DDescriptor,
    openingCutsWall,
    openingAssociatesWithWall,
    LP_3D_DEFAULTS,
    ringCentroidXZ,
    fixtureFootprintSamplePointsXZ,
    pointInPolygonXZ,
    pointInWallBand,
    axisAlignedBoundsXZ,
    boundsXZMatch,
    boundsXZDelta,
    computeWalkRoomPreviewPose,
    expandFloorRingToInnerFace,
} from './LP_3D_scene.js?v=34';
import {
    buildFixtureMeshGroup,
    attachDoorWindowPlanMarker,
    createLabelSprite,
    LP_3D_CATEGORY_COLORS,
    applyFinishToObject3D,
    fixtureFinishTintAllowed,
} from './LP_3D_furniture.js?v=34';
import {
    makePlasterMaterial,
    makeArtPaintMaterial,
    makeFloorMaterial,
    makePbrMaterial,
    makeWoodMaterial,
    applyFloorTextureAnisotropy,
    preloadFloorPhotoMaps,
    waitForFloorPhotoMaps,
} from './LP_3D_materials.js?v=34';
import {
    LP_3D_PIXEL_SAMPLE_RGB,
    colorDistanceRgb,
    isBgLikeRgb,
    isWallLikeRgb,
} from './LP_3D_pixel_rgb.js?v=34';
import { createWalkController } from './LP_3D_walk.js?v=34';
import { disposeObject3D, disposeBrushGeometry } from './LP_3D_dispose.js?v=34';
import {
    ORBIT_CAMERA_PRESETS,
    computeOrbitPresetCamera,
    renderSceneToPngBlob,
    downloadBlobAsFile,
    formatLayout3DPngFilename,
} from './LP_3D_snapshot.js?v=34';
import {
    createWalkCollisionCache,
    resolveWalkBodyRadiusCm,
    resolveWalkSpawnXZ,
    resolveOpeningCutterCenterOnWall,
    partitionSegmentToObb,
    partitionRotationY,
} from './LP_3D_walk_collision.js?v=34';
import {
    lightingPresetById,
    sanitizeFixtureDisplayName,
    WALL_FINISHES,
    wallFacingCamera,
    cutawayClipPlanesForRoom,
    cutawaySignature,
    shouldRefreshCutawayMaterials,
    shouldRecompileCutawayMaterials,
} from './LP_designpro.js?v=34';

/** ExtrudeGeometry 旋轉後 shape.y 對應 world -Z，與 fixture 的 centerZ 一致 */
function shapePointXZ(p) {
    return { x: p.x, y: -p.z };
}

function shapeSignedArea(ring) {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
        const a = shapePointXZ(ring[i]);
        const b = shapePointXZ(ring[(i + 1) % ring.length]);
        sum += a.x * b.y - b.x * a.y;
    }
    return sum / 2;
}

/** Three.js Shape 外圈需 CCW（shape 平面） */
function ringForShapeOuter(ring) {
    if (!ring?.length) return ring;
    return shapeSignedArea(ring) < 0 ? [...ring].reverse() : ring;
}

function ringForShapeHole(ring) {
    return [...ringForShapeOuter(ring)].reverse();
}

function makeShapeFromRing(outer, inner) {
    const shape = new THREE.Shape();
    const outerRing = ringForShapeOuter(outer);
    outerRing.forEach((p, i) => {
        const s = shapePointXZ(p);
        if (i === 0) shape.moveTo(s.x, s.y);
        else shape.lineTo(s.x, s.y);
    });
    shape.closePath();
    if (inner && inner.length >= 3) {
        const hole = new THREE.Path();
        const innerRing = ringForShapeHole(inner);
        innerRing.forEach((p, i) => {
            const s = shapePointXZ(p);
            if (i === 0) hole.moveTo(s.x, s.y);
            else hole.lineTo(s.x, s.y);
        });
        hole.closePath();
        shape.holes.push(hole);
    }
    return shape;
}

function makeShapeFromSingleRing(ring) {
    const shape = new THREE.Shape();
    const oriented = ringForShapeOuter(ring);
    oriented.forEach((p, i) => {
        const s = shapePointXZ(p);
        if (i === 0) shape.moveTo(s.x, s.y);
        else shape.lineTo(s.x, s.y);
    });
    shape.closePath();
    return shape;
}

/** 牆頂淺色蓋板厚度；牆身停在蓋板下方，避免頂面與側面共面閃爍 */
const WALL_TOP_CAP_THICKNESS_CM = 3.2;
const WALL_CAP_CLEARANCE_CM = 0.15;

function wallBodyHeightCm(wallHeightCm) {
    const height = Number(wallHeightCm) || 0;
    return Math.max(4, height - WALL_TOP_CAP_THICKNESS_CM - WALL_CAP_CLEARANCE_CM);
}

function buildWallBrush(wall, wallMat, openings, defaults) {
    const shape = makeShapeFromRing(wall.outer, wall.inner);
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: wallBodyHeightCm(wall.heightCm),
        bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2);

    let brush = new Brush(geo, wallMat);
    brush.updateMatrixWorld();

    const cutters = openings.filter((op) => openingCutsWall(wall, op));
    if (!cutters.length) return brush;

    const evaluator = new Evaluator();
    const mw = defaults.WALL_CUT_MARGIN_W_CM;
    const mh = defaults.WALL_CUT_MARGIN_H_CM;
    const md = defaults.WALL_CUT_DEPTH_CM;

    for (const op of cutters) {
        const cutGeo = new THREE.BoxGeometry(
            op.widthCm + mw,
            op.heightCm + mh,
            Math.max(op.depthCm + md, 30),
        );
        const cutCenter = resolveOpeningCutterCenterOnWall(wall, op);
        const cutBrush = new Brush(cutGeo);
        cutBrush.position.set(cutCenter.centerX, op.baseYCm + op.heightCm / 2, cutCenter.centerZ);
        cutBrush.rotation.y = (-op.rotationDeg * Math.PI) / 180;
        cutBrush.updateMatrixWorld();
        const prev = brush;
        brush = evaluator.evaluate(prev, cutBrush, SUBTRACTION);
        if (prev !== brush) disposeBrushGeometry(prev);
        disposeBrushGeometry(cutBrush);
    }
    return brush;
}

function buildSlabMesh(ring, yCm, thicknessCm, material) {
    const shape = makeShapeFromSingleRing(ring);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thicknessCm, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = yCm - thicknessCm;
    mesh.receiveShadow = true;
    return mesh;
}

function buildWallTopCapMesh(wall, material, capThicknessCm) {
    const shape = makeShapeFromRing(wall.outer, wall.inner);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: capThicknessCm, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = wall.heightCm - capThicknessCm;
    mesh.userData.lp3dWallTopCap = true;
    return mesh;
}

/** 俯視隔間牆（薄板，與外牆 plan ring 同層） */
function buildPartitionPlanMesh(obb, material) {
    const len = obb.halfW * 2;
    const thick = obb.halfD * 2;
    const geo = new THREE.BoxGeometry(len, 0.4, thick);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(obb.cx, 0.2, obb.cz);
    mesh.rotation.y = partitionRotationY(obb);
    mesh.userData.lp3dPartitionPlan = true;
    return mesh;
}

/** 俯視平面牆環（與地板同高，避免透視下牆頂 cap 與地板視差空隙） */
function buildWallPlanRingMesh(wall, material) {
    const shape = makeShapeFromRing(wall.outer, wall.inner);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = 0.13;
    mesh.renderOrder = 5;
    mesh.visible = false;
    mesh.userData.lp3dWallPlanRing = true;
    return mesh;
}

/** 俯視填滿牆內圈（ShapeGeometry 避免 Extrude 內縮） */
function ringCentroidLocal(ring) {
    let x = 0;
    let z = 0;
    for (const p of ring) {
        x += p.x;
        z += p.z;
    }
    const n = Math.max(ring.length, 1);
    return { x: x / n, z: z / n };
}

function addBaseboardsAlongRing(root, THREE, ring, material) {
    if (!ring || ring.length < 3) return;
    const c = ringCentroidLocal(ring);
    for (let i = 0; i < ring.length; i += 1) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 8) continue;
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        let nx = c.x - mx;
        let nz = c.z - mz;
        const nLen = Math.hypot(nx, nz) || 1;
        nx /= nLen;
        nz /= nLen;
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(len, 9, 1.8),
            material,
        );
        mesh.position.set(mx + nx * 1.1, 4.5, mz + nz * 1.1);
        mesh.rotation.y = Math.atan2(-dz, dx);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.lp3dBaseboard = true;
        root.add(mesh);
    }
}

function addPartitionBaseboard(root, THREE, obb, material) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(obb.halfW * 2, 9, obb.halfD * 2 + 2.4),
        material,
    );
    mesh.position.set(obb.cx, 4.5, obb.cz);
    mesh.rotation.y = partitionRotationY(obb);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.lp3dBaseboard = true;
    root.add(mesh);
}

function buildFloorTopCoverMesh(ring, material) {
    const shape = makeShapeFromSingleRing(ring);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = 0.1;
    mesh.renderOrder = 12;
    mesh.userData.lp3dFloorTop = true;
    return mesh;
}

/**
 * @param {{ mountEl: HTMLElement, getData: () => { workspaceSize: number, placedCabinets: unknown[], drawnAreas: unknown[] }, onRequestClose?: () => void }} options
 */
export function createLayoutPlanner3DViewer(options) {
    const { mountEl, getData, onRequestClose } = options;
    const overlayEl = mountEl.closest('#lp-3d-overlay') || mountEl.parentElement;

    let renderer = null;
    let scene = null;
    let camera = null;
    let controls = null;
    let walk = null;
    let animationId = null;
    let resizeObserver = null;
    let isOpen = false;
    let viewMode = 'orbit';
    let showCeiling = false;
    let lastDesc = null;
    let wallOpacity = 1;
    let sunLight = null;
    let ceilingFillLight = null;
    let windowFillLight = null;
    let hemiLight = null;
    let ambLight = null;
    let fillLight = null;
    let lightingMood = 'warm';
    let hqLighting = false;
    let composer = null;
    let ssaoPass = null;
    let glbLoadSeq = 0;
    let glbReadyPromise = Promise.resolve();
    let cutawayEnabled = true;
    let lastCutawayKey = null;
    let lastCutawayPlaneCount = 0;
    let lastCutawayFacing = { minZ: false, maxZ: false, minX: false, maxX: false };
    let floorOpacity = 1;
    let labelsVisible = false;
    let selectedFixtureId = null;
    let selectedFixtureIds = [];
    let selectionHelper = null;
    let selectionHelpers = [];
    let selectionHelperCaptureHidden = false;
    let fixtureDrag = null;
    let catalogDragLock = false;
    let catalogDropPreview = null;
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const floorHit = new THREE.Vector3();
    let eyeHeightCm = LP_3D_DEFAULTS.WALK_EYE_HEIGHT_CM;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const walkCollisionCache = createWalkCollisionCache();
    let lastTick = performance.now();
    let orbitBookmark = null;
    let rebuildCount = 0;
    let walkCreateCount = 0;
    let topDownPresentationSeq = 0;
    let topDownPresentationAppliedSeq = 0;

    const contentGroup = { current: null };
    const ceilingGroup = { current: null };
    const labelGroup = { current: null };
    const wallMeshes = { current: [] };
    const wallCapMeshes = { current: [] };
    const wallPlanRingMeshes = { current: [] };
    let wallCapMatStandard = null;
    let wallCapMatTopDown = null;
    const floorMeshes = { current: [] };
    const fixtureGroups = { current: new Map() };
    const BASEBOARD_HEIGHT_CM = 9;
    const BASEBOARD_DEPTH_CM = 1.8;
    let envMapTarget = null;
    let pmremGenerator = null;
    let cameraAnim = null;
    let orbitZoomBaseline = null;
    const FLOOR_SAMPLE_RGB = LP_3D_PIXEL_SAMPLE_RGB.floor;
    const SCENE_BG_SAMPLE_RGB = LP_3D_PIXEL_SAMPLE_RGB.sceneBg;
    const WALL_SAMPLE_RGB = LP_3D_PIXEL_SAMPLE_RGB.wall;
    const WALL_CAP_SAMPLE_RGB = LP_3D_PIXEL_SAMPLE_RGB.wallCap;
    const CABINET_SAMPLE_RGB = { r: 196, g: 165, b: 116 };
    const LABEL_BG_SAMPLE_RGB = { r: 15, g: 23, b: 42 };

    const hintEl = overlayEl?.querySelector('#lp-3d-hint');
    const btnOrbit = overlayEl?.querySelector('#lp-3d-btn-orbit');
    const btnWalk = overlayEl?.querySelector('#lp-3d-btn-walk');
    const btnReset = overlayEl?.querySelector('#lp-3d-btn-reset');
    const btnExit = overlayEl?.querySelector('#lp-3d-btn-exit-2d');
    const ceilingToggle = overlayEl?.querySelector('#lp-3d-ceiling-toggle');
    const btnPresetTop = overlayEl?.querySelector('#lp-3d-btn-preset-top');
    const btnPresetFront = overlayEl?.querySelector('#lp-3d-btn-preset-front');
    const btnPresetCorner = overlayEl?.querySelector('#lp-3d-btn-preset-corner');
    const presetSelect = overlayEl?.querySelector('#lp-3d-preset-select');
    const btnSavePng = overlayEl?.querySelector('#lp-3d-btn-save-png');

    let lastViewerHint = '';

    function setHint(text) {
        lastViewerHint = text;
        if (hintEl) hintEl.textContent = text;
    }

    function updateToolbarActive() {
        btnOrbit?.classList.toggle('lp-3d-active', viewMode === 'orbit');
        btnWalk?.classList.toggle('lp-3d-active', viewMode === 'walk');
    }

    function applyViewMode() {
        if (!controls || !walk || !camera) return;
        if (viewMode === 'orbit') {
            walk?.setActive(false);
            controls.enabled = true;
            setHint('鳥瞰：左鍵旋轉 · 右鍵平移 · 滾輪縮放');
            applyOrbitWallPresentation();
        } else {
            controls.enabled = false;
            walk?.setActive(true);
            camera.up.set(0, 1, 0);
            camera.rotation.z = 0;
            restoreSolidWallsForWalk();
            setHint('室內：WASD 移動 · 按住左鍵轉向 · 手機左半拖移動、右半轉向');
        }
        updateToolbarActive();
    }

    function forEachMaterial(material, fn) {
        if (!material) return;
        if (Array.isArray(material)) {
            for (const mat of material) {
                if (mat) fn(mat);
            }
            return;
        }
        fn(material);
    }

    function restoreSolidWallsForWalk() {
        for (const mesh of wallMeshes.current) {
            mesh.visible = true;
            mesh.scale.y = 1;
            forEachMaterial(mesh.material, (mat) => {
                mat.transparent = wallOpacity < 0.999;
                mat.opacity = wallOpacity;
                mat.depthWrite = wallOpacity > 0.92;
                mat.side = THREE.DoubleSide;
                mat.needsUpdate = true;
            });
        }
        for (const cap of wallCapMeshes.current) {
            cap.visible = wallOpacity > 0.2;
        }
        contentGroup.current?.traverse((obj) => {
            if (obj.userData?.lp3dBaseboard) obj.visible = true;
        });
        for (const ring of wallPlanRingMeshes.current) {
            ring.visible = false;
        }
        lastOrbitWallCut = null;
        applyDoorWindowPlanLayoutForView();
    }

    function resetOrbitCamera(desc) {
        applyOrbitPresetInternal(ORBIT_CAMERA_PRESETS.CORNER_ISO, desc, { hideCeiling: true });
    }

    function applyOrbitPresetInternal(presetId, desc, opts = {}) {
        if (!camera || !controls) return;
        const { position, target } = computeOrbitPresetCamera(presetId, desc, LP_3D_DEFAULTS);
        if (opts.animate) {
            cameraAnim = {
                fromPos: camera.position.clone(),
                fromTarget: controls.target.clone(),
                toPos: new THREE.Vector3(position.x, position.y, position.z),
                toTarget: new THREE.Vector3(target.x, target.y, target.z),
                start: performance.now(),
                duration: 460,
            };
        } else {
            cameraAnim = null;
            camera.position.set(position.x, position.y, position.z);
            controls.target.set(target.x, target.y, target.z);
            controls.update();
        }
        orbitBookmark = {
            pos: new THREE.Vector3(position.x, position.y, position.z),
            target: new THREE.Vector3(target.x, target.y, target.z),
        };
        if (opts.hideCeiling) {
            showCeiling = false;
            if (ceilingToggle) ceilingToggle.checked = false;
            if (ceilingGroup.current) ceilingGroup.current.visible = false;
        }
        applyOrbitWallPresentation();
    }

    function resetWalkCamera(desc) {
        const ring = desc.walkBounds?.rings?.[0];
        const pose = ring ? computeWalkRoomPreviewPose(ring) : null;
        if (pose) {
            walk.setPosition(pose.x, pose.z);
            walk.lookAt(pose.lookX, pose.lookZ);
            if (pose.pitch != null) walk.setPitch(pose.pitch);
            walk.resetLevelOrientation();
            return;
        }
        const c = ring?.length ? ringCentroidXZ(ring) : { x: 0, z: 0 };
        const bodyR = resolveWalkBodyRadiusCm(desc);
        const collision = walkCollisionCache.get(desc);
        const spawn = resolveWalkSpawnXZ(c.x, c.z, collision, bodyR);
        walk.setPosition(spawn.x, spawn.z);
        walk.lookAt(spawn.x, spawn.z - 80);
    }

    function ensureWalk() {
        if (walk) return;
        walkCreateCount += 1;
        walk = createWalkController({
            camera,
            domElement: renderer.domElement,
            eyeHeightCm,
            getWalkBounds: () => lastDesc?.walkBounds ?? null,
            getWalkCollision: () => walkCollisionCache.get(lastDesc),
            getWalkBodyRadiusCm: () => (lastDesc ? resolveWalkBodyRadiusCm(lastDesc) : 20),
        });
    }

    function resetView() {
        if (!lastDesc) return;
        if (viewMode === 'orbit') resetOrbitCamera(lastDesc);
        else resetWalkCamera(lastDesc);
    }

    function applyOrbitPreset(presetId) {
        if (!lastDesc || !camera || !controls) return;
        viewMode = 'orbit';
        applyViewMode();
        applyOrbitPresetInternal(presetId, lastDesc, { animate: true });
    }

    function applyLightingMood(id) {
        const preset = lightingPresetById(id);
        lightingMood = preset.id;
        if (!scene || !renderer) return;
        scene.background = new THREE.Color(preset.background);
        renderer.toneMappingExposure = preset.exposure;
        if (scene.environmentIntensity !== undefined) scene.environmentIntensity = preset.environmentIntensity;
        if (hemiLight) {
            hemiLight.color.setHex(preset.hemiSky);
            hemiLight.groundColor.setHex(preset.hemiGround);
            hemiLight.intensity = preset.hemiIntensity;
        }
        if (ambLight) {
            ambLight.color.setHex(preset.ambient);
            ambLight.intensity = preset.ambientIntensity;
        }
        if (sunLight) {
            sunLight.color.setHex(preset.sun);
            sunLight.intensity = preset.sunIntensity;
        }
        if (fillLight) {
            fillLight.color.setHex(preset.fill);
            fillLight.intensity = preset.fillIntensity;
        }
        if (ceilingFillLight) {
            ceilingFillLight.color.setHex(preset.ceiling);
            ceilingFillLight.intensity = preset.ceilingIntensity;
        }
        if (windowFillLight) {
            windowFillLight.color.setHex(preset.window);
            windowFillLight.intensity = preset.windowIntensity;
        }
    }

    function wallCutawayMaterials() {
        const mats = [];
        const seen = new Set();
        const add = (mat) => {
            if (!mat || seen.has(mat)) return;
            seen.add(mat);
            mats.push(mat);
        };
        for (const mesh of wallMeshes.current) {
            forEachMaterial(mesh.material, add);
        }
        if (wallCapMatStandard) add(wallCapMatStandard);
        return mats;
    }

    function applyNearWallCutaway() {
        if (!renderer || !camera || !lastDesc) return;
        const mats = wallCutawayMaterials();
        const active = (cutawayEnabled || wallOpacity < 0.98) && viewMode === 'orbit' && !isOrbitTopDownView();
        const ring = lastDesc.walls?.[0]?.inner || lastDesc.walkBounds?.rings?.[0] || [];
        let nextKey = 'off';
        let facingIds = [];
        let sides = [];
        if (active && ring.length >= 3) {
            let minX = Infinity;
            let maxX = -Infinity;
            let minZ = Infinity;
            let maxZ = -Infinity;
            for (const p of ring) {
                minX = Math.min(minX, p.x);
                maxX = Math.max(maxX, p.x);
                minZ = Math.min(minZ, p.z);
                maxZ = Math.max(maxZ, p.z);
            }
            const center = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
            const cam = { x: camera.position.x, z: camera.position.z };
            sides = cutawayClipPlanesForRoom({ minX, maxX, minZ, maxZ });
            for (const side of sides) {
                const facing = wallFacingCamera(side.mid, center, cam, !!lastCutawayFacing[side.id]);
                lastCutawayFacing[side.id] = facing;
                if (facing) facingIds.push(side.id);
            }
            nextKey = cutawaySignature(true, facingIds);
        } else {
            lastCutawayFacing = { minZ: false, maxZ: false, minX: false, maxX: false };
        }
        if (!shouldRefreshCutawayMaterials(lastCutawayKey, nextKey)) return;
        const planes = sides
            .filter((side) => facingIds.includes(side.id))
            .map((side) => new THREE.Plane(
                new THREE.Vector3(side.normal.x, side.normal.y, side.normal.z),
                side.constant,
            ));
        const nextCount = planes.length;
        const recompile = shouldRecompileCutawayMaterials(lastCutawayPlaneCount, nextCount);
        if (nextCount > 0) renderer.localClippingEnabled = true;
        mats.forEach((mat) => {
            mat.clippingPlanes = planes;
            mat.clipShadows = nextCount > 0;
            if (recompile) mat.needsUpdate = true;
        });
        if (ssaoPass?.normalMaterial) {
            ssaoPass.normalMaterial.clippingPlanes = planes;
            ssaoPass.normalMaterial.clipShadows = nextCount > 0;
            ssaoPass.normalMaterial.needsUpdate = true;
        }
        lastCutawayKey = nextKey;
        lastCutawayPlaneCount = nextCount;
    }

    async function saveCurrentViewPng() {
        if (!renderer || !scene || !camera) return;
        const helperWasVisible = selectionHelper ? selectionHelper.visible : false;
        if (selectionHelper) selectionHelper.visible = false;
        renderFrame();
        const blob = await renderSceneToPngBlob(THREE, renderer, scene, camera);
        if (selectionHelper) selectionHelper.visible = helperWasVisible;
        downloadBlobAsFile(blob, formatLayout3DPngFilename());
    }

    function livePixelRatio() {
        return Math.min(window.devicePixelRatio || 1, 1.5);
    }

    function restoreOrbitInteraction() {
        fixtureDrag = null;
        if (!controls) return;
        if (catalogDragLock) {
            controls.enabled = false;
            controls.enableRotate = false;
            return;
        }
        if (viewMode === 'orbit') {
            controls.enabled = true;
            controls.enableRotate = true;
        } else {
            controls.enabled = false;
        }
    }

    function renderFrame() {
        if (!renderer || !scene || !camera) return;
        if (hqLighting && composer && composer.enabled !== false) {
            try {
                composer.render();
                return;
            } catch (err) {
                console.warn('[LP 3D] SSAO render failed, falling back to direct WebGL', err);
                hqLighting = false;
                if (composer) composer.enabled = false;
            }
        }
        renderer.render(scene, camera);
    }

    function setupHqComposer() {
        if (!renderer || !scene || !camera) return;
        if (typeof renderer.getPixelRatio !== 'function' || typeof renderer.getContext !== 'function') return;
        try {
            composer?.dispose?.();
            const w = Math.max(mountEl.clientWidth, 1);
            const h = Math.max(mountEl.clientHeight, 1);
            composer = new EffectComposer(renderer);
            composer.addPass(new RenderPass(scene, camera));
            ssaoPass = new SSAOPass(scene, camera, w, h, 16);
            ssaoPass.kernelRadius = 14;
            ssaoPass.minDistance = 0.0015;
            ssaoPass.maxDistance = 0.08;
            composer.addPass(ssaoPass);
            composer.addPass(new OutputPass());
            composer.setSize(w, h);
            composer.enabled = hqLighting;
        } catch (err) {
            console.warn('[LP 3D] SSAO unavailable', err);
            composer = null;
            ssaoPass = null;
        }
    }

    async function upgradeFixturesWithGlb(desc) {
        const seq = ++glbLoadSeq;
        const jobs = [];
        for (const fix of desc.fixtures || []) {
            const imported = resolveImportedModelSource(fix);
            const source = imported || resolveFixtureGlbSource(fix);
            if (!source) continue;
            const group = fixtureGroups.current.get(fix.id);
            if (!group) continue;
            jobs.push((async () => {
                try {
                    const liveBefore = fixtureGroups.current.get(fix.id);
                    let visualH = fix.heightCm;
                    if (liveBefore) {
                        liveBefore.updateMatrixWorld(true);
                        const visualBox = new THREE.Box3();
                        liveBefore.children.forEach((child) => {
                            if (!child.userData?.lp3dContactShadow) visualBox.expandByObject(child);
                        });
                        if (!visualBox.isEmpty()) {
                            visualH = Math.max(visualH || 0, visualBox.max.y - visualBox.min.y);
                        }
                    }
                    const size = {
                        widthCm: fix.widthCm,
                        depthCm: fix.depthCm,
                        heightCm: visualH,
                    };
                    const model = imported
                        ? await loadNormalizedImportedModel(THREE, imported, size)
                        : await loadNormalizedGlb(THREE, source, size);
                    if (seq !== glbLoadSeq) return;
                    const live = fixtureGroups.current.get(fix.id);
                    if (!live) return;
                    live.children.forEach((child) => {
                        if (!child.userData?.lp3dContactShadow) child.visible = false;
                    });
                    model.position.y = fix.baseYCm || 0;
                    live.add(model);
                    live.userData.lp3dGlbLoaded = true;
                    if (fix.finishExplicit) {
                        applyFinishToObject3D(THREE, model, fix.finish || 'oak', { cloneMaterials: true });
                    }
                    applySelectionHighlight();
                } catch (err) {
                    console.warn('[LP 3D] GLB fallback', fix.name || fix.label, err);
                }
            })());
        }
        await Promise.all(jobs);
    }

    function addWallFloorAoSkirt(root, ring) {
        if (!ring?.length) return;
        const mat = new THREE.MeshBasicMaterial({
            color: 0x3a2c22,
            transparent: true,
            opacity: hqLighting ? 0.16 : 0.1,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
        });
        for (let i = 0; i < ring.length; i += 1) {
            const a = ring[i];
            const b = ring[(i + 1) % ring.length];
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const len = Math.hypot(dx, dz);
            if (len < 8) continue;
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.35, 9), mat);
            const nx = -dz / len;
            const nz = dx / len;
            mesh.position.set((a.x + b.x) / 2 + nx * 4.4, 0.48, (a.z + b.z) / 2 + nz * 4.4);
            mesh.rotation.y = Math.atan2(dx, dz);
            mesh.renderOrder = 2;
            mesh.userData.lp3dAoSkirt = true;
            root.add(mesh);
        }
    }

    function ensureScene() {
        if (renderer) {
            ensureWalk();
            return;
        }

        scene = new THREE.Scene();
        scene.background = new THREE.Color(0xe7e0d6);

        const aspect = Math.max(mountEl.clientWidth, 1) / Math.max(mountEl.clientHeight, 1);
        camera = new THREE.PerspectiveCamera(62, aspect, 10, 10000);
        camera.position.set(800, 600, 800);

        try {
            renderer = new THREE.WebGLRenderer({
                antialias: true,
                preserveDrawingBuffer: true,
            });
        } catch (err) {
            setHint('此裝置無法建立 WebGL 3D 預覽，請更新瀏覽器或顯示驅動後再試');
            throw err;
        }
        const gl = typeof renderer.getContext === 'function' ? renderer.getContext() : null;
        if (!gl) {
            renderer.dispose();
            renderer = null;
            setHint('此裝置無法建立 WebGL 3D 預覽，請更新瀏覽器或顯示驅動後再試');
            throw new Error('WebGL context unavailable');
        }
        renderer.setPixelRatio(livePixelRatio());
        renderer.setSize(mountEl.clientWidth, mountEl.clientHeight);
        applyFloorTextureAnisotropy(renderer);
        preloadFloorPhotoMaps(THREE);
        if (renderer.shadowMap) {
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        }
        if (renderer.outputColorSpace !== undefined && THREE.SRGBColorSpace) {
            renderer.outputColorSpace = THREE.SRGBColorSpace;
        }
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.98;
        mountEl.appendChild(renderer.domElement);

        try {
            if (typeof THREE.PMREMGenerator === 'function' && typeof renderer.compile === 'function') {
                pmremGenerator = new THREE.PMREMGenerator(renderer);
                const roomEnv = new RoomEnvironment();
                envMapTarget = pmremGenerator.fromScene(roomEnv, 0.04);
                scene.environment = envMapTarget.texture;
                if (scene.environmentIntensity !== undefined) scene.environmentIntensity = 0.72;
                roomEnv.dispose?.();
            }
        } catch (err) {
            console.warn('[LP 3D] IBL unavailable', err);
        }

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.maxPolarAngle = Math.PI * 0.48;
        controls.minDistance = 90;
        controls.maxDistance = 9000;
        controls.screenSpacePanning = true;
        controls.target.set(0, 120, 0);
        controls.addEventListener('end', () => applyOrbitWallPresentation());

        const hemi = new THREE.HemisphereLight(0xfff1dc, 0xa89078, 0.48);
        scene.add(hemi);
        hemiLight = hemi;
        const amb = new THREE.AmbientLight(0xfff6ea, 0.12);
        scene.add(amb);
        ambLight = amb;
        const dir = new THREE.DirectionalLight(0xffd7a8, 1.62);
        dir.position.set(640, 920, 280);
        dir.castShadow = true;
        sunLight = dir;
        if (dir.shadow) {
            dir.shadow.mapSize.set(hqLighting ? 2048 : 1024, hqLighting ? 2048 : 1024);
            dir.shadow.bias = -0.00028;
            dir.shadow.normalBias = 0.045;
            dir.shadow.camera.near = 40;
            dir.shadow.camera.far = 2800;
            dir.shadow.camera.left = -900;
            dir.shadow.camera.right = 900;
            dir.shadow.camera.top = 900;
            dir.shadow.camera.bottom = -900;
        }
        scene.add(dir);
        const fill = new THREE.DirectionalLight(0xf3efe6, 0.28);
        fill.position.set(-480, 320, -420);
        scene.add(fill);
        fillLight = fill;
        applyLightingMood(lightingMood);
        if (hqLighting) setupHqComposer();
        const ceilingFill = new THREE.PointLight(0xffe6c8, 0.62, 1800, 1.6);
        ceilingFill.position.set(0, 250, 0);
        scene.add(ceilingFill);
        ceilingFillLight = ceilingFill;
        const windowFill = new THREE.PointLight(0xfff4e4, 0.38, 1400, 1.8);
        windowFill.position.set(180, 180, -220);
        scene.add(windowFill);
        windowFillLight = windowFill;

        resizeObserver = new ResizeObserver(() => {
            if (!renderer || !camera) return;
            const w = Math.max(mountEl.clientWidth, 1);
            const h = Math.max(mountEl.clientHeight, 1);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setPixelRatio(livePixelRatio());
            renderer.setSize(w, h);
            composer?.setSize(w, h);
        });
        resizeObserver.observe(mountEl);
        ensureWalk();

        btnOrbit?.addEventListener('click', () => {
            viewMode = 'orbit';
            applyViewMode();
            if (lastDesc) resetOrbitCamera(lastDesc);
        });
        btnWalk?.addEventListener('click', () => {
            viewMode = 'walk';
            applyViewMode();
            if (lastDesc) resetWalkCamera(lastDesc);
        });
        btnReset?.addEventListener('click', () => resetView());
        btnExit?.addEventListener('click', () => onRequestClose?.());
        ceilingToggle?.addEventListener('change', () => {
            showCeiling = ceilingToggle.checked;
            if (ceilingGroup.current) ceilingGroup.current.visible = showCeiling;
        });
        btnPresetTop?.addEventListener('click', () => applyOrbitPreset(ORBIT_CAMERA_PRESETS.TOP));
        btnPresetFront?.addEventListener('click', () => applyOrbitPreset(ORBIT_CAMERA_PRESETS.FRONT_ISO));
        btnPresetCorner?.addEventListener('click', () => applyOrbitPreset(ORBIT_CAMERA_PRESETS.CORNER_ISO));
        presetSelect?.addEventListener('change', () => {
            const value = presetSelect.value;
            if (!value) return;
            if (value === ORBIT_CAMERA_PRESETS.TOP
                || value === ORBIT_CAMERA_PRESETS.FRONT_ISO
                || value === ORBIT_CAMERA_PRESETS.CORNER_ISO) {
                applyOrbitPreset(value);
            }
            presetSelect.value = '';
        });
        btnSavePng?.addEventListener('click', () => {
            saveCurrentViewPng().catch((err) => console.error('[LP 3D save PNG]', err));
        });

        renderer.domElement.addEventListener('pointerdown', onViewportPointerDown);
        renderer.domElement.addEventListener('pointermove', onViewportPointerMove);
        renderer.domElement.addEventListener('pointerup', onViewportPointerUp);
        renderer.domElement.addEventListener('pointercancel', onViewportPointerUp);
        renderer.domElement.addEventListener('lostpointercapture', onViewportPointerUp);
        window.addEventListener('pointerup', onWindowPointerRelease);
        window.addEventListener('pointercancel', onWindowPointerRelease);
        window.addEventListener('blur', onWindowPointerRelease);

        updateToolbarActive();
        setHint('鳥瞰：左鍵旋轉 · 右鍵平移 · 滾輪縮放');
    }

    function clearSelectionHelper() {
        selectionHelpers.forEach((helper) => {
            scene?.remove(helper);
            disposeObject3D(helper);
        });
        selectionHelpers = [];
        if (!selectionHelper) return;
        scene?.remove(selectionHelper);
        disposeObject3D(selectionHelper);
        selectionHelper = null;
    }

    function applySelectionHighlight() {
        clearSelectionHelper();
        if (!scene) return;
        const ids = selectedFixtureIds.length ? selectedFixtureIds : (selectedFixtureId ? [selectedFixtureId] : []);
        ids.forEach((id) => {
            const group = fixtureGroups.current.get(id);
            if (!group) return;
            const box = new THREE.Box3().setFromObject(group);
            if (box.isEmpty()) return;
            const size = new THREE.Vector3();
            const center = new THREE.Vector3();
            box.getSize(size);
            box.getCenter(center);
            const helper = new THREE.LineSegments(
                new THREE.EdgesGeometry(new THREE.BoxGeometry(
                    Math.max(size.x, 4) + 4,
                    Math.max(size.y, 4) + 4,
                    Math.max(size.z, 4) + 4,
                )),
                new THREE.LineBasicMaterial({ color: 0x00e5ff, depthTest: false }),
            );
            helper.position.copy(center);
            helper.renderOrder = 1000;
            helper.userData.lp3dSelection = true;
            helper.visible = !selectionHelperCaptureHidden;
            selectionHelpers.push(helper);
            selectionHelper = helper;
            scene.add(helper);
        });
    }

    function findFixtureIdFromObject(obj) {
        let cur = obj;
        while (cur) {
            if (cur.userData?.lp3dFixtureId) return cur.userData.lp3dFixtureId;
            cur = cur.parent;
        }
        return null;
    }

    function setPointerFromEvent(event) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
        pointerNdc.y = -((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
    }

    function canvasPointFromFloorHit() {
        if (!lastDesc) return null;
        const hit = raycaster.ray.intersectPlane(floorPlane, floorHit);
        if (!hit) return null;
        const half = (lastDesc.workspaceSize || 2000) / 2;
        return { x: hit.x + half, y: hit.z + half };
    }

    function onViewportPointerDown(event) {
        if (catalogDragLock) return;
        if (!renderer || !camera || viewMode !== 'orbit') return;
        if (event.button !== 0) return;
        setPointerFromEvent(event);
        const targets = [];
        for (const group of fixtureGroups.current.values()) targets.push(group);
        const hits = raycaster.intersectObjects(targets, true);
        const hit = hits.find((h) => !h.object?.userData?.lp3dPlanMarker && !h.object?.userData?.lp3dSelection);
        const id = hit ? findFixtureIdFromObject(hit.object) : null;
        selectedFixtureId = id;
        applySelectionHighlight();
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('lp-3d-select', { detail: { id, additive: !!event.shiftKey } }));
        }
        if (id) {
            const floorPt = canvasPointFromFloorHit();
            const group = fixtureGroups.current.get(id);
            fixtureDrag = {
                id,
                startX: event.clientX,
                startY: event.clientY,
                offsetX: floorPt && group ? floorPt.x - (group.position.x + (lastDesc.workspaceSize || 2000) / 2) : 0,
                offsetY: floorPt && group ? floorPt.y - (group.position.z + (lastDesc.workspaceSize || 2000) / 2) : 0,
                moved: false,
                started: false,
            };
            if (controls) {
                controls.enabled = false;
                controls.enableRotate = false;
            }
            renderer.domElement.setPointerCapture?.(event.pointerId);
        }
    }

    function onViewportPointerMove(event) {
        if (!fixtureDrag || !renderer || !camera) return;
        const dx = event.clientX - fixtureDrag.startX;
        const dy = event.clientY - fixtureDrag.startY;
        if (!fixtureDrag.moved && Math.hypot(dx, dy) < 5) return;
        fixtureDrag.moved = true;
        if (!fixtureDrag.started && typeof window !== 'undefined') {
            fixtureDrag.started = true;
            window.dispatchEvent(new CustomEvent('lp-3d-move', { detail: { id: fixtureDrag.id, phase: 'start' } }));
        }
        setPointerFromEvent(event);
        const floorPt = canvasPointFromFloorHit();
        if (!floorPt) return;
        const group = fixtureGroups.current.get(fixtureDrag.id);
        if (!group) return;
        const cabW = group.userData.lp3dFootW || 0;
        const cabD = group.userData.lp3dFootD || 0;
        const centerX = floorPt.x - fixtureDrag.offsetX;
        const centerY = floorPt.y - fixtureDrag.offsetY;
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('lp-3d-move', {
                detail: {
                    id: fixtureDrag.id,
                    x: centerX - cabW / 2,
                    y: centerY - cabD / 2,
                    phase: 'move',
                },
            }));
        }
        const half = (lastDesc?.workspaceSize || 2000) / 2;
        group.position.x = centerX - half;
        group.position.z = centerY - half;
        applySelectionHighlight();
    }

    function onViewportPointerUp() {
        if (fixtureDrag) {
            if (fixtureDrag.moved && typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('lp-3d-move', {
                    detail: { id: fixtureDrag.id, phase: 'end' },
                }));
            }
            fixtureDrag = null;
        }
        restoreOrbitInteraction();
    }

    function onWindowPointerRelease() {
        if (fixtureDrag) onViewportPointerUp();
        else restoreOrbitInteraction();
    }

    function applyWallFloorOpacity() {
        for (const mesh of wallMeshes.current) {
            forEachMaterial(mesh.material, (mat) => {
                mat.transparent = wallOpacity < 0.999;
                mat.opacity = wallOpacity;
                mat.depthWrite = wallOpacity > 0.92;
                mat.needsUpdate = true;
            });
        }
        for (const floorGroup of floorMeshes.current) {
            floorGroup.traverse((obj) => {
                const mat = obj.material;
                if (!mat) return;
                mat.transparent = floorOpacity < 0.999;
                mat.opacity = floorOpacity;
                mat.depthWrite = floorOpacity > 0.98;
                mat.needsUpdate = true;
            });
        }
        lastOrbitWallCut = null;
        if (viewMode === 'orbit') applyOrbitWallPresentation();
    }

    function rebuild() {
        ensureScene();
        ensureWalk();
        const raw = getData();
        const desc = buildLayout3DDescriptor({
            workspaceSize: raw.workspaceSize,
            placedCabinets: raw.placedCabinets,
            drawnAreas: raw.drawnAreas,
            layerVisibility: raw.layerVisibility,
            showWalls: raw.showWalls,
            showFloors: raw.showFloors,
            showCeilings: raw.showCeilings,
            roomHeightCm: raw.roomHeightCm,
            wallFinish: raw.wallFinish,
            counterFinish: raw.counterFinish,
            lightingMood: raw.lightingMood,
        });
        lastDesc = desc;
        if (raw.lightingMood) applyLightingMood(raw.lightingMood);
        if (typeof raw.cutawayEnabled === 'boolean') cutawayEnabled = raw.cutawayEnabled;
        lastOrbitWallCut = null;
        lastCutawayKey = null;
        lastCutawayPlaneCount = 0;
        lastCutawayFacing = { minZ: false, maxZ: false, minX: false, maxX: false };
        walkCollisionCache.invalidate();
        const roomRing = desc.walkBounds?.rings?.[0];
        if (roomRing?.length) {
            let minX = Infinity;
            let maxX = -Infinity;
            let minZ = Infinity;
            let maxZ = -Infinity;
            for (const p of roomRing) {
                minX = Math.min(minX, p.x);
                maxX = Math.max(maxX, p.x);
                minZ = Math.min(minZ, p.z);
                maxZ = Math.max(maxZ, p.z);
            }
            const cx = (minX + maxX) / 2;
            const cz = (minZ + maxZ) / 2;
            const span = Math.max(maxX - minX, maxZ - minZ, 420);
            if (sunLight) {
                sunLight.position.set(cx + span * 0.42, 780, cz + span * 0.18);
                sunLight.target.position.set(cx, 40, cz);
                if (!sunLight.target.parent) scene.add(sunLight.target);
                if (sunLight.shadow?.camera) {
                    const half = span * 0.72;
                    sunLight.shadow.camera.left = -half;
                    sunLight.shadow.camera.right = half;
                    sunLight.shadow.camera.top = half;
                    sunLight.shadow.camera.bottom = -half;
                    sunLight.shadow.camera.far = span * 2.4;
                    sunLight.shadow.camera.updateProjectionMatrix();
                }
            }
            if (ceilingFillLight) ceilingFillLight.position.set(cx, 248, cz);
            if (windowFillLight) windowFillLight.position.set(cx, 168, minZ + 36);
        }
        const defaults = LP_3D_DEFAULTS;
        const openings = desc.fixtures.filter((f) => f.kind === 'door' || f.kind === 'window');

        if (contentGroup.current) {
            scene.remove(contentGroup.current);
            disposeObject3D(contentGroup.current);
        }
        if (labelGroup.current) {
            scene.remove(labelGroup.current);
            disposeObject3D(labelGroup.current);
        }
        rebuildCount += 1;

        const root = new THREE.Group();
        const labels = new THREE.Group();
        const ceilings = new THREE.Group();
        ceilingGroup.current = ceilings;

        const ws = desc.workspaceSize;
        const ground = new THREE.Mesh(
            new THREE.CircleGeometry(Math.max(ws * 1.15, 1800), 64),
            makePbrMaterial(THREE, { color: 0xd9d0c4, roughness: 0.96, metalness: 0 }),
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -6;
        ground.receiveShadow = true;
        ground.userData.lp3dStudioGround = true;
        root.add(ground);

        const floorFinish = desc.floors[0]?.finish || 'oak';
        const floorMat = makeFloorMaterial(THREE, floorFinish);
        floorMat.transparent = floorOpacity < 0.999;
        floorMat.opacity = floorOpacity;
        floorMat.depthWrite = floorOpacity > 0.98;
        const floorTopMat = makeFloorMaterial(THREE, floorFinish);
        floorTopMat.transparent = floorOpacity < 0.999;
        floorTopMat.opacity = floorOpacity;
        floorTopMat.depthWrite = floorOpacity > 0.98;
        const floorRings = desc.floors.length
            ? desc.floors.map((f) => f.ring)
            : (desc.walls[0] ? [desc.walls[0].inner] : []);
        floorMeshes.current = [];
        for (const ring of floorRings) {
            if (ring?.length >= 3) {
                const slab = buildSlabMesh(ring, 0, defaults.FLOOR_THICKNESS_CM, floorMat);
                slab.userData.lp3dFloor = true;
                const coverRing = expandFloorRingToInnerFace(ring, 1.2);
                const topCover = buildFloorTopCoverMesh(coverRing, floorTopMat);
                topCover.userData.lp3dFloorRing = ring;
                const floorGroup = new THREE.Group();
                floorGroup.userData.lp3dFloorAssembly = true;
                floorGroup.userData.lp3dFloorRing = ring;
                floorGroup.add(slab);
                floorGroup.add(topCover);
                floorMeshes.current.push(floorGroup);
                root.add(floorGroup);
                addWallFloorAoSkirt(root, ring);
            }
        }

        const ceilingMat = makePlasterMaterial(THREE);
        ceilingMat.side = THREE.DoubleSide;
        const ceilingItems = desc.ceilings.length
            ? desc.ceilings
            : floorRings.map((ring, i) => ({
                id: `auto-ceiling-${i}`,
                ring,
                baseYCm: defaults.WALL_HEIGHT_CM,
                thicknessCm: defaults.CEILING_THICKNESS_CM,
            }));
        for (const ceil of ceilingItems) {
            if (ceil.ring?.length >= 3) {
                const slab = buildSlabMesh(ceil.ring, ceil.baseYCm, ceil.thicknessCm, ceilingMat);
                ceilings.add(slab);
            }
        }
        ceilings.visible = showCeiling;
        root.add(ceilings);

        const wallFinishId = desc.wallFinish || 'plaster';
        const wallMat = String(wallFinishId).startsWith('art')
            ? makeArtPaintMaterial(THREE, wallFinishId)
            : makePlasterMaterial(THREE, WALL_FINISHES[wallFinishId]?.color || 0xf3efe8);
        wallMat.transparent = wallOpacity < 0.999;
        wallMat.opacity = wallOpacity;
        wallMat.depthWrite = wallOpacity > 0.92;
        wallMat.side = THREE.DoubleSide;
        const baseboardMat = makeWoodMaterial(THREE, false, 'walnut');
        wallMeshes.current = [];
        wallCapMeshes.current = [];
        wallPlanRingMeshes.current = [];
        topDownPresentationSeq += 1;
        wallCapMatStandard = makePbrMaterial(THREE, {
            color: 0xefeae3,
            roughness: 0.88,
            metalness: 0.02,
        });
        wallCapMatTopDown = new THREE.MeshBasicMaterial({ color: 0x64748b });
        for (const wall of desc.walls) {
            const brush = buildWallBrush(wall, wallMat, openings, defaults);
            brush.userData.lp3dWall = true;
            brush.castShadow = true;
            brush.receiveShadow = true;
            wallMeshes.current.push(brush);
            root.add(brush);
            const cap = buildWallTopCapMesh(wall, wallCapMatStandard, WALL_TOP_CAP_THICKNESS_CM);
            cap.visible = true;
            cap.castShadow = true;
            cap.receiveShadow = true;
            cap.renderOrder = 1;
            wallCapMeshes.current.push(cap);
            root.add(cap);
            addBaseboardsAlongRing(root, THREE, wall.inner, baseboardMat);
            const planRing = buildWallPlanRingMesh(wall, wallCapMatTopDown);
            wallPlanRingMeshes.current.push(planRing);
            root.add(planRing);
        }

        const partitionHeightFallback = desc.walls?.[0]?.heightCm || defaults.WALL_HEIGHT_CM;
        for (const pw of desc.partitionWalls || []) {
            const partitionHeight = Number(pw.heightCm) > 0 ? Number(pw.heightCm) : partitionHeightFallback;
            const obb = partitionSegmentToObb(pw.ax, pw.az, pw.bx, pw.bz, pw.thicknessCm, 1);
            const segLen = obb.halfW * 2;
            const thick = obb.halfD * 2;
            const geo = new THREE.BoxGeometry(segLen, partitionHeight, thick);
            const mesh = new THREE.Mesh(geo, wallMat);
            mesh.position.set(obb.cx, partitionHeight / 2, obb.cz);
            mesh.rotation.y = partitionRotationY(obb);
            mesh.userData.lp3dPartitionWall = true;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            wallMeshes.current.push(mesh);
            root.add(mesh);
            addPartitionBaseboard(root, THREE, obb, baseboardMat);
            const planMat = wallCapMatTopDown || wallCapMatStandard || wallMat;
            const planMesh = buildPartitionPlanMesh(obb, planMat);
            wallPlanRingMeshes.current.push(planMesh);
            root.add(planMesh);
        }

        fixtureGroups.current = new Map();
        const cabinetCount = desc.fixtures.filter((f) => f.kind === 'cabinet').length;
        const showCabinetLabels = cabinetCount <= 40;
        for (const fix of desc.fixtures) {
            const group = buildFixtureMeshGroup(THREE, fix);
            const liftY = fix.kind === 'cabinet' ? 0.35 : 0;
            group.position.set(fix.centerX, liftY, fix.centerZ);
            group.traverse((obj) => {
                if (obj.userData?.lp3dContactShadow) obj.position.y = 0.25 - liftY;
            });
            group.rotation.y = (-fix.rotationDeg * Math.PI) / 180;
            if (fix.mirrored) group.scale.x = -1;
            group.userData.lp3dFixtureId = fix.id;
            group.userData.lp3dFixtureKind = fix.kind;
            group.userData.lp3dDisplayCategory = fix.displayCategory || '';
            group.userData.lp3dFootW = fix.widthCm;
            group.userData.lp3dFootD = fix.depthCm;
            group.userData.lp3dFootH = fix.heightCm;
            fixtureGroups.current.set(fix.id, group);
            if (fix.kind === 'door' || fix.kind === 'window') {
                attachDoorWindowPlanMarker(THREE, group, fix);
            }
            root.add(group);

            const canLabel = fix.label && (
                (fix.kind === 'cabinet' && showCabinetLabels)
                || fix.kind === 'door'
                || fix.kind === 'window'
            );
            if (canLabel) {
                const accent = LP_3D_CATEGORY_COLORS[fix.displayCategory]
                    ?? LP_3D_CATEGORY_COLORS.cabinet;
                const sprite = createLabelSprite(THREE, sanitizeFixtureDisplayName(fix.label), accent);
                const topY = fix.baseYCm + fix.heightCm + 18 + liftY;
                sprite.userData.lp3dLabelAnchor = {
                    baseX: fix.centerX,
                    baseZ: fix.centerZ,
                    y: topY,
                    dx: fix.widthCm * 0.52,
                    dz: -fix.depthCm * 0.42,
                };
                sprite.userData.lp3dFixtureKind = fix.kind;
                sprite.position.set(fix.centerX, topY, fix.centerZ);
                labels.add(sprite);
            }
        }

        scene.add(root);
        scene.add(labels);
        contentGroup.current = root;
        labelGroup.current = labels;
        applySelectionHighlight();
        glbReadyPromise = upgradeFixturesWithGlb(desc);

        if (viewMode === 'orbit') {
            if (rebuildCount <= 1) resetOrbitCamera(desc);
            applyOrbitWallPresentation();
        } else {
            if (rebuildCount <= 1) resetWalkCamera(desc);
            restoreSolidWallsForWalk();
        }
        topDownPresentationAppliedSeq = topDownPresentationSeq;
    }

    function isOrbitTopDownView() {
        if (!camera || !controls || !lastDesc) return false;
        const wallH = lastDesc.walls?.[0]?.heightCm ?? LP_3D_DEFAULTS.WALL_HEIGHT_CM;
        const dx = camera.position.x - controls.target.x;
        const dz = camera.position.z - controls.target.z;
        const dy = camera.position.y - controls.target.y;
        const horiz = Math.hypot(dx, dz);
        return dy > wallH * 0.65 && horiz < dy * 0.42;
    }

    let lastOrbitWallCut = null;

    function applyOrbitWallPresentation() {
        if (!camera || viewMode !== 'orbit' || !wallMeshes.current.length) return;
        const topDown = isOrbitTopDownView();
        const modeKey = topDown ? 'top' : 'oblique';
        if (modeKey === lastOrbitWallCut) {
            topDownPresentationAppliedSeq = topDownPresentationSeq;
            return;
        }
        lastOrbitWallCut = modeKey;
        for (const mesh of wallMeshes.current) {
            mesh.visible = !topDown;
            mesh.scale.y = 1;
            forEachMaterial(mesh.material, (mat) => {
                mat.transparent = wallOpacity < 0.999;
                mat.opacity = wallOpacity;
                mat.depthWrite = wallOpacity > 0.92;
                mat.needsUpdate = true;
            });
        }
        for (const cap of wallCapMeshes.current) {
            cap.visible = !topDown && wallOpacity > 0.2;
            if (wallCapMatStandard) {
                cap.material = wallCapMatStandard;
            }
        }
        contentGroup.current?.traverse((obj) => {
            if (obj.userData?.lp3dBaseboard) obj.visible = !topDown;
        });
        for (const ring of wallPlanRingMeshes.current) {
            ring.visible = topDown;
            if (topDown && wallCapMatTopDown) {
                ring.material = wallCapMatTopDown;
            }
        }
        applyCabinetLabelLayoutForView();
        applyDoorWindowPlanLayoutForView();
        topDownPresentationAppliedSeq = topDownPresentationSeq;
    }

    function applyDoorWindowPlanLayoutForView() {
        const topDown = viewMode === 'orbit' && isOrbitTopDownView();
        for (const [, group] of fixtureGroups.current) {
            const kind = group.userData?.lp3dFixtureKind;
            if (kind !== 'door' && kind !== 'window') continue;
            group.traverse((obj) => {
                if (obj.userData?.lp3dPlanMarker) {
                    obj.visible = topDown;
                    return;
                }
                if (obj.isMesh || obj.isLineSegments) {
                    obj.visible = !topDown;
                }
            });
        }
    }

    function applyCabinetLabelLayoutForView() {
        if (!labelGroup.current?.children?.length) return;
        const topDown = viewMode === 'orbit' && isOrbitTopDownView();
        labelGroup.current.children.forEach((sprite) => {
            if (!sprite.userData?.lp3dCabinetLabel) return;
            if (!labelsVisible) {
                sprite.visible = false;
                return;
            }
            const a = sprite.userData.lp3dLabelAnchor;
            if (!a) return;
            if (topDown) {
                sprite.visible = false;
            } else {
                sprite.visible = true;
                sprite.position.set(a.baseX, a.y, a.baseZ);
                if (sprite.material) sprite.material.depthTest = false;
            }
        });
    }

    function updateLabelScreenSizes() {
        if (!camera || !renderer || !labelGroup.current?.children?.length) return;
        applyCabinetLabelLayoutForView();
        const topDown = viewMode === 'orbit' && isOrbitTopDownView();
        const pxH = topDown ? 28 : 38;
        const viewH = Math.max(renderer.domElement.clientHeight, 1);
        const vFov = (camera.fov * Math.PI) / 180;
        labelGroup.current.children.forEach((sprite) => {
            const d = Math.max(camera.position.distanceTo(sprite.position), 40);
            const worldH = 2 * Math.tan(vFov / 2) * d * (pxH / viewH);
            const img = sprite.material?.map?.image;
            const aspect = img?.width && img?.height ? img.width / img.height : 2.6;
            sprite.scale.set(worldH * aspect, worldH, 1);
        });
    }

    function tick(now) {
        if (!isOpen || !renderer) return;
        try {
            const delta = Math.min((now - lastTick) / 1000, 0.05);
            lastTick = now;
            if (viewMode === 'walk') {
                walk?.update(delta);
                if (camera) {
                    camera.up.set(0, 1, 0);
                    camera.rotation.z = 0;
                }
            } else {
                if (cameraAnim && camera && controls) {
                    const t = Math.min(1, (now - cameraAnim.start) / cameraAnim.duration);
                    const e = 1 - (1 - t) ** 3;
                    camera.position.lerpVectors(cameraAnim.fromPos, cameraAnim.toPos, e);
                    controls.target.lerpVectors(cameraAnim.fromTarget, cameraAnim.toTarget, e);
                    if (t >= 1) cameraAnim = null;
                }
                controls?.update();
                applyOrbitWallPresentation();
                applyNearWallCutaway();
            }
            updateLabelScreenSizes();
            renderFrame();
        } catch (err) {
            console.warn('[LP 3D] frame failed', err);
            restoreOrbitInteraction();
        }
        if (isOpen && renderer) animationId = requestAnimationFrame(tick);
        else animationId = null;
    }

    function meshWorldCentersXZ(object) {
        const out = [];
        const v = new THREE.Vector3();
        object.traverse((obj) => {
            if (obj.isMesh) {
                obj.getWorldPosition(v);
                out.push({ x: v.x, z: v.z });
            }
        });
        return out;
    }

    function projectWorldBoxToScreen(object3d) {
        if (!camera || !renderer || !object3d) return null;
        const box = new THREE.Box3().setFromObject(object3d);
        if (box.isEmpty()) return null;
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const corners = [
            new THREE.Vector3(box.min.x, box.min.y, box.min.z),
            new THREE.Vector3(box.min.x, box.min.y, box.max.z),
            new THREE.Vector3(box.min.x, box.max.y, box.min.z),
            new THREE.Vector3(box.min.x, box.max.y, box.max.z),
            new THREE.Vector3(box.max.x, box.min.y, box.min.z),
            new THREE.Vector3(box.max.x, box.min.y, box.max.z),
            new THREE.Vector3(box.max.x, box.max.y, box.min.z),
            new THREE.Vector3(box.max.x, box.max.y, box.max.z),
        ];
        let minSx = Infinity;
        let maxSx = -Infinity;
        let minSy = Infinity;
        let maxSy = -Infinity;
        let anyInFront = false;
        for (const v of corners) {
            const p = v.clone().project(camera);
            if (p.z < 1) anyInFront = true;
            const sx = (p.x * 0.5 + 0.5) * w;
            const sy = (-p.y * 0.5 + 0.5) * h;
            minSx = Math.min(minSx, sx);
            maxSx = Math.max(maxSx, sx);
            minSy = Math.min(minSy, sy);
            maxSy = Math.max(maxSy, sy);
        }
        const pixelWidth = Math.max(0, maxSx - minSx);
        const pixelHeight = Math.max(0, maxSy - minSy);
        const pixelArea = pixelWidth * pixelHeight;
        const maxSpan = Math.max(pixelWidth, pixelHeight);
        return {
            pixelWidth,
            pixelHeight,
            pixelArea,
            inFrustum: anyInFront && (pixelArea >= 120 || maxSpan >= 14),
        };
    }

    function fixtureMeshVisibleOnScreen(group) {
        if (!group) return false;
        let meshCount = 0;
        group.traverse((obj) => {
            if (obj.isMesh && obj.visible) meshCount += 1;
        });
        const screen = projectWorldBoxToScreen(group);
        return meshCount > 0 && Boolean(screen?.inFrustum);
    }

    function floorMeshBoundsXZ() {
        const floor = floorMeshes.current[0];
        if (!floor) return null;
        if (renderer && scene && camera) renderer.render(scene, camera);
        floor.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(floor);
        const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
        if (span > 50) {
            return {
                minX: box.min.x,
                maxX: box.max.x,
                minZ: box.min.z,
                maxZ: box.max.z,
            };
        }
        const ring = floor.userData?.lp3dFloorRing ?? lastDesc?.walls?.[0]?.inner;
        return ring?.length >= 3 ? axisAlignedBoundsXZ(ring) : null;
    }

    function wallCapInnerBoundsXZFromMesh(capMesh, wall) {
        const inner = wall?.inner;
        if (!capMesh || !inner?.length) return null;
        const box = new THREE.Box3();
        const v = new THREE.Vector3();
        capMesh.updateWorldMatrix(true, true);
        const pos = capMesh.geometry?.attributes?.position;
        if (!pos) return axisAlignedBoundsXZ(inner);
        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            v.applyMatrix4(capMesh.matrixWorld);
            if (pointInPolygonXZ(v.x, v.z, inner)) {
                box.expandByPoint(v);
            }
        }
        if (box.isEmpty()) return axisAlignedBoundsXZ(inner);
        const spanX = box.max.x - box.min.x;
        const spanZ = box.max.z - box.min.z;
        if (spanX < 2 || spanZ < 2) return axisAlignedBoundsXZ(inner);
        return {
            minX: box.min.x,
            maxX: box.max.x,
            minZ: box.min.z,
            maxZ: box.max.z,
        };
    }

    function wallAssemblyInnerBoundsXZ() {
        const wall = lastDesc?.walls?.[0];
        if (!wall?.inner?.length) return null;
        return axisAlignedBoundsXZ(wall.inner);
    }

    function floorMeshBoxBoundsXZ() {
        const floor = floorMeshes.current[0];
        if (!floor) return null;
        let slab = null;
        floor.traverse((obj) => {
            if (obj.isMesh && obj.userData?.lp3dFloor && !obj.userData?.lp3dFloorTop) {
                slab = obj;
            }
        });
        const target = slab ?? floor;
        target.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(target);
        if (box.isEmpty()) return null;
        return {
            minX: box.min.x,
            maxX: box.max.x,
            minZ: box.min.z,
            maxZ: box.max.z,
        };
    }

    function wallAssemblyInnerBoundsXZForFloor() {
        const wall = lastDesc?.walls?.[0];
        if (!wall?.inner?.length) return null;
        const poly = axisAlignedBoundsXZ(wall.inner);
        const topDown = viewMode === 'orbit' && isOrbitTopDownView();
        if (topDown) {
            const planRing = wallPlanRingMeshes.current[0];
            const planInner = planRing
                ? (wallCapInnerBoundsXZFromMesh(planRing, wall) ?? poly)
                : poly;
            return { poly, capInner: planInner, meshInner: planInner };
        }
        const brush = wallMeshes.current[0];
        if (!brush) return { poly, capInner: poly, meshInner: poly };
        brush.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(brush);
        const meshInner = {
            minX: Math.max(box.min.x, poly.minX),
            maxX: Math.min(box.max.x, poly.maxX),
            minZ: Math.max(box.min.z, poly.minZ),
            maxZ: Math.min(box.max.z, poly.maxZ),
        };
        return { poly, capInner: poly, meshInner };
    }

    function floorToWallAssemblyDelta(meshBounds) {
        const wall = lastDesc?.walls?.[0];
        const ring = floorMeshes.current[0]?.userData?.lp3dFloorRing;
        const floorBounds = (ring?.length >= 3 ? axisAlignedBoundsXZ(ring) : null)
            ?? floorMeshBoxBoundsXZ()
            ?? meshBounds;
        const floorSlabBounds = floorMeshBoxBoundsXZ();
        if (!wall?.inner?.length || !floorBounds) return null;
        const asm = wallAssemblyInnerBoundsXZForFloor();
        if (!asm) return null;
        const dPoly = boundsXZDelta(asm.poly, floorBounds);
        const dCap = boundsXZDelta(asm.capInner, floorBounds);
        const dMesh = boundsXZDelta(asm.meshInner, floorBounds);
        return {
            ...dPoly,
            maxEdge: Math.max(dPoly.maxEdge, dCap.maxEdge, dMesh.maxEdge),
            capInnerBounds: asm.capInner,
            wallInnerBounds: asm.poly,
            wallMeshInnerBounds: asm.meshInner,
            floorMeshBounds: floorSlabBounds ?? floorBounds,
            floorRingBounds: floorBounds,
        };
    }

    function isFloorLikeRgb(rgb) {
        return colorDistanceRgb(rgb, FLOOR_SAMPLE_RGB) < 38;
    }

    function isCabinetLikeRgb(rgb) {
        return colorDistanceRgb(rgb, CABINET_SAMPLE_RGB) < 55
            && colorDistanceRgb(rgb, LABEL_BG_SAMPLE_RGB) > 35
            && colorDistanceRgb(rgb, FLOOR_SAMPLE_RGB) > 32;
    }

    function isDoorWindowPlanMarkerRgb(rgb) {
        const door = { r: 120, g: 53, b: 15 };
        const win = { r: 56, g: 189, b: 248 };
        return colorDistanceRgb(rgb, door) < 58 || colorDistanceRgb(rgb, win) < 58;
    }

    function scanTopDownFloorToWallTransition(screenX, screenY, dirX, dirY, maxSteps = 420) {
        let sawFloor = false;
        let lastFloorStep = 0;
        for (let step = 0; step < maxSteps; step++) {
            const sx = screenX + dirX * step;
            const sy = screenY + dirY * step;
            const rgb = sampleRendererPixel(sx, sy);
            if (!rgb || rgb.a === 0) continue;
            if (isFloorLikeRgb(rgb)) {
                sawFloor = true;
                lastFloorStep = step;
                continue;
            }
            if (!sawFloor) continue;
            if (isDoorWindowPlanMarkerRgb(rgb)) {
                continue;
            }
            if (step - lastFloorStep > 2) {
                return { ok: false, reason: 'gap_before_wall', step, rgb };
            }
            if (isBgLikeRgb(rgb)) {
                return { ok: false, reason: 'background_gap', step, rgb };
            }
            if (isWallLikeRgb(rgb)) {
                return { ok: true, step, rgb };
            }
            return { ok: false, reason: 'unknown_color', step, rgb };
        }
        return { ok: false, reason: 'no_wall_found' };
    }

    function projectWorldXZToScreen(x, z, yCm = 0.12) {
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const p = new THREE.Vector3(x, yCm, z).project(camera);
        return {
            sx: (p.x * 0.5 + 0.5) * w,
            sy: (-p.y * 0.5 + 0.5) * h,
        };
    }

    function screenUnitVectorForWorldDelta(worldDx, worldDz) {
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const a = new THREE.Vector3(0, 0.12, 0).project(camera);
        const b = new THREE.Vector3(worldDx, 0.12, worldDz).project(camera);
        const sx0 = (a.x * 0.5 + 0.5) * w;
        const sy0 = (-a.y * 0.5 + 0.5) * h;
        const sx1 = (b.x * 0.5 + 0.5) * w;
        const sy1 = (-b.y * 0.5 + 0.5) * h;
        const dx = sx1 - sx0;
        const dy = sy1 - sy0;
        const len = Math.hypot(dx, dy) || 1;
        return { dirX: dx / len, dirY: dy / len };
    }

    function scanFloorEdgeTowardWall(wx, wz, worldDirX, worldDirZ) {
        const start = projectWorldXZToScreen(wx, wz);
        const { dirX, dirY } = screenUnitVectorForWorldDelta(worldDirX, worldDirZ);
        return scanTopDownFloorToWallTransition(start.sx, start.sy, dirX, dirY);
    }

    function verifyTopDownFloorMeetsWallPixels() {
        if (!isOrbitTopDownView() || !floorMeshes.current[0] || !renderer) return null;
        const ring = floorMeshes.current[0].userData?.lp3dFloorRing
            ?? lastDesc?.walls?.[0]?.inner;
        const bounds = ring?.length >= 3
            ? axisAlignedBoundsXZ(ring)
            : floorMeshBoxBoundsXZ();
        if (!bounds) return null;
        const cx = (bounds.minX + bounds.maxX) / 2;
        const cz = (bounds.minZ + bounds.maxZ) / 2;
        const spanX = bounds.maxX - bounds.minX;
        const spanZ = bounds.maxZ - bounds.minZ;
        const insetX = Math.min(40, spanX * 0.07);
        const insetZ = Math.min(40, spanZ * 0.07);
        // 北缘射线：西侧 8% 避开北门上的门窗平面标记
        const northX = bounds.minX + spanX * 0.08;
        // 南缘射线：东侧 82% 避开西侧矮柜 footprint（非笔误）
        const southX = bounds.minX + spanX * 0.82;
        renderer.render(scene, camera);
        const center = projectWorldXZToScreen(cx, cz);
        return {
            center,
            left: scanFloorEdgeTowardWall(bounds.minX + insetX, cz, -1, 0),
            right: scanFloorEdgeTowardWall(bounds.maxX - insetX, cz, 1, 0),
            up: scanFloorEdgeTowardWall(northX, bounds.minZ + insetZ, 0, -1),
            down: scanFloorEdgeTowardWall(southX, bounds.maxZ - insetZ, 0, 1),
        };
    }

    function sampleCabinetBodyTopDownPixel(cabGroup) {
        if (!cabGroup || !camera || !renderer) return null;
        let topMesh = null;
        let body = null;
        cabGroup.traverse((obj) => {
            if (!obj.isMesh) return;
            if (obj.userData?.lp3dCabinetTop) topMesh = obj;
            if (obj.userData?.lp3dCabinetBody) body = obj;
        });
        const target = topMesh ?? body ?? cabGroup;
        target.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(target);
        if (box.isEmpty()) return null;
        const center = new THREE.Vector3(
            (box.min.x + box.max.x) / 2,
            topMesh ? box.max.y - 0.5 : box.max.y - 1,
            (box.min.z + box.max.z) / 2,
        );
        const raycaster = new THREE.Raycaster(
            new THREE.Vector3(center.x, box.max.y + 80, center.z),
            new THREE.Vector3(0, -1, 0),
        );
        const hits = raycaster.intersectObject(cabGroup, true);
        const hitMesh = hits.find((h) => h.object?.userData?.lp3dCabinetTop
            || h.object?.userData?.lp3dCabinetBody);
        if (hitMesh) {
            center.copy(hitMesh.point);
            center.y += 0.2;
        }
        const p = center.clone().project(camera);
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const sx = (p.x * 0.5 + 0.5) * w;
        const sy = (-p.y * 0.5 + 0.5) * h;
        const rgb = sampleRendererPixel(sx, sy);
        if (!rgb) return null;
        return {
            screenX: sx,
            screenY: sy,
            rgb,
            isCabinetColor: isCabinetLikeRgb(rgb),
        };
    }

    function countDoorLeafMeshes() {
        let count = 0;
        for (const [, group] of fixtureGroups.current) {
            if (group.userData?.lp3dFixtureKind !== 'door') continue;
            group.traverse((obj) => {
                if (obj.isMesh && obj.userData?.lp3dDoorLeaf) count += 1;
            });
        }
        return count;
    }

    function openingWorldMaxY(op) {
        const group = fixtureGroups.current.get(op.id);
        if (!group) return null;
        const box = new THREE.Box3().setFromObject(group);
        return box.isEmpty() ? null : box.max.y;
    }

    function sampleRendererPixel(screenX, screenY, skipRender = false) {
        if (!renderer || !camera) return null;
        if (!skipRender) renderer.render(scene, camera);
        const canvas = renderer.domElement;
        const gl = renderer.getContext();
        const dpr = renderer.getPixelRatio();
        const x = Math.floor(screenX * dpr);
        const y = Math.floor((canvas.clientHeight - screenY) * dpr);
        const pixels = new Uint8Array(4);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return { r: pixels[0], g: pixels[1], b: pixels[2], a: pixels[3] };
    }

    function classifyTopDownScreenshotPixel(rgb) {
        if (!rgb || rgb.a === 0) return 'none';
        if (isBgLikeRgb(rgb)) return 'bg';
        if (isFloorLikeRgb(rgb)) return 'floor';
        if (isWallLikeRgb(rgb)) return 'wall';
        return 'other';
    }

    function readScreenshotLineLabels(axis, fixedCoord) {
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const labels = [];
        if (axis === 'row') {
            const sy = fixedCoord;
            for (let sx = 0; sx < w; sx++) {
                labels.push(classifyTopDownScreenshotPixel(sampleRendererPixel(sx, sy, true)));
            }
        } else {
            const sx = fixedCoord;
            for (let sy = 0; sy < h; sy++) {
                labels.push(classifyTopDownScreenshotPixel(sampleRendererPixel(sx, sy, true)));
            }
        }
        return labels;
    }

    function maxBgPixelsBetweenWallAndFloor(labels) {
        let worst = 0;
        const scan = (seq) => {
            for (let i = 0; i < seq.length - 2; i++) {
                if (seq[i] !== 'wall') continue;
                let j = i + 1;
                let bgRun = 0;
                while (j < seq.length && seq[j] === 'bg') {
                    bgRun += 1;
                    j += 1;
                }
                if (bgRun === 0) continue;
                let k = j;
                while (k < seq.length && seq[k] === 'other') k += 1;
                if (k < seq.length && seq[k] === 'floor') {
                    worst = Math.max(worst, bgRun);
                }
            }
        };
        scan(labels);
        scan([...labels].reverse());
        return worst;
    }

    function verifyTopDownScreenshotWallFloorNoGap(options = {}) {
        if (!isOrbitTopDownView() || !renderer) return null;
        renderer.render(scene, camera);
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const maxGapPx = options.maxGapPx ?? 2;
        const rows = new Set();
        const cols = new Set();
        if (options.scanY != null) rows.add(Math.round(options.scanY));
        const ring = floorMeshes.current[0]?.userData?.lp3dFloorRing
            ?? lastDesc?.walls?.[0]?.inner;
        if (ring?.length >= 3) {
            const b = axisAlignedBoundsXZ(ring);
            const cx = (b.minX + b.maxX) / 2;
            const cz = (b.minZ + b.maxZ) / 2;
            const center = projectWorldXZToScreen(cx, cz);
            const floorScreen = floorMeshes.current[0]
                ? projectWorldBoxToScreen(floorMeshes.current[0])
                : null;
            const midY = Math.round(center.sy);
            const midX = Math.round(center.sx);
            rows.add(midY);
            cols.add(midX);
            if (floorScreen?.pixelHeight) {
                rows.add(Math.round(midY - floorScreen.pixelHeight * 0.12));
                rows.add(Math.round(midY + floorScreen.pixelHeight * 0.12));
            }
            if (floorScreen?.pixelWidth) {
                cols.add(Math.round(midX - floorScreen.pixelWidth * 0.12));
                cols.add(Math.round(midX + floorScreen.pixelWidth * 0.12));
            }
        }
        if (!rows.size) rows.add(Math.round(h * 0.546));
        if (!cols.size) cols.add(Math.round(w * 0.5));
        const results = { rows: {}, cols: {}, ok: true, maxGapPx };
        for (const y of rows) {
            if (y < 0 || y >= h) continue;
            const labels = readScreenshotLineLabels('row', y);
            const gap = maxBgPixelsBetweenWallAndFloor(labels);
            results.rows[y] = { gap, ok: gap <= maxGapPx };
            if (gap > maxGapPx) results.ok = false;
        }
        for (const x of cols) {
            if (x < 0 || x >= w) continue;
            const labels = readScreenshotLineLabels('col', x);
            const gap = maxBgPixelsBetweenWallAndFloor(labels);
            results.cols[x] = { gap, ok: gap <= maxGapPx };
            if (gap > maxGapPx) results.ok = false;
        }
        return results;
    }

    function sampleCabinetFootprintPixel(cabGroup) {
        if (!cabGroup || !camera || !renderer) return null;
        const box = new THREE.Box3().setFromObject(cabGroup);
        if (box.isEmpty()) return null;
        const center = new THREE.Vector3(
            (box.min.x + box.max.x) / 2,
            box.max.y - 2,
            (box.min.z + box.max.z) / 2,
        );
        const p = center.clone().project(camera);
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const sx = (p.x * 0.5 + 0.5) * w;
        const sy = (-p.y * 0.5 + 0.5) * h;
        const rgb = sampleRendererPixel(sx, sy);
        if (!rgb) return null;
        const floorDist = colorDistanceRgb(rgb, FLOOR_SAMPLE_RGB);
        return {
            screenX: sx,
            screenY: sy,
            rgb,
            differsFromFloor: floorDist >= 28,
        };
    }

    function openingSubMeshInWallBand(wall, op, group) {
        const centers = meshWorldCentersXZ(group);
        return centers.every((p) => {
            if (pointInWallBand(p.x, p.z, wall)) return true;
            return openingAssociatesWithWall(wall, { ...op, centerX: p.x, centerZ: p.z });
        });
    }

    function computeRoomAcceptanceSnapshot() {
        if (!lastDesc) return null;
        const floorRing = lastDesc.walkBounds?.rings?.[0];
        const wallInnerBounds = wallAssemblyInnerBoundsXZ();
        const meshBounds = floorMeshBoundsXZ();
        const openings = lastDesc.fixtures.filter((f) => f.kind === 'door' || f.kind === 'window');
        const cabinets = lastDesc.fixtures.filter((f) => f.kind === 'cabinet');
        const sprite = labelGroup.current?.children?.find((c) => c.userData?.lp3dCabinetLabel);
        const cabGroup = fixtureGroups.current.get('cab-demo-1')
            ?? fixtureGroups.current.get(cabinets[0]?.id);
        const floorMesh = floorMeshes.current[0];
        const walkRing = floorRing;
        const walkPose = walkRing ? computeWalkRoomPreviewPose(walkRing) : null;
        const camX = camera?.position.x;
        const camZ = camera?.position.z;
        const camY = camera?.position.y;
        let walkStandoffSouth = null;
        if (walkRing && camX != null && camZ != null) {
            const b = axisAlignedBoundsXZ(walkRing);
            walkStandoffSouth = b.maxZ - camZ;
        }
        return {
            ceilingVisible: Boolean(ceilingGroup.current?.visible),
            wallCapsVisibleTopDown: Boolean(
                viewMode === 'orbit'
                && isOrbitTopDownView()
                && wallPlanRingMeshes.current.length > 0
                && wallPlanRingMeshes.current.every((m) => m.visible),
            ),
            wallsHiddenTopDown: Boolean(
                viewMode === 'orbit'
                && isOrbitTopDownView()
                && wallMeshes.current.every((m) => !m.visible),
            ),
            doorLeafMeshCount: countDoorLeafMeshes(),
            walkCameraRollRad: viewMode === 'walk' ? (walk?.getRollRadians?.() ?? null) : null,
            walkCameraUp: viewMode === 'walk' ? (walk?.getCameraUp?.() ?? null) : null,
            obliqueOpeningTops: (() => {
                const wallH = lastDesc.walls?.[0]?.heightCm ?? LP_3D_DEFAULTS.WALL_HEIGHT_CM;
                const oblique = viewMode === 'orbit' && !isOrbitTopDownView();
                if (!oblique) return null;
                return openings.map((op) => {
                    const maxY = openingWorldMaxY(op);
                    return {
                        id: op.id,
                        kind: op.kind,
                        maxY,
                        wallTop: wallH,
                        withinWallTop: maxY != null && maxY <= wallH + 1.5,
                    };
                });
            })(),
            cabinetTopDownPixel: (viewMode === 'orbit' && isOrbitTopDownView() && cabGroup)
                ? sampleCabinetFootprintPixel(cabGroup)
                : null,
            floorBoundsMatchInner: Boolean(
                meshBounds && (floorToWallAssemblyDelta(meshBounds)?.maxEdge ?? 99) <= 2,
            ),
            floorWallInnerDelta: floorToWallAssemblyDelta(meshBounds),
            floorInnerBoundsDelta: floorToWallAssemblyDelta(meshBounds),
            topDownFloorWallPixels: (viewMode === 'orbit' && isOrbitTopDownView())
                ? verifyTopDownFloorMeetsWallPixels()
                : null,
            cabinetMeshVisible: fixtureMeshVisibleOnScreen(cabGroup),
            cabinetMeshScreen: cabGroup ? projectWorldBoxToScreen(cabGroup) : null,
            floorMeshScreen: floorMesh ? projectWorldBoxToScreen(floorMesh) : null,
            walkCamera: camX != null ? {
                x: camX,
                y: camY,
                z: camZ,
                standoffSouthCm: walkStandoffSouth,
                eyeHeightCm: walk?.getEyeHeightCm?.() ?? eyeHeightCm,
            } : null,
            walkPoseTarget: walkPose,
            wallInnerBounds,
            floorMeshBounds: meshBounds,
            openingWallHits: openings.map((op) => {
                const associated = lastDesc.walls.find((w) => openingAssociatesWithWall(w, op));
                const cuts = lastDesc.walls.some((w) => openingCutsWall(w, op));
                const group = fixtureGroups.current.get(op.id);
                const subMeshesInWall = Boolean(
                    associated && group && openingSubMeshInWallBand(associated, op, group),
                );
                return {
                    id: op.id,
                    kind: op.kind,
                    intersectsWall: Boolean(associated),
                    csgCut: cuts,
                    subMeshesInWall,
                };
            }),
            cabinetsInsideFloor: cabinets.map((cab) => {
                const pts = fixtureFootprintSamplePointsXZ(cab);
                const inside = Boolean(
                    floorRing?.length >= 3
                    && pts.every((p) => pointInPolygonXZ(p.x, p.z, floorRing)),
                );
                return { id: cab.id, inside };
            }),
            labelCount: labelGroup.current?.children?.length ?? 0,
            labelScreen: (() => {
                if (!sprite || !camera || !renderer) {
                    return { visible: false, textReadable: false };
                }
                const d = Math.max(camera.position.distanceTo(sprite.position), 40);
                const viewH = Math.max(renderer.domElement.clientHeight, 1);
                const vFov = (camera.fov * Math.PI) / 180;
                const worldH = sprite.scale.y;
                const pixelHeight = (worldH * viewH) / (2 * Math.tan(vFov / 2) * d);
                const img = sprite.material?.map?.image;
                const aspect = img?.width && img?.height ? img.width / img.height : 2.6;
                const pixelWidth = pixelHeight * aspect;
                return {
                    visible: true,
                    pixelWidth,
                    pixelHeight,
                    textReadable: pixelWidth >= 68 && pixelHeight >= 18,
                };
            })(),
        };
    }

    function publishTestHooks() {
        if (typeof window === 'undefined') return;
        if (new URLSearchParams(window.location.search).get('lpPreview') !== '1') return;
        window.__LP3D_TEST_HOOKS__ = {
            getViewMode: () => viewMode,
            getEyeHeightCm: () => LP_3D_DEFAULTS.WALK_EYE_HEIGHT_CM,
            getCameraY: () => camera?.position.y ?? null,
            getCameraXZ: () => (camera ? { x: camera.position.x, z: camera.position.z } : null),
            setWalkPosition: (x, z) => walk?.setPosition(x, z),
            lookWalkAt: (x, z) => walk?.lookAt(x, z),
            getRoomAcceptanceSnapshot: () => computeRoomAcceptanceSnapshot(),
            getLabelSpriteScaleX: () => labelGroup.current?.children?.map((s) => s.scale?.x ?? 0) ?? [],
            resetWalkRoomPreview: () => {
                if (!walk || !lastDesc) return;
                viewMode = 'walk';
                applyViewMode();
                const ring = lastDesc.walkBounds?.rings?.[0];
                const pose = ring ? computeWalkRoomPreviewPose(ring) : null;
                if (pose) {
                    walk.setPosition(pose.x, pose.z);
                    walk.lookAt(pose.lookX, pose.lookZ);
                    if (pose.pitch != null) walk.setPitch(pose.pitch);
                    walk.resetLevelOrientation();
                }
                updateLabelScreenSizes();
            },
            sampleCabinetTopDownPixel: () => {
                const cabinets = lastDesc?.fixtures?.filter((f) => f.kind === 'cabinet') ?? [];
                const cabGroup = fixtureGroups.current.get('cab-demo-1')
                    ?? fixtureGroups.current.get(cabinets[0]?.id);
                return sampleCabinetBodyTopDownPixel(cabGroup);
            },
            verifyTopDownFloorMeetsWallPixels: () => verifyTopDownFloorMeetsWallPixels(),
            verifyTopDownScreenshotWallFloorNoGap: (options) => verifyTopDownScreenshotWallFloorNoGap(options),
            isTopDownPresentationReady: () => (
                topDownPresentationSeq === topDownPresentationAppliedSeq
                && (viewMode !== 'orbit' || !isOrbitTopDownView()
                    || (wallPlanRingMeshes.current.length > 0
                        && wallPlanRingMeshes.current.every((m) => m.visible)))
            ),
            getWallPlanRingMeshCount: () => wallPlanRingMeshes.current.length,
            getWallPlanRingMeshesVisible: () => wallPlanRingMeshes.current.some((m) => m.visible),
            sampleWalkDoorFloorNoPlanRingBand: () => {
                if (viewMode !== 'walk' || !renderer || !camera) return null;
                const door = lastDesc?.fixtures?.find((f) => f.kind === 'door');
                if (!door) return null;
                renderer.render(scene, camera);
                const p = new THREE.Vector3(door.centerX, 0.12, door.centerZ).project(camera);
                const w = renderer.domElement.clientWidth;
                const h = renderer.domElement.clientHeight;
                const sx = (p.x * 0.5 + 0.5) * w;
                const sy = (-p.y * 0.5 + 0.5) * h;
                const rgb = sampleRendererPixel(sx, sy, true);
                if (!rgb) return null;
                const isPlanWall = colorDistanceRgb(rgb, WALL_CAP_SAMPLE_RGB) < 32
                    && colorDistanceRgb(rgb, FLOOR_SAMPLE_RGB) > 36;
                return {
                    screenX: sx,
                    screenY: sy,
                    rgb,
                    planRingsVisible: wallPlanRingMeshes.current.some((m) => m.visible),
                    isPlanWallColor: isPlanWall,
                    ok: !wallPlanRingMeshes.current.some((m) => m.visible) && !isPlanWall,
                };
            },
            sampleScreenPixel: (screenX, screenY) => sampleRendererPixel(screenX, screenY),
            sampleWalkCenterWallPixels: () => {
                if (viewMode !== 'walk' || !renderer) return null;
                const w = renderer.domElement.clientWidth;
                const h = renderer.domElement.clientHeight;
                const left = sampleRendererPixel(w * 0.22, h * 0.48);
                const right = sampleRendererPixel(w * 0.78, h * 0.48);
                if (!left || !right) return null;
                const isWallish = (rgb) => (
                    colorDistanceRgb(rgb, WALL_SAMPLE_RGB)
                    < colorDistanceRgb(rgb, SCENE_BG_SAMPLE_RGB) - 12
                );
                return { left, right, leftIsWall: isWallish(left), rightIsWall: isWallish(right) };
            },
        };
        mountEl.__lp3dGetDiagnostics = () => viewer.getDiagnostics();
        mountEl.__lp3dRebuild = () => viewer.rebuild();
    }

    const viewer = {
        open() {
            isOpen = true;
            mountEl.setAttribute('tabindex', '0');
            overlayEl?.setAttribute('data-lp-3d-open', 'true');
            ensureScene();
            applyViewMode();
            lastTick = performance.now();
            if (!animationId) animationId = requestAnimationFrame(tick);
            publishTestHooks();
        },
        close() {
            isOpen = false;
            overlayEl?.removeAttribute('data-lp-3d-open');
            walk?.setActive(false);
            if (animationId) {
                cancelAnimationFrame(animationId);
                animationId = null;
            }
        },
        dispose() {
            viewer.close();
            window.removeEventListener('pointerup', onWindowPointerRelease);
            window.removeEventListener('pointercancel', onWindowPointerRelease);
            window.removeEventListener('blur', onWindowPointerRelease);
            resizeObserver?.disconnect();
            resizeObserver = null;
            walk?.dispose();
            walk = null;
            controls?.dispose();
            controls = null;
            if (contentGroup.current) {
                disposeObject3D(contentGroup.current);
                contentGroup.current = null;
            }
            if (labelGroup.current) {
                disposeObject3D(labelGroup.current);
                labelGroup.current = null;
            }
            clearSelectionHelper();
            wallCapMatStandard?.dispose();
            wallCapMatTopDown?.dispose();
            wallCapMatStandard = null;
            wallCapMatTopDown = null;
            envMapTarget?.dispose?.();
            envMapTarget = null;
            pmremGenerator?.dispose?.();
            pmremGenerator = null;
            composer?.dispose?.();
            composer = null;
            ssaoPass = null;
            if (renderer) {
                renderer.dispose();
                renderer.domElement?.remove();
                renderer = null;
            }
            scene = null;
            camera = null;
        },
        getDiagnostics() {
            return {
                isOpen,
                animationFrameScheduled: animationId !== null,
                rebuildCount,
                walkCreateCount,
                rendererChildCount: mountEl.childElementCount,
                sceneChildCount: scene?.children?.length ?? 0,
                hqLighting,
                composerEnabled: !!(composer && composer.enabled !== false && hqLighting),
                pixelRatio: typeof renderer?.getPixelRatio === 'function' ? renderer.getPixelRatio() : livePixelRatio(),
                orbitControlsEnabled: !!controls?.enabled,
                viewMode,
            };
        },
        restoreOrbitInteraction,
        rebuild,
        getUserHint() {
            return lastViewerHint;
        },
        setViewMode(mode) {
            viewMode = mode === 'walk' ? 'walk' : 'orbit';
            applyViewMode();
            restoreOrbitInteraction();
            if (!lastDesc) return;
            if (viewMode === 'walk') resetWalkCamera(lastDesc);
            else resetOrbitCamera(lastDesc);
        },
        setWallOpacity(pct) {
            wallOpacity = Math.max(0, Math.min(1, Number(pct) / 100));
            applyWallFloorOpacity();
            applyNearWallCutaway();
        },
        setLightingMood(id) {
            applyLightingMood(id);
        },
        setCeilingVisible(on) {
            showCeiling = !!on;
            if (ceilingGroup.current) ceilingGroup.current.visible = showCeiling;
            if (ceilingToggle) ceilingToggle.checked = showCeiling;
        },
        setCutawayEnabled(on) {
            cutawayEnabled = !!on;
            lastCutawayKey = null;
            applyNearWallCutaway();
        },
        getCutawayState() {
            return {
                enabled: cutawayEnabled,
                key: lastCutawayKey,
                planeCount: lastCutawayPlaneCount,
            };
        },
        setFloorOpacity(pct) {
            floorOpacity = Math.max(0, Math.min(1, Number(pct) / 100));
            applyWallFloorOpacity();
        },
        setLabelsVisible(on) {
            labelsVisible = !!on;
            applyCabinetLabelLayoutForView();
        },
        getLabelsVisible() {
            return labelsVisible;
        },
        setEyeHeightCm(cm) {
            eyeHeightCm = Math.max(120, Math.min(180, Number(cm) || eyeHeightCm));
            walk?.setEyeHeightCm?.(eyeHeightCm);
            return eyeHeightCm;
        },
        setSelectedFixtureId(id) {
            selectedFixtureId = id || null;
            selectedFixtureIds = id ? [id] : [];
            applySelectionHighlight();
        },
        setSelectedFixtureIds(ids) {
            selectedFixtureIds = Array.isArray(ids) ? ids.filter(Boolean) : [];
            selectedFixtureId = selectedFixtureIds[0] || null;
            applySelectionHighlight();
        },
        setFixtureCanvasPose(id, x, y) {
            const group = fixtureGroups.current.get(id);
            if (!group || !lastDesc) return;
            const w = group.userData.lp3dFootW || 0;
            const d = group.userData.lp3dFootD || 0;
            const half = (lastDesc.workspaceSize || 2000) / 2;
            group.position.x = x + w / 2 - half;
            group.position.z = y + d / 2 - half;
        },
        getCameraPose() {
            if (!camera) return null;
            const yaw = viewMode === 'walk'
                ? (walk?.getPose?.().yaw ?? camera.rotation.y)
                : Math.atan2(camera.position.x - (controls?.target?.x ?? 0), camera.position.z - (controls?.target?.z ?? 0));
            const distance = controls ? camera.position.distanceTo(controls.target) : 0;
            return {
                x: camera.position.x,
                y: camera.position.y,
                z: camera.position.z,
                yaw,
                distance,
                viewMode,
                targetX: controls?.target?.x ?? 0,
                targetZ: controls?.target?.z ?? 0,
            };
        },
        markOrbitZoomBaseline() {
            if (!camera || !controls) return null;
            orbitZoomBaseline = camera.position.distanceTo(controls.target);
            return orbitZoomBaseline;
        },
        getOrbitZoomPercent() {
            if (!camera || !controls) return 100;
            const distance = camera.position.distanceTo(controls.target) || 1;
            if (!orbitZoomBaseline) orbitZoomBaseline = distance;
            return Math.round((orbitZoomBaseline / distance) * 100);
        },
        dollyOrbit(factor) {
            if (!camera || !controls || viewMode === 'walk') return null;
            cameraAnim = null;
            const offset = camera.position.clone().sub(controls.target);
            const distance = offset.length() || 1;
            const next = Math.min(controls.maxDistance, Math.max(controls.minDistance, distance * factor));
            offset.setLength(next);
            camera.position.copy(controls.target).add(offset);
            controls.update();
            const baseline = orbitZoomBaseline || next;
            return {
                distance: next,
                percent: Math.round((baseline / next) * 100),
            };
        },
        applyOrbitPreset,
        setOrbitPose(pose = {}) {
            if (!camera || !controls) return null;
            viewMode = 'orbit';
            applyViewMode();
            cameraAnim = null;
            const px = Number(pose.x);
            const py = Number(pose.y);
            const pz = Number(pose.z);
            const tx = Number(pose.targetX);
            const ty = Number(pose.targetY ?? 40);
            const tz = Number(pose.targetZ);
            if ([px, py, pz, tx, ty, tz].every(Number.isFinite)) {
                camera.position.set(px, py, pz);
                controls.target.set(tx, ty, tz);
                controls.update();
            }
            return {
                x: camera.position.x,
                y: camera.position.y,
                z: camera.position.z,
                targetX: controls.target.x,
                targetZ: controls.target.z,
            };
        },
        saveCurrentViewPng,
        getLastDescriptor() {
            return lastDesc;
        },
        getFixtureIds() {
            return [...fixtureGroups.current.keys()];
        },
        getFixturePose(id) {
            const group = fixtureGroups.current.get(id);
            if (!group) return null;
            return { x: group.position.x, z: group.position.z, id };
        },
        setHqLighting(on) {
            hqLighting = !!on;
            if (sunLight?.shadow) {
                const size = hqLighting ? 2048 : 1024;
                sunLight.shadow.mapSize.set(size, size);
                sunLight.shadow.map?.dispose?.();
                sunLight.shadow.map = null;
            }
            if (hqLighting) setupHqComposer();
            else if (composer) composer.enabled = false;
            if (composer) composer.enabled = hqLighting;
        },
        getHqLighting() {
            return hqLighting;
        },
        waitForGlbLoads() {
            return Promise.all([glbReadyPromise, waitForFloorPhotoMaps()]);
        },
        setSelectionHelperCaptureHidden(hidden) {
            selectionHelperCaptureHidden = !!hidden;
            selectionHelpers.forEach((helper) => { helper.visible = !selectionHelperCaptureHidden; });
            if (selectionHelper) selectionHelper.visible = !selectionHelperCaptureHidden;
        },
        getPhotorealContext() {
            return { THREE, renderer, scene, camera, sunLight, composer, ssaoPass, lastDesc };
        },
        floorCanvasPointFromClient(clientX, clientY) {
            if (!renderer || !camera || !lastDesc) return null;
            const rect = renderer.domElement.getBoundingClientRect();
            pointerNdc.x = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
            pointerNdc.y = -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, camera);
            return canvasPointFromFloorHit();
        },
        setCatalogDragLock(locked) {
            catalogDragLock = !!locked;
            if (!controls) return;
            if (catalogDragLock) {
                controls.enabled = false;
                controls.enableRotate = false;
            } else {
                restoreOrbitInteraction();
            }
        },
        showCatalogDropPreview(preview) {
            if (!scene || !THREE) return;
            if (!catalogDropPreview) {
                catalogDropPreview = new THREE.Mesh(
                    new THREE.BoxGeometry(1, 1, 1),
                    new THREE.MeshBasicMaterial({
                        color: 0x38bdf8,
                        transparent: true,
                        opacity: 0.34,
                        depthWrite: false,
                    }),
                );
                catalogDropPreview.renderOrder = 20;
                scene.add(catalogDropPreview);
            }
            const width = Math.max(8, Number(preview?.width) || 40);
            const depth = Math.max(8, Number(preview?.depth) || 40);
            const half = (lastDesc?.workspaceSize || 2000) / 2;
            catalogDropPreview.scale.set(width, 3.2, depth);
            catalogDropPreview.position.set(
                (Number(preview?.x) || 0) + width / 2 - half,
                1.8,
                (Number(preview?.y) || 0) + depth / 2 - half,
            );
            catalogDropPreview.rotation.y = -((Number(preview?.rotation) || 0) * Math.PI) / 180;
            catalogDropPreview.visible = true;
        },
        hideCatalogDropPreview() {
            if (catalogDropPreview) catalogDropPreview.visible = false;
        },
        applyFixtureFinish(id, finish) {
            const group = fixtureGroups.current.get(id);
            if (!group || !fixtureFinishTintAllowed(group.userData.lp3dDisplayCategory, finish)) return false;
            applyFinishToObject3D(THREE, group, finish, { cloneMaterials: !!group.userData.lp3dGlbLoaded });
            return true;
        },
        setFixtureLivePose(id, pose = {}) {
            const group = fixtureGroups.current.get(id);
            if (!group) return false;
            if (Number.isFinite(pose.rotationDeg)) {
                group.rotation.y = (-pose.rotationDeg * Math.PI) / 180;
            }
            if (Number.isFinite(pose.centerX)) group.position.x = pose.centerX;
            if (Number.isFinite(pose.centerZ)) group.position.z = pose.centerZ;
            const prevW = Number(group.userData.lp3dFootW) || 0;
            const prevD = Number(group.userData.lp3dFootD) || 0;
            const prevH = Number(group.userData.lp3dFootH) || 0;
            if (Number.isFinite(pose.widthCm) && pose.widthCm > 0 && prevW > 0) {
                const sign = group.scale.x < 0 ? -1 : 1;
                group.scale.x = sign * Math.abs(group.scale.x || 1) * (pose.widthCm / prevW);
                group.userData.lp3dFootW = pose.widthCm;
            }
            if (Number.isFinite(pose.depthCm) && pose.depthCm > 0 && prevD > 0) {
                group.scale.z *= pose.depthCm / prevD;
                group.userData.lp3dFootD = pose.depthCm;
            }
            if (Number.isFinite(pose.heightCm) && pose.heightCm > 0 && prevH > 0) {
                group.scale.y *= pose.heightCm / prevH;
                group.userData.lp3dFootH = pose.heightCm;
            }
            return true;
        },
    };
    return viewer;
}
