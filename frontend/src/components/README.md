# 공통 컴포넌트

## Ieumi · iPhone/iPad 투명 WebM 대응

- iOS의 Chrome(CriOS)·Safari·Firefox·Edge·인앱 웹뷰와 데스크톱 모드 iPad는 공통 `Ieumi`에서 사용자 제공 v6의 모션별 투명 애니메이션 WebP를 사용합니다. `canPlayType`의 VP9 재생 가능 응답만으로 알파 지원을 판단하지 않습니다.
- macOS Safari와 WebM 재생 실패도 같은 WebP 대체 경로를 사용합니다. 지원되는 데스크톱·Android 브라우저에서는 WebM을 계속 재생합니다. 원본 WebM·PNG와 기존 props는 변경하지 않습니다.
- `ieumiVideoSupport.js`에서 플랫폼과 영상 디코딩 지원을 판별하고, `ieumiVideoSupport.test.js`에서 iPhone Chrome·데스크톱 모드 iPad 등의 분기를 검증합니다.
- WebP는 `IeumiWebp`가 원본 프레임 시간·좌표·알파 합성·이전 프레임 지우기를 적용해 Canvas에 재생합니다. `loop`, `paused`, `holdAt`, `reverse`, `reverseRate`, `onEnded`를 지원하므로 발 들기·자세 유지·자전거 일시정지·연결 모션 전환을 유지합니다. Safari의 미지원 ImageDecoder나 별도 라이브러리는 사용하지 않습니다.
- 프레임은 현재 표시 크기(최대 360px)로 해당 컴포넌트 수명 동안만 보관합니다. 처음부터 일시정지된 숨은 모션은 재생 시 준비합니다. 이탈 시 fetch·디코딩·타이머·RAF를 취소하고 프레임 참조를 해제합니다.
- WebP 준비에 실패하거나 15초를 초과하면 기존 투명 PNG로 대체합니다. PNG 대체 시 연결 모션 전환은 기존 `IeumiSwitch`의 6초 안전 타이머를 사용합니다. 발 들기·자세 흐름도 기존 화면의 대체 타이머를 유지합니다.

## HourlyActivityChart · 1시간 단위 활동 그래프

AI리포트의 활동 막대 높이는 `--report-activity-bar-height`(36px)를 사용하며 기존 걸음 리듬 막대 높이(10px)와 분리됩니다. 하단 홈 탭은 같은 주소를 다시 누른 경우에도 오늘 기록으로 초기화하고 화면 맨 위로 이동합니다.

`slots`는 `WalkRecord.hourlyActivity`의 24칸이며 `fromHour`, `walkMinutes`, `steps`를 사용합니다. 홈의 오늘·과거 날짜와 AI리포트가 함께 사용합니다. `variant="report"`는 리포트의 낮은 그래프 높이를 적용합니다. 마우스·포커스·탭으로 말풍선을 열고 그래프 이탈·포커스 해제·Escape로 닫습니다. 양 끝에서는 말풍선 위치를 화면 안으로 조정하고 꼬리는 해당 막대를 가리킵니다. 동작 줄이기 환경에서는 막대 등장 애니메이션을 생략합니다.

화면에서 버튼·카드·배지·그라데이션·이음이가 필요하면 새로 만들지 말고 여기 있는 컴포넌트를 씁니다. (`AGENTS.md` F7)
이 폴더는 누구나 고칠 수 있습니다. 새 컴포넌트를 만들거나 기능(새 props)을 더하는 것은 자유지만, **기존 props는 바꾸거나 지우지 않습니다** (다른 화면이 깨지지 않게). (`AGENTS.md` F4)
고친 PR은 제목 앞에 `[공통]`을 붙이고, 아래 확인 페이지에서 기존 컴포넌트가 그대로 보이는지 확인합니다.

- 모든 종류·상태를 한 화면에서 보기: <http://localhost:5173/dev/components>
- 기준: Figma "3차 프로젝트" › 컴포넌트 페이지. 컴포넌트 원본과 실제 화면(S-03)이 다르면 **실제 화면**을 따랐습니다.

| 컴포넌트          | 한 줄 설명                                                             |
| ----------------- | ---------------------------------------------------------------------- |
| `AppBar`          | 화면 맨 위 제목 줄 (높이 64)                                           |
| `TestModeBanner` | 시험 모드(`ble/testMode.js`)가 켜져 있는 동안 모든 화면 위에 보이는 띠. `AppLayout`이 넣으므로 화면에서 직접 쓰지 않습니다 |
| `BottomNav`       | 하단 탭 4개. `AppLayout`이 알아서 넣으므로 화면에서 직접 쓰지 않습니다 |
| `Button`          | 모든 버튼                                                              |
| `BottomActions`   | 버튼 1~2개를 화면 아래에 고정                                          |
| `Card`            | 흰 카드 (모서리 24)                                                    |
| `LinkCard`        | 다른 화면으로 가는 카드 (모서리 12, 오른쪽 ›)                          |
| `Badge`           | 숫자·점·"실험" 배지                                                    |
| `HeroGradient`    | 화면 맨 위 그라데이션 배경                                             |
| `Ieumi`           | 이음이 모션 영상                                                       |
| `InsoleC4`        | 깔창 한 짝 그림 (확정 디자인 C-4)                                      |
| `InsoleMap`       | 양발 깔창 그림 (상태 6가지 또는 센서 3곳의 눌림 강도)                  |
| `StepProgress`    | 진행 막대 ("측정 중 12/20걸음")                                        |
| `Toggle`          | 켜기/끄기 스위치                                                       |
| `SettingsRow`     | 설정 한 줄 (제목 + 설명 + 토글)                                        |
| `BottomSheet`     | 아래에서 올라오는 시트의 틀                                            |
| `ScrollToTop`     | 본문 맨 아래의 가로로 긴 ‘맨 위로’ 버튼 |

## ScrollToTop

- AI분석·오늘의 AI리포트의 마지막 본문 아래에서 사용합니다. Figma `1251:10487`처럼 높이 56px의 가로로 긴 버건디 버튼이며 본문과 함께 스크롤됩니다. 화면 위에 겹쳐 표시하지 않습니다.
- `enabled`(기본 true): false이면 숨깁니다. 기록을 표시하는 본문에만 배치하며 스크롤 이벤트를 구독하지 않습니다.
- 움직임 줄이기 설정에서는 즉시 이동합니다. 기존 화면의 데이터·선택 상태는 변경하지 않습니다.

---

## AppBar

| props     | 값   | 기본값 | 설명                                                 |
| --------- | ---- | ------ | ---------------------------------------------------- |
| `title`   | 글자 | —      | 화면 제목 (24 SemiBold)                              |
| `onBack`  | 함수 | 없음   | 넘기면 왼쪽에 뒤로 가기 버튼(S-12-1 모양)이 생깁니다 |
| `onClose` | 함수 | 없음   | 넘기면 오른쪽에 닫기 버튼(S-12-0 모양)이 생깁니다    |
| `right`   | 요소 | 없음   | 오른쪽 보조 요소 자리 |

- 뒤로·닫기 버튼의 누르는 영역은 48×48입니다. 그림은 Figma처럼 화면 끝에서 20 안쪽에 놓입니다.

```jsx
<AppBar title="오늘의 걸음" />
<AppBar title="준비" onBack={() => navigate(-1)} />
<AppBar title="내 걸음 만들기" onClose={() => navigate(ROUTES.WALK)} />
```

## Button

| props                | 값                                                              | 기본값          | 설명                                     |
| -------------------- | --------------------------------------------------------------- | --------------- | ---------------------------------------- |
| `variant`            | `'primary'` `'secondary'` `'ghost'` `'destructive'` `'neutral'` | `'primary'`     | 모양 (아래 표)                           |
| `size`               | `'large'`(56) `'medium'`(48)                                    | `'large'`       | 높이                                     |
| `disabled`           | true/false                                                      | false           | 비활성                                   |
| `onClick`, `type` 등 |                                                                 | `type="button"` | 일반 `<button>` 속성은 그대로 넘어갑니다 |

| variant       | 모양                        | 쓰는 곳                             |
| ------------- | --------------------------- | ----------------------------------- |
| `primary`     | 버건디 채움, 흰 글자        | 화면의 주요 동작. **화면당 1개**    |
| `secondary`   | 흰 바탕, 버건디 테두리·글자 | 보조 동작                           |
| `ghost`       | 글자만 (버건디)             | 덜 중요한 보조 동작                 |
| `destructive` | 빨간 채움, 흰 글자          | 연결 끊기처럼 되돌리기 어려운 동작  |
| `neutral`     | 회색 채움, 검은 글자        | 확인 창의 [취소] (`ModalDialog` 안) |

- 너비는 부모를 꽉 채웁니다. 좁게 쓰려면 부모 너비를 정해 주세요.
- 눌렀을 때 모양은 자동입니다 (primary 진한 버건디 / secondary·ghost 연한 버건디 바탕 / destructive 살짝 흐리게).
- 비활성은 회색 채움 + 흐린 글자입니다 (ghost는 바탕 없이 글자만 흐리게).
- `data-state="pressed"`는 확인용 페이지에서 눌림 모양을 고정해 보여주기 위한 값입니다. 화면에서는 쓰지 않습니다.

```jsx
<Button onClick={goRecord}>내 걸음 기록 보기</Button>
<Button variant="secondary" onClick={scrollTop}>맨 위로 돌아가기</Button>
<Button variant="ghost" size="medium">나중에 할게요</Button>
```

## BottomActions

| props      | 값                | 기본값    | 설명                                                                        |
| ---------- | ----------------- | --------- | --------------------------------------------------------------------------- |
| `layout`   | `'stack'` `'row'` | `'stack'` | `stack`: 세로로 쌓기 (주요 버튼을 위에) / `row`: 가로로 나란히 (S-01a 형태) |
| `children` | `Button` 1~2개    | —         |                                                                             |

- 화면 아래에 고정됩니다. 하단 탭이 있는 화면에서는 탭 바로 위에 붙습니다.
- 버튼에 내용이 가려지지 않도록 버튼 높이만큼 빈 자리를 자동으로 만듭니다. 화면 내용의 **맨 마지막**에 넣어 주세요.

```jsx
<BottomActions>
  <Button>시작하기</Button>
  <Button variant="secondary">다음에 할게요</Button>
</BottomActions>

<BottomActions layout="row">
  <Button variant="secondary">다시 연결</Button>
  <Button variant="destructive">연결 끊기</Button>
</BottomActions>
```

## Card

| props       | 값        | 기본값      | 설명                                     |
| ----------- | --------- | ----------- | ---------------------------------------- |
| `as`        | 태그 이름 | `'section'` | 감쌀 태그                                |
| `className` | 글자      | 없음        | 화면에서 바깥 간격 등을 더할 때          |
| `children`  | 요소      | —           | 안의 내용. 세로로 8 간격을 두고 쌓입니다 |

```jsx
<Card>
  <h3>두 발을 디딘 시간</h3>
  <p>막대는 발을 땅에 댄 시간이에요.</p>
</Card>
```

## LinkCard

| props         | 값   | 기본값 | 설명                                     |
| ------------- | ---- | ------ | ---------------------------------------- |
| `to`          | 경로 | —      | 누르면 이동할 곳. `ROUTES` 상수를 씁니다 |
| `title`       | 글자 | —      | 제목 (검정 20 SemiBold, › 는 회색)       |
| `description` | 글자 | 없음   | 아래 설명 한 줄 (14)                     |

```jsx
<LinkCard
  to={ROUTES.SUMMARY}
  title="오늘 요약"
  description="오늘의 걸음과 평소 대비 변화"
/>
```

## Badge

| props        | 값                                 | 기본값    | 설명                                        |
| ------------ | ---------------------------------- | --------- | ------------------------------------------- |
| `type`       | `'count'` `'dot'` `'experimental'` | `'count'` | 숫자 / 점(10×10) / "실험"                   |
| `count`      | 숫자                               | —         | `type="count"`일 때 보여줄 숫자             |
| `aria-label` | 글자                               | 없음      | `dot`의 의미를 화면 낭독기로 읽어줘야 할 때 |

```jsx
<Badge count={2} />
<Badge type="dot" aria-label="새 기록" />
<Badge type="experimental" />
```

## HeroGradient

- `furon-soft`: S-04 AI분석의 Figma 보라·분홍 그라데이션입니다. 기존 variant 값은 유지합니다.

| props      | 값       | 기본값            | 설명                                |
| ---------- | -------- | ----------------- | ----------------------------------- |
| `variant`  | 아래 6종 | `'morning-light'` | 그라데이션 종류                     |
| `children` | 요소     | —                 | 그 위에 올라갈 `AppBar`와 화면 내용 |

`morning-light` `ambient-light` `quiet-light` `focus-light` `rose-alert-light` `sunset-glow` — 화면별 기본값은 `AGENTS.md` F7 표를 봅니다.

- 그라데이션은 위쪽 458px에만 깔리고, 아래는 화면 배경색(회색)으로 자연스럽게 이어집니다.
- 화면 전체를 감싸는 가장 바깥 요소로 씁니다.

```jsx
<HeroGradient variant="morning-light">
  <AppBar title="오늘의 걸음" />
  <main>…</main>
</HeroGradient>
```

## Ieumi

| props         | 값         | 기본값 | 설명                                                                                                                                       |
| ------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `motion`      | 모션 이름  | —      | `frontend/src/assets/character/README.md`의 22개 중 하나 (예: `walking`)                                                                   |
| `loop`        | true/false | true   | false면 한 번만 재생하고 마지막 장면에서 멈춥니다. `appear`만 기본 false                                                                   |
| `size`        | 숫자(px)   | 140    | 가로·세로 크기                                                                                                                             |
| `className`   | 글자       | 없음   | 위치·여백을 더할 때                                                                                                                        |
| `paused`      | true/false | false  | true면 지금 장면에서 멈추고, false가 되면 이어서 재생 (예: 자전거를 멈췄을 때)                                                             |
| `onEnded`     | 함수       | 없음   | `loop`가 false일 때 영상이 끝나면 불림 (`IeumiSwitch`가 씀)                                                                                |
| `reverse`     | true/false | false  | true가 되면 지금 장면에서 첫 장면까지 거꾸로 재생하고 멈춤 (예: S-12-2 들었던 발 내리기)                                                   |
| `reverseRate` | 숫자       | 1      | 거꾸로 재생 빠르기 (2 = 두 배 빠르게)                                                                                                      |
| `holdAt`      | 초         | 없음   | 재생하다 이 장면에 오면 멈춰서 그 자세를 유지. 값을 없애면 거기서부터 이어서 재생 (예: S-12-3 까치발 자세에서 멈췄다가 통과하면 선 자세로) |

- 자동 재생, 소리 없음, 화면 안에서 재생(전체 화면으로 커지지 않음). 배경은 투명합니다.
- 영상이 재생되지 않는 경우(영상 오류, Safari 계열 브라우저)에는 정지 그림이 보입니다. 보통 첫 프레임, `appear`는 마지막 프레임(나타난 뒤 모습)입니다.
- 화면에서 영상 파일을 직접 불러오지 않습니다. 반드시 이 컴포넌트를 씁니다.

```jsx
<Ieumi motion="walking" />
<Ieumi motion="greet" loop={false} size={108} />
```

## IeumiSwitch

이음이 모션을 자연스럽게 바꿉니다. 이음이 모션은 모두 "선 자세"로 시작하고 끝나므로, 지금 동작을 **끝까지 마치고 선 자세가 된 순간** 다음 모션으로 넘깁니다 (겹치거나 동작 중간에 멈춘 채 바뀌지 않음). 다음 모션은 미리 불러와 두었다가 바로 재생합니다.

| props       | 값                  | 기본값 | 설명                                                           |
| ----------- | ------------------- | ------ | -------------------------------------------------------------- |
| `motion`    | 모션 이름 또는 null | —      | 보여 줄 모션. `null`이면 지금 동작을 마치고 선 자세로 멈춥니다 |
| `size`      | 숫자(px)            | 140    | 가로·세로 크기                                                 |
| `className` | 글자                | 없음   | 위치·여백을 더할 때                                            |
| `onChange`  | 함수                | 없음   | 실제로 모션이 바뀐 순간 `onChange(모션 이름)`                  |
| `onStand`   | 함수                | 없음   | `motion={null}`로 선 자세가 된 순간 (예: 그다음 화면으로 이동) |

- 바뀌기까지 지금 동작의 남은 시간만큼 걸립니다 (예: 춤추기 4초, 로딩 중 2.4초).
- 영상이 안 되는 환경(정지 그림)에서는 끝 신호가 없어서 6초 뒤에 넘깁니다.

```jsx
<IeumiSwitch motion={connected ? 'dance-rhythm' : 'loading'} size={230} />
<IeumiSwitch motion={leaving ? null : 'dance-rhythm'} onStand={() => navigate(next)} />
```

## InsoleC4

| props   | 값                                                                | 기본값      | 설명                                                   |
| ------- | ----------------------------------------------------------------- | ----------- | ------------------------------------------------------ |
| `side`  | `'left'` `'right'`                                                | `'left'`    | 왼발 / 오른발                                          |
| `state` | `'walking'` `'standing'` `'forefoot'` `'heel'` `'outer'` `'none'` | `'walking'` | 걷는 중 / 서 있기 / 앞발 / 뒤꿈치 / 바깥쪽 / 닿지 않음 |
| `alt`   | 글자                                                              | 없음        | 그림의 뜻을 화면 낭독기로 읽어줘야 할 때               |

- 크기는 Figma 그대로 88×205입니다. 그림 파일은 `assets/insole/c4-<side>-<state>.svg`.

```jsx
<InsoleC4 side="left" state="forefoot" />
```

## InsoleMap

두 가지 방식 중 하나로 씁니다.

| props        | 값         | 기본값      | 설명                                                    |
| ------------ | ---------- | ----------- | ------------------------------------------------------- |
| `state`      | 상태 6가지 | `'walking'` | 상태 그림 (흰 카드 안에 양발). `InsoleC4`와 같은 값     |
| `pressure`   | 아래 형식  | 없음        | 넘기면 상태 그림 대신 센서 3곳의 눌림 강도를 보여줍니다 |
| `showLabels` | true/false | true        | 발 이름(왼발·오른발) 표시                               |
| `legend`     | true/false | true        | `pressure` 방식에서 아래 "약함 ~ 강함" 색 안내          |

`pressure` 형식 (강도 1~5, 색은 `--color-pressure-1`~`5`. 값이 없거나 범위 밖이면 회색 원):

```js
{
  left: { forefootInner: 3, forefootOuter: 2, heel: 5 },  // 엄지 쪽 앞발, 새끼발가락 쪽 앞발, 뒤꿈치
  right: { forefootInner: 4, forefootOuter: 1, heel: 5 },
}
```

- `state` 방식은 Figma "Insole Map C-4"처럼 흰 카드(모서리 24)까지 포함합니다.
- `pressure` 방식은 S-03 "발에 실린 힘" 카드 안의 그림 부분만입니다. 제목·설명과 카드는 화면에서 `Card`로 감쌉니다.

```jsx
<InsoleMap state="heel" />

<Card>
  <h3>발에 실린 힘</h3>
  <p>각 발의 3곳을 5단계로 표시해요.</p>
  <InsoleMap pressure={today.pressure} />
</Card>
```

## StepProgress

| props       | 값   | 기본값 | 설명                                 |
| ----------- | ---- | ------ | ------------------------------------ |
| `label`     | 글자 | 없음   | 왼쪽 글자 (예: "측정 중")            |
| `valueText` | 글자 | 없음   | 오른쪽 글자 (예: "12/20걸음")        |
| `value`     | 숫자 | 0      | 지금 값                              |
| `max`       | 숫자 | 1      | 끝 값. 막대는 `value / max`만큼 채움 |

```jsx
<StepProgress label="측정 중" valueText="12/20걸음" value={12} max={20} />
```

## Toggle

| props        | 값         | 기본값 | 설명                                    |
| ------------ | ---------- | ------ | --------------------------------------- |
| `checked`    | true/false | false  | 켜짐 여부                               |
| `onChange`   | 함수       | 없음   | 눌렀을 때 다음 값(true/false)을 받음    |
| `disabled`   | true/false | false  | 비활성                                  |
| `aria-label` | 글자       | —      | 무엇을 켜는지 (글자가 없으므로 꼭 넘김) |

- 그림은 52×32, 누르는 영역은 높이 48입니다. 설정 한 줄에서는 `SettingsRow`를 씁니다.

## SettingsRow

| props         | 값         | 기본값 | 설명                     |
| ------------- | ---------- | ------ | ------------------------ |
| `title`       | 글자       | —      | 제목 (17 SemiBold)       |
| `description` | 글자       | 없음   | 아래 설명 (14)           |
| `checked`     | true/false | false  | 토글 켜짐 여부           |
| `onChange`    | 함수       | 없음   | 토글을 눌렀을 때 다음 값 |

```jsx
<SettingsRow
  title="걸음 수"
  description="가족에게 주간 합계만 보여요"
  checked={shareSteps}
  onChange={setShareSteps}
/>
```

## BottomSheet

- `slideIn`(기본 false): true이면 300ms 동안 아래에서 올라오고 배경이 함께 나타납니다. 움직임 줄이기 설정에서는 즉시 표시합니다. S-04 날짜 Dialog에서 사용합니다.

- `labelledBy`(선택): `title`을 생략하고 자식 안에 제목을 둘 때 해당 제목 요소 ID를 전달합니다. 기존 `title` 사용법은 그대로입니다.

| props      | 값         | 기본값 | 설명                                             |
| ---------- | ---------- | ------ | ------------------------------------------------ |
| `open`     | true/false | —      | 보이기                                           |
| `onClose`  | 함수       | —      | 바깥(어두운 곳)을 누르거나 Esc를 누르면 호출     |
| `title`    | 글자       | 없음   | 시트 제목 (24 SemiBold)                          |
| `children` | 요소       | —      | 안의 내용. 각 화면 담당이 채웁니다 (세로 간격 8) |

- 바를 64px 이상 아래로 당겨 놓으면 `onDragClose`를 호출합니다. 기본값은 `onClose`이며, `null`을 전달하면 드래그 입력을 받지 않습니다. 짧게 당겼다 놓으면 시트가 제자리로 돌아옵니다.
- 시트는 손잡이, 제목, 내용 자리를 제공하고 하단 탭까지 어두운 배경으로 덮습니다.
- 열려 있는 동안 뒤 화면은 스크롤되지 않습니다. 버튼이 필요하면 내용 맨 아래에 `Button`을 넣습니다.

```jsx
<BottomSheet
  open={open}
  onClose={() => setOpen(false)}
  title="어느 날과 비교할까요?"
>
  {/* 날짜 목록, "이 날과 비교하기" 버튼 등 */}
</BottomSheet>
```

## ModalDialog

되돌릴 수 없는 동작(예: 내 기록 지우기, REQ-07.2) 전에 한 번 더 묻는 확인 창입니다.
Figma "Modal Dialog"와 하이파이 "내 기록 모두 지우기 · 확인 창" 기준입니다.

| props          | 값                          | 기본값          | 설명                                                        |
| -------------- | --------------------------- | --------------- | ----------------------------------------------------------- |
| `open`         | true/false                  | —               | 보이기                                                      |
| `title`        | 글자                        | —               | 질문 (24 SemiBold, 가운데)                                  |
| `description`  | 글자                        | 없음            | 결과 안내 (17 Bold, 버건디, 가운데). `\n`으로 줄을 나눕니다 |
| `confirmLabel` | 글자                        | —               | 확인 동작 버튼 글자 (예: "지우기")                          |
| `onConfirm`    | 함수                        | —               | 확인 동작                                                   |
| `cancelLabel`  | 글자                        | `'취소'`        | 취소 버튼 글자                                              |
| `onCancel`     | 함수                        | —               | 취소. 바깥(어두운 곳)을 누르거나 Esc를 눌러도 호출          |
| `tone`         | `'destructive'` `'primary'` | `'destructive'` | 확인 버튼 색 (빨강 / 버건디)                                |

- 버튼은 **[취소][확인 동작]** 순서입니다 (Figma 규칙). 처음 열리면 실수로 누르지 않도록 [취소]에 초점이 갑니다.
- 하단 탭까지 덮고, 열려 있는 동안 뒤 화면은 스크롤되지 않습니다.

```jsx
<ModalDialog
  open={open}
  title="내 기록을 모두 지울까요?"
  description={'기록과 평소 걸음 기준이\n모두 지워지고 되돌릴 수 없어요'}
  confirmLabel="지우기"
  onConfirm={deleteAll}
  onCancel={() => setOpen(false)}
/>
```

---

## BottomNav · 앱 하단 탭

- 앱 화면의 고정 하단 탭은 홈 / AI분석 / 게임 / 기기입니다. 앱의 AI분석 탭은 기존 S-04 경로(`/change`)로 이동합니다.
- 별도 탭 경로가 없는 내 걸음 만들기·가족 화면은 탭을 표시하고 선택 표시는 두지 않습니다.
- 센서 보정 흐름은 Figma에 따라 공통 하단 탭을 숨깁니다.
- 감도 보정용 `InsoleMap sensitivity="low" | "normal" | "high"`는 Figma의 양발 히트맵(256×237)을 표시합니다. 기존 상태·압력·센서 상태 표시 방식과 별도로 사용합니다.
- `InsoleMap sensitivityValue={0~100}`은 고정된 양발 윤곽 안에서 Figma 기준 센서 3점씩 총 6점의 강도 분포를 계산합니다. 강도를 먼저 합산하고 열화상 색상표로 변환하므로 겹치는 영역이 자연스럽게 연결됩니다. 발 크기와 센서 중심은 고정됩니다.
- ThinQ 외출·귀가(`/outing`)는 자체 하단 메뉴를 사용합니다.

- 게임 화면이 진행 중일 때 `hooks/gameResume.js`의 `setGameResumePath(주소)`로 자기 주소를 적어 두면, 하단 탭 "게임"이 게임 고르기(`/game`) 대신 그 주소로 갑니다.
- 게임을 끝내거나 처음으로 돌아가면 `clearGameResumePath()`로 지웁니다. 적어 둔 주소가 없으면 원래대로 `/game`으로 갑니다.
- "게임" 탭은 `/game` 아래 모든 화면(드럼·낚시·자전거)에서 선택된 상태로 보입니다.
- 지금 쓰는 화면: S-09-F 낚시
### InsoleMap · 기기 센서 상태

선택적 `sensorStatus={{ left: ['broken', 'normal', 'normal'], right: ['normal', 'broken', 'saturated'] }}`를 전달하면 발 윤곽 위에 1~3번 상태 마커를 표시합니다. 상태는 `normal`·`broken`·`saturated`입니다. 기존 state/pressure 사용법은 유지합니다.
