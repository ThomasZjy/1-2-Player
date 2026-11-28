#!/usr/bin/env python3
"""生成带超白/负值/中灰块的线性 EXR，用于 HDR spike。"""
import subprocess
from pathlib import Path
import numpy as np

root = Path(__file__).resolve().parents[2]
out = root / 'testdata' / 'hdr'
out.mkdir(parents=True, exist_ok=True)
w, h = 320, 180
x = np.linspace(0, 1, w, dtype=np.float32)
y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
img = np.zeros((h, w, 3), np.float32)
img[..., 0] = 0.02 + 0.16 * x[None, :]
img[..., 1] = 0.02 + 0.12 * x[None, :] + 0.04 * y
img[..., 2] = 0.02 + 0.08 * x[None, :]
img[35:85, 45:125] = [16.0, 15.0, 12.0]      # 超白窗
ramp = np.linspace(0.5, 16.0, 150, dtype=np.float32)
img[60:90, 150:300, :] = ramp[None, :, None]  # 0.5→16 高光渐变
img[105:150, 190:280] = [0.2, 4.0, 3.0]      # 饱和高光
img[125:165, 20:75] = [-0.2, -0.1, -0.05]    # 负值块
img[20:50, 250:300] = [0.18, 0.18, 0.18]     # 中灰
pfm = out / 'hdr-highlight.pfm'
with open(pfm, 'wb') as f:
    f.write(b'PF\n%d %d\n-1.0\n' % (w, h))
    f.write(np.flipud(img).astype('<f4').tobytes())
exr = out / 'hdr-highlight.exr'
ffmpeg = root / 'resources' / 'ffmpeg' / 'ffmpeg.exe'
subprocess.run([str(ffmpeg), '-y', '-hide_banner', '-loglevel', 'error', '-i', str(pfm), '-pix_fmt', 'gbrpf32le', '-frames:v', '1', str(exr)], check=True)
print(exr)
