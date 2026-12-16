import { useState, useSyncExternalStore } from 'react';
import {
  getParticipantContext,
  signInTester,
  subscribeParticipant,
} from '../api/session.js';
import { liveApiEnabled } from '../api/transport.js';
import AppBar from './AppBar.jsx';
import Button from './Button.jsx';
import HeroGradient from './HeroGradient.jsx';
import styles from './SessionGate.module.css';

export default function SessionGate({
  children,
  onVisitorStart,
  onSignIn,
  requiresAuth = false,
  authSubtitle,
}) {
  const participant = useSyncExternalStore(
    subscribeParticipant,
    getParticipantContext,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if ((!requiresAuth && !liveApiEnabled) || participant) return children;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const inputs = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      await signInTester(inputs.get('email'), inputs.get('password'));
      onSignIn?.();
    } catch (error) {
      setMessage(
        error.code === 'invalid_credentials' ||
          [400, 401].includes(error.status)
          ? '이메일과 비밀번호를 다시 확인해 주세요.'
          : error.message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.frame}>
      <HeroGradient variant="morning-light">
        <AppBar title="시연자 로그인" />
        {requiresAuth && (
          <p className={styles.authSubtitle}>{authSubtitle}</p>
        )}
        <main className={styles.content}>
          <form className={styles.form} onSubmit={submit} aria-busy={busy}>
            <label>
              이메일
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              비밀번호
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            {message && <p role="alert">{message}</p>}
            <Button type="submit" disabled={busy}>
              {busy ? '로그인 중' : '로그인'}
            </Button>
          </form>
          {!requiresAuth && (
            <Button
              className={styles.visitorEntry}
              variant="ghost"
              disabled={busy}
              onClick={onVisitorStart}
            >
              체험 시작
            </Button>
          )}
        </main>
      </HeroGradient>
    </div>
  );
}
