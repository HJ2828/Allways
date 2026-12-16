import { Outlet, useLocation } from 'react-router';
import BottomNav from '../components/BottomNav.jsx';
import TestModeBanner from '../components/TestModeBanner.jsx';
import { ROUTES_WITH_BOTTOM_NAV } from './routes.js';
import styles from './AppLayout.module.css';

// 폰 화면 틀. 최대 너비 430px로 가운데에 두고, 하단 탭이 있는 화면에서만 탭을 보여줍니다.
function AppLayout() {
  const { pathname } = useLocation();
  const hasBottomNav = ROUTES_WITH_BOTTOM_NAV.includes(pathname);

  return (
    <div className={styles.backdrop}>
      <TestModeBanner />
      <div
        className={
          hasBottomNav ? `${styles.frame} ${styles.withNav}` : styles.frame
        }
      >
        <Outlet />
      </div>
      {hasBottomNav && <BottomNav />}
    </div>
  );
}

export default AppLayout;
