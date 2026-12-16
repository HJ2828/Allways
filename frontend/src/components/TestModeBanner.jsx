import { useTestMode } from '../hooks/useTestMode.js';
import styles from './TestModeBanner.module.css';

// 시험 모드가 켜져 있는 동안 모든 화면 맨 위에 보여 주는 띠 (켜 둔 채 잊는 사고 방지).
// [확인 필요] 문구는 Figma에 없어서 임시로 썼습니다.
export default function TestModeBanner() {
  if (!useTestMode()) return null;
  return (
    <div role="status" className={styles.banner}>
      시험 모드: 서버에 저장되지 않음
    </div>
  );
}
