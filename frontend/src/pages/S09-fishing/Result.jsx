import AppBar from '../../components/AppBar.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import resultGlow from '../../assets/fishing/result-glow.svg';
import { largeFishArt } from './fishArt.js';
import styles from './Result.module.css';

// FS-11 결과 · Figma "S-09F-10 낚시 · 결과"
// catches: [{ fish, isNew }] 오늘 잡은 물고기 (잡은 순서)
// onAgain: "한 번 더 하기" / onCollection: "도감 보기"
// 이름 강조(등급): 전설은 금색 "이름!", 드묾은 초록 굵게, 일반은 보통 글자 (Figma S-09F-10)
function Result({ catches, onAgain, onCollection }) {
  return (
    <HeroGradient variant="morning-light">
      <div className={styles.screen}>
        <AppBar title="게임" />
        <main className={styles.content}>
          <div className={styles.hero} aria-hidden="true">
            <img className={styles.glow} src={resultGlow} alt="" />
            <Ieumi motion="bounce" size={274} className={styles.ieumi} />
          </div>

          <h2 className={styles.title}>오늘의 낚시 끝!</h2>

          <section className={styles.card}>
            <h3 className={styles.cardTitle}>
              오늘 잡은 물고기 {catches.length}마리
            </h3>
            <ul className={styles.list}>
              {catches.map(({ fish }, index) => {
                const legendary = fish.rarity === 'legendary';
                // 이름 색은 등급으로: 전설 금색·드묾 초록 (Figma S-09F-10)
                let nameClass = styles.name;
                if (legendary) nameClass = `${styles.name} ${styles.legend}`;
                else if (fish.rarity === 'uncommon')
                  nameClass = `${styles.name} ${styles.uncommon}`;
                return (
                  <li key={`${fish.id}-${index}`} className={styles.item}>
                    <img
                      className={styles.fish}
                      src={largeFishArt(fish.key)}
                      alt=""
                    />
                    <span className={nameClass}>
                      {legendary ? `${fish.name}!` : fish.name}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </main>

        <BottomActions>
          <Button onClick={onAgain}>한 번 더 하기</Button>
          <Button variant="ghost" size="medium" onClick={onCollection}>
            도감 보기
          </Button>
        </BottomActions>
      </div>
    </HeroGradient>
  );
}

export default Result;
