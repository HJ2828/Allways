# ALLWays 서버 컨테이너 (Lightsail 컨테이너 서비스)
# 빌드는 저장소 맨 위 폴더에서 합니다 (config/config.json이 backend/ 밖에 있기 때문):
#   docker build -f backend/Dockerfile -t allways-api .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    CONFIG_PATH=/srv/config/config.json

# app/config.py는 backend/app 기준으로 ../../config/config.json을 찾으므로 같은 배치로 둡니다.
WORKDIR /srv/backend
COPY backend/requirements.txt .
RUN pip install -r requirements.txt

COPY backend/app ./app
COPY config/config.json /srv/config/config.json

# .env는 이미지에 넣지 않습니다. 모든 값은 Lightsail 환경변수로 넣습니다 (docs/minjuyang726/deploy/lightsail_env.md).
RUN useradd --system --no-create-home allways
USER allways

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"

# 워커는 1개: AI 하루 호출 상한과 서킷 브레이커가 프로세스 메모리에 있어 워커를 늘리면 상한이 워커 수만큼 늘어납니다.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
