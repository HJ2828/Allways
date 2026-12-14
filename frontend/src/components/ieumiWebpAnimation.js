// WebP ANMF의 시간·합성 정보를 유지하며 브라우저의 정적 WebP 디코더를 사용합니다.
// Safari에서 미지원인 ImageDecoder나 추가 라이브러리를 요구하지 않습니다.
const fourCC = (bytes, offset) =>
  String.fromCharCode(...bytes.subarray(offset, offset + 4));
const uint24 = (bytes, offset) =>
  bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
const write24 = (bytes, offset, value) => {
  bytes[offset] = value & 255;
  bytes[offset + 1] = (value >> 8) & 255;
  bytes[offset + 2] = (value >> 16) & 255;
};

export function parseWebpAnimation(buffer) {
  const bytes = new Uint8Array(buffer);
  if (
    bytes.length < 12 ||
    fourCC(bytes, 0) !== 'RIFF' ||
    fourCC(bytes, 8) !== 'WEBP'
  ) {
    throw new Error('Invalid WebP header');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const limit = view.getUint32(4, true) + 8;
  if (limit > bytes.length) throw new Error('Truncated WebP');
  let width = 0;
  let height = 0;
  let durationMs = 0;
  const frames = [];
  for (let offset = 12; offset + 8 <= limit;) {
    const tag = fourCC(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + size > limit) throw new Error('Truncated WebP chunk');
    if (tag === 'VP8X') {
      if (size < 10) throw new Error('Invalid WebP canvas');
      width = uint24(bytes, start + 4) + 1;
      height = uint24(bytes, start + 7) + 1;
    }
    if (tag === 'ANMF') {
      if (size <= 16) throw new Error('Invalid WebP frame');
      const duration = Math.max(1, uint24(bytes, start + 12));
      frames.push({
        x: uint24(bytes, start) * 2,
        y: uint24(bytes, start + 3) * 2,
        width: uint24(bytes, start + 6) + 1,
        height: uint24(bytes, start + 9) + 1,
        durationMs: duration,
        endMs: durationMs + duration,
        dispose: Boolean(bytes[start + 15] & 1),
        blend: !(bytes[start + 15] & 2),
        data: bytes.subarray(start + 16, start + size),
      });
      durationMs += duration;
    }
    offset = start + size + (size % 2);
  }
  if (
    !width ||
    !height ||
    !frames.length ||
    frames.some(
      (frame) =>
        frame.x + frame.width > width || frame.y + frame.height > height,
    )
  ) {
    throw new Error('Invalid WebP animation bounds');
  }
  return { width, height, durationMs, frames };
}

export function frameAsWebp(frame) {
  // VP8X(알파 있음, 애니메이션 없음) + 원본 ANMF 내부 ALPH/VP8 바이트.
  const bytes = new Uint8Array(30 + frame.data.length);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, bytes.length - 8, true);
  bytes.set(new TextEncoder().encode('WEBPVP8X'), 8);
  view.setUint32(16, 10, true);
  bytes[20] = 0x10;
  write24(bytes, 24, frame.width - 1);
  write24(bytes, 27, frame.height - 1);
  bytes.set(frame.data, 30);
  return bytes;
}

export function frameIndexAt(frames, timeMs) {
  let low = 0;
  let high = frames.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (timeMs < frames[middle].endMs) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function advanceWebpClock(
  timeMs,
  deltaMs,
  durationMs,
  { loop, reverse, reverseRate = 1, holdAt, paused } = {},
) {
  if (paused) return { timeMs, ended: false };
  if (reverse)
    return {
      timeMs: Math.max(0, timeMs - Math.max(0, deltaMs) * reverseRate),
      ended: false,
    };
  const limit =
    holdAt == null
      ? durationMs
      : Math.min(durationMs, Math.max(0, holdAt * 1000));
  const next = timeMs + Math.max(0, deltaMs);
  if (holdAt != null)
    return { timeMs: Math.max(timeMs, Math.min(next, limit)), ended: false };
  if (loop) return { timeMs: next % durationMs, ended: false };
  return { timeMs: Math.min(next, durationMs), ended: next >= durationMs };
}

function loadFrameImage(bytes, signal) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
    const cleanup = () => {
      URL.revokeObjectURL(url);
      signal.removeEventListener('abort', abort);
      image.onload = null;
      image.onerror = null;
    };
    const abort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      cleanup();
      reject(new Error('WebP image decoding failed'));
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    image.src = url;
  });
}

export async function decodeWebpFrames(animation, renderSize, signal) {
  const canvas = document.createElement('canvas');
  canvas.width = animation.width;
  canvas.height = animation.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');
  const frames = [];
  let previous;
  for (const frame of animation.frames) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const image = await loadFrameImage(frameAsWebp(frame), signal);
    compositeWebpFrame(context, frame, image, previous);
    const snapshot = document.createElement('canvas');
    snapshot.width = renderSize;
    snapshot.height = renderSize;
    const snapshotContext = snapshot.getContext('2d');
    if (!snapshotContext) throw new Error('Canvas is unavailable');
    snapshotContext.drawImage(canvas, 0, 0, renderSize, renderSize);
    frames.push(snapshot);
    previous = frame;
  }
  return frames;
}

export function compositeWebpFrame(context, frame, image, previous) {
  if (previous?.dispose)
    context.clearRect(previous.x, previous.y, previous.width, previous.height);
  if (!frame.blend)
    context.clearRect(frame.x, frame.y, frame.width, frame.height);
  context.drawImage(image, frame.x, frame.y);
}
