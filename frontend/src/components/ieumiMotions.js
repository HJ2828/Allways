// 이음이 모션 파일 목록 (assets/character/README.md의 모션 22개)
// 파일 이름 "09-walking.webm"에서 번호를 뺀 "walking"이 motion 이름입니다.
// poster/에는 영상이 재생되지 않을 때 보여줄 정지 그림(투명 PNG)이 같은 이름으로 있습니다.
// 보통 첫 프레임이고, 한 번만 재생하는 모션(appear)은 마지막 프레임입니다.
const videos = import.meta.glob('../assets/character/*.webm', {
  eager: true,
  query: '?url',
  import: 'default',
});
const posters = import.meta.glob('../assets/character/poster/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});
const webps = import.meta.glob('../assets/character/webp/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const motionName = (path) =>
  path
    .split('/')
    .pop()
    .replace(/^\d+-/, '')
    .replace(/\.\w+$/, '');

const toMap = (files) =>
  Object.fromEntries(
    Object.entries(files).map(([path, url]) => [motionName(path), url]),
  );

export const VIDEO_BY_MOTION = toMap(videos);
export const POSTER_BY_MOTION = toMap(posters);
export const WEBP_BY_MOTION = toMap(webps);
export const IEUMI_MOTIONS = Object.freeze(Object.keys(VIDEO_BY_MOTION));

// 기본으로 한 번만 재생하는 모션 (등장 연출은 반복하면 어색함)
export const PLAY_ONCE_MOTIONS = Object.freeze(['appear']);
