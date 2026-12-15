import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import App from './App.jsx';
import { startRecording } from './ble/recording.js';

// 인솔이 연결되면 받은 값을 이 기기의 날짜별 저장소에 쌓습니다 (서버로 보내지 않음).
startRecording();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
