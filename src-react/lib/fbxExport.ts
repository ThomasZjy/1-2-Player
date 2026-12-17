import * as THREE from 'three';
import type { FbxClip, FbxSource, Project } from '../types';
import { disposeFbxObject, parseFbx } from './fbx';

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

/** 导出时把 FBX 片段离屏渲染为透明画布，再交给合成器叠加。 */
export class FbxExportRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private object: THREE.Group | null = null;
  private helper: THREE.SkeletonHelper | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private action: THREE.AnimationAction | null = null;
  private sourceId = '';
  private actionName = '';
  private display = '';
  private box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));

  private ensureRenderer(): THREE.WebGLRenderer {
    if (this.renderer) return this.renderer;
    const canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      premultipliedAlpha: true,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2.5, 4, 3);
    this.scene.add(sun);
    return this.renderer;
  }

  private async load(source: FbxSource): Promise<void> {
    if (this.sourceId === source.id && this.object) return;
    this.sourceId = source.id;
    if (this.object) {
      this.scene?.remove(this.object);
      disposeFbxObject(this.object);
    }
    if (this.helper) {
      this.scene?.remove(this.helper);
      this.helper.geometry.dispose();
      (this.helper.material as THREE.Material).dispose();
      this.helper = null;
    }
    this.object = null;
    this.mixer = null;
    this.action = null;
    this.actionName = '';
    this.display = '';
    const parsed = await parseFbx(source.path);
    this.object = parsed.object;
    this.box = new THREE.Box3().setFromObject(parsed.object);
    if (this.box.isEmpty()) {
      const bones: THREE.Bone[] = [];
      parsed.object.updateMatrixWorld(true);
      parsed.object.traverse((child) => {
        if ((child as THREE.Bone).isBone) bones.push(child as THREE.Bone);
      });
      const boneBox = new THREE.Box3();
      for (const bone of bones) boneBox.expandByPoint(bone.getWorldPosition(new THREE.Vector3()));
      if (!boneBox.isEmpty()) this.box = boneBox;
    }
    if (this.box.isEmpty()) this.box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    this.scene!.add(parsed.object);
    this.helper = new THREE.SkeletonHelper(parsed.object);
    this.helper.visible = false;
    (this.helper.material as THREE.LineBasicMaterial).color.setHex(0x35d6c4);
    this.scene!.add(this.helper);
    this.mixer = new THREE.AnimationMixer(parsed.object);
    this.animations = parsed.animations;
  }

  private animations: THREE.AnimationClip[] = [];

  private applyDisplay(mode: FbxClip['display']): void {
    if (!this.object || this.display === mode) return;
    this.display = mode;
    const wireframe = mode === 'wireframe';
    this.object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.visible = mode !== 'bones';
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const standard = material as THREE.MeshStandardMaterial;
        if ('wireframe' in standard) standard.wireframe = wireframe;
      }
    });
    if (this.helper) this.helper.visible = mode === 'bones';
  }

  async render(
    project: Project,
    clip: FbxClip,
    source: FbxSource,
    width: number,
    height: number,
    frame: number,
  ): Promise<HTMLCanvasElement | null> {
    try {
      const renderer = this.ensureRenderer();
      renderer.setSize(Math.max(1, width), Math.max(1, height), false);
      await this.load(source);
      if (!this.object || !this.mixer) return null;
      if (this.actionName !== clip.actionName || !this.action) {
        this.actionName = clip.actionName;
        const animation =
          this.animations.find((item) => item.name === clip.actionName) ||
          this.animations.find((item) => item.duration > 0.01) ||
          this.animations[0];
        this.mixer.stopAllAction();
        this.action = animation ? this.mixer.clipAction(animation) : null;
        this.action?.reset().play();
      }
      this.applyDisplay(clip.display);
      const fps = Math.max(1, project.fpsValue || 24);
      const local = Math.max(0, Math.min(clip.duration - 1, frame - clip.start));
      const time = (clip.inFrame + local) / fps;
      this.mixer.setTime(Math.max(0, Math.min(time, Math.max(0, clip.duration / fps - 0.001))));
      const camera = makeCamera(clip.camera, width / Math.max(1, height), this.box);
      renderer.render(this.scene!, camera);
      return renderer.domElement;
    } catch (error) {
      console.warn('[fbx-export] 渲染失败', source.path, error);
      return null;
    }
  }
}
