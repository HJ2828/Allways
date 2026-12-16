"""서버로 보내는 경고(사용자용)와 로컬 메모(기술용)를 가르는 규칙 시험. 모델·TensorFlow 없이 돕니다.
실행: python -m unittest discover -s tests   (ai/보행분석_모델링 폴더에서)"""
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import validate_step_counts as V   # noqa: E402

SIDES_MODEL = {'L': dict(model=55, app=56, use='model'), 'R': dict(model=58, app=57, use='model')}
SIDES_RULE = {'L': dict(model=40, app=56, use='rule'), 'R': dict(model=58, app=57, use='model')}
SENTENCE = re.compile(r'^(왼발|오른발) (앞쪽 안쪽|앞쪽 바깥쪽|뒤꿈치) 센서 신호가 자주 끊겨서, 발 디딤 방식은 참고로만 봐 주세요\.$')


class WarningTests(unittest.TestCase):
    def test_broken_sensor_sentence_format(self):
        warnings, _ = V.compose_messages(SIDES_MODEL, {'L': {'m1_adc': 0.24}, 'R': {'m1_adc': 0.0}}, [])
        self.assertEqual(warnings, ['왼발 앞쪽 안쪽 센서 신호가 자주 끊겨서, 발 디딤 방식은 참고로만 봐 주세요.'])
        for side in ('L', 'R'):
            for channel in V.CHANNEL_PLACE:
                text = V.user_warning(side, channel)
                self.assertRegex(text, SENTENCE)
                self.assertFalse(re.search(r'\d|%|M1|M5|\bH\b|ADC', text), text)   # 숫자·퍼센트·센서 기호 없음
                self.assertEqual(text.count('.'), 1)                                # 한 문장

    def test_foot_and_place_are_filled_in(self):
        self.assertEqual(V.user_warning('R', 'h_adc'), '오른발 뒤꿈치 센서 신호가 자주 끊겨서, 발 디딤 방식은 참고로만 봐 주세요.')
        self.assertEqual(V.user_warning('L', 'm5_adc'), '왼발 앞쪽 바깥쪽 센서 신호가 자주 끊겨서, 발 디딤 방식은 참고로만 봐 주세요.')

    def test_threshold_is_unchanged(self):
        self.assertEqual((V.BROKEN_ADC, V.BROKEN_RATIO, V.CHECKED_CHANNELS), (20, 0.20, ('m1_adc',)))
        at_limit, _ = V.compose_messages(SIDES_MODEL, {'L': {'m1_adc': 0.20}}, [])
        over, _ = V.compose_messages(SIDES_MODEL, {'L': {'m1_adc': 0.2001}}, [])
        self.assertEqual((at_limit, len(over)), ([], 1))   # 20%는 경고 아님, 넘으면 경고

    def test_switch_to_rule_is_not_in_warnings_but_in_notes(self):
        warnings, notes = V.compose_messages(SIDES_RULE, {}, [])
        self.assertEqual(warnings, [])                                       # 화면이 이미 안내하므로 서버로 보내지 않음
        self.assertTrue(any('80%' in n and '앱 규칙' in n and '40' in n for n in notes))   # 로컬 메모에는 남김

    def test_technical_text_never_reaches_warnings(self):
        cal = ['왼발 앞발 안쪽(①): 서기와 발 듦의 차이가 작습니다 (ADC 90 < 205).']
        warnings, notes = V.compose_messages(SIDES_RULE, {'L': {'m1_adc': 0.5}}, cal)
        self.assertEqual(len(warnings), 1)
        self.assertRegex(warnings[0], SENTENCE)
        self.assertIn(cal[0], notes)
        self.assertTrue(any('50%' in n for n in notes))
        for text in warnings:
            self.assertLessEqual(len(text), 200)


if __name__ == '__main__':
    unittest.main()
