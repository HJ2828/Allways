import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import ScreenPlaceholder from '../../app/ScreenPlaceholder.jsx';
import { ROUTES } from '../../app/routes.js';
import { Art, OutingNav, RoutineTiles, Unavailable } from './OutingControls.jsx';
import { AirConditionerSheet, Routines, Reservation } from './OutingDetails.jsx';
import Notifications from './Notifications.jsx';
import notificationDetail from './notificationDetail.js';
import OutingTabs from './OutingTabs.jsx';
import Card from '../../components/Card.jsx';
import Button from '../../components/Button.jsx';
import OutingSheet from './OutingSheet.jsx';
import OutingApproved from './OutingApproved.jsx';
import DemoRestartButton from './DemoRestartButton.jsx';
import ArrivalNotification from './ArrivalNotification.jsx';
import useOutingFlow from './useOutingFlow.js';
import InsoleCharging from './InsoleCharging.jsx';
import LiveInsoleActivity from './LiveInsoleActivity.jsx';
import styles from './OutingDefault.module.css';

function DeviceCard({ device, onOpen, onToggle, powerRevealKey }) {
  const [revealPower, setRevealPower] = useState(() => Boolean(
    powerRevealKey && !sessionStorage.getItem(powerRevealKey),
  ));
  useEffect(() => {
    if (!revealPower || !powerRevealKey) return;
    sessionStorage.setItem(powerRevealKey, 'true');
    const timer = window.setTimeout(() => setRevealPower(false), 850);
    return () => window.clearTimeout(timer);
  }, [revealPower, powerRevealKey]);
  const revealing = revealPower && device.on;
  const imageSizes = { 'ac.png': [72, 80, 5], 'purifier.png': [72, 80, 5], 'tv.png': [100, 68, 12], 'shoecare.png': [72, 80, 5] };
  const [width, height, top] = imageSizes[device.image];
  return <Card as="li" className={`${styles.device} ${revealing ? styles.powerCardReveal : ''}`}>
    <span style={{ position: 'absolute', top }}><Art file={device.image} width={width} height={height} /></span>
    <Button variant="ghost" className={`${styles.power} ${revealing ? styles.powerReveal : ''}`} aria-label={`${device.name} 전원`} aria-pressed={device.on} onClick={onToggle}>
      {revealing ? <>
        <span className={styles.offLayer}><Art file="power-off-bg.svg" width={27} /><Art file="power.svg" width={13} /></span>
        <span className={styles.onLayer}><Art file="power-on-bg.svg" width={27} /><Art file="power1.svg" width={13} /></span>
      </> : <>
        <Art file={device.on ? 'power-on-bg.svg' : 'power-off-bg.svg'} width={27} />
        <Art file={device.on ? 'power1.svg' : 'power.svg'} width={13} />
      </>}
    </Button>
    <Button variant="ghost" className={styles.cardAction} aria-label={device.name + ' · ' + device.status} onClick={onOpen} />
    <strong>{device.name}</strong><small className={`${device.on ? styles.accent : ''} ${revealing ? styles.coolingReveal : ''}`}>{device.status}</small>
  </Card>;
}

function NotificationPullArea({ onPull, children }) {
  const start = useRef(null);
  const suppressClick = useRef(false);

  function begin(event) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if (!onPull || event.clientY > 58 || event.target.closest('aside[role="status"]')) return;
    start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    // 짧은 클릭을 보존하기 위해 누른 버튼에서 포인터를 캡처합니다.
    (event.target.closest('button') ?? event.target).setPointerCapture(event.pointerId);
  }

  function track(event) {
    const origin = start.current;
    if (!origin || origin.id !== event.pointerId) return;
    const down = event.clientY - origin.y;
    const across = Math.abs(event.clientX - origin.x);
    if (Math.max(across, Math.abs(down)) > 8) suppressClick.current = true;
    if (down < 48 || down <= across) return;
    start.current = null;
    onPull?.();
  }

  function end(event) {
    if (start.current?.id === event.pointerId) start.current = null;
  }

  function blockDragClick(event) {
    if (suppressClick.current && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return <div className={styles.outing} data-pull={Boolean(onPull)}
    onPointerDown={begin} onPointerMove={track} onPointerUp={end}
    onPointerCancel={end} onLostPointerCapture={end} onClickCapture={blockDragClick}
    onDragStart={event => { if (start.current) event.preventDefault(); }}>{children}</div>;
}

function Home({ outing, flow, state, activityOwner, onReturnMode }) {
  const navigate = useNavigate();
  const { offer, showState } = flow;
  const noAction = state === 'arrival-no-action';
  const cooling = state === 'arrival-summary';
  const arrived = cooling || noAction;
  const suggesting = state === 'suggestion';
  const returning = state === 'pre-arrival' || suggesting;
  const travelStatus = returning ? '귀가 중' : '외출 중';
  const approvalStatus = state === 'pre-arrival' && {
    approved: outing.approval.status,
    cancelled: outing.approval.cancelledStatus,
  }[offer];
  const alreadyCooling = flow.ac === 'ac-cooling';
  return <main className={arrived ? `${styles.home} ${styles.arrived}` : styles.home}>
    <div inert={suggesting}>
    <header><h1><Button variant="ghost" className={styles.titleButton} onClick={() => flow.open('unavailable')}>우리집 <Art file="down.svg" width={14} /></Button></h1>
      <span className={styles.tools}>
        {[['plus', '제품 추가'], ['search', '검색']].map(([icon, label]) => <Button key={icon} variant="ghost" className={styles.bell} aria-label={label} onClick={() => flow.open('unavailable')}><Art file={icon + '.svg'} width={24} /></Button>)}
        <Button variant="ghost" className={styles.bell} aria-label={flow.unread ? '알림 · 읽지 않음' : '알림'}
          data-unread={flow.unread} onClick={flow.openInbox}><Art file="bell.svg" width={24} /></Button>
      </span>
    </header>
    <Card className={styles.activity}>
      <Button variant="ghost" className={styles.cardAction} aria-label={outing.insoleName + ' 오늘의 걸음'} onClick={() => navigate(ROUTES.WALK)} />
      <h2>{outing.insoleName} <Art file="right.svg" width={13} /></h2>
      {activityOwner ? <LiveInsoleActivity key={activityOwner} showReport={arrived} outingStatus={[
        returning && travelStatus,
        cooling && outing.arrival.routineStatus,
        approvalStatus,
      ]} /> : <>
        <p className={styles.accent}>● 연결됨
          {arrived
            ? !noAction && <> · {outing.arrival.routineStatus}</>
            : <> · {travelStatus}</>}
          {approvalStatus && <> · {approvalStatus}</>}
        </p>
        <dl><div><dt>오늘 걸음</dt><dd>{outing.steps.toLocaleString('ko-KR')} <small>걸음</small></dd></div>
          <div><dt>걸은 시간</dt><dd>{outing.walkMinutes} <small>분</small></dd></div></dl>
        <p className={styles.summary}>{arrived
          ? `평소보다 ${outing.suggestion.extraSteps.toLocaleString('ko-KR')}걸음 더 걸었어요.`
          : `${returning ? '집으로 돌아가는 중' : '외출 활동 중'} · 분당 ${outing.stepsPerMinute}걸음`}</p>
        {arrived && <Link className={styles.gaitChange} to={ROUTES.CHANGE}>{outing.arrival.gaitChange}</Link>}
      </>}
    </Card>
    <section className={styles.routines}><h2><Button variant="ghost" className={styles.routineLink} onClick={() => flow.open(flow.routines)}>스마트 루틴 ›</Button></h2>
      <RoutineTiles flow={flow} onReturnMode={onReturnMode} />
    </section>
    <section className={styles.devices}><h2>즐겨 찾는 제품</h2>
      <ul className={styles.grid}>{flow.devices.map(device =>
        <DeviceCard key={device.name} device={device} onToggle={() => flow.togglePower(device)}
          powerRevealKey={device.afterArrival && device.on ? flow.powerRevealKey : null}
          onOpen={() => flow.open(device.afterArrival ? flow.ac : 'unavailable')} />
      )}</ul>
    </section>
    {state === 'pre-arrival' && offer === 'approved' &&
      <Button className={styles.demoArrival} variant="neutral" size="medium" onClick={flow.executeCooling}>
        도착 전 냉방 실행 · 시연용
      </Button>}
    <OutingNav active="home" flow={flow} />
    </div>
    {suggesting && <OutingSheet className={styles.suggestion} title="ThinQ 맞춤 제안" onClose={flow.back}>
        <Button variant="ghost" className={styles.close} aria-label="닫기" onClick={flow.back}>×</Button>
        <h3>{alreadyCooling ? outing.notification.alreadyCooling[0] : <>도착 전에 에어컨을<br />켜 둘까요?</>}</h3>
        {alreadyCooling
          ? <p>{outing.notification.alreadyCooling[1]}</p>
          : !activityOwner && <p>{`오늘 평소보다 ${outing.suggestion.extraSteps.toLocaleString('ko-KR')}걸음 더 걸으셨어요.`}</p>}
        <Card className={styles.offer}>
          <small>거실</small><strong>에어컨</strong><span>현재 상태 · {flow.ac === 'ac-cooling' ? '냉방 중' : '꺼짐'}</span>
          <b>{alreadyCooling ? '현재 설정' : '실행 설정'} · 냉방 {outing.suggestion.temperature}°C</b>
          <Art file="ac.png" width={101} height={120} />
        </Card>
        {alreadyCooling ? <div className={styles.confirmCooling}><Button onClick={flow.back}>확인</Button></div> : <>
        <div className={styles.condition}><b>예상 도착까지 약 {flow.minutesToArrival}분</b>
          <small>승인한 경우에만 도착 전에 실행해요.</small></div>
        <div className={styles.offerActions}>
          <Button variant="neutral" onClick={flow.back}>나중에</Button>
          <Button onClick={() => showState('approved', 'approved')}>켜 주세요</Button>
        </div>
        <Button variant="ghost" className={styles.optOut} onClick={flow.optOut}>이런 제안 받지 않기</Button>
        </>}
    </OutingSheet>}
  </main>;
}

export default function OutingDefault({ outing, activityOwner }) {
  const flow = useOutingFlow(outing, Boolean(activityOwner));
  const { key: screenKey } = useLocation();
  const [recalledOn, setRecalledOn] = useState(null);
  if (flow.state === 'insole-charging') {
    return <div className={styles.outing}><InsoleCharging charging={outing.charging} live={Boolean(activityOwner)} onBack={() => {
      if (flow.parent === 'devices') flow.back();
      else flow.open('devices');
    }} /></div>;
  }
  if (flow.state === 'walk-preview') return <div className={`${styles.outing} ${styles.walkPreview}`}>
    <ScreenPlaceholder screenId="S-03" screenName="오늘의 걸음" />
    <DemoRestartButton onRestart={flow.restartDemo} />
  </div>;
  const popup = flow.state === 'unavailable';
  const canRecall = !popup && !flow.state.startsWith('notifications-') &&
    ((!activityOwner && flow.state === 'default') ||
      (flow.hasNotification && !['muted', 'arrived-after-mute'].includes(flow.offer)));
  const automatic = flow.automaticBanner;
  const detail = notificationDetail(flow, outing.notification);
  function pullNotification() {
    if (!activityOwner && flow.state === 'default') flow.beginReturn();
    else setRecalledOn(screenKey);
  }
  function selectReturnMode() {
    if (flow.home === 'default') flow.beginReturn();
    else if (canRecall) setRecalledOn(screenKey);
  }
  function dismissBanner() {
    setRecalledOn(null);
    if (automatic) flow.dismissBanner();
  }
  function openBanner() {
    setRecalledOn(null);
    const target = detail.target ?? flow.inbox;
    flow.openNotificationAction(target);
  }
  const screen = popup ? flow.parent : flow.state;
  const sheet = screen.startsWith('ac-');
  const underlying = sheet ? flow.parent : screen;
  let content;
  if (['devices', 'care', 'menu', 'notification-settings'].includes(underlying)) {
    content = <OutingTabs key={activityOwner} screen={underlying} outing={outing} flow={flow} live={Boolean(activityOwner)} />;
  } else if (screen.startsWith('notifications-')) {
    content = <Notifications notification={outing.notification} detail={detail} flow={flow} />;
  } else if (screen.startsWith('routines-')) {
    content = <Routines outing={outing} flow={flow} onReturnMode={selectReturnMode} />;
  } else if (screen === 'reservation') {
    content = <Reservation outing={outing} flow={flow} />;
  } else if (screen === 'approved') {
    content = <OutingApproved approval={outing.approval} cooling={flow.ac === 'ac-cooling'} temperature={outing.suggestion.temperature}
      onBack={() => flow.showState(flow.home)} onCancel={() => flow.showState('pre-arrival', 'cancelled')} onHome={flow.finishDemo} />;
  } else {
    const home = screen === 'suggestion' ? screen : flow.home;
    content = <Home state={home} flow={flow} outing={outing} activityOwner={activityOwner} onReturnMode={selectReturnMode} />;
  }
  return <NotificationPullArea onPull={canRecall ? pullNotification : undefined}>
    <div inert={popup || sheet}>{content}</div>
    {sheet && <AirConditionerSheet outing={outing} flow={flow} />}
    {popup ? <Unavailable close={flow.back}><DemoRestartButton onRestart={flow.restartDemo} /></Unavailable>
      : <DemoRestartButton onRestart={flow.restartDemo} />}
    {(automatic || (canRecall && recalledOn === screenKey)) &&
      <ArrivalNotification
        notification={detail}
        action={detail.label ? `눌러서 ${detail.label}` : '눌러서 알림 보기'}
        onOpen={openBanner} onDismiss={dismissBanner} />}
  </NotificationPullArea>;
}
