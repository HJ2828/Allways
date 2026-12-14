import backIcon from '../assets/icons/back.svg?raw';
import closeIcon from '../assets/icons/close.svg?raw';
import styles from './AppBar.module.css';

// 색을 tokens.css 변수로 칠하려고 그림의 색을 currentColor로 바꿉니다.
const toCurrentColor = (svg) => svg.replace(/#[0-9a-fA-F]{6}/g, 'currentColor');
const BACK = toCurrentColor(backIcon);
const CLOSE = toCurrentColor(closeIcon);

// 상단 바 (Figma 컴포넌트 "App Bar"). 배경이 투명해서 아래 그라데이션이 보입니다.
// title: 화면 제목
// onBack: 있으면 왼쪽에 뒤로 가기 버튼 (S-12-1 BackBtn)
// onClose: 있으면 오른쪽에 닫기 버튼 (S-12-0 CloseBtn)
// right: 오른쪽 보조 요소. onClose와 함께 쓰면 닫기 버튼 왼쪽에 놓입니다.
function AppBar({ title, onBack, onClose, right }) {
  return (
    <header className={styles.bar}>
      {onBack && (
        <button
          type="button"
          className={`${styles.iconButton} ${styles.back}`}
          onClick={onBack}
          aria-label="뒤로 가기"
        >
          <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: BACK }} />
        </button>
      )}
      <h1 className={styles.title}>{title}</h1>
      {(right || onClose) && (
        <div className={styles.right}>
          {right}
          {onClose && (
            <button
              type="button"
              className={`${styles.iconButton} ${styles.close}`}
              onClick={onClose}
              aria-label="닫기"
            >
              <span
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: CLOSE }}
              />
            </button>
          )}
        </div>
      )}
    </header>
  );
}

export default AppBar;
