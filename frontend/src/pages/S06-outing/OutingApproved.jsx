import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import airConditioner from './assets/ac.png';
import back from './assets/back.svg';
import halo from './assets/success-halo.svg';
import disc from './assets/success-disc.svg';
import checkSvg from './assets/success-check.svg?raw';
import styles from './OutingApproved.module.css';

const animatedCheck = checkSvg.replace('<path ', '<path pathLength="1" ');

export default function OutingApproved({ approval, cooling, temperature, onBack, onCancel, onHome }) {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Button variant="ghost" className={styles.back} aria-label="뒤로" onClick={onBack}>
          <img src={back} alt="" />
        </Button>
        <h1>스마트 루틴</h1>
      </header>
      <Card className={styles.result}>
        <div className={styles.success} aria-hidden="true">
          <img className={styles.halo} src={halo} alt="" />
          <img className={styles.disc} src={disc} alt="" />
          <span className={styles.check} dangerouslySetInnerHTML={{ __html: animatedCheck }} />
        </div>
        <h2>{approval.heading}</h2>
        <p>{cooling ? '현재 냉방 중이에요.' : approval.description}</p>
        <span className={styles.confirmed}>{approval.status}</span>
      </Card>
      <section className={styles.schedule}>
        <h2>{approval.schedule}</h2>
        <Card className={styles.device}>
          <img className={styles.appliance} src={airConditioner} alt="" />
          <div className={styles.details}>
            <div className={styles.room}>
              <span>{approval.room}</span><span className={styles.pending}>{approval.schedule}</span>
            </div>
            <h3>{approval.action}</h3>
            <p>{approval.mode} · 희망 온도 {temperature}°C</p>
            <p className={styles.timing}>{approval.timing}</p>
          </div>
        </Card>
        <p className={styles.source}>{approval.source}</p>
      </section>
      <div className={styles.actions}>
        <Button variant="neutral" size="medium" className={styles.cancel} onClick={onCancel}>실행 취소</Button>
        <Button className={styles.home} onClick={onHome}>홈으로</Button>
      </div>
    </main>
  );
}
