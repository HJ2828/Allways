# 서버 재배포 절차 (AI 분석 업로드 API 추가분)

작성 2026-12-16. **이 문서의 명령은 아직 실행하지 않았습니다.** 실행은 승인 후에 합니다. 일반 배포 설명은 `README.md`, 환경변수 이름은 `lightsail_env.md`를 봅니다.

## 바뀐 것
- `backend/app/ai_analysis.py`(새 파일), `backend/app/analysis.py`(compare 응답에 `ai_analysis` 채움), `backend/app/main.py`(import 한 줄).
- DB 스키마 변경 없음: 원격에 `ai_analysis_runs`·`ai_analysis_metrics`가 이미 있습니다(2026-12-16 읽기 전용 확인, 컬럼·제약이 로컬 SQL과 같음).
- 새 환경변수·새 패키지 없음 (`requirements.txt` 그대로).
- 서버는 원격에서 `postgres` 소유자로 접속하므로(런타임 전용 역할 `allways_api` 없음) 새 테이블 권한 작업이 필요 없습니다.

## 0. 먼저 (도구와 리전)
- **리전**: Lightsail 컨테이너 서비스 `allways-api`는 **시드니(`ap-southeast-2`)** 에 있습니다. Lightsail 명령에는 `--region ap-southeast-2`를 씁니다. Supabase는 서울이고 별개입니다(`ap-northeast-2`는 Lightsail 명령에 쓰지 않음).
- **AWS CLI**: 2026-12-14에 설치돼 있습니다(`C:\Program Files\Amazon\AWSCLIV2\aws.exe`, 2.43.7 확인). 새 터미널에서 `aws --version`이 안 나오면 터미널을 다시 열거나 전체 경로로 부릅니다(2026-12-16 Claude 터미널은 세션 시작 전 PATH라 `where aws`가 실패했고, 전체 경로는 정상이었음). 설치는 다시 하지 않습니다.
- **`lightsailctl` 플러그인**: **설치돼 있습니다**(v1.0.8, `C:\Temp\lightsailctl\lightsailctl.exe`, 사용자 PATH 등록). `push-container-image`에 필요합니다. 터미널이 설치 전 PATH를 쓰고 있으면 못 찾으므로 **새 터미널 창을 열거나 VS Code를 다시 켠 뒤** `lightsailctl --version`으로 확인합니다(2026-12-16 Claude 터미널은 옛 PATH라 `where`로 못 찾았지만, 전체 경로로 실행하면 v1.0.8이 나옵니다). 다시 설치하지 않습니다.
- **접속 키**: `aws configure`는 내가 직접 합니다(키는 채팅·커밋에 쓰지 않음). Claude는 실행하지 않습니다.

## 1. 병합된 main에서 이미지 만들기 (저장소 맨 위 폴더)
배포는 병합된 main에서 합니다. 작업 브랜치에서 올리면 병합 전 코드가 배포됩니다.
```powershell
git switch main; git pull
docker build -f backend/Dockerfile -t allways-api:ai-analysis .
# 선택: 로컬에서 먼저 띄워 보기 (DB 없이도 /health는 200)
docker run --rm -p 8000:8000 allways-api:ai-analysis      # 다른 터미널에서 curl http://localhost:8000/health
```

## 2. 올리고 배포
```powershell
aws lightsail push-container-image --service-name allways-api --label api --image allways-api:ai-analysis --region ap-southeast-2
```
출력되는 `:allways-api.api.N` 이름을 메모합니다. 콘솔(Lightsail > allways-api > Deployments > Modify your deployment)에서 컨테이너 `api`의 **이미지만 새 이름으로 바꾸고**, 환경변수·포트(8000)·헬스 체크(`/health`)는 이전 배포 그대로 둔 채 Save and deploy 합니다. 환경변수 값은 화면에 이미 들어 있으므로 다시 입력하지 않습니다.

CLI로 하려면 컨테이너 설정 파일(환경변수 값이 들어가므로 저장소에 두지 않음)을 만들어야 해서 **콘솔 방식을 권장**합니다.

## 3. 배포 후 확인 (읽기만, DB에 쓰지 않음)
| 확인 | 방법 | 기대 |
|---|---|---|
| 서버 상태 | `curl https://<서버 주소>/health`, `/api/health` | `{"ok":true}` / `data_source: real` |
| 새 경로 존재 | `curl -i https://<서버 주소>/api/participants/P01/ai-analysis?date=2026-12-16` (토큰 없이) | **401** (404면 옛 이미지) |
| 새 경로 존재 | `curl -i -X POST https://<서버 주소>/api/participants/P01/ai-analysis/runs` (토큰 없이) | **401** |
| 기존 비교 | 화면 S-04 비교 또는 `…/analysis/compare` | 200, `ai_analysis`가 `null` (아직 업로드 없음) |

## 4. 첫 업로드 (서버 DB에 쓰기이므로 따로 승인 후)
```powershell
# 1) 보낼 내용 확인 (올리지 않음)
& "C:\Users\aicam\Desktop\allways_ai_venv\Scripts\python.exe" ai\보행분석_모델링\upload_daily_analysis.py `
  --csv "<P01_20261216_raw (5).csv>" --date 2026-12-16 --pseudonym P01 --zero 10:18:01 10:18:05 --one 10:18:30 10:18:44 --dry-run
# 2) 승인 후 올리기 (이메일·비밀번호는 실행 중에 입력)
… 같은 명령에서 --dry-run 대신 --api-base https://<서버 주소> --env-file backend\.env
# 3) 확인
GET https://<서버 주소>/api/participants/P01/ai-analysis?date=2026-12-16   (로그인한 토큰으로)
```
같은 파일을 다시 올리면 `duplicate: true`로 답하고 새 행이 생기지 않습니다.

## 되돌리기
Lightsail 콘솔 Deployments에서 이전 버전을 다시 배포합니다. 새 API만 사라지고 DB는 그대로입니다(올린 실행은 남음). 올린 실행을 지워야 하면 DB 소유자 승인 절차로 따로 진행합니다 (런타임 역할은 삭제 권한이 없음).
