const BEAT_EPSILON = 1e-8;
const LOOKAHEAD_SECONDS = 0.15;

export interface PlaybackBeatEntry {
  time: number;
  endTime: number;
  secondsPerBeat: number;
  beatsUntilClick: number;
}

export function beatsUntilNextEntry(
  beatsUntilClick: number,
  beatsInEntry: number,
) {
  if (!Number.isFinite(beatsInEntry) || beatsInEntry <= 0)
    return beatsUntilClick;
  const remaining = beatsInEntry - beatsUntilClick;
  const next = Math.max(0, Math.ceil(remaining - BEAT_EPSILON)) - remaining;
  return Math.abs(next) < BEAT_EPSILON ? 0 : next;
}

export function createPlaybackMetronome(
  audioContext: AudioContext,
  destination: GainNode,
) {
  const activeClicks = new Set<OscillatorNode>();
  let scheduledThrough = -Infinity;

  function play(when: number) {
    const source = audioContext.createOscillator();
    const gain = audioContext.createGain();
    source.type = "sine";
    source.frequency.value = 1000;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.2, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
    source.connect(gain);
    gain.connect(destination);
    activeClicks.add(source);
    source.onended = () => {
      activeClicks.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    source.start(when);
    source.stop(when + 0.05);
  }

  return {
    schedule(entries: readonly PlaybackBeatEntry[], activeIndex: number) {
      const now = audioContext.currentTime;
      const horizon = now + LOOKAHEAD_SECONDS;
      for (let index = activeIndex; index < entries.length; index++) {
        const entry = entries[index]!;
        if (entry.time > horizon) break;

        const { secondsPerBeat, beatsUntilClick } = entry;
        if (!Number.isFinite(secondsPerBeat) || secondsPerBeat <= 0) continue;
        const beatsInEntry = (entry.endTime - entry.time) / secondsPerBeat;
        const firstBeat = Math.ceil(
          (now - entry.time) / secondsPerBeat - beatsUntilClick,
        );
        for (
          let beat = Math.max(0, firstBeat) + beatsUntilClick;
          beat < beatsInEntry - BEAT_EPSILON;
          beat += 1
        ) {
          const time = entry.time + beat * secondsPerBeat;
          if (time > horizon) break;
          if (time >= now && time > scheduledThrough) play(time);
        }
      }
      scheduledThrough = horizon;
    },
    stop() {
      for (const source of activeClicks) source.stop();
      activeClicks.clear();
      scheduledThrough = -Infinity;
    },
  };
}
