# Lightsail 환경변수 목록 (이름과 설명만)

값은 이 파일에 적지 않습니다. AWS 콘솔의 컨테이너 서비스 > 배포 > 환경변수에 직접 넣습니다.
이 목록은 `backend/app/config.py`가 읽는 이름과 같습니다. `.env` 파일은 이미지에 들어가지 않으므로 모두 여기로 넣어야 합니다.

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `DATABASE_URL` | 필수 | Supabase 대시보드 [Connect] > Session pooler 접속 문자열 (DB 비밀번호 포함). 서버 전용. 비어 있으면 모든 API가 503 |
| `SUPABASE_URL` | 필수 | Supabase 프로젝트 HTTPS 주소. 서버가 로그인 토큰을 확인할 때 씁니다 |
| `SUPABASE_PUBLISHABLE_KEY` | 필수 | Supabase publishable 키. 공개 가능한 키만 넣습니다 (secret·service_role 키 금지) |
| `ALLOWED_ORIGINS` | 필수 | 화면 주소(Amplify 주소). 쉼표로 여러 개. 끝에 `/`를 붙이지 않습니다. 예: `https://main.xxxx.amplifyapp.com`. 빠지면 기본값 `http://localhost:5173`만 허용돼 배포 화면이 막힙니다 |
| `DATA_SOURCE` | 필수 | `real`로 넣습니다 (`real` / `demo` / `simulated`). 로컬 `.env`는 `demo`일 수 있으니 그대로 복사하지 않습니다 |
| `OPENAI_API_KEY` | 선택 | AI 요약용 키. 서버 전용. `OPENAI_MODEL`과 둘 중 하나라도 비면 AI를 부르지 않고 규칙 문장을 씁니다 |
| `OPENAI_MODEL` | 선택 | AI 요약에 쓸 모델 이름 |
| `CHANGE_NOTICE_SECRET` | 필수 | 변화 알림 영수증 서명 키. 32바이트 이상. **로컬과 다른 새 값**을 만듭니다 |
| `DELETION_CHALLENGE_SECRET` | 필수 | 내 기록 지우기 일회용 확인 값 서명 키. 32바이트 이상. **로컬과 다른 새 값**을 만듭니다. 비어 있으면 삭제 기능이 503 |
| `VISITOR_CONSENT_VERSION` | 필요하면 | 방문자 동의 안내문 버전 이름. 방문자(익명) 등록을 쓸 때 승인된 값을 넣습니다 |
| `DEMO_ASSET_IDS` | 필요하면 | 승인된 시연 데이터 ID 목록(쉼표). 비우면 시연 등록이 꺼집니다 |

넣지 않는 것
- `CONFIG_PATH`: 이미지(`backend/Dockerfile`)에 이미 `/srv/config/config.json`으로 들어 있습니다.
- `PORT`: 서버는 8000번 포트로 고정입니다.

두 SECRET 만드는 법 (값은 화면에 보이거나 파일에 남기지 않도록 터미널에서 만들어 바로 콘솔에 붙여 넣습니다)

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

화면(Amplify) 쪽 환경변수는 `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` 세 개이며 공개되는 값만 넣습니다 (`frontend/.env.example`). 위 표의 비밀값은 화면에 넣지 않습니다.
