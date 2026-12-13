import tail from '../../assets/walk/bubble-tail.svg';
import styles from './IeumiBubble.module.css';

// 이음이 말풍선 (Figma "이음이 말풍선"). 꼬리가 아래 이음이 쪽을 가리킵니다.
// message: 평소와 비교한 문장 / caption: 아래 작은 글자
function IeumiBubble({ message, caption }) {
  return (
    <div className={styles.wrap}>
      <div className={styles.bubble}>
        <p className={styles.message}>{message}</p>
        {caption && <p className={styles.caption}>{caption}</p>}
      </div>
      <img className={styles.tail} src={tail} alt="" aria-hidden="true" />
    </div>
  );
}

export default IeumiBubble;
