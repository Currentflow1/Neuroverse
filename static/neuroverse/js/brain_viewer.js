import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

const MODEL_URL = "/static/neuroverse/models/brain.glb";
const MANIFEST_URL = "/static/neuroverse/models/manifest.json";

// -------------------------------------------------
// ANATOMICAL ORIENTATION OF THE GLB
// -------------------------------------------------
// SIDE_AXIS: direction the camera sits for the side view.
// FRONT_AXIS: direction the camera sits for the front view
//             (the way the brain's frontal pole faces).
// Back view is always the exact opposite of FRONT_AXIS.
// If front/back appear swapped, change FRONT_AXIS to (-1, 0, 0).
// If the side view shows the wrong hemisphere, change SIDE_AXIS to (0, 0, -1).
const SIDE_AXIS = new THREE.Vector3(0, 0, 1);
const FRONT_AXIS = new THREE.Vector3(1, 0, 0);
const UP_AXIS = new THREE.Vector3(0, 1, 0);

// Must stay larger than controls.minPolarAngle so the top view is not clamped.
const TOP_VIEW_TILT = 0.08;

const container = document.getElementById("brain-viewer");

if (!container) {
    throw new Error("Could not find #brain-viewer.");
}

const scene = new THREE.Scene();
scene.background = new THREE.Color("#020617");

const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);

const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none;";

container.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xffffff, 0x777080, 2));

const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
keyLight.position.set(5, 8, 10);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xffd6bd, 1.5);
fillLight.position.set(-8, 3, 5);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xc7d9ff, 1.3);
rimLight.position.set(0, 5, -8);
scene.add(rimLight);


const controls = new OrbitControls(camera, renderer.domElement);

controls.enableDamping = true;
controls.dampingFactor = 0.07;

controls.enableRotate = true;
controls.enablePan = true;
controls.enableZoom = true;

controls.rotateSpeed = 0.65;
controls.panSpeed = 0.8;
controls.zoomSpeed = 0.8;

controls.screenSpacePanning = true;
controls.zoomToCursor = true;

controls.minPolarAngle = 0.05;
controls.maxPolarAngle = Math.PI - 0.05;

controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.PAN,
    RIGHT: THREE.MOUSE.PAN
};

controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN
};


const loader = new GLTFLoader();
const dracoLoader = new DRACOLoader();

dracoLoader.setDecoderPath(
    "https://www.gstatic.com/draco/versioned/decoders/1.5.7/"
);

loader.setDRACOLoader(dracoLoader);

let brainRoot = null;
let manifest = null;
let modelRadius = 1;
let selectedMeshes = new Set();
let brainTransparency = 0;
let focusAnimation = null;
let pointerStart = null;

const meshMap = new Map();
const originalMaterials = new Map();
const visualMaterialCache = new Map();
const corticalMeshes = new Set();
const meshNameIndex = new Map();
const groupIndex = new Map();

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function normalizeName(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function baseName(value) {
    return String(value ?? "")
        .trim()
        .replace(/\.(l|r)$/i, "");
}

function normalizeCandidateName(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/_1$/i, "")
        .replace(/001$/i, "")
        .replace(/[^a-z0-9]/g, "");
}

function getMaterials(material) {
    return Array.isArray(material) ? material : [material];
}

function getSideCode(side) {
    if (side === "left") return "l";
    if (side === "right") return "r";
    return null;
}

function prepareOriginalMaterials(root) {
    originalMaterials.clear();

    root.traverse(object => {
        if (!object.isMesh) return;

        originalMaterials.set(object.uuid, object.material);

        for (const material of getMaterials(object.material)) {
            if (!material) continue;

            material.side = THREE.DoubleSide;

            if (
                material.color &&
                material.color.r > 0.82 &&
                material.color.g > 0.82 &&
                material.color.b > 0.82
            ) {
                material.color.set("#d1b9a8");
            }

            if ("roughness" in material) {
                material.roughness = 0.88;
            }

            if (material.emissive) {
                material.emissive.set("#000000");
            }

            material.needsUpdate = true;
        }
    });
}

function buildSceneIndexes(root) {
    meshNameIndex.clear();
    groupIndex.clear();

    const meshes = [];

    root.traverse(object => {
        if (!object.name) {
            if (object.isMesh) meshes.push(object);
            return;
        }

        const key = normalizeCandidateName(object.name);

        if (object.isMesh) {
            meshes.push(object);

            if (!meshNameIndex.has(key)) {
                meshNameIndex.set(key, []);
            }

            meshNameIndex.get(key).push(object);
        } else {
            if (!groupIndex.has(key)) {
                groupIndex.set(key, []);
            }

            groupIndex.get(key).push(object);
        }
    });

    return meshes;
}

function getParentNames(object, root) {
    const names = [];
    let current = object.parent;

    while (current) {
        if (current.name) names.push(current.name);
        if (current === root) break;
        current = current.parent;
    }

    return names.reverse();
}

function belongsToExpectedSide(mesh, node, root) {
    const side = getSideCode(node.side);

    if (!side) return true;

    const expected =
        normalizeCandidateName(baseName(node.name)) + side;

    return getParentNames(mesh, root).some(parentName =>
        normalizeCandidateName(parentName) === expected
    );
}

function buildAnatomicalMapping(root, data) {
    meshMap.clear();
    corticalMeshes.clear();

    const meshes = buildSceneIndexes(root);
    const exactIndex = new Map();

    for (const mesh of meshes) {
        const key = normalizeName(mesh.name);

        if (!exactIndex.has(key)) {
            exactIndex.set(key, []);
        }

        exactIndex.get(key).push(mesh);
    }

    let exactMatches = 0;
    let hierarchyMatches = 0;
    let missingStructures = 0;

    for (const node of data.nodes) {
        const exact =
            exactIndex.get(normalizeName(node.name)) || [];

        let matches = [];

        if (exact.length) {
            matches = [...exact];
            exactMatches++;
        } else {
            const key = normalizeCandidateName(baseName(node.name));
            const candidates = meshNameIndex.get(key) || [];

            matches = node.side
                ? candidates.filter(mesh =>
                    belongsToExpectedSide(mesh, node, root)
                )
                : [...candidates];

            if (matches.length) hierarchyMatches++;
        }

        if (!matches.length) missingStructures++;

        const entry = {
            id: node.id,
            name: String(node.name ?? "").trim(),
            label: node.label || String(node.name ?? "").trim(),
            category: node.category || "other",
            side: node.side || null,
            region: node.region || "",
            source: node.source || "",
            meshes: matches
        };

        meshMap.set(String(node.id), entry);

        if (entry.category === "cortex") {
            matches.forEach(mesh => corticalMeshes.add(mesh));
        }
    }

    const report = {
        manifestNodes: data.nodes.length,
        glbMeshes: meshes.length,
        exactMatches,
        hierarchyMatches,
        missingStructures,
        mappedCorticalMeshes: corticalMeshes.size
    };

    console.log("NEUROVERSE ANATOMICAL MAPPING");
    console.table([report]);

    window.brainMeshMap = meshMap;

    return report;
}

function getPartNames(part) {
    if (typeof part === "string" || typeof part === "number") {
        return [String(part)];
    }

    if (!part || typeof part !== "object") return [];

    return [
        part.mesh_name,
        part.name,
        part.label,
        part.slug
    ].filter(Boolean);
}

function resolvePartMeshes(part) {
    const names = getPartNames(part);

    if (!names.length) return [];

    const keys = names.map(normalizeCandidateName);
    const resolved = new Set();

    for (const entry of meshMap.values()) {
        const entryNames = [
            entry.name,
            baseName(entry.name),
            entry.label
        ].map(normalizeCandidateName);

        if (keys.some(key => key && entryNames.includes(key))) {
            entry.meshes.forEach(mesh => resolved.add(mesh));
        }
    }

    if (resolved.size) return [...resolved];

    for (const key of keys) {
        (meshNameIndex.get(key) || []).forEach(mesh => {
            resolved.add(mesh);
        });
    }

    if (resolved.size) return [...resolved];

    for (const key of keys) {
        for (const group of groupIndex.get(key) || []) {
            group.traverse(object => {
                if (object.isMesh) resolved.add(object);
            });
        }
    }

    return [...resolved];
}

function createMaterialVariants(original) {
    const transparent = original.clone();

    transparent.side = THREE.DoubleSide;
    transparent.transparent = true;
    transparent.depthWrite = false;

    const highlight = original.clone();

    if (highlight.color) {
        highlight.color.set("#00e5ff");
    }

    if (highlight.emissive) {
        highlight.emissive.set("#00a8cc");
        highlight.emissiveIntensity = 1.5;
    }

    highlight.transparent = false;
    highlight.opacity = 1;
    highlight.depthWrite = true;

    return { transparent, highlight };
}

function getVisualMaterials(mesh) {
    if (visualMaterialCache.has(mesh.uuid)) {
        return visualMaterialCache.get(mesh.uuid);
    }

    const original = originalMaterials.get(mesh.uuid);

    if (!original) return null;

    const variants = Array.isArray(original)
        ? original.map(createMaterialVariants)
        : createMaterialVariants(original);

    visualMaterialCache.set(mesh.uuid, variants);

    return variants;
}

function applyVisualAppearance() {
    if (!brainRoot) return;

    brainRoot.traverse(mesh => {
        if (!mesh.isMesh) return;

        const original = originalMaterials.get(mesh.uuid);

        if (!original) return;

        if (selectedMeshes.has(mesh)) {
            const variants = getVisualMaterials(mesh);

            if (!variants) return;

            mesh.material = Array.isArray(variants)
                ? variants.map(item => item.highlight)
                : variants.highlight;

            return;
        }

        if (corticalMeshes.has(mesh) && brainTransparency > 0) {
            const variants = getVisualMaterials(mesh);

            if (!variants) return;

            const opacity = Math.max(
                0.03,
                1 - (brainTransparency / 100) * 0.97
            );

            const materials = Array.isArray(variants)
                ? variants.map(item => item.transparent)
                : [variants.transparent];

            materials.forEach(material => {
                material.opacity = opacity;
                material.needsUpdate = true;
            });

            mesh.material = Array.isArray(variants)
                ? materials
                : materials[0];

            return;
        }

        mesh.material = original;
    });
}

function setTransparency(value) {
    const numericValue = Number(value);

    if (!Number.isFinite(numericValue)) {
        return brainTransparency;
    }

    brainTransparency = THREE.MathUtils.clamp(numericValue, 0, 100);

    applyVisualAppearance();

    window.dispatchEvent(
        new CustomEvent("brainviewer:transparency-changed", {
            detail: { value: brainTransparency }
        })
    );

    return brainTransparency;
}

function getTransparency() {
    return brainTransparency;
}

function highlightMeshes(meshes) {
    selectedMeshes = new Set(meshes || []);
    applyVisualAppearance();

    return selectedMeshes.size > 0;
}

function highlightPart(part) {
    if (!brainRoot) return false;

    const meshes = resolvePartMeshes(part);

    if (!meshes.length) {
        console.warn("No GLB mapping found for:", part);
        return false;
    }

    return highlightMeshes(meshes);
}

function clearSelection() {
    selectedMeshes.clear();
    applyVisualAppearance();
}

function getCameraDistance(radius, multiplier = 2.2) {
    const verticalFov = THREE.MathUtils.degToRad(camera.fov);

    const horizontalFov = 2 * Math.atan(
        Math.tan(verticalFov / 2) * camera.aspect
    );

    const effectiveFov = Math.min(verticalFov, horizontalFov);

    return (radius / Math.sin(effectiveFov / 2)) * multiplier;
}

// Animates the camera around the target on an arc (direction slerp)
// instead of a straight line, so opposite views (front <-> back)
// never pass through the brain. camera.up is never modified,
// because OrbitControls assumes Y is up.
function animateCameraTo(center, direction, distance) {
    const startOffset = camera.position.clone().sub(controls.target);
    const startDistance = Math.max(startOffset.length(), 0.0001);
    const startDirection = startOffset.clone().normalize();
    const endDirection = direction.clone().normalize();

    focusAnimation = {
        startTarget: controls.target.clone(),
        endTarget: center.clone(),
        startDirection,
        endDirection,
        startDistance,
        endDistance: distance,
        rotation: new THREE.Quaternion().setFromUnitVectors(
            startDirection,
            endDirection
        ),
        elapsed: 0,
        duration: 0.9
    };
}

function focusPart(part) {
    if (!brainRoot) return false;

    const meshes = resolvePartMeshes(part);

    if (!meshes.length) {
        console.warn("Cannot focus: no mapped meshes.", part);
        return false;
    }

    highlightMeshes(meshes);

    const bounds = new THREE.Box3();

    for (const mesh of meshes) {
        mesh.updateWorldMatrix(true, false);
        bounds.expandByObject(mesh);
    }

    if (bounds.isEmpty()) return false;

    const center = bounds.getCenter(new THREE.Vector3());
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());

    const radius = Math.max(sphere.radius, modelRadius * 0.012);

    let direction = camera.position.clone().sub(controls.target);

    if (direction.lengthSq() < 0.001) {
        direction.set(0, 0, 1);
    }

    const distance = THREE.MathUtils.clamp(
        getCameraDistance(radius, 2.3),
        modelRadius * 0.12,
        modelRadius * 8
    );

    animateCameraTo(center, direction, distance);

    return true;
}

const IDENTITY_QUATERNION = new THREE.Quaternion();

function updateFocusAnimation(deltaTime) {
    if (!focusAnimation) return;

    const animation = focusAnimation;

    animation.elapsed += deltaTime;

    const progress = Math.min(
        animation.elapsed / animation.duration,
        1
    );

    const eased = progress * progress * (3 - 2 * progress);

    const step = new THREE.Quaternion()
        .copy(IDENTITY_QUATERNION)
        .slerp(animation.rotation, eased);

    const direction = animation.startDirection
        .clone()
        .applyQuaternion(step);

    const distance = THREE.MathUtils.lerp(
        animation.startDistance,
        animation.endDistance,
        eased
    );

    controls.target.lerpVectors(
        animation.startTarget,
        animation.endTarget,
        eased
    );

    camera.position
        .copy(controls.target)
        .add(direction.multiplyScalar(distance));

    camera.up.copy(UP_AXIS);

    if (progress >= 1) {
        controls.target.copy(animation.endTarget);

        camera.position
            .copy(animation.endTarget)
            .add(
                animation.endDirection
                    .clone()
                    .multiplyScalar(animation.endDistance)
            );

        focusAnimation = null;
    }

    controls.update();
}

function fitCameraToBrain(root) {
    root.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(root);

    if (bounds.isEmpty()) {
        throw new Error("Brain model has no geometry.");
    }

    const center = bounds.getCenter(new THREE.Vector3());
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());

    modelRadius = Math.max(sphere.radius, 0.01);

    const target = center.clone();
    target.y += modelRadius * 0.12;

    const distance = getCameraDistance(modelRadius, 1.45);

    camera.up.copy(UP_AXIS);
    camera.position
        .copy(target)
        .add(SIDE_AXIS.clone().multiplyScalar(distance));

    camera.near = Math.max(distance / 1000, 0.001);
    camera.far = distance * 50;
    camera.updateProjectionMatrix();

    controls.target.copy(target);
    controls.minDistance = modelRadius * 0.08;
    controls.maxDistance = modelRadius * 8;

    controls.update();
}

function resetView() {
    if (!brainRoot) return;

    focusAnimation = null;
    fitCameraToBrain(brainRoot);
    updateActiveCameraButton("side");
}

function getViewDirection(view) {
    switch (view) {
        case "side":
            return SIDE_AXIS.clone();

        case "front":
            return FRONT_AXIS.clone();

        case "back":
            return FRONT_AXIS.clone().negate();

        case "top": {
            // Camera sits above the brain, tilted slightly toward the back,
            // so the frontal pole points up on the screen.
            const posterior = FRONT_AXIS.clone().negate();

            return UP_AXIS.clone()
                .multiplyScalar(Math.cos(TOP_VIEW_TILT))
                .add(posterior.multiplyScalar(Math.sin(TOP_VIEW_TILT)));
        }

        default:
            return null;
    }
}

function setCameraView(view) {
    if (!brainRoot) return;

    const direction = getViewDirection(view);

    if (!direction) return;

    const center = controls.target.clone();
    const distance = Math.max(
        camera.position.distanceTo(center),
        modelRadius * 1.5
    );

    animateCameraTo(center, direction, distance);
    updateActiveCameraButton(view);
}

function updateActiveCameraButton(view) {
    document.querySelectorAll("[data-camera-view]").forEach(button => {
        const active = button.dataset.cameraView === view;

        button.classList.toggle("border-cyan-500", active);
        button.classList.toggle("bg-cyan-500/15", active);
        button.classList.toggle("text-cyan-300", active);

        button.classList.toggle("border-slate-700", !active);
        button.classList.toggle("bg-slate-800", !active);
        button.classList.toggle("text-slate-300", !active);
    });
}

function zoomCamera(factor) {
    if (!brainRoot) return;

    focusAnimation = null;

    const offset = camera.position.clone().sub(controls.target);
    const currentDistance = offset.length();

    const nextDistance = THREE.MathUtils.clamp(
        currentDistance * factor,
        controls.minDistance,
        controls.maxDistance
    );

    offset.setLength(nextDistance);
    camera.position.copy(controls.target).add(offset);

    controls.update();
}

async function loadManifest() {
    const response = await fetch(MANIFEST_URL);

    if (!response.ok) {
        throw new Error(`Manifest request failed: ${response.status}`);
    }

    const data = await response.json();

    if (!Array.isArray(data.nodes)) {
        throw new Error("Manifest nodes array is missing.");
    }

    return data;
}

loader.load(
    MODEL_URL,
    async gltf => {
        try {
            const model = gltf.scene;
            let meshCount = 0;

            model.traverse(object => {
                if (object.isMesh) meshCount++;
            });

            if (!meshCount) {
                throw new Error("GLB contains no meshes.");
            }

            brainRoot = new THREE.Group();
            brainRoot.add(model);

            const initialBounds = new THREE.Box3().setFromObject(brainRoot);
            const size = initialBounds.getSize(new THREE.Vector3());

            const maxDimension = Math.max(size.x, size.y, size.z);

            if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
                throw new Error("Invalid model dimensions.");
            }

            brainRoot.scale.setScalar(5 / maxDimension);
            brainRoot.updateMatrixWorld(true);

            const scaledBounds = new THREE.Box3().setFromObject(brainRoot);

            brainRoot.position.sub(
                scaledBounds.getCenter(new THREE.Vector3())
            );

            scene.add(brainRoot);
            brainRoot.updateMatrixWorld(true);

            prepareOriginalMaterials(brainRoot);
            fitCameraToBrain(brainRoot);

            manifest = await loadManifest();

            const report = buildAnatomicalMapping(brainRoot, manifest);

            applyVisualAppearance();

            window.dispatchEvent(
                new CustomEvent("brainviewer:ready", {
                    detail: report
                })
            );
        } catch (error) {
            console.error("Brain initialization error:", error);
        }
    },
    progress => {
        if (progress.total > 0) {
            const percent = (
                progress.loaded / progress.total * 100
            ).toFixed(1);

            console.log(`Loading brain: ${percent}%`);
        }
    },
    error => {
        console.error("Could not load brain GLB:", error);
    }
);

window.brainViewer = {
    highlightPart,
    focusPart,

    clearSelection() {
        focusAnimation = null;
        clearSelection();
    },

    setTransparency,
    getTransparency,

    setCameraView,
    zoomIn: () => zoomCamera(0.82),
    zoomOut: () => zoomCamera(1.22),

    getPartMeshes: resolvePartMeshes,
    getMapping: () => meshMap,
    getManifest: () => manifest,

    isLoaded: () => Boolean(brainRoot && manifest),

    inspectPart(part) {
        return resolvePartMeshes(part).map(mesh => {
            mesh.updateWorldMatrix(true, false);

            const worldPosition = new THREE.Vector3();
            mesh.getWorldPosition(worldPosition);

            const worldScale = new THREE.Vector3();
            mesh.getWorldScale(worldScale);

            const geometry = mesh.geometry;

            if (!geometry.boundingBox) {
                geometry.computeBoundingBox();
            }

            return {
                name: mesh.name,
                localPosition: mesh.position.toArray(),
                worldPosition: worldPosition.toArray(),
                worldScale: worldScale.toArray(),
                localBounds: {
                    min: geometry.boundingBox.min.toArray(),
                    max: geometry.boundingBox.max.toArray()
                },
                parent: mesh.parent?.name
            };
        });
    },

    getWorldBounds(part) {
        return resolvePartMeshes(part).map(mesh => {
            mesh.updateWorldMatrix(true, false);

            const box = new THREE.Box3().setFromObject(mesh);

            return {
                name: mesh.name,
                min: box.min.toArray(),
                max: box.max.toArray(),
                center: box.getCenter(new THREE.Vector3()).toArray(),
                size: box.getSize(new THREE.Vector3()).toArray()
            };
        });
    },

    resetView
};

document.querySelectorAll("[data-camera-view]").forEach(button => {
    button.addEventListener("click", () => {
        setCameraView(button.dataset.cameraView);
    });
});

document.querySelectorAll("[data-camera-action]").forEach(button => {
    button.addEventListener("click", () => {
        const action = button.dataset.cameraAction;

        if (action === "zoom-in") zoomCamera(0.82);
        if (action === "zoom-out") zoomCamera(1.22);
    });
});

const resetButton = document.getElementById("reset-brain-view");

if (resetButton) {
    resetButton.addEventListener("click", resetView);
}

renderer.domElement.addEventListener("pointerdown", event => {
    pointerStart = {
        x: event.clientX,
        y: event.clientY
    };
});

renderer.domElement.addEventListener("pointerup", event => {
    if (!pointerStart || !brainRoot || !manifest) {
        pointerStart = null;
        return;
    }

    const movement = Math.hypot(
        event.clientX - pointerStart.x,
        event.clientY - pointerStart.y
    );

    pointerStart = null;

    if (movement > 5 || event.button !== 0) return;

    const rect = renderer.domElement.getBoundingClientRect();

    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);

    const hits = raycaster.intersectObject(brainRoot, true);

    if (!hits.length) return;

    const clickedMesh = hits[0].object;

    const entry = [...meshMap.values()].find(item =>
        item.meshes.includes(clickedMesh)
    );

    if (!entry) return;

    highlightMeshes(entry.meshes);

    window.dispatchEvent(
        new CustomEvent("brainviewer:structure-selected", {
            detail: entry
        })
    );
});

function resizeViewer() {
    const width = container.clientWidth;
    const height = container.clientHeight;

    if (!width || !height) return;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setSize(width, height);
}

const resizeObserver = new ResizeObserver(resizeViewer);
resizeObserver.observe(container);

resizeViewer();

window.addEventListener("beforeunload", () => {
    resizeObserver.disconnect();
    controls.dispose();
    dracoLoader.dispose();

    for (const variants of visualMaterialCache.values()) {
        const materials = Array.isArray(variants)
            ? variants.flatMap(item => [
                item.transparent,
                item.highlight
            ])
            : [
                variants.transparent,
                variants.highlight
            ];

        materials.forEach(material => material.dispose());
    }

    visualMaterialCache.clear();
    renderer.dispose();
});

const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);

    const deltaTime = Math.min(clock.getDelta(), 0.05);

    updateFocusAnimation(deltaTime);
    controls.update();

    renderer.render(scene, camera);
}

animate();