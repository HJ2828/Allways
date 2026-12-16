import { deviceConnection as connection } from '../../ble/connectionCheck.js';
import { useBleDevice } from '../../hooks/useBleDevice.js';
import styles from './BleCheckPage.module.css';

const SIDES = [
  { id: 'left', label: '왼발', names: 'INSOLE-L / CLIP-L' },
  { id: 'right', label: '오른발', names: 'INSOLE-R / CLIP-R' },
];

function statusLabel(status) {
  return {
    idle: '연결 전',
    connecting: '기기 선택 대기',
    connected: '연결됨',
    disconnected: '연결 끊김',
    error: '확인 필요',
  }[status];
}

export default function BleCheckPage() {
  const state = useBleDevice();

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>개발 확인용</p>
        <h1>BLE 연결 확인</h1>
        <p className={styles.description}>
          인솔 또는 라이트 클립을 선택하고 GATT 연결과 IMU 데이터 수신을
          확인합니다.
        </p>
      </header>

      <section className={styles.notice}>
        스탠다드는 <strong>INSOLE-L/R</strong>, 라이트 버전은{' '}
        <strong>CLIP-L/R</strong>를 선택해 주세요. 라이트 버전은 압력센서가
        없고 IMU만 표시됩니다.
      </section>

      <section className={styles.list} aria-label="BLE 연결 상태">
        {SIDES.map((side) => {
          const foot = state[side.id];
          return (
            <article className={styles.card} key={side.id}>
              <div className={styles.cardHeader}>
                <div>
                  <h2>{side.label}</h2>
                  <p>{side.names}</p>
                </div>
                <span className={`${styles.status} ${styles[foot.status]}`}>
                  {statusLabel(foot.status)}
                </span>
              </div>

              <dl className={styles.details}>
                <div><dt>기기</dt><dd>{foot.deviceName ?? '—'}</dd></div>
                <div><dt>실제 좌우</dt><dd>{foot.actualSide ?? '—'}</dd></div>
                <div><dt>패킷 형식</dt><dd>{foot.packetFormat == null ? '—' : `0x${foot.packetFormat.toString(16).padStart(2, '0')}`}</dd></div>
                <div><dt>배터리</dt><dd>{foot.batteryPercent == null ? '—' : `${foot.batteryPercent}%`}</dd></div>
                <div><dt>수신 패킷</dt><dd>{foot.packets}</dd></div>
                <div><dt>수신 주기</dt><dd>{foot.receiveRateHz ? `${foot.receiveRateHz} pkt/s` : '—'}</dd></div>
                <div><dt>순번 / 누락</dt><dd>{foot.lastSequence == null ? '—' : `${foot.lastSequence} / ${foot.lostPackets}`}</dd></div>
                <div><dt>마지막 수신</dt><dd>{foot.lastPacketAt ?? '—'}</dd></div>
              </dl>

              {foot.error && <p className={styles.error}>{foot.error}</p>}
              {foot.packetError && <p className={styles.error}>{foot.packetError}</p>}

              {foot.latestPacket && (
                <div className={styles.packet}>
                  <h3>최신 센서값</h3>
                  <p>수신 시각: {new Date(foot.latestPacket.receivedAtMs).toISOString()}</p>
                  <p>
                    센서 구성:{' '}
                    {foot.latestPacket.kind === 'clip'
                      ? 'IMU만 있음 (라이트 버전)'
                      : '압력 + IMU'}
                  </p>
                  {foot.latestPacket.samples.map((sample, index) => (
                    <div className={styles.sample} key={`${foot.latestPacket.sequence}-${index}`}>
                      <strong>측정값 {index + 1}</strong>
                      {sample.pressure ? (
                        <span>H {sample.pressure.heel} · M1 {sample.pressure.forefootInner} · M5 {sample.pressure.forefootOuter}</span>
                      ) : <span>압력 센서 없음</span>}
                      <span>가속도 {sample.accelerometer.x.toFixed(3)}, {sample.accelerometer.y.toFixed(3)}, {sample.accelerometer.z.toFixed(3)} g</span>
                      <span>자이로 {sample.gyroscope.x.toFixed(2)}, {sample.gyroscope.y.toFixed(2)}, {sample.gyroscope.z.toFixed(2)} dps</span>
                    </div>
                  ))}
                  <details>
                    <summary>최신 Hex 보기</summary>
                    <code>{foot.latestPacket.hex}</code>
                  </details>
                </div>
              )}

              {foot.footState && (
                <div className={styles.analysis}>
                  <h3>발 상태 판정</h3>
                  <div className={styles.analysisGrid}>
                    <div><span>접촉</span><strong>{foot.footState.contactLabel}</strong></div>
                    <div><span>활동</span><strong>{foot.footState.activityLabel}</strong></div>
                    <div><span>자이로 크기</span><strong>{foot.footState.gyroMagnitude.toFixed(1)} dps</strong></div>
                  </div>
                </div>
              )}

              <div className={styles.actions}>
                <button type="button" onClick={() => connection.connect(side.id)} disabled={foot.status === 'connecting' || foot.status === 'connected'}>
                  {foot.status === 'connected' ? '연결됨' : `${side.label} 인솔 연결`}
                </button>
                <button type="button" className={styles.secondary} onClick={() => connection.close(side.id)} disabled={!['connected', 'disconnected', 'error'].includes(foot.status)}>
                  연결 해제
                </button>
              </div>
            </article>
          );
        })}
      </section>

      <p className={styles.footer}>실제 센서값 해석과 게임 연결은 다음 단계에서 진행합니다.</p>
    </main>
  );
}
