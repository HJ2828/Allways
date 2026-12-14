import { useSyncExternalStore } from 'react';
import { Link, useResolvedPath } from 'react-router';
import { getParticipantContext, subscribeParticipant } from '../api/session.js';
import { isVisitorLocation } from '../app/visitorRoutes.js';
import styles from './LinkCard.module.css';

// 다른 화면으로 가는 카드 (S-03 "오늘 요약", "센서 보정")
// to: 이동할 경로 (app/routes.js의 ROUTES 상수를 넘깁니다)
// title: 제목 (검정 20) / description: 아래 설명 한 줄
function LinkCard({ to, title, description }) {
  const participant = useSyncExternalStore(
    subscribeParticipant,
    getParticipantContext,
  );
  const destination = useResolvedPath(to);
  if (
    participant?.participantType === 'visitor' &&
    !isVisitorLocation(destination)
  )
    return null;

  return (
    <Link to={to} className={styles.card}>
      <span className={styles.head}>
        <span className={styles.title}>{title}</span>
        <span className={styles.chevron} aria-hidden="true">
          ›
        </span>
      </span>
      {description && <span className={styles.description}>{description}</span>}
    </Link>
  );
}

export default LinkCard;
