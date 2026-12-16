import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import LoadError from './LoadError.jsx';
import styles from './SensitivityPage.module.css';

export default function IntroView({ onStart, status = 'ready', onRetry }) {
  return (
    <main className={styles.start} aria-busy={status === 'loading'}>
      <div className={styles.startBody}>
        <Ieumi motion="nod" size={230} />
        <h1>보정하기</h1>
        <p>센서의 세기를 보정해요</p>
        {status === 'error' && <LoadError onRetry={onRetry} />}
      </div>
      <BottomActions>
        <Button onClick={onStart} disabled={status !== 'ready'}>
          시작하기
        </Button>
      </BottomActions>
    </main>
  );
}
