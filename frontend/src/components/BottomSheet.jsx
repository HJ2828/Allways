import { useEffect, useId, useRef } from 'react';
import styles from './BottomSheet.module.css';

// 아래에서 올라오는 시트의 틀 (S-04d "비교할 날 선택 시트" 기준)
// open: 보이기 / onClose: 바깥(어두운 곳)을 누르거나 Esc를 누르면 호출
// title: 시트 제목 / children: 안의 내용 (각 화면에서 채웁니다)
// 시트가 열려 있는 동안 뒤 화면은 스크롤되지 않습니다.
function BottomSheet({
  open,
  onClose,
  title,
  labelledBy,
  slideIn = false,
  children,
}) {
  const titleId = useId();
  const sheetRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sheetRef.current?.focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={`${styles.layer} ${slideIn ? styles.slideIn : ''}`}>
      <div className={styles.dim} onClick={onClose} aria-hidden="true" />
      <div
        ref={sheetRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : labelledBy}
        tabIndex={-1}
      >
        <div className={styles.handle} aria-hidden="true" />
        {title && (
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
        )}
        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}

export default BottomSheet;
