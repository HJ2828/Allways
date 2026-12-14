import { useEffect, useRef, useState } from 'react';
import {
  advanceWebpClock,
  decodeWebpFrames,
  frameIndexAt,
  parseWebpAnimation,
} from './ieumiWebpAnimation.js';

// WebP 원본의 시간 정보를 사용해 기존 video props와 같은 동작을 제공합니다.
export default function IeumiWebp({
  src,
  poster,
  size,
  className,
  loop,
  paused,
  reverse,
  reverseRate,
  holdAt,
  onEnded,
}) {
  const canvasRef = useRef(null);
  const animationRef = useRef(null);
  const clock = useRef({ timeMs: 0, ended: false });
  const onEndedRef = useRef(onEnded);
  const [started, setStarted] = useState(!paused);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const renderSize = Math.min(360, Math.ceil(size));

  useEffect(() => {
    onEndedRef.current = onEnded;
  });
  if (!started && !paused) setStarted(true);

  useEffect(() => {
    if (!started) return undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setFailed(true);
    }, 15000);
    clock.current = { timeMs: 0, ended: false };
    const load = async () => {
      try {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) throw new Error('WebP request failed');
        const animation = parseWebpAnimation(await response.arrayBuffer());
        const images = await decodeWebpFrames(
          animation,
          renderSize,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        animationRef.current = { ...animation, images };
        setReady(true);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        clearTimeout(timeout);
      }
    };
    load();
    return () => {
      controller.abort();
      clearTimeout(timeout);
      animationRef.current = null;
    };
  }, [src, renderSize, started]);

  useEffect(() => {
    const animation = animationRef.current;
    const context = canvasRef.current?.getContext('2d');
    if (!ready || !animation || !context) return undefined;
    let frame;
    let last = performance.now();
    let shown = -1;
    const draw = () => {
      const index = frameIndexAt(animation.frames, clock.current.timeMs);
      if (shown === index) return;
      context.clearRect(0, 0, renderSize, renderSize);
      context.drawImage(animation.images[index], 0, 0);
      shown = index;
    };
    const tick = (now) => {
      const next = advanceWebpClock(
        clock.current.timeMs,
        now - last,
        animation.durationMs,
        { loop, paused, reverse, reverseRate, holdAt },
      );
      last = now;
      clock.current.timeMs = next.timeMs;
      draw();
      if (next.ended && !clock.current.ended) {
        clock.current.ended = true;
        onEndedRef.current?.();
      }
      const holding =
        holdAt != null &&
        clock.current.timeMs >=
          Math.min(animation.durationMs, Math.max(0, holdAt * 1000));
      if (!paused && (reverse ? next.timeMs > 0 : !next.ended && !holding))
        frame = requestAnimationFrame(tick);
    };
    if (loop && clock.current.ended)
      clock.current = { timeMs: 0, ended: false };
    if (reverse) clock.current.ended = false;
    draw();
    if (!paused) frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ready, loop, paused, reverse, reverseRate, holdAt, renderSize]);

  if (!ready || failed) {
    return (
      <img
        src={poster}
        data-animation-src={failed ? undefined : src}
        className={className}
        style={{ width: size, height: size }}
        alt=""
        aria-hidden="true"
      />
    );
  }
  return (
    <canvas
      ref={canvasRef}
      width={renderSize}
      height={renderSize}
      data-animation-src={src}
      className={className}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}
