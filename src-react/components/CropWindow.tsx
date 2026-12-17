import { useEffect, useState } from 'react';
import CropDialog from './CropDialog';
import type { CropRect, CropWindowPayload } from '../types';
import { translatePhrase } from '../lib/i18n';
const tx = translatePhrase;

export default function CropWindow() {
  const [payload, setPayload] = useState<CropWindowPayload | null>(null);

  useEffect(() => {
    const off = window.api?.on('p1:crop-payload', (data) => {
      setPayload(data as CropWindowPayload);
    });
    return () => {
      off?.();
    };
  }, []);

  useEffect(() => {
    if (payload) document.title = '精调裁剪 · ' + payload.clip.name;
  }, [payload]);

  if (!payload) {
    return <div className="crop-window-loading">{tx('正在打开裁剪窗口…')}</div>;
  }

  return (
    <CropDialog
      standalone
      clip={payload.clip}
      source={payload.source as never}
      frame={payload.frame}
      fps={payload.fps}
      onClose={() => window.api?.p1.cancelCropWindow()}
      onPreview={(crop: CropRect) => window.api?.p1.cropPreview({ clipId: payload.clipId, crop })}
      onApply={(crop: CropRect) => window.api?.p1.applyCropWindow({ clipId: payload.clipId, crop })}
    />
  );
}
