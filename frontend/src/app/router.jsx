import { createBrowserRouter, Navigate } from 'react-router';
import { ROUTES } from './routes.js';
import AppLayout from './AppLayout.jsx';
import WalkPage from '../pages/S03-walk/index.jsx';
import OnboardingPage from '../pages/S00-onboarding/index.jsx';
import SummaryPage from '../pages/S08-summary/index.jsx';
import MyWalkPage from '../pages/S12-my-walk/index.jsx';
import CalibrationPage from '../pages/S02-calibration/index.jsx';
import ChangePage from '../pages/S04-change/index.jsx';
import GamePage from '../pages/S09-game-common/index.jsx';
import DrumPage from '../pages/S09-drum/index.jsx';
import FishingPage from '../pages/S09-fishing/index.jsx';
import CyclingPage from '../pages/S09-cycling/index.jsx';
import DevicePage from '../pages/S01-device/index.jsx';
import FamilyPage from '../pages/S10-family/index.jsx';
import OutingPage from '../pages/S06-outing/index.jsx';
import DevComponentsPage from './dev/ComponentsPage.jsx';
import BleCheckPage from './dev/BleCheckPage.jsx';
import DevBleRawPage from './dev/BleRawPage.jsx';

export const router = createBrowserRouter([
  {
    // 모든 화면을 폰 화면 틀(AppLayout) 안에 보여줍니다.
    element: <AppLayout />,
    children: [
      { path: '/', element: <Navigate to={ROUTES.WALK} replace /> },
      { path: ROUTES.WALK, element: <WalkPage /> },
      { path: ROUTES.ONBOARDING, element: <OnboardingPage /> },
      { path: ROUTES.VISITOR, element: <Navigate to={ROUTES.WALK} replace /> },
      { path: ROUTES.SUMMARY, element: <SummaryPage /> },
      { path: ROUTES.MY_WALK, element: <MyWalkPage /> },
      { path: ROUTES.CALIBRATION, element: <CalibrationPage /> },
      { path: ROUTES.CHANGE, element: <ChangePage /> },
      { path: ROUTES.GAME, element: <GamePage /> },
      { path: ROUTES.GAME_DRUM, element: <DrumPage /> },
      { path: ROUTES.GAME_FISHING, element: <FishingPage /> },
      { path: ROUTES.GAME_CYCLING, element: <CyclingPage /> },
      { path: ROUTES.DEVICE, element: <DevicePage /> },
      { path: ROUTES.FAMILY, element: <FamilyPage /> },
      { path: ROUTES.OUTING, element: <OutingPage /> },
      { path: ROUTES.DEV_COMPONENTS, element: <DevComponentsPage /> },
      { path: ROUTES.DEV_BLE, element: <DevBleRawPage /> },
      { path: ROUTES.DEV_BLE_FRONT_CHECK, element: <BleCheckPage /> },
      // 없는 주소는 첫 화면으로 보냅니다.
      { path: '*', element: <Navigate to={ROUTES.WALK} replace /> },
    ],
  },
]);
