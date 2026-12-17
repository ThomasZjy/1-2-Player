import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FbxClip, FbxSource } from '../types';
import { disposeFbxObject, parseFbx } from '../lib/fbx';
import { useEditorStore } from '../store/editorStore';

interface Props {
  /** 0 = 主视口；>0 = 对比视口槽位。 */
  slot: number;
  /** 手动指定的片段（对比视口下拉选择），为空时按轨道顺序自动取。 */
  clipId?: string | null;
  /** 显示/隐藏整个 FBX 参考层；隐藏时暂停渲染。 */
  visible?: boolean;
}

function findFbxClip(slot: number, clipId?: string | null): { clip: FbxClip; source: FbxSource } | null {
  const project = useEditorStore.getState().project;
  const sources = project.sources;
  const frame = project.currentFrame;
  const resolve = (clip: FbxClip | null): { clip: FbxClip; source: FbxSource } | null => {
    if (!clip || clip.type !== 'fbx') return null;
    const source = sources.find((item) => item.id === clip.sourceId);
    if (!source || source.type !== 'fbx') return null;
    return { clip, source };
  };

  if (clipId) {
    const all = project.tracks.flatMap((track) => track.clips);
    const picked = all.find((item) => item.id === clipId);
    if (!picked || picked.type !== 'fbx' || picked.disabled) return null;
    return resolve(picked as FbxClip);
  }
  if (slot === 0) {
    let found: FbxClip | null = null;
    for (const track of project.tracks) {
      if (track.type !== 'video') continue;
      for (const clip of track.clips) {
        if (clip.type !== 'fbx' || clip.disabled) continue;
        if (frame < clip.start || frame >= clip.start + clip.duration) continue;
        found = clip;
      }
    }
    return resolve(found);
  }
  const track = project.tracks.filter((item) => item.type === 'video')[slot];
  if (!track) return null;
  return resolve(
    (track.clips.find(
      (clip) => clip.type === 'fbx' && !clip.disabled && frame >= clip.start && frame < clip.start + clip.duration,
    ) as FbxClip | undefined) || null,
  );
}

function makeCamera(preset: FbxClip['camera'], aspect: number, box: THREE.Box3): THREE.Camera {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 0.001);
  const near = Math.max(radius / 500, 0.01);
  const far = radius * 200;

  if (preset === 'persp') {
    const camera = new THREE.PerspectiveCamera(35, aspect, near, far);
    const distance = (radius / Math.sin((35 * Math.PI) / 360)) * 1.15;
    camera.position.copy(center).add(new THREE.Vector3(distance * 0.62, distance * 0.42, distance * 0.66));
    camera.lookAt(center);
    return camera;
  }

  const half = radius * 1.12;
  const camera = new THREE.OrthographicCamera(-half * aspect, half * aspect, half, -half, near, far);
  if (preset === 'front') {
    camera.position.set(center.x, center.y, center.z + radius * 4);
    camera.up.set(0, 1, 0);
  } else if (preset === 'side') {
    camera.position.set(center.x + radius * 4, center.y, center.z);
    camera.up.set(0, 1, 0);
  } else {
    camera.position.set(center.x, center.y + radius * 4, center.z);
    camera.up.set(0, 0, -1);
  }
  camera.lookAt(center);
  return camera;
}

export default function FbxLayer({ slot, clipId, visible = true }: Props) {
  const [orbit, setOrbit] = useState(false);
  const [hasActive, setHasActive] = useState(false);
  const orbitRef = useRef(false);
  const orbitApi = useRef<((next: boolean) => void) | null>(null);
  const hasActiveRef = useRef(false);
  const visibleRef = useRef(visible);

  useEffect(() => {
    visibleRef.current = visible;
    const host = hostRef.current;
    if (host) host.style.display = visible ? '' : 'none';
  }, [visible]);

  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    let disposed = false;
    let raf = 0;
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    scene.background = null;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2.5, 4, 3);
    scene.add(sun);

    let object: THREE.Group | null = null;
    let helper: THREE.SkeletonHelper | null = null;
    let mixer: THREE.AnimationMixer | null = null;
    let action: THREE.AnimationAction | null = null;
    let box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    let camera: THREE.Camera | null = null;
    let loadedKey = '';
    let appliedDisplay: FbxClip['display'] | '' = '';
    let lastActionName = '';
    let aspect = 1;

    const applyDisplay = (mode: FbxClip['display']) => {
      if (!object || appliedDisplay === mode) return;
      appliedDisplay = mode;
      const wireframe = mode === 'wireframe';
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.visible = mode !== 'bones';
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const standard = material as THREE.MeshStandardMaterial;
          if ('wireframe' in standard) standard.wireframe = wireframe;
        }
      });
      if (helper) helper.visible = mode === 'bones';
    };

    let controls: OrbitControls | null = null;
    const applyOrbit = (next: boolean) => {
      orbitRef.current = next;
      if (!next) {
        controls?.dispose();
        controls = null;
        const clip = findFbxClip(slot, clipId);
        if (clip) rebuildCamera(clip.clip.camera);
        return;
      }
      if (controls || !camera) return;
      controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()));
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.update();
    };
    orbitApi.current = applyOrbit;

    const rebuildCamera = (preset: FbxClip['camera']) => {
      if (orbitRef.current) return; // 360° 环绕查看时由用户接管相机
      camera = makeCamera(preset, aspect, box);
    };

    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      aspect = width / height;
      renderer.setSize(width, height, false);
      const clip = findFbxClip(slot, clipId);
      if (clip) rebuildCamera(clip.clip.camera);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    const load = async (source: FbxSource) => {
      try {
        const parsed = await parseFbx(source.path);
        if (disposed) {
          disposeFbxObject(parsed.object);
          return;
        }
        object = parsed.object;
        box = new THREE.Box3().setFromObject(object);
        if (box.isEmpty()) {
          // 只有骨骼动画的 FBX（没有网格）用骨骼点算包围盒，否则相机取景会落空。
          const bones: THREE.Bone[] = [];
          object.updateMatrixWorld(true);
          object.traverse((child) => {
            if ((child as THREE.Bone).isBone) bones.push(child as THREE.Bone);
          });
          if (bones.length) {
            const boneBox = new THREE.Box3();
            for (const bone of bones) boneBox.expandByPoint(bone.getWorldPosition(new THREE.Vector3()));
            if (!boneBox.isEmpty()) box = boneBox;
          }
        }
        if (box.isEmpty()) box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
        scene.add(object);
        helper = new THREE.SkeletonHelper(object);
        helper.visible = false;
        (helper.material as THREE.LineBasicMaterial).color.setHex(0x35d6c4);
        scene.add(helper);
        mixer = new THREE.AnimationMixer(object);
        lastActionName = '';
        appliedDisplay = '';
        console.info(
          `[fbx] loaded ${source.name}: ${parsed.meta.boneCount} bones, ${parsed.meta.meshCount} meshes, ${parsed.animations.length} clips`,
        );
        rebuildCamera(findFbxClip(slot, clipId)?.clip.camera || 'persp');
      } catch (error) {
        console.warn('[fbx] 解析失败', source.path, error);
      }
    };

    const tick = () => {
      if (disposed) return;
      raf = requestAnimationFrame(tick);
      controls?.update();
      const active = findFbxClip(slot, clipId);
      const nextHasActive = !!active;
      if (nextHasActive !== hasActiveRef.current) {
        hasActiveRef.current = nextHasActive;
        setHasActive(nextHasActive);
      }
      if (!active) {
        canvas.style.display = 'none';
        return;
      }
      const { clip, source } = active;
      canvas.style.display = '';
      canvas.style.opacity = String(Math.max(0, Math.min(1, clip.opacity)));
      if (loadedKey !== source.id) {
        loadedKey = source.id;
        if (object) {
          scene.remove(object);
          disposeFbxObject(object);
        }
        if (helper) {
          scene.remove(helper);
          helper.geometry.dispose();
          (helper.material as THREE.Material).dispose();
        }
        object = null;
        helper = null;
        mixer = null;
        action = null;
        void load(source);
        return;
      }
      if (!object || !mixer) return;

      if (aspect !== Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight)) {
        resize();
      }
      if (!camera) rebuildCamera(clip.camera);
      if (mixer && lastActionName !== clip.actionName) {
        lastActionName = clip.actionName;
        const animation = object.animations.find((item) => item.name === clip.actionName) || object.animations[0];
        mixer.stopAllAction();
        action = animation ? mixer.clipAction(animation) : null;
        action?.reset().play();
      }
      applyDisplay(clip.display);

      const fps = Math.max(1, useEditorStore.getState().project.fpsValue || 24);
      const localFrame = Math.max(
        0,
        Math.min(clip.duration - 1, useEditorStore.getState().project.currentFrame - clip.start),
      );
      const time = (clip.inFrame + localFrame) / fps;
      mixer.setTime(Math.max(0, Math.min(time, Math.max(0, clip.duration / fps - 0.001))));

      if (camera) renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      if (object) disposeFbxObject(object);
      controls?.dispose();
      renderer.dispose();
    };
  }, [slot, clipId]);

  useEffect(() => {
    orbitRef.current = orbit;
    orbitApi.current?.(orbit);
  }, [orbit]);

  // 360° 环绕时把滚轮留在 FBX 画布上（OrbitControls 缩放），
  // 不再冒泡到视口/时间线的缩放或播放速度控制。
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (event: WheelEvent) => {
      if (!orbitRef.current) return;
      event.preventDefault();
      event.stopPropagation();
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div ref={hostRef} className={`fbx-layer${orbit ? ' orbit-active' : ''}`}>
      <canvas ref={canvasRef} />
      {hasActive && (
        <button
          type="button"
          className={`fbx-orbit${orbit ? ' active' : ''}`}
          title={orbit ? '退出 360° 环绕查看' : '360° 环绕查看 FBX'}
          onClick={() => setOrbit((current) => !current)}
        >
          360°
        </button>
      )}
    </div>
  );
}
