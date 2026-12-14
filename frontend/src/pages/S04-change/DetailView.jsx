import { Fragment } from 'react';
import { Link } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import Card from '../../components/Card.jsx';
import StatusChip from './StatusChip.jsx';
import styles from './ChangePage.module.css';
import FillTrack from './FillTrack.jsx';
import { useInView } from './useInView.js';

// 아래쪽 160px 안에 들어와야 움직임이 시작됩니다 (FillTrack과 같은 기준)
const HIDDEN_BOTTOM = '0px 0px -160px 0px';

// S-04c 세부 분석 (P1): 이전 날과 이후 날(오늘)의 지표를 자세히 견줍니다.
// 디딘 신호·리듬 물결은 Figma에 "설명용 그림"이라고 적혀 있어, 값에서 막대·파동 길이만 따오고 모양은 그림으로 그립니다.

const STATUS = {
  similar: { label: '비슷해요', tone: 'good' },
  changed: { label: '달라졌어요', tone: 'brand' },
};

// 막대를 가득 채우는 값. Figma 막대 길이 비율에 가깝게 맞춘 값입니다.
const CONTACT_BAR_MAX_SEC = 0.9;
const CADENCE_BAR_MAX = 120;

const formatSec = (sec) => (sec == null ? '—' : `${sec.toFixed(2)}초`);

// 칸 전체가 눌리는 곳입니다: 어디를 눌러도 이 화면 위에 S-04d 비교할 날 선택 시트가 열립니다.
// 고른 날짜는 주소에 남깁니다: ?state=S-04c&before=YYYY-MM-DD&after=YYYY-MM-DD (&pick=before|after 는 시트 열림)
function DayCard({ side, label, title, before, after }) {
  const params = new URLSearchParams({
    state: 'S-04c',
    before: before.date,
    after: after.date,
    pick: side,
  });
  return (
    <Link
      className={styles.detailDayCard}
      to={`${ROUTES.CHANGE}?${params}`}
      replace
      aria-label={`${label} ${title}, 날짜 바꾸기`}
    >
      <span className={styles.detailDayLabel}>{label}</span>
      <span className={styles.detailDayTitle}>{title}</span>
      <span className={styles.detailDayLink}>날짜 바꾸기</span>
    </Link>
  );
}

function MetricHeader({ title, status }) {
  const chip = STATUS[status];
  return (
    <div className={styles.detailTitleRow}>
      <h3 className={styles.cardTitle}>{title}</h3>
      <StatusChip tone={chip.tone}>{chip.label}</StatusChip>
    </div>
  );
}

function ValueRow({ name, value }) {
  return (
    <div className={styles.detailValueRow}>
      <span className={styles.detailValueName}>{name}</span>
      <span className={styles.footSteps}>{value}</span>
    </div>
  );
}

function Bar({ label, value, max, valueLabel, tone }) {
  const percent = Math.min(100, Math.round((value / max) * 100));
  return (
    <div className={styles.footBarRow}>
      <span className={styles.footLabel}>{label}</span>
      <FillTrack
        percent={percent}
        fillClassName={styles[tone]}
        aria-hidden="true"
      />
      <span className={styles.footSteps}>{valueLabel}</span>
    </div>
  );
}

// 디딘 신호: 왼발·오른발이 땅에 닿아 있는 동안을 막대로 번갈아 그립니다 (Figma 288×62)
const SIGNAL_WIDTH = 288;
const SIGNAL_START = 52;
const SIGNAL_END = 280;
const SIGNAL_PX_PER_SEC = 70;
const SIGNAL_PERIOD = 78;

function StepSignal({ leftSec, rightSec, name }) {
  const bars = [];
  for (let i = 0; i < 3; i += 1) {
    const x = SIGNAL_START + i * SIGNAL_PERIOD;
    bars.push({ foot: 'left', x, width: leftSec * SIGNAL_PX_PER_SEC });
    bars.push({
      foot: 'right',
      x: x + SIGNAL_PERIOD / 2,
      width: rightSec * SIGNAL_PX_PER_SEC,
    });
  }

  return (
    <svg
      className={styles.signal}
      viewBox={`0 0 ${SIGNAL_WIDTH} 62`}
      role="img"
      aria-label={`${name} 디딘 신호: 왼발 ${formatSec(leftSec)}, 오른발 ${formatSec(rightSec)}`}
    >
      <text className={styles.signalText} x="10" y="22">
        왼발
      </text>
      <text className={styles.signalText} x="10" y="48">
        오른발
      </text>
      {bars.map((bar) => (
        <rect
          key={`${bar.foot}-${bar.x}`}
          className={
            bar.foot === 'left' ? styles.signalLeft : styles.signalRight
          }
          x={bar.x}
          y={bar.foot === 'left' ? 11 : 37}
          width={Math.max(0, Math.min(bar.width, SIGNAL_END - bar.x))}
          height="14"
          rx="7"
        />
      ))}
    </svg>
  );
}

function ContactTimeCard({ data, before, after }) {
  const days = [
    { day: before, values: data.before },
    { day: after, values: data.after },
  ];
  return (
    <Card className={styles.detailCard}>
      <MetricHeader title="두 발을 디딘 시간" status={data.status} />
      <p className={styles.note}>{data.description}</p>
      {days.map(({ day, values }, index) => (
        <Fragment key={day.name}>
          {index > 0 && <hr className={styles.detailDivider} />}
          <ValueRow
            name={day.name}
            value={`좌우 차이 ${values.asymmetryPercent}%`}
          />
          <Bar
            label="왼발"
            value={values.leftSec}
            max={CONTACT_BAR_MAX_SEC}
            valueLabel={formatSec(values.leftSec)}
            tone="left"
          />
          <Bar
            label="오른발"
            value={values.rightSec}
            max={CONTACT_BAR_MAX_SEC}
            valueLabel={formatSec(values.rightSec)}
            tone="right"
          />
          <StepSignal
            name={day.name}
            leftSec={values.leftSec}
            rightSec={values.rightSec}
          />
        </Fragment>
      ))}
      <p className={styles.note}>
        디딘 신호의 막대 하나는 발이 땅에 닿아 있는 동안이에요. 설명용
        그림이에요.
      </p>
    </Card>
  );
}

// 걸음 리듬 물결: 파동 하나 = 한 걸음. 걸음 간격(초)이 길수록 파동 사이가 벌어집니다 (Figma 288×92)
const WAVE_START = 7.5;
const WAVE_PX_PER_SEC = 74;
const WAVE_BUMP = 33;
const WAVE_BASE = 62;
const WAVE_TOP = 12;

function wavePath(intervalSec) {
  const step = intervalSec * WAVE_PX_PER_SEC;
  const parts = [];
  for (let i = 0; i < 6; i += 1) {
    const x = WAVE_START + i * step;
    const w = WAVE_BUMP;
    parts.push(
      `M${x} ${WAVE_BASE}C${x + w * 0.35} ${WAVE_BASE} ${x + w * 0.35} ${WAVE_TOP} ${x + w / 2} ${WAVE_TOP}` +
        `C${x + w * 0.65} ${WAVE_TOP} ${x + w * 0.65} ${WAVE_BASE} ${x + w} ${WAVE_BASE}`,
    );
  }
  return parts.join('');
}

function RhythmWave({ beforeSec, afterSec, beforeName, afterName }) {
  const step = afterSec * WAVE_PX_PER_SEC;
  const [ref, shown] = useInView(0.6, HIDDEN_BOTTOM);
  return (
    <svg
      ref={ref}
      className={`${styles.wave} ${shown ? styles.waveShown : ''}`}
      viewBox="0 0 288 92"
      role="img"
      aria-label={`걸음 리듬 물결: 실선 ${afterName}, 점선 ${beforeName}`}
    >
      <line
        className={styles.waveAxis}
        x1="0"
        y1={WAVE_BASE}
        x2="288"
        y2={WAVE_BASE}
      />
      <path className={styles.waveBefore} d={wavePath(beforeSec)} />
      <path className={styles.waveAfter} d={wavePath(afterSec)} />
      {Array.from({ length: 6 }, (_, i) => (
        <text
          key={i}
          className={styles.waveText}
          x={WAVE_START + i * step + WAVE_BUMP / 2}
          y="82"
          textAnchor="middle"
        >
          {i % 2 === 0 ? '왼발' : '오른발'}
        </text>
      ))}
    </svg>
  );
}

function RhythmCard({ data, before, after }) {
  return (
    <Card className={styles.detailCard}>
      <MetricHeader title="걸음의 리듬" status={data.status} />
      <p className={styles.note}>{data.description}</p>
      <div className={styles.legend}>
        <span className={styles.legendItem}>
          <span className={styles.legendSolid} aria-hidden="true" />
          {after.name}
        </span>
        <span className={styles.legendItem}>
          <span className={styles.legendDashed} aria-hidden="true" />
          {before.name}
        </span>
      </div>
      <RhythmWave
        beforeSec={data.before.averageSec}
        afterSec={data.after.averageSec}
        beforeName={before.name}
        afterName={after.name}
      />
      {[
        { day: before, values: data.before, muted: true },
        { day: after, values: data.after, muted: false },
      ].map(({ day, values, muted }) => (
        <div key={day.name} className={styles.detailValueRow}>
          <span className={styles.rhythmDay}>
            <span
              className={`${styles.rhythmMark} ${muted ? styles.rhythmMarkMuted : ''}`}
              aria-hidden="true"
            />
            <span className={styles.detailValueName}>{day.name}</span>
          </span>
          <span className={styles.footSteps}>
            평균 {formatSec(values.averageSec)} · 변동 {values.variationPercent}
            %
          </span>
        </div>
      ))}
      <p className={styles.note}>
        파동 하나는 한 걸음이에요. 실선이 점선보다 뒤로 밀릴수록 걸음 사이가
        길어진 거예요. 높이는 설명용이에요.
      </p>
    </Card>
  );
}

// 뒤꿈치(붉은색)는 왼쪽에서, 그 외(초록)는 오른쪽에서 차올라 가운데에서 만납니다 (S-03 먼저 닿는 곳과 같은 움직임)
function SplitBar({ heel }) {
  const [ref, shown] = useInView(1, HIDDEN_BOTTOM);
  return (
    <div ref={ref} className={styles.splitBar} aria-hidden="true">
      <span
        className={styles.splitHeel}
        style={{ width: shown ? `${heel}%` : 0 }}
      />
      <span
        className={styles.splitOther}
        style={{ width: shown ? `${100 - heel}%` : 0 }}
      />
    </div>
  );
}

function FirstContactCard({ data, before, after }) {
  return (
    <Card className={styles.detailCard}>
      <MetricHeader title="먼저 닿는 곳" status={data.status} />
      {[
        { day: before, heel: data.before.heelPercent },
        { day: after, heel: data.after.heelPercent },
      ].map(({ day, heel }) => (
        <Fragment key={day.name}>
          <ValueRow
            name={day.name}
            value={`뒤꿈치 ${heel}% · 그 외 ${100 - heel}%`}
          />
          <SplitBar heel={heel} />
        </Fragment>
      ))}
    </Card>
  );
}

function CadenceCard({ data, before, after }) {
  return (
    <Card className={styles.detailCard}>
      <MetricHeader title="분당 걸음 수" status={data.status} />
      <Bar
        label={before.short}
        value={data.before.stepsPerMinute}
        max={CADENCE_BAR_MAX}
        valueLabel={`${data.before.stepsPerMinute}걸음`}
        tone="before"
      />
      <Bar
        label={after.short}
        value={data.after.stepsPerMinute}
        max={CADENCE_BAR_MAX}
        valueLabel={`${data.after.stepsPerMinute}걸음`}
        tone="after"
      />
    </Card>
  );
}

function AmountCard({ data, before, after }) {
  return (
    <Card className={styles.detailCard}>
      <h3 className={styles.cardTitle}>걸은 양</h3>
      <table className={styles.amountTable}>
        <thead>
          <tr>
            <td />
            <th scope="col">{before.short}</th>
            <th scope="col">{after.short}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">걸음 수</th>
            <td>{data.before.steps?.toLocaleString('ko-KR') ?? '—'}</td>
            <td>{data.after.steps?.toLocaleString('ko-KR') ?? '—'}</td>
          </tr>
          <tr>
            <th scope="row">걸은 시간</th>
            <td>
              {data.before.walkMinutes == null
                ? '—'
                : data.before.walkMinutes + '분'}
            </td>
            <td>
              {data.after.walkMinutes == null
                ? '—'
                : data.after.walkMinutes + '분'}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
  );
}

function DetailView({ data }) {
  const { before, after } = data;
  return (
    <>
      <div className={styles.detailDays}>
        <DayCard
          side="before"
          label="이전"
          title={before.title}
          before={before}
          after={after}
        />
        <DayCard
          side="after"
          label="이후"
          title={after.title}
          before={before}
          after={after}
        />
      </div>

      <h2 className={styles.heroTitle}>{data.headline}</h2>

      <ContactTimeCard data={data.contactTime} before={before} after={after} />
      <RhythmCard data={data.rhythm} before={before} after={after} />
      <FirstContactCard
        data={data.firstContact}
        before={before}
        after={after}
      />
      <CadenceCard data={data.cadence} before={before} after={after} />
      <AmountCard data={data.amount} before={before} after={after} />

      <p className={styles.note}>이 기록만으로 건강 상태를 판단하지 않아요.</p>
    </>
  );
}

export default DetailView;
