import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import CropWindow from './components/CropWindow';
import MontageWindow from './components/MontageWindow';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(window.location.search).get('crop') === '1'
      ? <CropWindow />
      : new URLSearchParams(window.location.search).get('montage') === '1'
        ? <MontageWindow />
        : <App />}
  </StrictMode>,
);
