import HoldStep from './HoldStep.jsx';
import LoadError from './LoadError.jsx';
import StandStep from './StandStep.jsx';
import StepActions from './StepActions.jsx';
import { CHECK_STEPS } from './steps.js';
import pageStyles from './CalibrationPage.module.css';

// 동작 단계 화면 (state=lift-left ~ outer-edge, Figma "S-02-STEP01~06")
// STEP01~03은 자세 유지(HoldStep), STEP04~06은 센서 반응 확인(StandStep, S-12 두 발 서기 구성)입니다.
// stepId: 단계 이름 / status, data: { steps: CalibrationStep[] } / onRetry: 다시 불러오기
function StepView({ stepId, status, data, onRetry, ...actions }) {
  const step = data?.steps.find((s) => s.id === stepId);

  // 단계 데이터가 준비된 뒤 그립니다. 그려지는 순간 카운트다운이 시작됩니다.
  if (step) {
    const Body = CHECK_STEPS.includes(step.id) ? StandStep : HoldStep;
    return <Body step={step} {...actions} />;
  }

  return (
    <main className={pageStyles.content}>
      {status === 'error' && <LoadError onRetry={onRetry} />}
      <StepActions />
    </main>
  );
}

export default StepView;
