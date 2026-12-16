import { useCallback, useEffect, useState } from 'react';
import { ble } from '../../ble/index.js';
import { csvFileName } from '../../ble/csv.js';
import { currentParticipant, flushRecording } from '../../ble/recording.js';
import { exportCsv, listDates, storageEstimate } from '../../ble/store.js';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import { canUploadSteps, clearSyncQueue } from '../../api/syncStatus.js';
import ModalDialog from '../../components/ModalDialog.jsx';
import { STEP_RULES } from '../../ble/config.js';
import { useBle } from '../../hooks/useBle.js';
import { useSyncStatus } from '../../hooks/useSyncStatus.js';
import { useTestMode } from '../../hooks/useTestMode.js';
import { testMode } from '../../ble/testMode.js';
import styles from './BleRawPage.module.css';

// 백 블루투스 개발·시연자 확인용 페이지 (/dev/ble). 실제 서비스 화면이 아닙니다.
// 발마다 기기를 연결하고, 날짜별 원시 CSV를 내려받습니다. 원시 값은 서버로 보내지 않습니다.
// [확인 필요] 아래 문구는 Figma에 없어서 임시로 썼습니다.
const STATUS_TEXT = {
  idle: '아직 연결 전',
  connecting: '연결 중',
  connected: '연결됨',
  reconnecting: '재연결 중',
  disconnected: '끊김',
};
const FEET = [
  { side: 'left', label: '왼발 (INSOLE-L)' },
  { side: 'right', label: '오른발 (INSOLE-R)' },
];

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), {
    href: url,
    download: name,
  });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function BleRawPage() {
  const feet = useBle();
  const sync = useSyncStatus();
  const upload = canUploadSteps();
  const participant = currentParticipant();
  const testOn = useTestMode();
  const support = ble.getSupport();
  const [dates, setDates] = useState([]);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [usage, setUsage] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [queueMessage, setQueueMessage] = useState('');

  const apply = useCallback(([rows, estimate]) => {
    setDates(rows);
    setDate((current) =>
      rows.some((r) => r.date === current) ? current : (rows[0]?.date ?? ''),
    );
    setUsage(estimate);
  }, []);

  const load = useCallback(async () => {
    await flushRecording();
    return [await listDates(), await storageEstimate()];
  }, []);

  const refresh = () =>
    load().then(apply, () => setMessage('저장된 기록을 읽지 못했어요.'));

  useEffect(() => {
    let active = true;
    load().then(
      (result) => active && apply(result),
      () => active && setMessage('저장된 기록을 읽지 못했어요.'),
    );
    return () => {
      active = false;
    };
  }, [load, apply]);

  async function save() {
    setBusy(true);
    setMessage('');
    try {
      await flushRecording();
      const { blob, participant } = await exportCsv(date);
      download(blob, csvFileName(participant ?? currentParticipant(), date));
    } catch {
      setMessage('CSV를 만들지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const mb = (bytes) => (bytes / 1e6).toFixed(1) + 'MB';

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>백 블루투스 확인 · 원시 CSV</h1>
      <label className={styles.testMode}>
        <input
          type="checkbox"
          role="switch"
          checked={testOn}
          onChange={(event) => testMode.set(event.target.checked)}
        />
        <span>시험 모드(서버에 올리지 않음)</span>
      </label>
      {participant !== 'LOCAL' && !testOn && (
        <p role="alert" className={styles.warn}>
          지금 기록은 서버에 올라갑니다 ({participant}). 시험 동작은 시연자
          기록에 섞이니, 시험할 때는 위의 시험 모드를 켜세요.
        </p>
      )}
      {testOn && (
        <p className={styles.note}>
          시험 모드가 켜져 있어요. 연결·걸음 판정·원시 CSV 저장은 그대로이고, 이
          동안의 걸음은 서버로 보내지 않아요. 이미 대기 중인 묶음은 그대로 두고,
          모드를 끄면 다시 보내요.
        </p>
      )}
      {!support.ok && (
        <p role="alert" className={styles.alert}>
          {support.message}
        </p>
      )}
      {FEET.map(({ side, label }) => {
        const foot = feet[side];
        const active = ['connecting', 'connected', 'reconnecting'].includes(
          foot.status,
        );
        return (
          <Card key={side}>
            <b>{label}</b>
            <p className={styles.row}>
              {STATUS_TEXT[foot.status]}
              {foot.info &&
                ` · 배터리 ${foot.info.batteryPercent}% · ${foot.info.sampleRateHz ?? '?'}Hz`}
            </p>
            <p className={styles.note}>
              받은 패킷 {foot.packets}개 · 놓친 샘플 {foot.lostSamples}개
            </p>
            {foot.error && (
              <p role="alert" className={styles.alert}>
                {foot.error}
              </p>
            )}
            {active ? (
              <Button
                variant="secondary"
                size="medium"
                onClick={() => ble.disconnectFoot(side)}
              >
                연결 끊기
              </Button>
            ) : (
              <Button
                size="medium"
                disabled={!support.ok}
                onClick={() => ble.connectFoot(side)}
              >
                {side === 'left' ? '왼발 연결' : '오른발 연결'}
              </Button>
            )}
          </Card>
        );
      })}
      <Card>
        <b>걸음 판정과 서버 전송</b>
        <p className={styles.row}>
          이 폰에서 센 오늘 유효 걸음(시험 모드 포함, 서버 숫자와 다를 수 있음)
          왼발 {sync.steps.left.valid}개 · 오른발 {sync.steps.right.valid}개
        </p>
        <p className={styles.note}>
          유효 걸음은 디딘 시간 {STEP_RULES.stanceMs[0] / 1000}~
          {STEP_RULES.stanceMs[1] / 1000}초, 걸음 주기{' '}
          {STEP_RULES.strideMs[0] / 1000}~{STEP_RULES.strideMs[1] / 1000}초
          (마지막 걸음은 주기를 몰라도 디딘 시간만 맞으면 유효), 짧은 결손만
          있는 걸음이에요. 판정한 걸음 전체는 왼발 {sync.steps.left.total}개 ·
          오른발 {sync.steps.right.total}개예요. 서버로는 시험 모드가 꺼져 있고
          로그인했을 때의 걸음만 올라가요.
        </p>
        <p className={styles.row}>
          보낸 배치 {sync.sent}개 · 대기 중 {sync.pending}개
        </p>
        <p className={styles.note}>
          마지막 업로드{' '}
          {sync.lastUploadAt
            ? new Date(sync.lastUploadAt).toLocaleTimeString('ko-KR', {
                hour12: false,
                timeZone: 'Asia/Seoul',
              })
            : '아직 없음'}
          {sync.rejected > 0 && ` · 서버가 받지 않은 배치 ${sync.rejected}개`}
        </p>
        <Button
          variant="secondary"
          size="medium"
          disabled={sync.pending === 0}
          onClick={() => setConfirmClear(true)}
        >
          업로드 대기열 비우기
        </Button>
        {queueMessage && <p className={styles.note}>{queueMessage}</p>}
        {!upload && (
          <p className={styles.note}>
            로그인한 시연자가 아니거나 서버에 연결되지 않아서, 걸음 수만 세고
            서버로는 보내지 않아요.
          </p>
        )}
        {sync.lastError && upload && (
          <p role="alert" className={styles.alert}>
            마지막 전송에 실패했어요 ({sync.lastError}). 연결이 돌아오면 다시
            보내요.
          </p>
        )}
      </Card>
      <Card>
        <b>날짜별 원시 CSV</b>
        <p className={styles.note}>
          이 기기에만 저장되고 서버로 보내지 않아요. 7일이 지나면 자동으로
          지워져요.
        </p>
        {dates.length === 0 ? (
          <p className={styles.note}>저장된 기록이 아직 없어요.</p>
        ) : (
          <label className={styles.row}>
            날짜
            <select
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={styles.select}
            >
              {dates.map((r) => (
                <option key={r.date} value={r.date}>
                  {r.date} · 샘플 {r.samples.toLocaleString()}개
                </option>
              ))}
            </select>
          </label>
        )}
        <Button size="medium" disabled={!date || busy} onClick={save}>
          CSV 내려받기
        </Button>
        <Button variant="ghost" size="medium" onClick={refresh}>
          목록 새로고침
        </Button>
        {usage && (
          <p className={styles.note}>
            이 기기 저장 공간 {mb(usage.usage)} 사용 (한도 {mb(usage.quota)})
          </p>
        )}
        {message && (
          <p role="alert" className={styles.alert}>
            {message}
          </p>
        )}
      </Card>
      <ModalDialog
        open={confirmClear}
        title={`대기 중인 묶음 ${sync.pending}개를 지울까요?`}
        description={'지운 묶음은 서버에 올라가지 않고\n되돌릴 수 없어요.'}
        confirmLabel="지우기"
        onCancel={() => setConfirmClear(false)}
        onConfirm={async () => {
          setConfirmClear(false);
          const removed = await clearSyncQueue();
          setQueueMessage(`대기 중이던 묶음 ${removed}개를 지웠어요.`);
        }}
      />
    </main>
  );
}
