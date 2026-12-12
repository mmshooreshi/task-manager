// Loaded on demand (dynamic import) so three.js stays out of the main bundle.
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export const MODEL_COLOR = 0x22b8cf;

function material(color = MODEL_COLOR) {
  return new THREE.MeshStandardMaterial({ color, metalness: 0.05, roughness: 0.55, flatShading: false });
}

export async function loadModel(url: string, kind: string): Promise<THREE.Object3D> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load the model (${res.status})`);
  const buf = await res.arrayBuffer();
  let obj: THREE.Object3D;
  if (kind === 'stl') {
    const geom = new STLLoader().parse(buf);
    geom.computeVertexNormals();
    obj = new THREE.Mesh(geom, material());
  } else if (kind === '3mf') {
    obj = new ThreeMFLoader().parse(buf);
    obj.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh && (!m.material || (m.material as THREE.MeshBasicMaterial).color?.getHex() === 0xffffff)) m.material = material();
    });
  } else if (kind === 'obj') {
    obj = new OBJLoader().parse(new TextDecoder().decode(buf));
    obj.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) m.material = material(); });
  } else {
    throw new Error('No 3D preview for this file type');
  }
  // Printers are Z-up; three.js is Y-up
  obj.rotation.x = -Math.PI / 2;
  const wrapper = new THREE.Group();
  wrapper.add(obj);
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(wrapper);
  const center = box.getCenter(new THREE.Vector3());
  // Sit the model on the grid, centered (wrapper stays at the origin)
  obj.position.set(-center.x, -box.min.y, -center.z);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

export function sizeOf(obj: THREE.Object3D) {
  const s = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
  // back to printer axes: X width, Y depth, Z height
  return { x: s.x, y: s.z, z: s.y };
}

function triangleCount(obj: THREE.Object3D) {
  let n = 0;
  obj.traverse((c) => {
    const g = (c as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g) n += (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
  });
  return Math.round(n);
}

function setupScene(obj: THREE.Object3D, w: number, h: number, withGrid: boolean) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(1, 2, 1.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x88ccff, 0.6);
  rim.position.set(-2, 1, -1);
  scene.add(rim);
  scene.add(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z) || 10;
  if (withGrid) {
    const step = radius > 200 ? 20 : radius > 60 ? 10 : 5;
    const span = Math.ceil((radius * 2) / step) * step;
    const grid = new THREE.GridHelper(span, span / step, 0x3b4252, 0x262c33);
    scene.add(grid);
  }
  const camera = new THREE.PerspectiveCamera(35, w / h, radius / 100, radius * 50);
  const target = new THREE.Vector3(0, size.y / 2, 0);
  camera.position.set(radius * 1.6, radius * 1.25, radius * 1.9);
  camera.lookAt(target);
  return { scene, camera, target, radius };
}

/** Render a small PNG preview of a model (for library thumbnails). */
export async function renderThumbnail(url: string, kind: string, size = 320): Promise<Blob> {
  const obj = await loadModel(url, kind);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  const { scene, camera } = setupScene(obj, size, size, false);
  renderer.render(scene, camera);
  const blob = await new Promise<Blob>((resolve, reject) =>
    renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error('render failed'))), 'image/png'));
  renderer.dispose();
  return blob;
}

/** Interactive viewer bound to a container element. Returns a cleanup function. */
export async function mountViewer(
  el: HTMLElement,
  url: string,
  kind: string,
  onInfo: (info: { x: number; y: number; z: number; triangles: number }) => void,
): Promise<{ dispose: () => void; setWireframe: (on: boolean) => void; resetView: () => void }> {
  const obj = await loadModel(url, kind);
  const w = el.clientWidth || 600;
  const h = el.clientHeight || 400;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  el.appendChild(renderer.domElement);
  const { scene, camera, target } = setupScene(obj, w, h, true);
  const home = camera.position.clone();
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.update();
  onInfo({ ...sizeOf(obj), triangles: triangleCount(obj) });

  let frame = 0;
  const loop = () => {
    frame = requestAnimationFrame(loop);
    controls.update();
    renderer.render(scene, camera);
  };
  loop();
  const ro = new ResizeObserver(() => {
    const nw = el.clientWidth, nh = el.clientHeight;
    if (!nw || !nh) return;
    renderer.setSize(nw, nh);
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
  });
  ro.observe(el);

  return {
    dispose: () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      obj.traverse((c) => { const m = c as THREE.Mesh; m.geometry?.dispose?.(); });
      renderer.domElement.remove();
    },
    setWireframe: (on: boolean) => {
      obj.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh) (Array.isArray(m.material) ? m.material : [m.material]).forEach((mm) => ((mm as THREE.MeshStandardMaterial).wireframe = on));
      });
    },
    resetView: () => {
      camera.position.copy(home);
      controls.target.copy(target);
      controls.update();
    },
  };
}
