let audio;
export function enableDrumAudio() {
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (Audio) {
      audio ??= new Audio();
      void audio.resume().catch(() => {});
    }
  } catch {
    /* 오디오 미지원 시에도 박자 판정은 동작합니다. */
  }
  return audio;
}

export function playDrumSound(side) {
  if (audio?.state !== 'running' || document.hidden) return;
  const source = audio.createOscillator();
  const gain = audio.createGain();
  const now = audio.currentTime;
  source.type = side === 'left' ? 'triangle' : 'sine';
  source.frequency.setValueAtTime(side === 'left' ? 1600 : 130, now);
  source.frequency.exponentialRampToValueAtTime(
    side === 'left' ? 600 : 45,
    now + 0.1,
  );
  gain.gain.setValueAtTime(side === 'left' ? 0.06 : 0.18, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
  source.connect(gain);
  gain.connect(audio.destination);
  source.start();
  source.stop(now + 0.16);
  source.onended = () => {
    source.disconnect();
    gain.disconnect();
  };
  if (side === 'right') {
    // 저음이 약한 휴대폰 스피커에서도 킥의 어택을 들을 수 있게 합니다.
    const attack = audio.createOscillator();
    const attackGain = audio.createGain();
    attack.type = 'triangle';
    attack.frequency.setValueAtTime(900, now);
    attack.frequency.exponentialRampToValueAtTime(180, now + 0.035);
    attackGain.gain.setValueAtTime(0.12, now);
    attackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    attack.connect(attackGain);
    attackGain.connect(audio.destination);
    attack.start();
    attack.stop(now + 0.05);
    attack.onended = () => {
      attack.disconnect();
      attackGain.disconnect();
    };
  }
}
