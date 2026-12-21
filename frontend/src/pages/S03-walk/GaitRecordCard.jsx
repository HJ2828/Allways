import Card from '../../components/Card.jsx';
import heelRegion from '../../assets/walk/heel-region.svg';
import rhythmWave from '../../assets/walk/rhythm-wave.svg';
import { getHeelStrikeRatio } from './format.js';
import { useInView } from './useInView.js';
import styles from './GaitRecordCard.module.css';

// 걸음의 리듬 그림 아래 발 이름 (Figma 위치: 파동 꼭대기 아래, 왼쪽에서 px)
const RHYTHM_FEET = [
  { label: '왼발', x: 24 },
  { label: '오른발', x: 72 },
  { label: '왼발', x: 119 },
  { label: '오른발', x: 168 },
  { label: '왼발', x: 216 },
  { label: '오른발', x: 264 },
];

// 걸음의 리듬 파동: 그림 너비(Figma 288)와 왼쪽에서 오른쪽까지 그리는 시간(초, CSS .waveLine과 같게)
const WAVE_WIDTH = 288;
const WAVE_DRAW_SEC = 1.4;

// 화면 아래에서 버튼(약 80)과 하단 탭(73)이 덮는 높이
const HIDDEN_BOTTOM = '0px 0px -160px 0px';

// 막대 길이: 1초를 꽉 찬 막대로 봅니다 (Figma 0.61초 → 170 중 103.7)
const toBarPercent = (sec) => `${Math.min(Math.max(sec, 0), 1) * 100}%`;
const formatSec = (sec) => (sec == null ? '—' : `${sec.toFixed(2)}초`);

// shown: 화면에 들어왔는지. 들어오면 막대가 왼쪽부터 제 길이까지 차오릅니다.
function ContactRow({ label, sec, tone, shown }) {
  return (
    <div className={styles.contactRow}>
      <span className={styles.contactLabel}>{label}</span>
      <span className={styles.track} aria-hidden="true">
        <span
          className={`${styles.fill} ${styles[tone]}`}
          style={{ width: shown ? toBarPercent(sec) : 0 }}
        />
      </span>
      <span className={styles.contactValue}>{formatSec(sec)}</span>
    </div>
  );
}

// 자세한 걸음 기록 카드 (Figma "Integrated gait story · 4 metrics")
// 두 발을 디딘 시간 / 뒤꿈치부터 닿는 걸음 / 걸음의 리듬
function GaitRecordCard({
  contactTime,
  heelStrikePercent,
  stepIntervalVariationPercent,
}) {
  const heelRatio = getHeelStrikeRatio(heelStrikePercent);
  // 그래프마다 화면에 들어오면 움직이기 시작합니다.
  // 화면 아래에 붙은 버튼과 하단 탭에 가려 있는 동안 끝나 버리지 않도록, 그 위로 올라와야 시작합니다.
  const [contactRef, contactShown] = useInView(0.6, HIDDEN_BOTTOM);
  const [shareRef, shareShown] = useInView(1, HIDDEN_BOTTOM);
  const [waveRef, waveShown] = useInView(0.8, HIDDEN_BOTTOM);

  return (
    <Card className={styles.card}>
      <div ref={contactRef} className={styles.block}>
        <h3 className={styles.subtitle}>두 발을 디딘 시간</h3>
        <ContactRow
          label="왼발"
          sec={contactTime.leftSec}
          tone="left"
          shown={contactShown}
        />
        <ContactRow
          label="오른발"
          sec={contactTime.rightSec}
          tone="right"
          shown={contactShown}
        />
        <p className={styles.meta}>
          평균 {formatSec(contactTime.averageSec)} · 좌우 차이{' '}
          {contactTime.asymmetryPercent == null
            ? '—'
            : contactTime.asymmetryPercent + '%'}
        </p>
        <p className={styles.note}>막대는 발을 땅에 댄 시간이에요.</p>
      </div>

      <hr className={styles.divider} />

      <div className={styles.heel}>
        <img src={heelRegion} alt="" aria-hidden="true" />
        <div className={styles.heelText}>
          <p className={styles.heelTitle}>
            뒤꿈치부터 닿는 걸음{heelRatio && ` ${heelRatio.heel}%`}
          </p>
          {heelRatio?.majority && <p className={styles.note}>뒤꿈치부터 닿는 걸음이 많아요</p>}
          {/* 뒤꿈치(빨강)는 왼쪽에서, 그 외(초록)는 오른쪽에서 차올라 가운데에서 만납니다. */}
          <span ref={shareRef} className={styles.share} aria-hidden="true">
            <span
              className={styles.shareHeel}
              style={{ width: shareShown && heelRatio ? `${heelRatio.heel}%` : 0 }}
            />
            <span
              className={styles.shareOther}
              style={{ width: shareShown && heelRatio ? `${heelRatio.other}%` : 0 }}
            />
          </span>
          <p className={styles.note}>
            뒤꿈치 {heelRatio ? `${heelRatio.heel}%` : '—'} ·
            그 외 {heelRatio ? `${heelRatio.other}%` : '—'}
          </p>
        </div>
      </div>

      <hr className={styles.divider} />

      <div className={styles.rhythm}>
        <h3 className={styles.rhythmTitle}>걸음의 리듬</h3>
        <p className={styles.note}>걸음 사이의 시간 간격을 살펴봐요.</p>
        {/* 파동이 왼쪽에서 오른쪽으로 이어 그려지고, 선이 지나가는 자리마다 발 이름이 나타납니다. */}
        <div
          ref={waveRef}
          className={`${styles.wave} ${waveShown ? styles.waveShown : ''}`}
          aria-hidden="true"
        >
          <img className={styles.waveLine} src={rhythmWave} alt="" />
          {RHYTHM_FEET.map(({ label, x }) => (
            <span
              key={x}
              className={styles.waveLabel}
              style={{
                left: x,
                animationDelay: `${(x / WAVE_WIDTH) * WAVE_DRAW_SEC}s`,
              }}
            >
              {label}
            </span>
          ))}
        </div>
        <p className={styles.variation}>
          간격 변동{' '}
          {stepIntervalVariationPercent == null
            ? '—'
            : stepIntervalVariationPercent + '%'}
        </p>
        <p className={styles.small}>파동 하나는 한 걸음 · 높이는 설명용</p>
      </div>

      <p className={styles.note}>이 기록만으로 건강 상태를 판단하지 않아요.</p>
    </Card>
  );
}

export default GaitRecordCard;
