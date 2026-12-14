// 서버(FastAPI) 주소. 화면은 이 파일을 통해서만 읽습니다.
// VITE_API_BASE_URL이 없거나 비어 있으면 서버를 쓰지 않고 지금처럼 mocks/ 가짜 데이터로 동작합니다.
// 이 값은 브라우저로 그대로 나갑니다. 주소만 넣고, 키·비밀번호는 절대 넣지 않습니다. (AGENTS F9)
const raw = import.meta.env.VITE_API_BASE_URL;

// 끝의 슬래시를 떼어 `${API_BASE_URL}/api/...`로 이어 붙일 수 있게 합니다. 없으면 빈 문자열.
export const API_BASE_URL =
  typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';

// 서버를 쓸 수 있는 설정인지 (false면 가짜 데이터)
export const hasApiServer = API_BASE_URL !== '';
