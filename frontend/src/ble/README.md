# src/ble 인솔 웹 블루투스

- 담당: 양민주 (minjuyang726)
- 근거: `docs/minjuyang726/인솔_하이파이_v3.2_데이터_형식_설명서.md`
- 서버로는 아무것도 보내지 않습니다. 원시 값은 이 기기의 IndexedDB에만 남습니다 (AGENTS F12).

## 파일

| 파일                                                                | 하는 일                                                                                 |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `uuids.js`                                                          | 서비스·특성 UUID, 기기 이름 (INSOLE-L / INSOLE-R)                                       |
| `config.js`                                                         | 저항값, 압력 단계 수, 재연결 대기, 보관 기간 등 설정                                    |
| `decoder.js`                                                        | 설명서의 `makeDecoder`·`toG` (그대로) + `createPacketDecoder` (`tsMs`·`seq`·`fmt` 추가) |
| `status.js`                                                         | 기기 상태 6바이트 해석                                                                  |
| `connection.js`                                                     | 발마다 연결, 끊김 감지, 자동 재연결 1회, 연결 상태 구독                                 |
| `liveBuffer.js`                                                     | 메모리에는 최근 10초만                                                                  |
| `recorder.js` · `store.js` · `csv.js` · `dates.js` · `recording.js` | 서울 날짜별 IndexedDB 저장, CSV 만들기, 7일 지난 날짜 삭제                              |
| `pressure.js` · `liveDevice.js`                                     | G_max, 0~5 단계, 직전 걸음, 기기 화면 데이터 만들기                                     |

## 연결 상태 (`useBle()` 의 `status`)

`idle` 아직 연결 전 · `connecting` 연결 중 · `connected` 연결됨 · `reconnecting` 재연결 중 · `disconnected` 끊김

- `requestDevice`는 버튼을 누를 때만, 한 번에 한 발씩 부릅니다.
- 끊기면 자동 재연결을 한 번만 시도합니다(최대 20초). 실패하면 끊김으로 남고 사용자가 버튼을 다시 눌러야 합니다.
- 지원하지 않는 브라우저(iOS 등)나 HTTP 주소에서는 안내 문구를 보여 줍니다. [확인 필요] 문구는 Figma에 없습니다.

## 실제 기기 ↔ 가짜 데이터 전환 (`src/api/`)

기본은 가짜 데이터입니다. 한쪽 발이라도 연결되면 아래 함수가 실제 값을 돌려주고, 연결이 없으면 다시 가짜 데이터입니다. 화면 코드는 바뀌지 않습니다.

| 함수                           | 실제 기기일 때                                                              |
| ------------------------------ | --------------------------------------------------------------------------- |
| `getDeviceStatus()`            | 켜진 발, 지금 발이 닿았는지 (압력 ADC > 300)                                |
| `getInsolePairing()`           | 발마다 연결됨 / 찾는 중                                                     |
| `getDeviceOverview('default')` | 배터리, 수신 Hz, 센서 포화 여부. 다른 `state` 값은 Figma 시연 데이터 그대로 |
| `getPressureDemo()`            | 직전에 끝난 한 걸음(화면을 열 때 한 번). 아직 걸음이 없으면 시연 데이터     |

압력 단계: `p = G / G_max` 를 0.2 단위로 나눠 1~5 (0은 닿지 않음). G_max는 S-12 보정값(`setCalibrationGMax`)을 쓰고, 없으면 지금까지 받은 최대값을 임시로 씁니다. [확인 필요]

## 원시 CSV

- 화면: `/dev/ble` (시연자용, 하단 탭 없음). 날짜를 고르고 [CSV 내려받기].
- 파일 이름 `{가명ID}_{yyyyMMdd}_raw.csv`. 가명은 로그인한 시연자(예: `P01`), 로그인 전이거나 가짜 데이터 모드면 `LOCAL`.
- 열: `ts_ms, participant, side, seq, fmt, h_adc, m1_adc, m5_adc, ax_g, ay_g, az_g, gx_dps, gy_dps, gz_dps, r_h, r_m1, r_m5, source, dashboard_version`
  - `ts_ms`는 `performance.timeOrigin` + 샘플 시각 (UTC 밀리초), `fmt`는 10진수 (0x02 → 2)
  - 가속도 소수 3자리, 자이로 소수 2자리. 클립(fmt 0x1X) 행은 압력·저항 칸이 빕니다.
  - 행은 약 1초 묶음 단위로 시간순이고 왼발·오른발 묶음이 번갈아 나옵니다.
  - `dashboard_version`: 서버 모드는 `GET /api/config`의 `version`, 가짜 데이터 모드는 `config/config.json`과 같은 값 (`mocks/dashboardConfig.js`, 같은지 `api/dashboardConfig.test.js`가 확인)
- 저장 공간 추정 (양발 100Hz 동시): IndexedDB 약 21MB/시간, 내려받은 CSV 약 81MB/시간.
- 7일(오늘 포함)이 지난 날짜는 앱을 열 때 자동으로 지웁니다.

## 시험

`npm test` (`node --test`). 디코더는 설명서 "계산 예시" 바이트로, 연결은 가짜 Web Bluetooth로 확인합니다. 실제 인솔 확인은 폰에서 직접 합니다.
