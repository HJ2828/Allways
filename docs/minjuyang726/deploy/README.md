# ALLWays AWS 배포 절차서 (비전공자용)

서버는 **Lightsail 컨테이너 서비스**, 화면은 **Amplify Hosting**에 올립니다. 작성일 2026-12-14. 비밀값은 이 문서에 적지 않고 AWS 콘솔에 직접 넣습니다.

## 0. 먼저 알아둘 것

- **화면은 `VITE_API_BASE_URL`이 있을 때만 서버를 씁니다** (F3, `frontend/src/api/transport.js`). 없으면 가짜 데이터(`mocks/`)로 열립니다. 서버 모드에서 연결되는 화면은 S-03 홈, S-04 AI분석·변화, S-08 오늘의 AI 리포트입니다. 걸음 업로드(`sync`)·게임 결과·기기 화면은 아직 서버에 연결되지 않아 5절에서 서버 API를 직접 호출해 확인합니다.
- 원격 Supabase는 v5.5까지 적용됐습니다(2026-12-14). 전용 DB 역할(`allways_api`)은 아직 없어서 서버는 `postgres` 소유자 계정으로 접속합니다 (`../04_구현_실행_계획.md` 끝의 "원격 적용 기록").
- 서버 워커는 1개입니다. AI 하루 호출 상한(300)과 서킷 브레이커가 프로세스 메모리에 있어서, 컨테이너 수(scale)를 2 이상으로 올리면 상한이 컨테이너 수만큼 늘어납니다.

## 1. 준비물 (내 컴퓨터)

| 도구 | 상태(2026-12-14 이 PC) | 설치 |
| --- | --- | --- |
| Docker | 설치됨 (29.6.2) | — |
| AWS CLI | **없음** | `winget install Amazon.AWSCLI` 후 새 터미널에서 `aws --version` |
| Lightsail 컨테이너 푸시 플러그인 (`lightsailctl`) | **없음** | AWS 문서 "Install the Lightsail Control plugin"을 따라 설치 |
| AWS 계정 + 접속 키 | 사용자 준비 | `aws configure`로 한 번 입력 (키는 내 PC에만 저장, 채팅·커밋에 쓰지 않음) |

## 2. 서버: Lightsail 컨테이너 서비스

### 2-1. 리전
**서울(`ap-northeast-2`)을 씁니다.** AWS 문서 확인 결과: 컨테이너 서비스는 Lightsail이 제공되는 모든 리전에서 만들 수 있고, Lightsail 리전 목록에 서울이 있습니다 ([Regions and Availability Zones for Lightsail](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html), [컨테이너 서비스 안내](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-container-services.html)). 서울만 따로 "컨테이너 가능"이라고 적은 문서는 못 찾았으므로, 서비스 만들기 화면의 리전 선택에서 서울이 보이는지 한 번 확인합니다 **[확인 필요]**.

### 2-2. 이미지 만들기 (저장소 맨 위 폴더에서)
```bash
docker build -f backend/Dockerfile -t allways-api:local .
```
- `.env`, `.venv`, `tests`는 이미지에 들어가지 않습니다 (`.dockerignore`).
- 로컬에서 확인하려면 `docker run --rm -p 8000:8000 -e DATABASE_URL=... allways-api:local` 후 `http://localhost:8000/health`.

### 2-3. 서비스 만들고 이미지 올리기
콘솔(Lightsail > Containers > Create container service)에서 만들거나 CLI로 만듭니다.
```bash
aws lightsail create-container-service --service-name allways-api --power nano --scale 1 --region ap-northeast-2
aws lightsail push-container-image --service-name allways-api --label api --image allways-api:local --region ap-northeast-2
```
푸시가 끝나면 `:allways-api.api.1` 같은 이미지 이름이 출력됩니다. 이 이름을 다음 단계에서 씁니다.
- 용량은 `nano`로 시작할 수 있지만 메모리가 512MB입니다. 느리거나 재시작되면 `micro`(1GB)로 올립니다 (비용은 6절).
- scale은 **1**로 둡니다 (0절 마지막 항목).

### 2-4. 배포 설정 (콘솔 > 컨테이너 서비스 > Deployments > Create your first deployment)
| 항목 | 값 |
| --- | --- |
| 컨테이너 이름 | `api` |
| 이미지 | 2-3에서 출력된 `:allways-api.api.N` |
| 포트 | `8000`, 프로토콜 HTTP |
| 환경변수 | `lightsail_env.md`의 목록. 값은 콘솔에 직접 입력 |
| 퍼블릭 엔드포인트 | 컨테이너 `api`, 포트 `8000` |
| 헬스 체크 경로 | `/health` (DB를 건드리지 않음. 성공 코드 200) |

저장하고 배포(Save and deploy)를 누르면 몇 분 뒤 상태가 Running이 됩니다.

### 2-5. 기본 HTTPS 주소 확인
서비스 화면의 **Public domain**이 `https://allways-api.<무작위>.ap-northeast-2.cs.amazonlightsail.com` 형태의 기본 주소입니다 (HTTPS 인증서 자동 포함, 별도 도메인 불필요). 이 주소를 메모해 둡니다 (비밀 아님).
```bash
curl https://<기본 주소>/health      # {"ok":true}
curl https://<기본 주소>/api/health  # {"ok":true,"data_source":"real"} (DB까지 확인)
```

## 3. 화면: Amplify Hosting

### 3-1. GitHub 연결과 브랜치
Amplify 콘솔 > Create new app > GitHub > 저장소 `evangu1229/Allways` > 브랜치 선택.
- **배포 브랜치는 `main`을 권장합니다.** 이유와 낚시 변경 처리는 4절.
- 저장소 맨 위 `amplify.yml`을 Amplify가 자동으로 읽습니다. 모노레포 앱이므로 앱 루트는 `frontend`이고, 콘솔이 환경변수 `AMPLIFY_MONOREPO_APP_ROOT=frontend`를 자동으로 넣습니다. 없으면 직접 추가합니다.

### 3-2. 환경변수
Amplify 콘솔 > Hosting > Environment variables:

| 이름 | 값 |
| --- | --- |
| `VITE_API_BASE_URL` | 2-5의 Lightsail 기본 주소 (끝의 `/` 없이, `https://`로 시작) |
| `VITE_SUPABASE_URL` | Supabase 프로젝트 주소 `https://<프로젝트>.supabase.co` (화면이 이 주소가 아니면 로그인을 거부함) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable 키 (`sb_publishable_`로 시작). secret·service_role 키는 넣지 않습니다 |

세 값은 모두 브라우저에 공개됩니다. OpenAI 키·DB 주소·DB 비밀번호는 넣지 않습니다. 서버 주소를 넣으면 화면 첫머리에 시연자 로그인(이메일·비밀번호)이 나옵니다.

환경변수를 바꾸면 **다시 빌드**해야 반영됩니다 (Vite가 빌드할 때 값을 코드에 넣기 때문).

### 3-3. 빌드 설정
`amplify.yml` 내용: 앱 루트 `frontend`, `npm ci` → `npm run build`, 결과 폴더 `dist`. Node는 22로 맞춥니다 (Vite 8 요구). 빌드 로그에 Node 버전이 22로 찍히는지 확인합니다 **[확인 필요: Amplify 빌드 이미지에서 `nvm install 22`가 되는지 첫 빌드 로그로 확인]**.

### 3-4. 재작성 규칙 (SPA, 콘솔에서 넣기)
화면은 한 페이지짜리 앱이라 `/walk`, `/change` 같은 주소로 바로 들어오면 서버에 그런 파일이 없어 404가 납니다. 모든 경로를 `/index.html`로 돌려야 합니다.

Amplify 콘솔 > Hosting > Rewrites and redirects > Manage redirects > Add rewrite:

| Source address | Target address | Type |
| --- | --- | --- |
| `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|mp4|webm)$)([^.]+$)/>` | `/index.html` | `200 (Rewrite)` |

(AWS 문서의 SPA 권장 규칙입니다. 파일 확장자가 있는 주소는 그대로 두고, 없는 주소만 `/index.html`로 돌립니다. [Creating and editing redirects](https://docs.aws.amazon.com/amplify/hosting/userguide/creating-editing-redirects.html)) 이미 "404 rewrite" 기본 규칙이 있으면 유지합니다.
확인: 배포 주소 뒤에 `/change`를 붙여 새로 고침해도 화면이 뜨면 성공입니다 (`/`는 `/walk`로 이동).

### 3-5. Amplify 주소 알아내기
배포가 끝나면 `https://<브랜치>.<앱ID>.amplifyapp.com` 형태의 주소가 나옵니다. 이 주소가 아래 4절의 `ALLOWED_ORIGINS` 값입니다.

## 4. 연결 마무리

1. **서버 `ALLOWED_ORIGINS`에 Amplify 주소 넣기.** Lightsail 콘솔 > 배포 > 환경변수에서 `ALLOWED_ORIGINS`를 `https://<브랜치>.<앱ID>.amplifyapp.com`으로 수정하고 다시 배포합니다. 끝에 `/`를 붙이면 일치하지 않습니다. 도메인을 나중에 붙이면 쉼표로 추가합니다.
2. **Supabase Auth URL 설정.** 지금 코드 기준으로는 **서버가 토큰을 받아 Supabase `/auth/v1/user`로 확인만** 합니다 (`backend/app/auth.py`). 화면에는 아직 Supabase 로그인 코드가 없어서, 로그인 방식(이메일 링크·OAuth·익명 등)이 정해지지 않았습니다. 정리하면:
   - F3 화면의 로그인은 **이메일+비밀번호**(시연자, `token?grant_type=password`)와 **익명 가입**(체험자, `signup`)이고, 로그인 뒤 화면으로 되돌아오는 방식(이메일 링크·소셜)은 없습니다. 그래서 **Site URL·Redirect URLs에 Amplify 주소를 넣지 않아도 됩니다.** (Supabase 대시보드 설정은 이번에 건드리지 않았습니다.)
   - 대신 Supabase에서 **이메일 로그인이 켜져 있고 시연자 계정이 만들어져 있어야** 하고, 체험자 로그인을 쓰려면 **익명 로그인(Anonymous sign-ins)** 도 켜야 합니다 **[확인 필요]**.
   - 체험자 로그인은 서버의 `VISITOR_CONSENT_VERSION`과 승인된 동의 문구가 있어야 하며, 지금 화면에는 시연자 로그인만 보입니다 (`docs/jiwonmarch-design/F3_실서버_연결.md` DEC-F3-01).
3. **배포 브랜치와 낚시(S09-fishing) 변경.** Amplify는 GitHub에 올라간 커밋만 빌드하므로, 내 PC에서 커밋하지 않은 낚시 변경은 섞이지 않습니다. 섞일 위험은 PR 때 `git add .`로 함께 올리는 경우입니다. 제안: ① 지금처럼 경로를 하나씩 지정해서 add하고, ② 배포는 PR이 병합된 `main`에서만 합니다(작업 브랜치를 직접 연결하지 않음). ③ 낚시는 담당자(양민주)의 별도 PR로 병합된 뒤에만 배포에 들어갑니다. 급하게 먼저 올려야 하면 `main`에서 `deploy/minjuyang726/first` 브랜치를 새로 따서 필요한 PR만 병합해 연결할 수 있습니다.

## 5. 배포 후 확인 체크리스트

| 확인 | 방법 | 기대 결과 | 결과 |
| --- | --- | --- | --- |
| `/health` | 브라우저·`curl`로 `<서버 주소>/health` | `{"ok":true}` (200) | ☐ |
| DB 연결 | `<서버 주소>/api/health` | `{"ok":true,"data_source":"real"}` | ☐ |
| 기준값 | `<서버 주소>/api/config` | JSON 200 | ☐ |
| CORS | Amplify 화면의 브라우저 개발자도구 > 네트워크에서 서버 호출 | `ALLOWED_ORIGINS` 오류 없음 | ☐ |
| 로그인 | 인증 헤더 없이 `…/analysis/days` 호출 → 401, 올바른 토큰으로 호출 → 200 | 401 / 200 | ☐ |
| 걸음 업로드 | 시험 참여자로 `…/sync` 호출 (시험 데이터만) | 200, 저장 확인 | ☐ |
| S-04 비교 | `…/analysis/compare?date_a=…&date_b=…` | 숫자 카드 200 | ☐ |
| AI 요약 | `…/analysis/compare/summary` | `source`가 `llm` 또는 `template` (키가 없으면 `template`) | ☐ |
| SPA 새로 고침 | Amplify 주소 + `/change` | 화면이 뜸 | ☐ |
| 안드로이드 크롬 블루투스 | 안드로이드 크롬으로 Amplify 주소(HTTPS) 접속 → 기기 연결 | 기기 선택창이 뜸 | ☐ |

- 블루투스는 HTTPS 주소에서만 동작하므로 Amplify 기본 주소(HTTPS)로 확인합니다. 화면의 블루투스 연결 코드는 이 브랜치에 없어서(`feat/minjuyang726/ble-insole` 브랜치 작업) **[확인 필요]** 병합 후 확인합니다.
- 로그인은 시험용 시연자 계정으로, 업로드는 시험 참여자로만 진행합니다. 실제 사용자 데이터로 시험하지 않습니다.

## 6. 비용

AWS 가격 페이지에서 확인한 값만 적었습니다 ([Lightsail 요금](https://aws.amazon.com/lightsail/pricing/), 2026-12-14 확인). 컨테이너는 노드 1개당 월 요금이고, 시간 단위로 청구되며 월 상한이 있습니다.

| 컨테이너 크기 | CPU / 메모리 | 월 요금(노드 1개) |
| --- | --- | --- |
| Nano | 0.25 vCPU(공유) / 512MB | $7 |
| Micro | 0.25 vCPU(공유) / 1GB | $10 |
| Small | 0.5 vCPU(공유) / 1GB | $15 |

- 서비스마다 월 데이터 전송 500GB 포함, 초과분은 $0.09/GB (가격 페이지 기준. 리전별 초과 요금은 FAQ에 서울 $0.13/GB라는 다른 값이 있어 **[확인 필요]**).
- Amplify Hosting 요금, 도메인·DNS 요금: 확인하지 못해 비워 둡니다.
- OpenAI 사용 요금은 AWS 요금이 아닙니다 (하루 호출 상한 300회로 제한).

## 7. 문제가 생기면
- 배포가 계속 Deploying: Lightsail 콘솔의 Logs에서 컨테이너 로그를 봅니다. 환경변수 이름 오타와 `DATABASE_URL` 누락이 가장 흔합니다.
- 서버는 뜨는데 화면에서 오류: `ALLOWED_ORIGINS`에 Amplify 주소가 정확히 들어갔는지 확인합니다.
- 되돌리기: Lightsail 콘솔 Deployments에서 이전 버전을 다시 배포합니다. DB를 되돌릴 일이 생기면 `backend/supabase/schema/rollback_*.sql`과 백업(저장소 밖 `allways_backup`)을 담당자와 함께 확인합니다.
