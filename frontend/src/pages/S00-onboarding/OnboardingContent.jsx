import insoleLeft from '../../assets/onboarding/insole-left.svg';
import insoleRight from '../../assets/onboarding/insole-right.svg';
import insoleWordmark from '../../assets/onboarding/insole-right-wordmark.svg';
import wearInsoleLeft from '../../assets/onboarding/wear-insole-left.svg';
import wearInsoleRight from '../../assets/onboarding/wear-insole-right.svg';
import wearInsoleWordmark from '../../assets/onboarding/wear-insole-right-wordmark.svg';
import bluetooth from '../../assets/onboarding/bluetooth.svg';
import walking from '../../assets/onboarding/walking.png';
import leftFish from '../../assets/onboarding/fishing-left.png';
import rightFish from '../../assets/onboarding/fishing-right.png';
import airConditioner from '../../assets/onboarding/air-conditioner.png';
import routineIconBackground from '../../assets/onboarding/routine-icon-bg.svg';
import routineHome from '../../assets/onboarding/routine-home.svg';
import routinePowerBackground from '../../assets/onboarding/routine-power-bg.svg';
import routinePower from '../../assets/onboarding/routine-power.svg';
import Card from '../../components/Card.jsx';
import styles from './Onboarding.module.css';

const HOURLY_STEPS = [
  0, 0, 0, 0, 0, 0, 140, 360, 290, 500, 130, 225, 650, 280, 100, 0, 0, 150, 450,
  700, 400, 157, 0, 0,
];
const FOOT_TIMES = [
  ['12월 3일', '0.61초', '0.63초'],
  ['12월 17일', '0.60초', '0.69초'],
];

function InsolePair({ small = false }) {
  return (
    <div className={small ? styles.smallPair : styles.pair} aria-hidden="true">
      <img
        className={styles.leftInsole}
        src={small ? wearInsoleLeft : insoleLeft}
        alt=""
      />
      <div className={styles.rightInsole}>
        <img
          className={styles.rightShape}
          src={small ? wearInsoleRight : insoleRight}
          alt=""
        />
        <img
          className={styles.insoleWordmark}
          src={small ? wearInsoleWordmark : insoleWordmark}
          alt=""
        />
      </div>
    </div>
  );
}

export function InsoleProduct() {
  return (
    <figure className={styles.product}>
      <InsolePair />
      <figcaption>ALLWays 스마트 인솔</figcaption>
    </figure>
  );
}

export function UseGuide() {
  const items = [
    {
      title: '인솔을 신발에 넣어요',
      detail: '좌우에 맞춰 각각 착용',
      graphic: <InsolePair small />,
    },
    {
      title: '기기 탭에서 연결해요',
      detail: '블루투스로 인솔 연결',
      graphic: <img src={bluetooth} alt="" />,
    },
    {
      title: '평소처럼 걸어요',
      detail: '산책과 외출 속 걸음 기록',
      graphic: <img className={styles.walking} src={walking} alt="" />,
    },
  ];

  return (
    <ol className={styles.guide}>
      {items.map(({ title, detail, graphic }) => (
        <Card as="li" key={title} className={styles.guideCard}>
          <div className={styles.guideGraphic}>{graphic}</div>
          <div>
            <h2>{title}</h2>
            <p>{detail}</p>
          </div>
        </Card>
      ))}
    </ol>
  );
}

export function AnalysisExample() {
  return (
    <Card className={styles.analysis} aria-label="나의 걸음 분석 예시">
      <div className={styles.analysisHeader}>
        <h2>나의 걸음 분석</h2>
        <span>예시</span>
      </div>
      <dl className={styles.metrics}>
        <div>
          <dt>오늘의 걸음</dt>
          <dd>4,532</dd>
        </div>
        <div>
          <dt>걸은 시간</dt>
          <dd>42분</dd>
        </div>
      </dl>
      <figure className={styles.chart}>
        <figcaption className={styles.analysisHeader}>
          <strong>시간대별 걸음 수</strong>
          <span>1시간 단위</span>
        </figcaption>
        <div className={styles.bars} aria-hidden="true">
          {HOURLY_STEPS.map((steps, hour) => (
            <span
              key={hour}
              data-empty={steps === 0}
              style={{ '--bar-ratio': steps / 700 }}
            />
          ))}
        </div>
        <div className={styles.axis} aria-hidden="true">
          {['00', '06', '12', '18', '24'].map((hour) => (
            <span key={hour}>{hour}</span>
          ))}
        </div>
      </figure>
      <table className={styles.footTimes}>
        <caption>날짜별 발을 디딘 시간</caption>
        <thead>
          <tr>
            <th aria-label="날짜" />
            <th scope="col">왼발</th>
            <th scope="col">오른발</th>
          </tr>
        </thead>
        <tbody>
          {FOOT_TIMES.map(([date, left, right]) => (
            <tr key={date}>
              <th scope="row">{date}</th>
              <td>{left}</td>
              <td>{right}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.insight}>오른발을 조금 더 오래 디뎠어요.</p>
    </Card>
  );
}

export function Features() {
  return (
    <div className={styles.features}>
      <Card className={styles.featureCard}>
        <div>
          <h2>즐거운 발동작 게임</h2>
          <p>
            발을 움직여 낚시와
            <br />
            리듬 게임을 즐겨요.
          </p>
        </div>
        <div className={styles.fishingGraphic} aria-hidden="true">
          <div className={styles.sea} />
          <img className={styles.fishingIeumi} src={walking} alt="" />
          <img className={styles.leftFish} src={leftFish} alt="" />
          <img className={styles.rightFish} src={rightFish} alt="" />
        </div>
      </Card>
      <Card className={styles.featureCard}>
        <div>
          <h2>집까지 이어지는 돌봄</h2>
          <p>
            귀가할 때 ThinQ로
            <br />
            편안한 집을 준비해요.
          </p>
        </div>
        <div className={styles.homeGraphic} aria-hidden="true">
          <img className={styles.airConditioner} src={airConditioner} alt="" />
          <img
            className={styles.powerBackground}
            src={routinePowerBackground}
            alt=""
          />
          <img className={styles.power} src={routinePower} alt="" />
          <div className={styles.routine}>
            <span className={styles.routineIcon}>
              <img src={routineIconBackground} alt="" />
              <img src={routineHome} alt="" />
            </span>
            귀가 모드
          </div>
        </div>
      </Card>
    </div>
  );
}
