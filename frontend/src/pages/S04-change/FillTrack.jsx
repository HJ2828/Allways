import styles from './ChangePage.module.css';
import { useInView } from './useInView.js';

// 막대가 화면에 들어오면 0에서 제 길이까지 차오릅니다.
// 아래쪽은 [세부 분석 보기]·하단 탭에 가려지므로 160만큼 화면 밖으로 보고, 보이는 곳에 올라온 뒤 시작합니다.
const HIDDEN_BOTTOM = '0px 0px -160px 0px';

// percent: 채울 길이(0~100) / fillClassName: 채움 색 클래스
// 그 밖의 props(role, aria-*)는 막대 바탕에 그대로 붙입니다.
function FillTrack({ percent, fillClassName, ...trackProps }) {
  const [ref, inView] = useInView(0.6, HIDDEN_BOTTOM);
  return (
    <div ref={ref} className={styles.barTrack} {...trackProps}>
      <span
        className={`${styles.barFill} ${fillClassName}`}
        style={{ width: inView ? `${percent}%` : 0 }}
      />
    </div>
  );
}

export default FillTrack;
