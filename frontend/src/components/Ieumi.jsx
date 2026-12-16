import { useEffect, useRef, useState } from 'react';
import {
  PLAY_ONCE_MOTIONS,
  POSTER_BY_MOTION,
  VIDEO_BY_MOTION,
  WEBP_BY_MOTION,
} from './ieumiMotions.js';
import styles from './Ieumi.module.css';
import { canUseAlphaWebm } from './ieumiVideoSupport.js';
import IeumiWebp from './IeumiWebp.jsx';

// iPhone Chrome(CriOS)도 투명 WebM 대신 WebP를 사용합니다.
const SUPPORTS_ALPHA_WEBM =
  typeof document !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  canUseAlphaWebm({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    canPlayType: (type) => document.createElement('video').canPlayType(type),
  });

const SUPPORTS_APPLE_HEVC =
  typeof document !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  /Apple/i.test(navigator.vendor) &&
  Boolean(document.createElement('video').canPlayType('video/mp4; codecs="hvc1"'));

// motion: 모션 이름 (IEUMI_MOTIONS 중 하나)
// loop: 반복 재생 (기본 true, appear만 기본 false) / size: 가로·세로 크기 px (기본 140)
// paused: true면 지금 장면에서 멈춤, false가 되면 이어서 재생 (기본 false. 예: 자전거를 멈췄을 때)
// onEnded: 반복하지 않을 때(loop false) 영상이 끝나면 불림 (예: 동작을 마치고 선 자세에서 다음 모션으로)
// reverse: true가 되면 지금 장면에서 첫 장면까지 거꾸로 재생하고 첫 장면에서 멈춤 (기본 false.
//   예: 발을 들어 올리는 모션을 끝까지 한 뒤, 들었던 발을 다시 내릴 때)
// reverseRate: 거꾸로 재생 빠르기 (기본 1 = 원래 속도, 2 = 두 배 빠르게)
// holdAt: 초. 재생하다 이 장면에 오면 멈춰서 그 자세를 유지 (기본 없음).
//   값을 없애면(undefined) 거기서부터 이어서 재생합니다. 예: S-12-3 까치발 자세에서 멈췄다가, 통과하면 선 자세로
// 자동 재생·소리 없음·인라인 재생. 영상이 안 되면 첫 프레임 그림이 멈춘 채로 보입니다.
function Ieumi({
  motion,
  hevcSource,
  loop,
  size = 140,
  className,
  paused = false,
  onEnded,
  reverse = false,
  reverseRate = 1,
  holdAt,
}) {
  const shouldLoop = loop ?? !PLAY_ONCE_MOTIONS.includes(motion);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || reverse) return undefined;
    const holding = holdAt != null;
    if (paused || (holding && video.currentTime >= holdAt)) {
      video.pause();
      return undefined;
    }
    if (video.paused) video.play().catch(() => {});
    if (!holding) return undefined;
    // 정한 장면에 닿으면 멈춤
    let frame;
    const watch = () => {
      if (video.currentTime >= holdAt) {
        video.pause();
        video.currentTime = holdAt;
      } else frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [paused, motion, reverse, holdAt]);

  // 거꾸로 재생: 브라우저 영상은 뒤로 재생이 안 되어서, 화면이 바뀔 때마다 조금씩 앞 장면으로 옮깁니다.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !reverse) return undefined;
    video.pause();
    const from = video.currentTime;
    const start = performance.now();
    let frame;
    const step = (now) => {
      const target = Math.max(0, from - ((now - start) / 1000) * reverseRate);
      // 앞 장면으로 옮기는 중이면 이번 화면은 건너뜀 (끊김 방지)
      if (!video.seeking) video.currentTime = target;
      if (target > 0 || video.currentTime > 0)
        frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [reverse, reverseRate, motion]);
  const useHevc = Boolean(hevcSource && SUPPORTS_APPLE_HEVC);
  const src = useHevc ? hevcSource : VIDEO_BY_MOTION[motion];
  const poster = POSTER_BY_MOTION[motion];
  const box = { width: size, height: size };
  const classes = className ? `${styles.ieumi} ${className}` : styles.ieumi;

  if (!src) {
    if (import.meta.env.DEV)
      console.warn(`[Ieumi] 없는 motion 이름: "${motion}"`);
    return <span className={classes} style={box} aria-hidden="true" />;
  }

  if ((!useHevc && !SUPPORTS_ALPHA_WEBM) || videoFailed) {
    const webp = WEBP_BY_MOTION[motion];
    if (webp) {
      return (
        <IeumiWebp
          key={`${motion}-${size}`}
          src={webp}
          poster={poster}
          className={classes}
          size={size}
          loop={shouldLoop}
          paused={paused}
          reverse={reverse}
          reverseRate={reverseRate}
          holdAt={holdAt}
          onEnded={onEnded}
        />
      );
    }
    return (
      <img
        className={classes}
        style={box}
        src={poster}
        alt=""
        aria-hidden="true"
      />
    );
  }

  return (
    <video
      key={motion}
      ref={videoRef}
      className={classes}
      style={box}
      src={src}
      poster={poster}
      autoPlay
      muted
      loop={shouldLoop}
      playsInline
      preload="auto"
      disablePictureInPicture
      aria-hidden="true"
      onEnded={onEnded}
      onError={() => setVideoFailed(true)}
    />
  );
}

export default Ieumi;
