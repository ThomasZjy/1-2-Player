import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import CropWindow from './components/CropWindow';
import MontageWindow from './components/MontageWindow';
import PaintWindow from './components/PaintWindow';
import BrushToolboxWindow from './components/BrushToolboxWindow';
import TranscoderWindow from './components/TranscoderWindow';
import './styles.css';
import './orbit.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(window.location.search).get('crop') === '1'
      ? <CropWindow />
      : new URLSearchParams(window.location.search).get('montage') === '1'
        ? <MontageWindow />
        : new URLSearchParams(window.location.search).get('brush') === '1'
          ? <BrushToolboxWindow />
        : new URLSearchParams(window.location.search).get('paint') === '1'
          ? <PaintWindow />
          : new URLSearchParams(window.location.search).get('transcode') === '1'
          ? <TranscoderWindow />
          : <App />}
  </StrictMode>,
);
