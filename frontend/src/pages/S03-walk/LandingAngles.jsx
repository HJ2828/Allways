import { useEffect, useState } from 'react';
import leftSvg from '../../assets/walk/landing-angle-left.svg?raw';
import rightSvg from '../../assets/walk/landing-angle-right.svg?raw';
import { useInView } from './useInView.js';
import styles from './ExperimentalCard.module.css';

// 로컬 Figma SVG의 레이어만 분리한다. 윤곽, 색, 선 두께는 원본 값을 쓴다.
function readDiagram(source, label, originalDegrees) {
  const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
  const layer = (id) => {
    const node = svg.getElementById(id);
    [node, ...node.querySelectorAll('[id]')].forEach(el => el.removeAttribute('id'));
    return { __html: node.outerHTML };
  };
  const arc = svg.getElementById('Vector_4');
  return {
    label, originalDegrees, ground: layer('Vector'), foot: layer('Group'),
    arc: arc.getAttribute('d'), stroke: arc.getAttribute('stroke'),
    strokeWidth: arc.getAttribute('stroke-width'),
  };
}

const diagrams = [
  readDiagram(leftSvg, '왼발', 12),
  readDiagram(rightSvg, '오른발', 14.4),
];
const motionPreference = () => window.matchMedia('(prefers-reduced-motion: reduce)');

function useTiltProgress(visible) {
  const [progress, setProgress] = useState(() => motionPreference().matches ? 1 : 0);
  useEffect(() => {
    const media = motionPreference();
    let frame;
    const finish = () => {
      if (media.matches) {
        cancelAnimationFrame(frame);
        setProgress(1);
      }
    };
    media.addEventListener('change', finish);
    if (media.matches) finish();
    else if (visible) {
      const start = performance.now();
      const tick = now => {
        const t = Math.min(1, Math.max(0, (now - start) / 1000));
        setProgress(t * t * (3 - 2 * t));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener('change', finish);
    };
  }, [visible]);
  return progress;
}

function LandingFoot({ diagram, degrees, progress }) {
  const current = degrees * progress;
  const radians = current * Math.PI / 180;
  // 뒤꿈치 (15, 63), 원본 호 반지름 76. SVG는 아래쪽이 +y다.
  const arc = current === diagram.originalDegrees ? diagram.arc :
    `M91 63 A76 76 0 0 ${current < 0 ? 1 : 0} ${15 + 76 * Math.cos(radians)} ${63 - 76 * Math.sin(radians)}`;
  return (
    <div className={styles.angle}>
      <svg className={styles.angleImage} viewBox="0 0 136 75" fill="none" aria-hidden="true">
        <g dangerouslySetInnerHTML={diagram.ground} />
        <g transform={`rotate(${diagram.originalDegrees - current} 15 63)`} dangerouslySetInnerHTML={diagram.foot} />
        <path d={arc} stroke={diagram.stroke} strokeWidth={diagram.strokeWidth} />
      </svg>
      <p className={styles.footLabel}>{diagram.label}</p>
      <p className={styles.angleValue} aria-label={`${degrees.toFixed(1)}도`}>
        <span aria-hidden="true">{current.toFixed(1)}°</span>
      </p>
    </div>
  );
}

export default function LandingAngles({ leftDeg, rightDeg }) {
  const [ref, visible] = useInView(0.5, '0px 0px -150px 0px');
  const progress = useTiltProgress(visible);
  return (
    <div ref={ref} className={styles.pair}>
      <LandingFoot diagram={diagrams[0]} degrees={leftDeg} progress={progress} />
      <LandingFoot diagram={diagrams[1]} degrees={rightDeg} progress={progress} />
    </div>
  );
}
