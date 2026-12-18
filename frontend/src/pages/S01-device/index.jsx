import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  areWalkRecordsCleared,
  clearWalkRecords,
  getDeviceOverview,
} from '../../api/index.js';
import { getParticipantContext, subscribeParticipant } from '../../api/session.js';
import { ONBOARDING_CONNECTION_STATE, ROUTES } from '../../app/routes.js';
import AppBar from '../../components/AppBar.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import InsoleMap from '../../components/InsoleMap.jsx';
import ModalDialog from '../../components/ModalDialog.jsx';
import { useScreenState } from '../../hooks/useScreenState.js';
import ConnectView from './ConnectView.jsx';
import ReconnectView from './ReconnectView.jsx';
import { deviceConnection } from '../../ble/connectionCheck.js';
import { getLiveDeviceOverview } from '../../api/liveDevice.js';
import { useBleDevice } from '../../hooks/useBleDevice.js';
import chargingIcon from '../../assets/icons/charging.svg';
import styles from './DevicePage.module.css';

const RECONNECT_STATES = new Set([
  'reconnect',
  'reconnect-searching',
  'reconnect-done',
  ONBOARDING_CONNECTION_STATE,
  'connect',
]);
const RECONNECT_PHASES = {
  reconnect: 'intro',
  'reconnect-searching': 'searching',
  'reconnect-done': 'done',
  [ONBOARDING_CONNECTION_STATE]: 'intro',
  connect: 'intro',
};
const DEVICE_STATES = [
  'default',
  'S-01b',
  'S-01c-1',
  'S-01c-2',
  ...RECONNECT_STATES,
];

const SENSOR_LABELS = {
  normal: '정상',
  broken: '단선 의심',
  saturated: '포화',
  missing: '연결 없음',
};

function Chevron({ direction = 'right' }) {
  return (
    <span
      className={styles.chevron}
      data-direction={direction}
      aria-hidden="true"
    >
      ›
    </span>
  );
}

function DeviceCard({ side, device }) {
  const label = side === 'left' ? '왼발' : '오른발';
  const statusLabel = {
    recording: '기록 중',
    waiting: '기다리는 중',
    disconnected: '연결 안됨',
  }[device.status];

  return (
    <Card className={styles.deviceCard} aria-label={`${label} 인솔`}>
      <div className={styles.footHeading}>
        <h2 className={styles.footLabel}>{label}</h2>
        {device.charging && (
          <img className={styles.chargingIcon} src={chargingIcon} alt="충전 중" />
        )}
      </div>
      <p className={styles.batteryValue}>
        {device.batteryPercent === null ? '—' : `${device.batteryPercent}%`}
      </p>
      <div
        className={styles.batteryTrack}
        role="progressbar"
        aria-label={`${label} 배터리`}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={device.batteryPercent ?? 0}
      >
        {device.batteryPercent !== null && (
          <span
            className={`${styles.batteryFill} ${styles[device.batteryTone]}`}
            style={{ width: `${device.batteryPercent}%` }}
          />
        )}
      </div>
      <span className={`${styles.deviceStatus} ${styles[device.status]}`}>
        <span className={styles.statusDot} aria-hidden="true" />
        {statusLabel}
      </span>
      <p className={styles.receiveRate}>{device.received}</p>
    </Card>
  );
}

function DetailRow({ children, trailing, expanded, pressed, onClick }) {
  const contents = (
    <>
      <span>{children}</span>
      <span className={styles.detailTrailing}>
        {trailing}
        <Chevron
          direction={
            typeof expanded === 'boolean' ? (expanded ? 'up' : 'down') : 'right'
          }
        />
      </span>
    </>
  );

  return onClick ? (
    <button
      type="button"
      className={styles.detailRow}
      onClick={onClick}
      aria-expanded={expanded}
      aria-pressed={pressed}
    >
      {contents}
    </button>
  ) : (
    <div className={styles.detailRow}>{contents}</div>
  );
}

function SensorPill({ number, status }) {
  return (
    <span className={`${styles.sensorPill} ${styles[`sensor-${status}`]}`}>
      <span aria-hidden="true">{['①', '②', '③'][number - 1]}</span>
      {SENSOR_LABELS[status]}
    </span>
  );
}

function SensorDetails({ sensors, disconnected = false }) {
  if (disconnected) {
    return (
      <div className={styles.noSensors}>
        <p>연결 없음</p>
      </div>
    );
  }

  return (
    <div className={styles.sensorDetails}>
      <div className={styles.sensorColumn}>
        {sensors.left.map((status, index) => (
          <SensorPill
            key={`left-${index}`}
            number={index + 1}
            status={status}
          />
        ))}
      </div>
      <div
        className={styles.sensorMap}
        role="img"
        aria-label="양발의 센서 위치"
      >
        <InsoleMap
          sensorStatus={sensors}
          showLabels={false}
          legend={false}
          className={styles.insoleMap}
        />
      </div>
      <div className={styles.sensorColumn}>
        {sensors.right.map((status, index) => (
          <SensorPill
            key={`right-${index}`}
            number={index + 1}
            status={status}
          />
        ))}
      </div>
    </div>
  );
}

function LightSensorDetails() {
  return (
    <div className={styles.noSensors}>
      <p>라이트 버전은 확인할 수 없어요.</p>
    </div>
  );
}

function DeviceDashboard({ data, state, setScreenState }) {
  const navigate = useNavigate();
  const participant = useSyncExternalStore(subscribeParticipant, getParticipantContext);
  const disconnected = data.kind === 'disconnected';
  const [expanded, setExpanded] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [recordsCleared, setRecordsCleared] = useState(areWalkRecordsCleared);

  const connect = () => setScreenState('connect');
  const disconnect = async () => {
    await deviceConnection.disconnectAll();
    setScreenState('S-01c-2');
  };

  const screen = (
    <>
      <AppBar title="기기" />
      <main
        className={`${styles.content} ${disconnected ? styles.disconnectedContent : ''}`}
      >
        <p className={styles.headline}>{data.title}</p>
        <div className={styles.deviceGrid}>
          <DeviceCard side="left" device={data.left} />
          <DeviceCard side="right" device={data.right} />
        </div>

        <DetailRow onClick={() => navigate(ROUTES.OUTING)}>
          ThinQ 연동하기
        </DetailRow>

        <section
          className={`${styles.sensorSection} ${expanded ? styles.expanded : ''}`}
        >
          <DetailRow
            trailing={data.sensorSummary}
            expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            센서별 상태
          </DetailRow>
          {expanded && (
            <div className={styles.sensorPanel}>
              {disconnected ? (
                <SensorDetails disconnected />
              ) : data.sensorStatusAvailable === false ? (
                <LightSensorDetails />
              ) : (
                <>
                  <SensorDetails sensors={data.sensorDetails} />
                  <Button
                    variant="ghost"
                    size="medium"
                    className={styles.thinqHint}
                  >
                    ThinQ 진단하기
                  </Button>
                </>
              )}
            </div>
          )}
        </section>
        <p className={styles.lastReceived}>마지막 수신 {data.lastReceivedAt}</p>

        {!disconnected && (
          <div className={styles.settingsRows}>
            {participant?.participantType !== 'visitor' && (
              <Link
                className={styles.detailRow}
                to={`${ROUTES.CALIBRATION}?mode=sensitivity`}
              >
                <span>감도 보정하기</span>
                <Chevron />
              </Link>
            )}
            <Link
              className={styles.detailRow}
              to={ROUTES.MY_WALK}
              state={{ returnTo: ROUTES.DEVICE }}
            >
              <span>내 걸음 다시 만들기</span>
              <Chevron />
            </Link>
            {/* Figma "S-01a 기기 상태 · 가족과 나누기 추가안" — S-10a로 이동 */}
            {state !== 'S-01b' && (
              <Link className={styles.detailRow} to={ROUTES.FAMILY}>
                <span>가족과 나누기</span>
                <Chevron />
              </Link>
            )}
            <DetailRow onClick={() => setDeleteOpen(true)}>
              {recordsCleared ? '내 기록 삭제 완료' : '내 기록 지우기'}
            </DetailRow>
          </div>
        )}

        {!disconnected && (
          <p className={styles.disclaimer}>
            이 제품은 의료기기가 아니며, 평소 걸음과 달라진 점을 알려 드립니다.
          </p>
        )}
      </main>
      <ModalDialog
        open={deleteOpen}
        title="내 기록을 모두 지울까요?"
        description={'기록과 평소 걸음 기준이\n모두 지워지고 되돌릴 수 없어요'}
        confirmLabel="지우기"
        confirmDisabled
        onConfirm={() => {
          clearWalkRecords();
          setRecordsCleared(true);
          setDeleteOpen(false);
          navigate(ROUTES.ONBOARDING);
        }}
        onCancel={() => setDeleteOpen(false)}
      />
      <div className={styles.actions}>
        {disconnected ? (
          <Button onClick={connect}>연결 하기</Button>
        ) : (
          <>
            <Button
              variant="secondary"
              className={styles.neutralButton}
              onClick={() => setScreenState('reconnect')}
            >
              다시 연결
            </Button>
            <Button
              variant="secondary"
              className={styles.neutralButton}
              onClick={disconnect}
            >
              연결 끊기
            </Button>
          </>
        )}
      </div>
    </>
  );

  return (
    <div className={styles.page}>
      <HeroGradient variant="morning-light">{screen}</HeroGradient>
    </div>
  );
}

function DevicePage() {
  const requested = useScreenState();
  const state = DEVICE_STATES.includes(requested) ? requested : 'default';
  const [, setSearchParams] = useSearchParams();
  const [result, setResult] = useState({
    status: 'loading',
    data: null,
    state: null,
  });
  const ble = useBleDevice();
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (state === 'S-01c-1' || RECONNECT_STATES.has(state)) return undefined;
    let active = true;
    getDeviceOverview(state === 'S-01c-2' ? 'disconnected' : state)
      .then((data) => {
        if (active) setResult({ status: 'ready', data, state });
      })
      .catch((error) => {
        if (import.meta.env.DEV)
          console.warn('[S-01] 기기 정보를 받지 못했어요', error);
        if (active) setResult({ status: 'error', data: null });
      });
    return () => {
      active = false;
    };
  }, [state]);

  const setScreenState = (nextState) =>
    setSearchParams(nextState === 'default' ? {} : { state: nextState }, {
      replace: true,
    });

  // S-01c-1 연결 전: 깔창 연결 화면 (ConnectView, 양민주). 연결되면 S-12 내 걸음 만들기로 이어집니다.
  if (state === 'S-01c-1') return <ConnectView />;
  if (RECONNECT_STATES.has(state)) {
    return (
      <ReconnectView
        key={state}
        initialPhase={RECONNECT_PHASES[state]}
        continueToMyWalk={state === ONBOARDING_CONNECTION_STATE}
        autoReconnect={state !== ONBOARDING_CONNECTION_STATE && state !== 'connect'}
      />
    );
  }

  if (state === 'default' || state === 'S-01c-2') {
    return (
      <DeviceDashboard
        data={getLiveDeviceOverview(ble, nowMs)}
        state={state}
        setScreenState={setScreenState}
      />
    );
  }
  if (result.status !== 'ready' || result.state !== state) return null;

  return (
    <DeviceDashboard
      key={state}
      data={result.data}
      state={state}
      setScreenState={setScreenState}
    />
  );
}

export default DevicePage;
