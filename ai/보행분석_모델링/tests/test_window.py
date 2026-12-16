"""분석 구간(--start/--end) 규칙 시험. 모델·TensorFlow 없이 돕니다.
실행: python -m unittest discover -s tests   (ai/보행분석_모델링 폴더에서)"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import validate_step_counts as V   # noqa: E402
import upload_daily_analysis as U  # noqa: E402

DAY = '2026-12-16'


class WindowTests(unittest.TestCase):
    def test_hms_forms(self):
        self.assertEqual(V.norm_hms('10:18'), '10:18:00')
        self.assertEqual(V.norm_hms('9:05:07'), '09:05:07')
        for bad in ('10', '25:00', '10:61', 'ab:cd', '10:18:00:00'):
            with self.assertRaises(SystemExit):
                V.norm_hms(bad)

    def test_no_option_is_whole_day(self):
        a, b, label = V.time_window(DAY)
        self.assertIsNone(label)
        self.assertEqual(b - a, 86400000 - 1)

    def test_window_bounds_filter_rows(self):
        a, b, label = V.time_window(DAY, '10:18', '10:20:30')
        self.assertEqual(label, '10:18:00~10:20:30')
        self.assertEqual(a, V.kst_ms(DAY, '10:18:00'))
        self.assertEqual(b, V.kst_ms(DAY, '10:20:30') + 999)       # 끝 초는 그 초 끝까지 포함
        rows = [V.kst_ms(DAY, t) for t in ('10:17:59', '10:18:00', '10:20:30', '10:20:31')]
        self.assertEqual([a <= t <= b for t in rows], [False, True, True, False])   # 구간 밖(앞·뒤) 행은 빠짐

    def test_only_start_or_only_end(self):
        self.assertEqual(V.time_window(DAY, '10:00', None)[2], '10:00:00~23:59:59')
        self.assertEqual(V.time_window(DAY, None, '10:00')[2], '00:00:00~10:00:00')

    def test_start_after_end_is_rejected(self):
        with self.assertRaises(SystemExit):
            V.time_window(DAY, '11:00', '10:00')

    def test_run_id_differs_by_window(self):
        base = ('P01', DAY, 'abc', 'A1', 'B1')
        whole = U.run_id(*base)
        w1 = U.run_id(*base, '10:18:00~10:24:00')
        w2 = U.run_id(*base, '10:18:00~10:30:00')
        self.assertEqual(len({whole, w1, w2}), 3)
        self.assertEqual(w1, U.run_id(*base, '10:18:00~10:24:00'))   # 같은 구간이면 같은 ID
        self.assertEqual(whole, U.run_id(*base, None))               # 옵션이 없으면 예전과 같은 ID


if __name__ == '__main__':
    unittest.main()
