import { useEffect, useId, useRef } from 'react';
import Button from './Button.jsx';
import styles from './ModalDialog.module.css';

// 확인 창 (Figma "Modal Dialog" + 하이파이 "내 기록 모두 지우기 · 확인 창")
// 되돌릴 수 없는 동작을 하기 전에 한 번 더 묻습니다. 버튼은 [취소][확인 동작] 순서입니다.
// open: 보이기
// title: 질문 (24 SemiBold, 가운데)
// description: 결과 안내 (17 굵게, 버건디, 가운데)
// confirmLabel / onConfirm: 확인 동작 버튼 글자와 누를 때 할 일
// confirmDisabled: 확인 동작 버튼을 비활성화
// cancelLabel / onCancel: 취소 버튼. 바깥(어두운 곳)을 누르거나 Esc를 눌러도 onCancel
// tone: 'destructive'(빨강, 기본) | 'primary'(버건디)
// 처음 열리면 실수로 지우지 않도록 [취소]에 초점이 갑니다.
function ModalDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  confirmDisabled = false,
  cancelLabel = '취소',
  onCancel,
  tone = 'destructive',
}) {
  const titleId = useId();
  const descId = useId();
  const cancelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    cancelRef.current?.focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onCancel?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className={styles.layer}>
      <div className={styles.dim} onClick={onCancel} aria-hidden="true" />
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {description && (
          <p id={descId} className={styles.description}>
            {description}
          </p>
        )}
        <div className={styles.actions}>
          <Button
            ref={cancelRef}
            variant="neutral"
            className={styles.action}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'primary' ? 'primary' : 'destructive'}
            className={styles.action}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default ModalDialog;
