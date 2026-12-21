import type { AnimationClip, Group, Object3D } from 'three';
import { Bone, Mesh } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import * as filesApi from '../platform/files';

export interface FbxMeta {
  duration: number;
  actionNames: string[];
  boneCount: number;
  meshCount: number;
}

export interface ParsedFbx {
  object: Group;
  animations: AnimationClip[];
  meta: FbxMeta;
}

const buffers = new Map<string, Promise<ArrayBuffer>>();
const loader = new FBXLoader();

/** FBX 文件只读一次，多个视口共享字节；解析仍按实例进行，避免跨 renderer 共享 GPU 资源。 */
export function readFbxBuffer(filePath: string): Promise<ArrayBuffer> {
  let cached = buffers.get(filePath);
  if (!cached) {
    cached = filesApi.readFbx(filePath).then((result) => {
      const bytes = result.data;
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    });
    buffers.set(filePath, cached);
  }
  return cached;
}

export function inspectFbxObject(object: Object3D, animations: AnimationClip[]): FbxMeta {
  let boneCount = 0;
  let meshCount = 0;
  object.traverse((child) => {
    if ((child as Bone).isBone) boneCount += 1;
    if ((child as Mesh).isMesh) meshCount += 1;
  });
  const actionNames = animations.map((clip) => clip.name || `Take ${animations.indexOf(clip) + 1}`);
  const duration = animations.reduce((max, clip) => Math.max(max, clip.duration), 0);
  return { duration, actionNames, boneCount, meshCount };
}

export async function parseFbx(filePath: string): Promise<ParsedFbx> {
  const buffer = await readFbxBuffer(filePath);
  const dir = filePath.replace(/[\\/][^\\/]*$/, '');
  const object = loader.parse(buffer, dir ? `${dir}/` : '');
  const animations = object.animations || [];
  return { object, animations, meta: inspectFbxObject(object, animations) };
}

export function disposeFbxObject(object: Object3D): void {
  object.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (value && typeof value === 'object' && 'isTexture' in value) {
          (value as unknown as { dispose: () => void }).dispose();
        }
      }
      material.dispose();
    }
  });
}
