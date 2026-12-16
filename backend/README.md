# ALLWays 백엔드 (FastAPI → Supabase)

브라우저 → **FastAPI(이 폴더)** → Supabase. 브라우저는 Supabase에 직접 접근하지 않습니다.
API 명세는 [docs/gom991002/05_백엔드_API_1차.md](../docs/gom991002/05_백엔드_API_1차.md)에 있습니다.

| 파일 | 내용 |
| --- | --- |
| `app/main.py` | 읽기 API (S-03 오늘의 걸음과 비교 문장·이번 주·분석 진행도, S-10 공유 설정, S-01 내 기록 지우기) |
| `app/sync.py` | 업로드 API (걸음·이벤트 묶음, 한 번에 걸음 1,000 · 이벤트 200까지) |
| `app/ai_analysis.py` | 보행 AI 모델 하루 분석 결과 업로드·조회 (`POST …/ai-analysis/runs`, `GET …/ai-analysis?date=`, compare 응답의 `ai_analysis`) |
| `app/family.py` | S-10 가족 화면 한 주 요약 (API-17: 걸음 수·걸은 날·평소와 달랐던 날 수) |
| `app/sentences.py` | S-03 평소 비교 문장·오늘의 걸음 특징 (문장 규칙, 금지 표현 검사) |
| `scripts/purge_after_demo.py` | 시연 후 서버 기록 전부 삭제 (D-13 A). 기본은 행 수만 보여 주고, `--yes`일 때 지움 |
| `app/db.py`, `app/config.py` | DB 접속, `.env` 읽기 |
| `supabase/migrations/0001_init.sql` | Supabase에 적용할 스키마 (DB 설계 v3 그대로) |
| `supabase/seed_demo.sql` | 시연용 가짜 데이터 (`source='demo'`, P01, 실행한 날 기준 7일) |
| `tests/` | API 점검 (지워도 되는 로컬 DB에서만) |

## 1. Supabase 준비 (처음 한 번)

1. Supabase 대시보드 → SQL Editor에서 `supabase/migrations/0001_init.sql` 전체를 실행합니다.
2. 시연 데이터가 필요하면 같은 곳에서 `supabase/seed_demo.sql`을 실행합니다.
3. 대시보드 [Connect] → **Session pooler** 접속 문자열을 복사합니다.

## 2. 서버 실행

```bash
cd backend
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # macOS·Linux는 .venv/bin/python
cp .env.example .env        # DATABASE_URL에 위 접속 문자열을 넣습니다
.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
```

- `http://localhost:8000/api/health`가 `{"ok": true, ...}`이면 연결된 것입니다. `http://localhost:8000/docs`에서 API를 눌러 볼 수 있습니다.
- `.env`는 커밋하지 않습니다. DB 비밀번호가 들어 있습니다.

## 3. 화면을 서버에 붙이기

`frontend/.env.example`을 `frontend/.env.local`로 복사하고 `npm run dev`를 다시 시작합니다.
`VITE_API_BASE_URL`이 없으면 화면은 지금처럼 가짜 데이터로 열립니다.

## 4. 점검

```bash
docker run -d --name allways-pg -e POSTGRES_PASSWORD=localtest -p 55432:5432 postgres:16
docker exec -i allways-pg psql -U postgres < tests/local_supabase_roles.sql
docker exec -i allways-pg psql -U postgres < supabase/migrations/0001_init.sql
TEST_DATABASE_URL=postgresql://postgres:localtest@localhost:55432/postgres .venv/Scripts/python -m pytest tests
```

`tests/local_supabase_roles.sql`은 Supabase 역할을 흉내 내는 로컬 전용 파일입니다. Supabase에는 실행하지 않습니다.
테스트는 P01 데모 기록을 지우고 다시 만들기 때문에, `TEST_DATABASE_URL`에 실제 Supabase 주소를 넣지 않습니다.

## 5. 접속 방식 (2026-12-09 결정)

- FastAPI는 **Postgres 접속 문자열(`DATABASE_URL`)** 로 Supabase에 접속합니다. service_role 키·REST 방식은 쓰지 않습니다.
- 이 접속은 RLS를 건너뛰므로 서버(`backend/.env`)에만 둡니다. 브라우저 키(anon) 차단은 그대로입니다.
- 이유: 같은 코드를 로컬 Postgres로 점검할 수 있습니다.

## 6. 2026-12-14 승인 반영 (로컬 테스트 전체 통과, 2026-12-14 기준 163건)

| 항목 | 바뀐 곳 | 원격 DB |
| --- | --- | --- |
| 임시 평소(기록 3일 미만): 좌우 차이·리듬만 임계값으로 판정, 나머지 지표는 자동 안내 없음 | `app/change_decision.py`, `app/change_notices.py` (응답에 `baseline_mode`) | 변경 없음 |
| 뒤꿈치 착지 SD = 이항 표준오차 √(p(1−p)/n), n = 비교하는 착지 수 | `app/change_decision.py` | 변경 없음 |
| 가명 ID: 시연자 P01, 체험자 V+MMDD+번호(저장 V121401, 화면 `display_id` V1214-01) | `app/participant_lifecycle.py`, `app/participant_access.py` | 변경 없음 |
| 내 기록 지우기: `POST .../records/deletion-challenge` → `DELETE .../records` (시연자는 5분 내 재로그인, 체험자는 승인 시연자의 `X-Operator-Authorization` 대면 확인) | `app/record_deletion.py`, `app/auth.py` | **v5.4 함수 1개 필요** (`supabase/schema/insole_v53_to_v54_record_deletion.sql`). 원격 적용은 별도 승인. 적용 전에는 503 |
| AI 분석 저장: 요약 `ai_summaries`, 하루 분석 `ai_analysis_runs`, 지표 `ai_analysis_metrics` (FR-AD-402·403·504~506). 런타임 역할은 읽기·쓰기만, 체험자 기록 거부, 참여자 삭제 시 함께 삭제 | `supabase/schema/insole_v54_to_v55_ai.sql`, 되돌리기 `rollback_insole_v55_ai.sql`(세 테이블이 모두 비어 있을 때만), 테스트 `tests/test_ai_schema_v55.py` | **v5.5 테이블 3개 필요**. 원격 적용은 하지 않았고 별도 승인 후 마이그레이션 소유자가 실행. 로컬 PostgreSQL에서만 검증 |
| S-04 AI분석: 날짜 목록 `GET .../analysis/days`, 두 날 비교 `GET .../analysis/compare?date_a=&date_b=` (합계·시간별·리듬·헤드라인. 요약·AI 분석은 null, 체험자 403) | `app/analysis.py`, `app/sentences.py` | 변경 없음 |
| AI 요약: OpenAI에는 집계값만 보내고 숫자·날짜·금지어·줄 수를 검증해 어기면 규칙 문장으로 대체. 숫자 카드(`analysis/compare`)와 요약(`analysis/compare/summary`, `analysis/daily?kind=daily\|home`)은 따로 부름. 연달아 2번 실패하면 `ai.cooldown_sec` 동안 AI를 쉼. 서울 날짜 기준 하루 호출이 `ai.daily_call_limit`(300)에 닿으면 그날은 AI를 부르지 않고 규칙 문장(disabled, 저장 안 함). 오늘 날짜의 home·daily 요약은 `ai.today_refresh_min`(30)분 단위로만 새로 만들고 그 안에는 마지막 저장본을 줌. `.env`의 `OPENAI_API_KEY`·`OPENAI_MODEL`이 비면 규칙 문장(disabled) | `app/ai_summary.py`, `app/analysis.py`, `app/sentences.py`, `config/config.json`의 `ai` | 변경 없음 |
| KPI는 공개 API 없이 읽기 전용 SQL | `supabase/queries/kpi_readonly_v5_2.sql` | 변경 없음 |
| 모사(simulated)는 공개 API로 만들 수 없음 (QA 고정 데이터 읽기만 허용) | 기존 동작 유지 | 변경 없음 |

`.env`에 `DELETION_CHALLENGE_SECRET`(32바이트 이상)을 추가해야 삭제가 동작합니다.
