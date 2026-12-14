// canPlayType은 영상 디코딩만 검사하며 VP9 알파 합성 지원은 보장하지 않습니다.
// iOS/iPadOS에서는 브라우저 이름에 관계없이 투명 WebP 대체 경로를 사용합니다.
export function canUseAlphaWebm({
  userAgent = '',
  platform = '',
  maxTouchPoints = 0,
  canPlayType,
} = {}) {
  const isIOS = /iPhone|iPad|iPod/i.test(userAgent);
  const isDesktopModeIPad =
    (platform === 'MacIntel' || /Macintosh/i.test(userAgent)) &&
    maxTouchPoints > 1;
  if (isIOS || isDesktopModeIPad) return false;

  const isSafari =
    /Safari\//.test(userAgent) &&
    !/(Chrome|Chromium|CriOS|Edg|OPR|Android)\//.test(userAgent);
  if (isSafari || typeof canPlayType !== 'function') return false;

  try {
    return Boolean(canPlayType('video/webm; codecs="vp9"'));
  } catch {
    return false;
  }
}
