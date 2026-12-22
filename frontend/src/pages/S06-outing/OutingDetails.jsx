import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import OutingSheet from './OutingSheet.jsx';
import { Art, PageTitle, RoutineTiles } from './OutingControls.jsx';
import styles from './OutingViews.module.css';

function setting(outing) {
  return `${outing.approval.mode} · ${outing.suggestion.temperature}°C`;
}

export function AirConditionerSheet({ outing, flow }) {
  const pending = flow.offer === 'approved';
  const cooling = flow.ac === 'ac-cooling';
  const temperature = outing.suggestion.temperature;
  const status = cooling ? '냉방 중' : pending ? '도착 전 실행 예정' : '꺼짐';
  const description = cooling ? (flow.running || flow.offer === 'arrived' ? '승인한 대로 작동 중이에요.' : '현재 냉방 중이에요.') : pending ? '현재 꺼짐 · 예약 승인됨' : '현재 전원이 꺼져 있어요.';
  const detail = cooling ? `설정 온도 · ${temperature}°C` : pending ? setting(outing) : '예약된 동작 없음';
  return <OutingSheet className={styles.sheet} title="거실 에어컨" onClose={flow.back}>
      <Button variant="ghost" className={styles.cross} aria-label="닫기" onClick={flow.back}>×</Button>
      <Card className={styles.acCard}>
        <small>현재 상태</small><h3>{status}</h3><p>{description}</p>
        <strong>{detail}</strong><Art file="ac.png" width={130} height={150} />
      </Card>
      <Button className={styles.primary} onClick={pending ? () => flow.open('reservation') : flow.back}>
        {pending ? '예약 보기' : '닫기'}
      </Button>
  </OutingSheet>;
}

export function Routines({ outing, flow, onReturnMode }) {
  const scheduled = flow.offer === 'approved';
  return <main className={styles.page}>
    <PageTitle back={flow.back}>스마트 루틴</PageTitle>
    <h2 className={styles.subheading}>나의 루틴</h2><RoutineTiles flow={flow} onReturnMode={onReturnMode} />
    <h2 className={styles.bookingHeading}>이번 귀가 예약</h2>
    {scheduled ? <Card className={styles.booking}>
      <div className={styles.bookingDevice}>
        <Art file="ac.png" width={68} height={96} />
        <div><h3>거실 에어컨</h3><strong>{setting(outing)}</strong><small>도착 전 실행 예정</small></div>
        <span className={styles.tag}>예약됨</span>
      </div>
      <Button className={styles.primary} onClick={() => flow.open('reservation')}>예약 보기</Button>
      <Button variant="ghost" className={styles.cancelText} onClick={() => flow.showState('routines-empty', 'cancelled')}>실행 취소</Button>
    </Card> : <Card className={styles.empty}><h3>예약된 동작이 없어요</h3>
      <p>맞춤 제안을 승인하면 이곳에서<br />예약을 확인할 수 있어요.</p></Card>}
    <div className={styles.bottomAction}><Button className={scheduled ? styles.secondary : styles.primary} onClick={() => flow.showState(flow.home)}>홈으로</Button></div>
  </main>;
}

export function Reservation({ outing, flow }) {
  const { running } = flow;
  return <main className={`${styles.page} ${styles.reservationPage}`}>
    <PageTitle back={flow.back}>예약 상세</PageTitle>
    <Card className={styles.reservationStatus}><strong>● {running ? (flow.ac === 'ac-cooling' ? '냉방 중' : '실행 완료') : outing.approval.schedule}</strong>
      <h2>귀가 준비</h2><small>{running ? (flow.ac === 'ac-cooling' ? '승인한 대로 작동 중이에요.' : '냉방 실행 후 전원을 껐어요.') : '도착 전에 에어컨을 켤 예정이에요.'}</small></Card>
    <h2 className={styles.sectionTitle}>실행할 제품</h2>
    <Card className={styles.product}>
      <Art file="ac.png" width={72} height={120} /><div>
        <small>{outing.approval.room}</small><h3>에어컨</h3><small>{flow.ac === 'ac-cooling' ? '냉방 중' : '현재 꺼짐'}</small>
        <div className={styles.pair}><small>실행 설정</small><strong>{setting(outing)}</strong></div>
      </div>
    </Card>
    <h2 className={styles.sectionTitle}>실행 조건</h2>
    <Card className={styles.conditions}>
      <div className={styles.pair}><small>실행 시점</small><b>집에 도착하기 전</b></div>
      <div className={styles.pair}><small>예약 방식</small><b>{outing.insoleName} 맞춤 제안</b></div>
      <small>사용자 승인 완료</small>
    </Card>
    <Button variant="neutral" className={styles.settings} disabled>예약 설정 변경<small>준비 중</small></Button>
    <div className={styles.reservationActions}>
      <Button variant="neutral" className={styles.secondary} disabled={running} onClick={() => flow.showState('routines-empty', 'cancelled')}>실행 취소</Button>
      <Button className={styles.primary} onClick={flow.back}>확인</Button>
    </div>
  </main>;
}
