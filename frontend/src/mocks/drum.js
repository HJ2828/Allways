import flohwalzer from '../assets/drum/flohwalzer-note.json' with { type: 'json' };
import jingleBells from '../assets/drum/jingle-bells-note.json' with { type: 'json' };
import kungjjagTrot from '../assets/drum/kungjjag-trot-note.json' with { type: 'json' };
import { toDrumChart } from '../api/drumChart.js';

/** @type {import('../api/types.js').DrumGame} */
export const drumMock = {
  durationMs: 60000,
  countdownMs: 3000,
  approachMs: 2000,
  hitWindowMs: 500,
  tempoChangeMs: 20000,
  tempoStep: 5,
  songs: [
    {
      id: 'march',
      title: '고양이 춤',
      difficulty: '쉬움',
      description: '',
      bpm: 60,
      previousHits: 0,
      locked: false,
      audioUrl: new URL('../assets/drum/flohwalzer.mp3', import.meta.url).href,
      durationMs: 24648,
      chart: toDrumChart(flohwalzer),
    },
    {
      id: 'jangdan',
      title: '징글벨',
      difficulty: '보통',
      description: '잠김 · 고양이 춤 성공 시 열림',
      bpm: 70,
      previousHits: 0,
      locked: true,
      audioUrl: new URL('../assets/drum/jingle-bells.mp3', import.meta.url)
        .href,
      durationMs: 36911,
      chart: toDrumChart(jingleBells),
    },
    {
      id: 'disco',
      title: '쿵짝 트로트',
      difficulty: '어려움',
      description: '잠김 · 징글벨 성공 시 열림',
      bpm: 80,
      previousHits: 0,
      locked: true,
      audioUrl: new URL('../assets/drum/kungjjag-trot.mp3', import.meta.url)
        .href,
      durationMs: 125664,
      chart: toDrumChart(kungjjagTrot),
    },
  ],
};
