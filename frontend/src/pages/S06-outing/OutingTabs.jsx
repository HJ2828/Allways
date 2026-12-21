import { Link } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import Card from '../../components/Card.jsx';
import Button from '../../components/Button.jsx';
import SettingsRow from '../../components/SettingsRow.jsx';
import { Art, OutingNav, PageTitle } from './OutingControls.jsx';
import useTodayActivity from './useTodayActivity.js';
import styles from './OutingViews.module.css';

function MenuRows({ rows, flow }) {
  return <Card className={styles.list}>
    {rows.map(([label, screen]) => <Button key={label} variant="ghost"
      data-pending={!screen} onClick={() => flow.open(screen ?? 'unavailable')}>
      {label}<small>{screen ? '›' : '준비 중'}</small>
    </Button>)}
  </Card>;
}

function Devices({ outing, flow }) {
  const devices = [{ name: outing.insoleName, image: 'insole.svg', status: '연결됨', insole: true }, ...flow.devices];
  return <>
    <Card className={styles.houseBar}><b>우리집</b><small>전체 {devices.length}대</small></Card>
    <h2 className={styles.sectionTitle}>연결된 제품</h2>
    <div className={styles.devices}>
      {devices.map(device => {
        const isAc = !!device.afterArrival;
        const isShoeCare = device.image === 'shoecare.png';
        const target = device.insole ? 'insole-charging' : isAc ? flow.ac : 'unavailable';
        return <Button variant="ghost" key={device.name} className={isShoeCare ? styles.shoeCareRow : undefined} data-pending={target === 'unavailable'} onClick={() => flow.open(target)}>
          {isShoeCare
            ? <div className={styles.shoeCareImage}><Art file={device.image} width={54} height={60} /></div>
            : <Art file={device.image} width={66} height={62} />}
          <span><b>{isAc ? '거실 ' : ''}{device.name}</b><small>{device.status}</small></span>
          <small>{target === 'unavailable' ? '준비 중' : '›'}</small>
        </Button>;
      })}
    </div>
    <Button variant="neutral" className={styles.add} disabled>＋ 제품 추가 · 준비 중</Button>
  </>;
}

function Care({ outing, flow, live }) {
  const { record, notice, observation, reportNotice } = useTodayActivity(live);
  const steps = live ? record?.steps : outing.steps;
  const walkMinutes = live ? record?.walkMinutes : outing.walkMinutes;
  const gaitTitle = live ? observation : outing.care.gaitChange;
  const message = notice ?? reportNotice;
  return <>
    <h2 className={styles.subheading}>우리집 제품 케어</h2>
    <Button variant="ghost" className={styles.careIntro} onClick={() => flow.open('unavailable')}>
      <b>제품 관리</b><small>진단 및 관리 기능은 준비 중이에요.</small><small>스마트 진단 · 제품 케어</small>
    </Button>
    <h2 className={styles.groupTitle}>{outing.insoleName}</h2>
    <Card className={styles.careReport}>
      <Link to={ROUTES.SUMMARY}><strong>오늘의 활동</strong>
        <div className={styles.numbers}>
          <b>{steps == null ? '—' : <>{steps.toLocaleString('ko-KR')} <small>걸음</small></>}</b>
          <b>{walkMinutes == null ? '—' : <>{walkMinutes}<small> 분</small></>}</b>
        </div>
      </Link>
      {live && message && <p role="status">{message}</p>}
      {gaitTitle && <Link to={ROUTES.CHANGE}><b>{gaitTitle}</b><small>오늘의 보행 변화를 확인해 보세요.</small></Link>}
      <Link className={styles.reportLink} to={ROUTES.SUMMARY}>활동 리포트 보기 ›</Link>
    </Card>
    <h2 className={styles.groupTitle}>제품 관리 서비스</h2>
    <MenuRows rows={[[ '에너지 사용량' ],[ '가전 관리 리포트' ],[ '출장 서비스 예약' ]]} flow={flow} />
  </>;
}

function Menu({ flow }) {
  return <>
    <Card className={styles.house}><h2>우리집</h2><small>LG ThinQ</small></Card>
    <h2 className={styles.groupTitle}>제품 사용과 관리</h2>
    <MenuRows rows={[[ '스마트 루틴', flow.routines ],[ '스마트 진단' ],[ '제품 정보와 보증' ],[ '제품 사용설명서' ]]} flow={flow} />
    <h2 className={styles.groupTitle}>제품 및 앱 활용</h2>
    <Card className={styles.list}>
      <Button variant="ghost" onClick={() => flow.open('unavailable')}>LG ALLWays<small>›</small></Button>
      <Button variant="ghost" onClick={() => flow.open('notification-settings')}>알림 설정<small>›</small></Button>
      <Button variant="ghost" data-pending onClick={() => flow.open('unavailable')}>고객지원<small>준비 중</small></Button>
    </Card>
    <p className={styles.menuNote}>일부 기능은 이번 시연에서 제공되지 않아요.</p>
  </>;
}

// 메뉴 > 알림 설정: '이런 제안 받지 않기'로 끈 귀가 제안을 다시 켤 수 있습니다.
function NotificationSettings({ flow }) {
  return <Card className={styles.notificationCard}>
    <SettingsRow title="귀가 제안 알림" description="집에 오기 전에 미리 냉방을 켜자고 알려 드려요."
      checked={flow.suggestionsEnabled} onChange={flow.setSuggestionsEnabled} />
  </Card>;
}

const titles = { devices: '디바이스', care: '케어', menu: '메뉴', 'notification-settings': '알림 설정' };
export default function OutingTabs({ screen, outing, flow, live }) {
  return <main className={styles.page}>
    <PageTitle back={screen === 'notification-settings' ? flow.back : undefined}>{titles[screen]}</PageTitle>
    {screen === 'devices' && <Devices outing={outing} flow={flow} />}
    {screen === 'care' && <Care outing={outing} flow={flow} live={live} />}
    {screen === 'menu' && <Menu flow={flow} />}
    {screen === 'notification-settings' && <NotificationSettings flow={flow} />}
    <OutingNav active={screen === 'notification-settings' ? 'menu' : screen} flow={flow} />
  </main>;
}
