import { useEffect, useRef } from 'react';
import Button from '../../components/Button.jsx';
import styles from './OutingViews.module.css';

const assets = import.meta.glob('./assets/*', { eager: true, import: 'default' });
export function Art({ file, width, height = width }) {
  // Figma의 72×80 이미지 틀과 원본 이미지의 크롭 위치를 유지합니다.
  if (file === 'shoecare.png') {
    return <svg width={width} height={height} viewBox="0 0 72 80" aria-hidden="true" style={{ flexShrink: 0 }}>
      <image href={assets['./assets/' + file]} x={-14} y={-10} width={100} height={100} preserveAspectRatio="none" />
    </svg>;
  }
  return <img alt="" src={assets['./assets/' + file]} width={width} height={height} />;
}

const tabs = [
  ['home', '홈', 'home-idle', 'home'],
  ['devices', '디바이스', 'devices', 'devices-active'],
  ['care', '케어', 'heart', 'heart-active'],
  ['menu', '메뉴', 'menu', 'menu-active'],
];
export function OutingNav({ active, flow }) {
  return <nav className={styles.nav} aria-label="ThinQ 하단 메뉴">
    {tabs.map(([id, label, idle, selected]) =>
      <Button key={id} variant="ghost" aria-current={active === id ? 'page' : undefined}
        onClick={() => flow.open(id === 'home' ? flow.home : id)}>
        <Art file={(active === id ? selected : idle) + '.svg'} width={24} />{label}
      </Button>)}
  </nav>;
}

export function RoutineTiles({ flow }) {
  return <div className={styles.tiles}>
    <Button variant="ghost" onClick={() => flow.open('unavailable')}>
      <span><Art file="away.svg" width={13} /></span>외출 모드
    </Button>
    <Button variant="ghost" onClick={() => flow.state === 'default'
      ? flow.beginReturn() : flow.open('unavailable')}>
      <span><Art file="routine-home.svg" width={13} /></span>귀가 모드
    </Button>
  </div>;
}

export function PageTitle({ children, back, action }) {
  return <header className={styles.header}>
    {back && <Button variant="ghost" aria-label="뒤로" onClick={back}><Art file="back.svg" width={24} /></Button>}
    <h1>{children}</h1>{action}
  </header>;
}

export function Unavailable({ close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={styles.popup} aria-labelledby="unavailable-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id="unavailable-title">아직 준비 중이에요</h2>
    <p>이 기능은 현재 시연에서<br />제공되지 않습니다.</p>
    <Button className={styles.primary} onClick={close}>확인</Button>
    {children}
  </dialog>;
}
