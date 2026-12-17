import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import App from './App.jsx';
import { startBle } from './ble/start.js';

// 인솔이 연결되면 원시값은 이 기기의 날짜별 저장소에만 쌓고(서버로 보내지 않음), 걸음 요약만 서버로 보냅니다.
startBle();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js');
  });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
