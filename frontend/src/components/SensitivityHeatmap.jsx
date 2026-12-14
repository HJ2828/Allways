import { useEffect, useRef } from 'react';
import outlineLeft from '../assets/insole/outline-left.svg';
import outlineRight from '../assets/insole/outline-right.svg';
import styles from './SensitivityHeatmap.module.css';

// Figma 1363:7133 원본의 각 발 115×237 영역에서 측정한 중심 좌표.
const SENSITIVITY_FEET = [
  {
    side: 'left',
    outline: outlineLeft,
    centers: [
      [75.5, 53.5],
      [36.5, 65.5],
      [56.5, 190.5],
    ],
  },
  {
    side: 'right',
    outline: outlineRight,
    centers: [
      [38.5, 53.5],
      [77.5, 65.5],
      [57.5, 190.5],
    ],
  },
];

// 색을 겹치기 전에 센서별 가우시안 강도를 합산합니다.
function sampleHeat(x, y, centers, radius) {
  let heat = 0;
  for (const [centerX, centerY] of centers) {
    const dx = (x - centerX) / radius;
    const dy = (y - centerY) / (radius * 1.2);
    heat += Math.exp(-0.5 * (dx * dx + dy * dy));
  }
  return Math.min(1, heat);
}

function createPalette(canvas) {
  const style = getComputedStyle(canvas);
  const paletteCanvas = document.createElement('canvas');
  paletteCanvas.width = 256;
  paletteCanvas.height = 1;
  const context = paletteCanvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 255, 0);
  const stops = [
    [0, '--color-calibration-foot-base'],
    [0.22, '--color-calibration-heat-cool'],
    [0.45, '--color-calibration-heat-middle'],
    [0.68, '--color-calibration-heat-warm'],
    [1, '--color-calibration-heat-center'],
  ];
  for (const [position, token] of stops) {
    gradient.addColorStop(position, style.getPropertyValue(token).trim());
  }
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 1);
  return context.getImageData(0, 0, 256, 1).data;
}

function drawHeatmap(canvas, centers, radius, palette) {
  const context = canvas.getContext('2d');
  const frame = context.createImageData(canvas.width, canvas.height);
  const scale = canvas.width / 115;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const heat = sampleHeat(
        (x + 0.5) / scale,
        (y + 0.5) / scale,
        centers,
        radius,
      );
      const color = Math.round(heat * 255) * 4;
      const pixel = (y * canvas.width + x) * 4;
      frame.data[pixel] = palette[color];
      frame.data[pixel + 1] = palette[color + 1];
      frame.data[pixel + 2] = palette[color + 2];
      frame.data[pixel + 3] = 255;
    }
  }
  context.putImageData(frame, 0, 0);
}

export default function SensitivityHeatmap({ value, className = '' }) {
  const canvases = useRef([]);
  const bounded = Math.min(100, Math.max(0, value));
  // 센서 중심은 고정하고 감도에 따라 연속 분포의 폭만 변경합니다.
  const radius = 6 + bounded * 0.22;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const first = canvases.current[0];
      if (!first) return;
      const palette = createPalette(first);
      SENSITIVITY_FEET.forEach((foot, index) => {
        const canvas = canvases.current[index];
        if (canvas) drawHeatmap(canvas, foot.centers, radius, palette);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [radius]);

  return (
    <span
      className={`${styles.pair} ${className}`}
      role="img"
      aria-label="감도에 따른 반응 예시"
    >
      {SENSITIVITY_FEET.map((foot, index) => (
        <span
          key={foot.side}
          className={styles.foot}
          style={{ maskImage: `url("${foot.outline}")` }}
          aria-hidden="true"
        >
          <canvas
            ref={(canvas) => {
              canvases.current[index] = canvas;
            }}
            className={styles.field}
            width="230"
            height="474"
          />
        </span>
      ))}
    </span>
  );
}
