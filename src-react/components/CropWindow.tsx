import { useEffect, useState } from 'react';
import { translatePhrase } from '../lib/i18n';
import * as eventsApi from '../platform/events';
import * as toolsApi from '../platform/tools';
import type { CropRect, CropWindowPayload } from '../types';
import CropDialog from './CropDialog';

const tx = translatePhrase;

export default function CropWindow() {
  const [payload, setPayload] = useState<CropWindowPayload | null>(null);

  useEffect(() => {
    const off = eventsApi.on('p1:crop-payload', (data) => {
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
      onClose={() => toolsApi.cancelCropWindow()}
      onPreview={(crop: CropRect) => toolsApi.cropPreview({ clipId: payload.clipId, crop })}
      onApply={(crop: CropRect) => toolsApi.applyCropWindow({ clipId: payload.clipId, crop })}
    />
  );
}
