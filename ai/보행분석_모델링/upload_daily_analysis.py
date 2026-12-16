"""하루 CSV를 보행 AI 모델로 분석해 결과 요약을 서버에 올립니다 (FR-AD-403, NFR-AN-003).

올리는 것: 걸음 수(모델), 발별 방식(model/rule), 걷기 시간 비율, 경고 문장, 지표별 n·합·제곱합
  (stance_ms, swing_ms, stride_ms, cadence_spm, heel_strike × 왼발·오른발·전체).
올리지 않는 것: 걸음 하나하나의 값, 센서 원시값, CSV 내용. 규칙 걸음 수(rule_steps)도 서버가 직접 채웁니다.
  warnings에는 화면에 그대로 보이는 사용자용 한 문장만 넣고, 기술 문장(퍼센트·걸음 수·비교값)은 '로컬 메모'로 화면에만 출력합니다(--report로 파일 저장).

사용 (모델 환경: C:\\Users\\aicam\\Desktop\\allways_ai_venv)
  python upload_daily_analysis.py --csv "P01_20261216_raw (5).csv" --date 2026-12-16 --pseudonym P01 \\
      --api-base https://<서버주소> --zero 10:18:01 10:18:05 --one 10:18:30 10:18:44 --dry-run
  (--dry-run을 빼면 올립니다. 그때 이메일·비밀번호를 물어봅니다.)

로그인: Supabase Auth 이메일·비밀번호. getpass로 받아 화면에 보이지 않고, 토큰·비밀번호는 출력도 저장도 하지 않습니다.
  Supabase 주소와 공개 키는 환경변수 SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (backend/.env의 같은 이름 두 줄만 읽는 --env-file도 가능).
--start/--end: 분석 구간(한국 시각). 구간 밖 행은 모델·규칙·지표에서 모두 뺍니다. 없으면 하루 전체.
client_run_id = UUIDv5(가명, 날짜, CSV 해시, 모델 A·B 버전[, 분석 구간]) 라서, 같은 입력을 다시 올리면 서버가 '이미 있음'(duplicate)으로 답합니다.
"""
from __future__ import annotations

import argparse
import getpass
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid5

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(errors='replace', line_buffering=True)

RUN_NAMESPACE = uuid5(NAMESPACE_URL, 'https://allways.example/ai-analysis-run')   # 고정값: 바꾸면 같은 입력의 ID가 달라짐
ALLOWED_KEYS = {'client_run_id', 'local_date', 'source_csv_sha256', 'model_a_version', 'model_b_version',
                'event_method_left', 'event_method_right', 'model_steps_left', 'model_steps_right',
                'walking_share', 'warnings', 'analyzed_at', 'metrics'}


def csv_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def run_id(pseudonym: str, day: str, sha: str, model_a: str, model_b: str, window: str | None = None) -> UUID:
    """window(분석 구간 'HH:MM:SS~HH:MM:SS')가 있으면 ID에 섞습니다. 없으면 예전과 같은 값입니다."""
    parts = (pseudonym, day, sha, model_a, model_b) + ((window,) if window else ())
    return uuid5(RUN_NAMESPACE, '|'.join(parts))


def build_payload(csv: Path, day: str, pseudonym: str, zero, one, start=None, end=None) -> tuple[dict, list]:
    """모델을 돌려 (업로드 본문, 로컬 메모)를 만듭니다. 본문에는 원시값도 기술 문장도 없습니다."""
    import validate_step_counts as V
    cal = V.calibrate(csv, day, tuple(zero), tuple(one))
    models = V.Models()
    r = V.analyze_day(csv, day, cal, models, start, end)
    sha = csv_sha256(csv)
    a_name, b_name = (n.split('(')[-1].rstrip(')') for n in r['model_names'])
    body = dict(
        client_run_id=str(run_id(pseudonym, day, sha, a_name, b_name, r['window'])), local_date=day, source_csv_sha256=sha,
        model_a_version=a_name, model_b_version=b_name,
        event_method_left=r['event_method_left'], event_method_right=r['event_method_right'],
        model_steps_left=r['model_steps_left'], model_steps_right=r['model_steps_right'],
        walking_share=r['walking_share'], warnings=r['warnings'],
        analyzed_at=datetime.now(timezone.utc).isoformat(timespec='seconds'), metrics=r['metrics'])
    assert set(body) == ALLOWED_KEYS and len(body['metrics']) <= 15      # 보내는 모양이 약속과 같은지 마지막 확인
    memo = [f"분석 구간: {r['window'] or '하루 전체'} (구간 안 행 {r['window_rows']:,}개)"] + list(r['notes'])
    return body, memo


# ---------------------------------------------------------------- 로그인·전송 (토큰은 변수에만 두고 출력하지 않음)
def read_env_file(path: Path) -> None:
    """env 파일에서 SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY 두 줄만 읽습니다 (다른 줄은 보지 않음)."""
    for line in path.read_text(encoding='utf-8').splitlines():
        name, _, value = line.partition('=')
        if name.strip() in ('SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY') and value.strip():
            os.environ.setdefault(name.strip(), value.strip().strip('"\''))


def post_json(url: str, payload: dict, headers: dict) -> tuple[int, dict]:
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), method='POST',
                                 headers={'Content-Type': 'application/json', **headers})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b'{}')
        except ValueError:
            return e.code, {}
    except urllib.error.URLError as e:
        raise SystemExit(f'서버에 연결하지 못했습니다: {type(e.reason).__name__}')


def sign_in() -> str:
    url, key = os.environ.get('SUPABASE_URL', '').strip().rstrip('/'), os.environ.get('SUPABASE_PUBLISHABLE_KEY', '').strip()
    if not (url.startswith('https://') and url.split('//', 1)[1].endswith('.supabase.co') and key.startswith('sb_publishable_')):
        raise SystemExit('SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY 환경변수(또는 --env-file)가 필요합니다.')
    email = getpass.getpass('이메일(화면에 보이지 않음): ').strip()
    password = getpass.getpass('비밀번호(화면에 보이지 않음): ')
    status, body = post_json(f'{url}/auth/v1/token?grant_type=password', {'email': email, 'password': password}, {'apikey': key})
    del email, password
    token = body.get('access_token')
    if status != 200 or not token:
        raise SystemExit(f'로그인에 실패했습니다 (HTTP {status}).')     # 응답 본문은 출력하지 않음
    return token


def upload(api_base: str, pseudonym: str, body: dict) -> None:
    token = sign_in()
    status, reply = post_json(f'{api_base.rstrip("/")}/api/participants/{pseudonym}/ai-analysis/runs', body,
                              {'Authorization': f'Bearer {token}'})
    del token
    if status == 200:
        print(f"업로드 완료: duplicate={reply.get('duplicate')}  서버가 센 규칙 걸음 왼발 {reply.get('rule_steps_left')} / 오른발 {reply.get('rule_steps_right')}")
        return
    err = (reply.get('error') or {}) if isinstance(reply, dict) else {}
    raise SystemExit(f"업로드가 거부됐습니다 (HTTP {status}, {err.get('code', '?')}): {err.get('message', '')}")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--csv', type=Path, required=True)
    p.add_argument('--date', required=True, help='한국 날짜 YYYY-MM-DD')
    p.add_argument('--pseudonym', required=True, help='가명 ID (예: P01)')
    p.add_argument('--api-base', help='서버 주소 (https://…)')
    p.add_argument('--zero', nargs=2, required=True, metavar=('시작', '끝'), help='발 든 구간 (한국 시각 HH:MM:SS)')
    p.add_argument('--one', nargs=2, required=True, metavar=('시작', '끝'), help='두 발로 선 구간 (한국 시각 HH:MM:SS)')
    p.add_argument('--start', help='분석 시작 한국 시각 HH:MM 또는 HH:MM:SS (없으면 하루 처음부터). 시험 모드 구간은 이 옵션으로 뺍니다')
    p.add_argument('--end', help='분석 끝 한국 시각 HH:MM 또는 HH:MM:SS (없으면 하루 끝까지)')
    p.add_argument('--env-file', type=Path)
    p.add_argument('--report', type=Path, help='로컬 메모(기술 문장)를 이 파일에도 저장. 서버로는 보내지 않음')
    p.add_argument('--dry-run', action='store_true', help='올리지 않고 보낼 JSON만 보여 줌')
    a = p.parse_args(argv)
    if not a.dry_run and not a.api_base:
        raise SystemExit('--api-base가 필요합니다 (또는 --dry-run).')
    if a.env_file:
        read_env_file(a.env_file)
    body, notes = build_payload(a.csv, a.date, a.pseudonym, a.zero, a.one, a.start, a.end)
    if a.dry_run:
        print(json.dumps(body, ensure_ascii=False, indent=2))
        print('\n(--dry-run: 올리지 않았습니다. rule_steps_left/right는 올릴 때 서버가 채웁니다.)')
    print_notes(notes, a.report)
    if not a.dry_run:
        upload(a.api_base, a.pseudonym, body)


def print_notes(notes: list, report: Path | None) -> None:
    """기술 문장은 여기(화면·파일)에만 남깁니다. 서버로 보내는 본문(warnings)에는 들어가지 않습니다."""
    print('\n[로컬 메모 — 서버로 보내지 않음]')
    for line in notes or ['(없음)']:
        print(' -', line)
    if report:
        report.write_text('\n'.join(notes) + '\n', encoding='utf-8')
        print(f'(저장: {report})')


if __name__ == '__main__':
    main()
