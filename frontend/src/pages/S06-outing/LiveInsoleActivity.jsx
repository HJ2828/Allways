import { Link } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import { useBleDevice } from '../../hooks/useBleDevice.js';
import useTodayActivity from './useTodayActivity.js';
import styles from './OutingDefault.module.css';

export default function LiveInsoleActivity({ outingStatus, showReport }) {
  const { left, right } = useBleDevice();
  const leftConnected = left.status === 'connected';
  const rightConnected = right.status === 'connected';
  const connection = leftConnected && rightConnected
    ? '양쪽 연결됨'
    : leftConnected || rightConnected ? '한쪽 연결됨' : '연결 안됨';
  const { record, notice, comparison, observation, reportNotice } = useTodayActivity();
  const message = notice ?? (showReport ? reportNotice : null);

  return <>
    <p className={styles.accent} data-disconnected={!leftConnected && !rightConnected}>
      <span aria-hidden="true">● </span>
      {[connection, ...outingStatus].filter(Boolean).join(' · ')}
    </p>
    <dl>
      <div><dt>오늘 걸음</dt><dd>{record ? <>{record.steps.toLocaleString('ko-KR')} <small>걸음</small></> : '—'}</dd></div>
      <div><dt>걸은 시간</dt><dd>{record?.walkMinutes != null ? <>{record.walkMinutes} <small>분</small></> : '—'}</dd></div>
    </dl>
    {message && <p className={styles.summary} role="status">{message}</p>}
    {showReport && comparison && <p className={styles.summary}>{comparison}</p>}
    {showReport && observation && <Link className={styles.gaitChange} to={ROUTES.CHANGE}>{observation}</Link>}
  </>;
}
