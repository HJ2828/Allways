import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getGameChoices } from '../../api/game.js';
import { ROUTES } from '../../app/routes.js';
import AppBar from '../../components/AppBar.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import { useScreenState } from '../../hooks/useScreenState.js';
import stage from '../../assets/game/thumb-stage.svg';
import sea from '../../assets/game/thumb-sea.svg';
import road from '../../assets/game/thumb-road.svg';
import boat from '../../assets/game/sea-boat.svg';
import boatTop from '../../assets/game/sea-boat-top.svg';
import styles from './GamePage.module.css';
import PreparationPage from './PreparationPage.jsx';

const preparationStates = ['greeting', 'posture-1', 'posture-2', 'posture-3'];

const presentation = {
  drum: { image: stage, motion: 'dance-rhythm', route: ROUTES.GAME_DRUM },
  fishing: { image: sea, motion: 'look-around', route: ROUTES.GAME_FISHING },
  cycling: { image: road, motion: 'cycling', route: ROUTES.GAME_CYCLING },
};

function GamePage() {
  const screenState = useScreenState().replace(
    /^(posture-[123])-failed$/,
    '$1',
  );
  if (preparationStates.includes(screenState))
    return <PreparationPage screenState={screenState} />;
  return <GameChoices key={screenState} screenState={screenState} />;
}

function GameChoices({ screenState }) {
  const navigate = useNavigate();
  const [games, setGames] = useState([]);
  const [selectedId, setSelectedId] = useState(
    screenState === 'fishing-selected' ? 'fishing' : null,
  );

  useEffect(() => {
    let active = true;
    getGameChoices().then((choices) => {
      if (active) setGames(choices);
    });
    return () => {
      active = false;
    };
  }, []);

  const selected = games.find((game) => game.id === selectedId);

  return (
    <HeroGradient variant="morning-light">
      <div className={styles.screen}>
        <AppBar title="게임" />
        <main className={styles.content}>
          <div className={styles.choices} role="group" aria-label="게임 선택">
            {games.map((game) => {
              const visual = presentation[game.id];
              return (
                <Card as="div" className={styles.card} key={game.id}>
                  <Button
                    variant="ghost"
                    className={styles.choice}
                    aria-pressed={selectedId === game.id}
                    onClick={() => setSelectedId(game.id)}
                  >
                    <span className={styles.thumbnail} aria-hidden="true">
                      <img src={visual.image} alt="" />
                      {game.id === 'fishing' && (
                        <>
                          <img className={styles.boat} src={boat} alt="" />
                          <img
                            className={styles.boatTop}
                            src={boatTop}
                            alt=""
                          />
                        </>
                      )}
                      <span
                        className={`${styles.character} ${styles[game.id]}`}
                      >
                        <Ieumi motion={visual.motion} size={60} />
                      </span>
                    </span>
                    <span className={styles.copy}>
                      <span className={styles.title}>{game.title}</span>
                      <span className={styles.description}>
                        {game.description}
                      </span>
                      <span className={styles.record}>{game.record}</span>
                    </span>
                  </Button>
                </Card>
              );
            })}
          </div>
        </main>
        <BottomActions>
          <Button
            disabled={!selected}
            onClick={() =>
              selected &&
              navigate(`${ROUTES.GAME}?state=greeting&game=${selected.id}`)
            }
          >
            {selected ? `${selected.title} 시작하기` : '시작하기'}
          </Button>
        </BottomActions>
      </div>
    </HeroGradient>
  );
}

export default GamePage;
