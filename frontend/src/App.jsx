import { RouterProvider } from 'react-router';
import SessionGate from './components/SessionGate.jsx';
import { router } from './app/router.jsx';

function App() {
  return (
    <SessionGate>
      <RouterProvider router={router} />
    </SessionGate>
  );
}

export default App;
