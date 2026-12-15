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
  - `source`는 `measured`입니다(서버·요구사항과 같은 값, NFR-AN-001). `side`는 CSV에서 `left`/`right`, 서버로 보낼 때는 `L`/`R`입니다.
  - `dashboard_version`: 서버 모드는 `GET /api/config`의 `version`, 가짜 데이터 모드는 `config/config.json`과 같은 값 (`mocks/dashboardConfig.js`, 같은지 `api/dashboardConfig.test.js`가 확인)
- 저장 공간 추정 (양발 100Hz 동시): IndexedDB 약 21MB/시간, 내려받은 CSV 약 81MB/시간.
- 7일(오늘 포함)이 지난 날짜는 앱을 열 때 자동으로 지웁니다.

- **시험 모드** (`testMode.js`, `/dev/ble` 맨 위 스위치, 기본 꺼짐): 켜 두면 인솔 연결·걸음 판정·화면 숫자·원시 CSV 저장은 그대로이고, 새 세션을 만들지 않으며 걸음 묶음을 대기열에 넣지도 보내지도 않습니다(끈 뒤에도 그동안의 걸음은 올라가지 않음). 켜기 전에 이미 대기열에 있던 묶음은 지우지 않고 그대로 두며, 모드를 끄면 다시 보냅니다. 켜기 전 최대 20초 사이에 모아 둔(아직 묶지 않은) 걸음은 버려집니다. 상태는 브라우저(localStorage `allways.ble.testMode.v1`)에 저장되어 새로고침 뒤에도 유지되고, 켜져 있는 동안 모든 화면 위에 "시험 모드: 서버에 저장되지 않음" 띠가 보입니다.
- `/dev/ble`는 로그인 상태(가명이 `LOCAL`이 아님)에서 시험 모드가 꺼져 있으면 "지금 기록은 서버에 올라갑니다" 경고를 보여 줍니다. 시험할 때는 시험 모드를 켜세요.

## 시험

`npm test` (`node --test`). 디코더는 설명서 "계산 예시" 바이트로, 연결은 가짜 Web Bluetooth로 확인합니다. 실제 인솔 확인은 폰에서 직접 합니다.

## 걸음 판정 (`steps.js`, FR-AD-304)

고정된 `adc > 300` 기준은 실제 인솔에서 쓸 수 없었습니다. 발을 들어도 깔창 눌림 때문에 값이 남아(왼발 M5는 최솟값이 약 700) 발이 떨어지는 순간이 발마다 5번뿐이었습니다. 그래서 **움직이는 기준선**을 씁니다. 모두 실시간(지나간 샘플만)으로 계산합니다.

- 발마다 세 채널 전도도 합 `Gs`를 씁니다. `base` = 최근 2초 `Gs` 최솟값, `peak` = 최근 3초 `Gs` 최댓값
- 닿음: `Gs > base + 0.30 × (peak − base)` / 떨어짐: `Gs < base + 0.15 × (peak − base)` (켜짐·꺼짐 값을 달리해 떨림을 막음)
- `peak − base`가 최소 폭(`minSwingUs`)보다 작으면(가만히 서 있음·앉음) 새 걸음으로 세지 않습니다. 연결 직후 1.5초는 기준선만 모읍니다.
- 회전 확인: 닿음을 인정하기 전에 직전 떨어짐 이후(없으면 최근 1.5초) 회전 크기 `√(gx²+gy²+gz²)` 최댓값이 `minSwingGyroDps`(30dps) 이상이어야 걸음으로 셉니다. 제자리 체중 이동·앉았다 일어서기는 압력만 흔들립니다.
- 단선 의심(`sensorHealth.js`, FR-AD-103): 다른 채널에서 걸음 10개가 감지되는 동안 한 채널의 원시값이 계속 20 미만이면 기기 상태의 센서가 `broken`입니다(`liveDevice.js`). 기준값은 `SENSOR_RULES`.
- 업로드 대기열 비우기: `/dev/ble` 버튼(`clearQueue`), 서버에서 기록을 지운 뒤 폰에 남은 묶음이 다시 올라오는 것을 막습니다.
- 착지 유형(`STEP_RULES.strikeMethod`: 기본 `recent3s`, 선택 `median10`): 채널마다 자기 바닥값·봉우리로 켜짐을 판단해서(M5처럼 바닥값이 높은 채널 때문에 항상 앞꿈치가 되지 않게) H가 앞발(M1·M5)보다 먼저 켜지면 `heel`, 앞발이 먼저면 `forefoot`, 20ms 이내면 `unclear`
- 걸음마다: `contact_at`(UTC), `stance_ms`, `swing_ms`(다음 닿음까지), `stride_ms`(같은 발 다음 닿음까지), 채널별 최대 전도도(`peak_*_us`), 닿은 동안 전도도 합(`contact_*_sum_us`)
- **`contact_*_sum_us`는 샘플 합입니다. 샘플링 속도는 `session_devices.sample_rate_hz`를 참고하세요.** (50/100/200Hz에 따라 같은 걸음도 합이 달라집니다.)
- 유효 걸음: stance 200~3000ms, stride 600~4500ms(주기를 모르는 마지막 걸음은 stride를 비우고 stance만 봄), 샘플 결손은 한 걸음 안에서 연속 3개·전체 5개 이하. 아니면 `is_valid=false`로 보냅니다. **걸음 수의 정의는 `is_valid` 하나입니다.** 화면의 "오늘 걸음", 서버로 보내는 유효 걸음, 서버 `walks/today`가 모두 이 걸음만 셉니다(서버는 `is_valid`를 다시 판정하지 않고 보낸 값을 그대로 저장·집계합니다).
- 발 그림(`pressure.js`의 `lastStance`)도 같은 걸음 판정기(`createStepDetector`)로 마지막 디딘 구간(닿음~떨어짐)을 잘라 7칸으로 나눕니다.
- 직전 걸음은 같은 발의 다음 닿음이 와야 확정됩니다. 연결이 끊길 때 진행 중이던 걸음은 stride가 없어 무효로 보냅니다.
- 기준값은 모두 `config.js`의 `STEP_RULES`에 있고 [확인 필요]입니다. 실제 걸음 기록 2개로 한 번 맞췄습니다(`docs/minjuyang726/06_인솔_걸음_판정과_업로드.md`).

## 서버 업로드 (`sync.js`, API-07 `POST /api/participants/{p}/sync`)

- **세션은 발마다 따로** 만듭니다(`device_type: insole`, `measurement_context: daily_walk`). 서버는 세션의 `devices`를 처음 값으로 고정하므로, 왼발·오른발을 따로 연결하는 앱에서는 발마다 세션이 있어야 두 번째 발이 붙을 때 충돌(409)이 나지 않습니다.
- 20초마다, 그리고 발이 끊길 때 배치를 만듭니다. 끊길 때의 마지막 배치에 `ended_at`이 들어가고, 그 뒤에는 같은 세션에 새 배치를 받지 않습니다(다시 연결하면 새 세션).
- 재연결(자동 1회)은 `gap`(`gap_ms`)과 `reconnect` 이벤트로 남깁니다.
- 배치는 먼저 IndexedDB 큐(`allways-ble-sync`)에 넣고 순서대로 보냅니다. 일시 실패(네트워크·시간 초과·5xx·401)는 큐에 남겨 다음 주기에 같은 `batch_id`·같은 내용으로 다시 보내고, 400·403·404·409·422는 큐에서 빼고 "받지 않은 배치" 수로만 셉니다.
- 로그인한 시연자(tester)이고 서버 모드(`VITE_API_BASE_URL`)일 때만 보내고 큐에 넣습니다. 방문자는 서버가 인솔 걸음을 받지 않고, 가짜 데이터 모드에는 서버가 없습니다. 그 밖에는 걸음 수만 셉니다. 원시 CSV 저장은 계속합니다.
- 원시 샘플은 보내지 않습니다. `covered_from/to`는 보내지 않습니다(직전 걸음이 다음 닿음에서 확정돼 범위가 어긋나기 때문).
- `dashboard_version`은 `GET /api/config`에서 받은 값(20자까지)을 세션마다 고정합니다. 아직 못 받았으면 첫 배치를 미룹니다.
- `/dev/ble`의 "걸음 판정과 서버 전송"에서 오늘 판정한 걸음 수(왼/오, 유효), 보낸·대기 중인 배치 수, 마지막 업로드 시각을 봅니다. 화면은 `api/syncStatus.js`로만 읽습니다. 홈(S-03)은 서버의 `walks/today`를 그대로 쓰므로 바꾸지 않았습니다.
