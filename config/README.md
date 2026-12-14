# config.json: 계산 기준값 한 곳 (NFR-06)

모든 계산 기준값(출발값)은 이 파일에만 둡니다. 값을 바꾸면 `version`도 바꿉니다.
브라우저는 연결할 때 `version`을 `sessions.dashboard_version`으로 보내고, 보내지 않으면 서버가 이 값을 넣습니다.

- 서버(FastAPI)는 시작할 때 이 파일을 읽습니다. 다른 파일을 쓰려면 `backend/.env`에 `CONFIG_PATH`를 넣습니다.
- 화면은 `GET /api/config`로 같은 내용을 받습니다 (`frontend/src/api/config.js`의 `getDashboardConfig()`).
- 숫자는 모두 출발값입니다. 팀원 테스트로 인솔 오차를 잰 뒤 바꿉니다 (REQ-05.2).

| 키 | 값 | 누가 씀 | 근거 |
| --- | --- | --- | --- |
| `sensor.sample_rate_hz` | 50 | 브라우저 (수집 예정) | 50Hz로 낮춤 (2026-12-09) |
| `sensor.r_divider` | 3300, 4700, 2200 | 브라우저 (수집 예정) | 분압 저항, 설정 화면 없이 여기서만 바꿈 (REQ-02 v2.5) |
| `step_detection.strike_window_sec` | 0.04 | 브라우저 `src/sensor/stepDetector.js` | D-39 A, REQ-04.2 |
| `step_detection.pressure_level_edges` | [1, 2, 3, 4] | 브라우저 `src/sensor/stepDetector.js` | 압력 1~5 단계 경계 (서기 대비 배수). **잠정**, 팀 걸음 테스트 뒤 확정 |
| `connection.reconnect_timeout_sec` | 20 | 브라우저 (수집 예정) | D-44 |
| `sync.interval_sec` | 60 | 브라우저 (`useSyncQueue`) | D-43 A |
| `sync.max_steps_per_batch` · `max_events_per_batch` | 1000 · 200 | 서버 · 브라우저 | 2026-12-09 결정 |
| `analysis.required_steps_per_side` | 20 | 서버 (API-03) | REQ-04.2 |
| `my_walk.steps_per_side` | 20 | 서버 (API-10 내 걸음 저장) · 브라우저 S-12-4 | 2026-12-09 결정: S-12-4 "40걸음" = 양발 합계 → 발마다 20걸음. REQ-05.4(좌우 각 40걸음) 수정 필요 |
| `comparison.band_percent` · `min_days` | 20 · 3 | 서버 (API-01 비교 문장) | 2026-12-09 결정 |
| `change.thresholds` | 좌우 차이 5%p · 분당 걸음 8% · 리듬 2%p · 뒤꿈치 20%p | 서버 (API-01 특징, S-04 변화) | REQ-05.2 변화 기준 (출발값) |
| `change.observation_asymmetry_min` | 5 | 서버 (API-01 특징 제목) | 위 좌우 차이 기준과 같음 |
| `change.comparable_steps_per_side` | 40 | 서버 (S-04 비교할 수 있는 날) | S-04b "좌우 각 40걸음", REQ-05.1과 같음 |
| `ai.daily_call_limit` | 300 | 서버 (AI 요약) | 서울 날짜 기준 하루 OpenAI 호출 수 상한. 넘으면 AI를 부르지 않고 규칙 문장 (비용 보호) |
| `ai.today_refresh_min` | 30 | 서버 (AI 요약 home·daily) | 오늘 날짜 요약은 이 분 단위로만 새로 만듦. 그 안에는 마지막 저장본 |
| `usual_trend_min` | 지표별 최소폭 | 서버 → `usual_3days()` | REQ-05.2 (2026-12-09 결정) |
