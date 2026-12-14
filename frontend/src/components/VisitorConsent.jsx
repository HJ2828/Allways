import { useState } from 'react';
import { signInVisitor } from '../api/session.js';
import AppBar from './AppBar.jsx';
import BottomActions from './BottomActions.jsx';
import Button from './Button.jsx';
import Card from './Card.jsx';
import HeroGradient from './HeroGradient.jsx';
import styles from './SessionGate.module.css';

const consentVersion = import.meta.env.VITE_VISITOR_CONSENT_VERSION;

function VisitorFrame({ title, onBack, children }) {
  return (
    <div className={styles.frame}>
      <HeroGradient variant="morning-light">
        <AppBar title={title} onBack={onBack} />
        <main className={styles.content}>{children}</main>
      </HeroGradient>
    </div>
  );
}

function ConsentForm({ onBack }) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  async function submit() {
    if (busy || failure === 'operator') return;
    setBusy(true);
    setFailure(null);
    try {
      await signInVisitor({
        consentAccepted: true,
        consentVersion,
      });
    } catch (error) {
      const canRetry =
        error.code === 'network_error' || error.code === 'timeout';
      setFailure(canRetry ? 'network' : 'operator');
    } finally {
      setBusy(false);
    }
  }

  return (
    <VisitorFrame
      title="체험 기록 저장 동의"
      onBack={busy ? undefined : onBack}
    >
      <Card>
        <ul className={styles.consentList}>
          <li>
            신발 클립의 움직임 센서로{' '}
            <strong>걸음 수, 걸은 시간, 걷는 빠르기(분당 걸음 수)</strong>와
            걷기 게임 결과를 잽니다. 발바닥 압력은 재지 않습니다.
          </li>
          <li>
            <strong>이름, 연락처, 나이, 위치는 받지 않습니다.</strong> 기록은
            임의 번호(예: V1214-01)로만 저장합니다.
          </li>
          <li>
            기록은 <strong>7일 동안 보관한 뒤 자동으로 지웁니다.</strong> 그
            전에라도 운영자에게 말씀하시면 확인 후 바로 지워 드립니다.
          </li>
          <li>
            체험 기록은 <strong>외부 AI 서비스로 보내지 않습니다.</strong>
          </li>
        </ul>
      </Card>
      {failure && (
        <p className={styles.visitorError} role="alert">
          {failure === 'network'
            ? '연결이 끊겼어요. 다시 시도해 주세요.'
            : '운영자에게 문의해 주세요'}
        </p>
      )}
      <BottomActions>
        <Button
          disabled={busy || failure === 'operator'}
          aria-busy={busy}
          onClick={submit}
        >
          {busy
            ? '등록 중'
            : failure === 'network'
              ? '다시 시도'
              : '동의하고 체험하기'}
        </Button>
      </BottomActions>
    </VisitorFrame>
  );
}

export default function VisitorConsent({
  consentOpen,
  displayId,
  onConsent,
  onBack,
  onHome,
}) {
  if (displayId) {
    return (
      <VisitorFrame title="체험 번호">
        <Card>
          <p className={styles.displayId} role="status">
            {displayId}
          </p>
        </Card>
        <BottomActions>
          <Button onClick={onHome}>홈으로</Button>
        </BottomActions>
      </VisitorFrame>
    );
  }
  if (consentOpen) return <ConsentForm onBack={onBack} />;

  return (
    <VisitorFrame title="ALLWays" onBack={onHome}>
      <BottomActions>
        <Button onClick={onConsent}>체험 시작</Button>
      </BottomActions>
    </VisitorFrame>
  );
}
