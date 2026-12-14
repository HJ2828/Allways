import { useSyncExternalStore } from 'react';
import { getParticipantContext, subscribeParticipant } from '../api/session.js';
import { Link, useLocation } from 'react-router';
import { ROUTES } from '../app/routes.js';
import { getGameResumePath } from '../hooks/gameResume.js';
import homeIcon from '../assets/icons/nav-home.svg';
import aiIcon from '../assets/icons/nav-ai.svg';
import deviceIcon from '../assets/icons/nav-device.svg';
import Badge from './Badge.jsx';
import styles from './BottomNav.module.css';

const TABS = [
  { label: '홈', to: ROUTES.WALK, icon: homeIcon },
  { label: 'AI분석', to: ROUTES.CHANGE, icon: aiIcon, hasBadge: true },
  { label: '게임', to: ROUTES.GAME },
  { label: '기기', to: ROUTES.DEVICE, icon: deviceIcon },
];

function BottomNav({ badgeCount }) {
  const { pathname, search } = useLocation();
  const resumePath = getGameResumePath();
  const participant = useSyncExternalStore(
    subscribeParticipant,
    getParticipantContext,
  );
  const tabs =
    participant?.participantType === 'visitor'
      ? TABS.filter((tab) => tab.to !== ROUTES.CHANGE)
      : TABS;

  return (
    <nav
      className={styles.nav}
      data-visitor={participant?.participantType === 'visitor'}
      aria-label="하단 탭"
    >
      {tabs.map(({ label, to: tabPath, icon, hasBadge }) => {
        // 하던 게임 화면 안에서 누르면 지금 화면 그대로 (진행이 처음으로 돌아가지 않게)
        let to = tabPath;
        if (tabPath === ROUTES.GAME && resumePath) {
          to = pathname === resumePath ? `${pathname}${search}` : resumePath;
        }
        const isActive =
          pathname === tabPath || pathname.startsWith(`${tabPath}/`);
        return (
          <Link
            key={tabPath}
            to={to}
            onClick={(event) => {
              if (
                (tabPath === ROUTES.CHANGE || tabPath === ROUTES.WALK) &&
                !event.defaultPrevented &&
                event.button === 0 &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
              }
            }}
            aria-current={isActive ? 'page' : undefined}
            className={isActive ? `${styles.tab} ${styles.active}` : styles.tab}
          >
            {icon ? (
              <span
                className={styles.icon}
                style={{ maskImage: `url("${icon}")` }}
                aria-hidden="true"
              />
            ) : (
              <span className={styles.gameIcon} aria-hidden="true">
                <span className={styles.gameCross} />
              </span>
            )}
            <span>{label}</span>
            {hasBadge && badgeCount > 0 && (
              <span className={styles.badge}>
                <Badge type="count" count={badgeCount} />
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export default BottomNav;
