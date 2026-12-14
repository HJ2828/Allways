"""Keras 백엔드 선택. keras를 import하기 전에 setup_backend()를 불러야 합니다.

.keras 파일은 백엔드와 무관하게 같은 형식이라, TensorFlow가 안 되는 PC에서는 PyTorch 백엔드로 학습해도 됩니다.
환경변수 KERAS_BACKEND를 직접 주면(tensorflow / torch / jax) 그 값을 그대로 씁니다.
"""
import os
import subprocess
import sys


def _importable(module: str) -> bool:
    # TensorFlow는 import 실패 시 긴 오류를 찍고 프로세스 상태를 더럽히므로 별도 프로세스에서 확인
    r = subprocess.run([sys.executable, '-c', f'import {module}'], capture_output=True)
    return r.returncode == 0


def setup_backend() -> str:
    if os.environ.get('KERAS_BACKEND'):
        return os.environ['KERAS_BACKEND']
    for name in ('tensorflow', 'torch', 'jax'):
        if _importable(name):
            os.environ['KERAS_BACKEND'] = name
            return name
    raise RuntimeError('tensorflow, torch, jax 중 import 되는 것이 없습니다. Windows라면 최신 Microsoft Visual C++ '
                       '재배포 패키지(x64)를 설치한 뒤 다시 실행하세요 (README "준비" 참고).')
