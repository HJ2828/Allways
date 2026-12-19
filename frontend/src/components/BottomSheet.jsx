import { useEffect, useId, useRef } from 'react';
import styles from './BottomSheet.module.css';

const DISMISS_DISTANCE = 64;

// 아래에서 올라오는 시트의 틀 (S-04d "비교할 날 선택 시트" 기준)
// open: 보이기 / onClose: 바깥(어두운 곳)을 누르거나 Esc를 누르면 호출
// title: 시트 제목 / children: 안의 내용 (각 화면에서 채웁니다)
// 시트가 열려 있는 동안 뒤 화면은 스크롤되지 않습니다.
function BottomSheet({
  open,
  onClose,
  onDragClose = onClose,
  title,
  labelledBy,
  slideIn = false,
  children,
}) {
  const titleId = useId();
  const sheetRef = useRef(null);
  const dragStart = useRef(null);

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

  function beginDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    sheetRef.current.dataset.dragging = 'true';
  }

  function clearDrag(event) {
    if (dragStart.current?.id !== event.pointerId) return;
    dragStart.current = null;
    const sheet = sheetRef.current;
    if (!sheet) return;
    delete sheet.dataset.dragging;
    sheet.style.removeProperty('--sheet-drag-offset');
  }

  function trackDrag(event) {
    const start = dragStart.current;
    if (start?.id !== event.pointerId) return;
    const down = event.clientY - start.y;
    const distance = down > Math.abs(event.clientX - start.x) ? down : 0;
    if (event.type === 'pointerup') {
      clearDrag(event);
      if (distance >= DISMISS_DISTANCE) onDragClose?.();
    } else {
      sheetRef.current.style.setProperty('--sheet-drag-offset', `${distance}px`);
    }
  }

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
        <div
          className={styles.handle}
          aria-hidden="true"
          data-draggable={onDragClose ? 'true' : undefined}
          onPointerDown={onDragClose ? beginDrag : undefined}
          onPointerMove={trackDrag}
          onPointerUp={trackDrag}
          onPointerCancel={clearDrag}
          onLostPointerCapture={clearDrag}
        />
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
