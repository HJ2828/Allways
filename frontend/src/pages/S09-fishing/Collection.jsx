import AppBar from '../../components/AppBar.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import { FISH_ART, STARS_ART } from './fishArt.js';
import { RARITY_LABEL } from './fishingRun.js';
import styles from './Collection.module.css';

// FS-09 바다 도감 · Figma "S-09F-09 낚시 · 바다 도감"
// FS-10 모두 공개 · Figma "S-09F-09b 낚시 바다 도감 모두 공개" (allFound)
// fish: 물고기 8종 / foundFishIds: 찾은 물고기
// onBack(): 왼쪽 위 뒤로 가기 — 도감을 연 바로 전 화면(오늘의 바다 또는 결과)으로 (Figma에는 없음, 사용자 요청)
function Collection({ fish, foundFishIds, allFound = false, onBack }) {
  const found = new Set(allFound ? fish.map((item) => item.id) : foundFishIds);
  const count = fish.filter((item) => found.has(item.id)).length;

  return (
    <HeroGradient variant="morning-light">
      <AppBar
        title="게임"
        onBack={onBack}
      />
      <main className={styles.content}>
        <div className={styles.header}>
          <h2 className={styles.title}>바다 도감</h2>
          <span className={styles.count}>
            {count} / {fish.length}
          </span>
        </div>
        <div
          className={styles.track}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={fish.length}
          aria-valuenow={count}
        >
          <div
            className={styles.fill}
            style={{ width: `${(count / fish.length) * 100}%` }}
          />
        </div>

        <ul className={styles.grid}>
          {fish.map((item) => {
            const isFound = found.has(item.id);
            const art = FISH_ART[item.key];
            // 전설 칸 금색 테두리는 모두 공개 화면에서만 (Figma S-09F-09b)
            const legendary =
              allFound && isFound && item.rarity === 'legendary';
            const cardClass = [
              styles.card,
              !isFound && styles.unknown,
              legendary && styles.legendary,
            ]
              .filter(Boolean)
              .join(' ');
            let description = `${RARITY_LABEL[item.rarity]} 물고기`;
            if (isFound) {
              description = allFound
                ? `최고 ${item.maxSize} · ${RARITY_LABEL[item.rarity]}`
                : `최고 ${item.maxSize}`;
            }

            return (
              <li key={item.id} className={cardClass}>
                <span className={styles.picture}>
                  <img
                    src={isFound ? art.color : art.silhouette}
                    alt=""
                    style={{ width: art.dexWidth * 1.4 }}
                  />
                </span>
                <span className={styles.nameRow}>
                  <span className={styles.name}>
                    {isFound ? item.name : '???'}
                  </span>
                  <img
                    className={styles.stars}
                    src={STARS_ART[item.stars]}
                    alt={`별 ${item.stars}개`}
                  />
                </span>
                <span className={styles.description}>{description}</span>
              </li>
            );
          })}
        </ul>
      </main>
    </HeroGradient>
  );
}

export default Collection;
