import type Soundfont from "soundfont-player";
import type { FullNoteLengths } from "~/stores/TabStore";
import { noteLengthMultipliers } from "~/utils/noteLengthMultipliers";
import {
  scheduleNoteColumn,
  stopActivePlaybackStrings,
} from "~/utils/playGeneratedAudioHelpers";
import {
  beatsUntilNextEntry,
  createPlaybackMetronome,
  type PlaybackBeatEntry,
} from "~/utils/playbackMetronome";

export const PLAYBACK_SCHEDULE_LOOKAHEAD_SECONDS = 2.0;

export const PLAYBACK_START_EPSILON_SECONDS = 0.03;

const SCHEDULER_POLL_INTERVAL_MS = 25;
const MIN_SCHEDULER_SLEEP_SECONDS = SCHEDULER_POLL_INTERVAL_MS / 1000;

export interface PlaybackTimelineEntry {
  chordIndex: number;
  adjChordIndex: number;
  startTime: number | null;
  duration: number;
  effectiveBpm: number;
  metronomeBpm: number;
  thirdPrevColumn?: string[];
  secondPrevColumn?: string[];
  prevColumn?: string[];
  currColumn: string[];
  nextColumn?: string[];
  isLastInCompiledSequence: boolean;
}

export interface BuildPlaybackTimelineArgs {
  compiledChords: string[][];
  fromChordIndex: number;
  adjChordCount: number;
  playbackSpeed: number;
  startTime: number;
  loopDelayChordCount?: number;
}

export function buildPlaybackTimeline({
  compiledChords,
  fromChordIndex,
  adjChordCount,
  playbackSpeed,
  startTime,
  loopDelayChordCount = 0,
}: BuildPlaybackTimelineArgs): PlaybackTimelineEntry[] {
  const entries: PlaybackTimelineEntry[] = [];
  // Measure lines compile to [] and have no duration. Keep their timeline
  // indexes for highlighting, but resolve effects across them. Real empty
  // beats and rests still count as musical columns and must not be skipped.
  const musicalColumns: string[][] = [];
  const musicalColumnIndices = compiledChords.map((column) => {
    if (column.length === 0) return undefined;
    musicalColumns.push(column);
    return musicalColumns.length - 1;
  });
  let nextStartTime = startTime;
  const loopDelayStart = compiledChords.length - loopDelayChordCount;
  const lastMusicalBpm = Number(
    compiledChords
      .slice(0, loopDelayStart)
      .findLast((column) => Number(column[9]) > 0)?.[9],
  );

  for (
    let chordIndex = fromChordIndex;
    chordIndex < adjChordCount;
    chordIndex++
  ) {
    const adjChordIndex = chordIndex % compiledChords.length;
    const currColumn = compiledChords[adjChordIndex];
    const musicalColumnIndex = musicalColumnIndices[adjChordIndex];

    let entryStartTime: number | null = null;
    let duration = 0;
    let effectiveBpm = 0;
    let metronomeBpm = 0;

    if (currColumn && currColumn.length > 0) {
      // guard against malformed columns: an invalid note length or bpm must
      // never produce NaN, since it would poison every subsequent startTime
      const noteLengthMultiplier =
        noteLengthMultipliers[currColumn[8] as FullNoteLengths] ?? 1;
      const baseBpm = Number(currColumn[9]);

      if (Number.isFinite(baseBpm) && baseBpm > 0 && playbackSpeed > 0) {
        effectiveBpm = baseBpm * (1 / noteLengthMultiplier) * playbackSpeed;
        // Loop-delay columns encode seconds at 60 BPM, not a tempo change.
        metronomeBpm =
          (adjChordIndex >= loopDelayStart ? lastMusicalBpm : baseBpm) *
          playbackSpeed;
        duration = 60 / effectiveBpm;
        entryStartTime = nextStartTime;
        nextStartTime += duration;
      }
    }

    entries.push({
      chordIndex,
      adjChordIndex,
      startTime: entryStartTime,
      duration,
      effectiveBpm,
      metronomeBpm,
      ...(musicalColumnIndex === undefined
        ? {}
        : {
            thirdPrevColumn: musicalColumns[musicalColumnIndex - 3],
            secondPrevColumn: musicalColumns[musicalColumnIndex - 2],
            prevColumn: musicalColumns[musicalColumnIndex - 1],
            nextColumn: musicalColumns[musicalColumnIndex + 1],
          }),
      currColumn: currColumn ?? [],
      isLastInCompiledSequence: adjChordIndex === compiledChords.length - 1,
    });
  }

  return entries;
}

export function sleepUntilAudioTime(
  audioContext: AudioContext,
  targetTime: number,
  isCancelled: () => boolean,
): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (isCancelled()) {
        resolve();
        return;
      }

      if (audioContext.currentTime >= targetTime) {
        resolve();
        return;
      }

      setTimeout(check, SCHEDULER_POLL_INTERVAL_MS);
    };

    check();
  });
}

export interface RunPlaybackSchedulerArgs {
  compiledChords: string[][];
  adjChordCount: number;
  startChordIndex: number;
  startLoopIndex?: number;
  playbackStartTime: number;
  playbackSpeed: number;
  loopDelayChordCount?: number;
  tuning: number[];
  capo: number;
  audioContext: AudioContext;
  masterVolumeGainNode: GainNode;
  currentInstrument: Soundfont.Player | null;
  currentlyPlayingStrings: (
    Soundfont.Player | AudioBufferSourceNode | undefined
  )[];
  scheduledNodes?: { stop(when?: number): void }[];
  isSessionValid: () => boolean;
  getState: () => {
    breakOnNextChord: boolean;
    looping: boolean;
    showPlaybackModal: boolean;
    audioMetadata: { playing: boolean };
    currentChordIndex: number;
    playbackMetronomeEnabled: boolean;
    requestedPlaybackSpeed: number;
  };
  setState: (partial: Record<string, unknown>) => void;
  clearBreakOnNextChord: () => void;
}

export async function runPlaybackScheduler({
  compiledChords,
  adjChordCount,
  startChordIndex,
  startLoopIndex = 0,
  playbackStartTime,
  playbackSpeed,
  loopDelayChordCount = 0,
  tuning,
  capo,
  audioContext,
  masterVolumeGainNode,
  currentInstrument,
  currentlyPlayingStrings,
  scheduledNodes,
  isSessionValid,
  getState,
  setState,
  clearBreakOnNextChord,
}: RunPlaybackSchedulerArgs): Promise<void> {
  const cycle = buildPlaybackTimeline({
    compiledChords,
    fromChordIndex: 0,
    adjChordCount: compiledChords.length,
    playbackSpeed: 1,
    startTime: 0,
    loopDelayChordCount,
  });
  const hasDuration = cycle.some((entry) => entry.startTime !== null);

  const stopPlaybackState = () => {
    const { audioMetadata } = getState();
    setState({
      currentChordIndex: 0,
      playbackStartedAtAudioTime: null,
      audioMetadata: { ...audioMetadata, playing: false },
    });
  };

  if (!hasDuration || adjChordCount <= 0) {
    stopPlaybackState();
    return;
  }

  let nextChordIndex =
    startChordIndex >= 0 && startChordIndex < adjChordCount
      ? startChordIndex
      : 0;
  let nextStartTime = playbackStartTime;
  let reportedChordIndex = getState().currentChordIndex;
  let appliedSpeed = playbackSpeed;
  let nextBeat = 0;
  let metronome: ReturnType<typeof createPlaybackMetronome> | undefined;
  let metronomeEnabled = false;

  // Retain only the queued notes and the currently audible column. Advancing
  // the read cursor visits each entry once, even near the end of a long tab.
  const pending: (PlaybackBeatEntry & { chordIndex: number; speed: number })[] =
    [];
  let activeIndex = 0;

  try {
    while (isSessionValid()) {
      const now = audioContext.currentTime;
      const horizon = now + PLAYBACK_SCHEDULE_LOOKAHEAD_SECONDS;
      const state = getState();
      const repeat =
        (state.looping || state.showPlaybackModal) &&
        state.audioMetadata.playing;
      const requestedSpeed = state.requestedPlaybackSpeed;
      const speed =
        Number.isFinite(requestedSpeed) && requestedSpeed > 0
          ? requestedSpeed
          : appliedSpeed;

      // The same lookahead covers the end of one pass and the start of the
      // next, including loops shorter than the lookahead itself.
      while (nextStartTime <= horizon && isSessionValid()) {
        if (nextChordIndex >= adjChordCount) {
          if (!repeat) break;
          nextChordIndex = 0;
        }

        const entry = cycle[nextChordIndex % cycle.length]!;
        const duration = entry.duration / speed;
        const secondsPerBeat = 60 / (entry.metronomeBpm * speed);
        const time = nextStartTime;
        nextStartTime += duration;

        pending.push({
          chordIndex: nextChordIndex,
          time,
          endTime: nextStartTime,
          speed,
          beatsUntilClick: nextBeat,
          secondsPerBeat,
        });

        if (duration > 0) {
          nextBeat = beatsUntilNextEntry(nextBeat, duration / secondsPerBeat);

          scheduleNoteColumn({
            tuning,
            capo,
            bpm: entry.effectiveBpm * speed,
            targetStartTime: time,
            variationSeed: startLoopIndex + entry.adjChordIndex,
            thirdPrevColumn: entry.thirdPrevColumn,
            secondPrevColumn: entry.secondPrevColumn,
            prevColumn: entry.prevColumn,
            currColumn: entry.currColumn,
            nextColumn: entry.nextColumn,
            audioContext,
            masterVolumeGainNode,
            currentInstrument,
            currentlyPlayingStrings,
            scheduledNodes,
          });
        }
        nextChordIndex++;
      }

      const previouslyActive = pending[activeIndex];
      if (
        state.breakOnNextChord &&
        previouslyActive &&
        now >= previouslyActive.endTime
      ) {
        clearBreakOnNextChord();
        if (scheduledNodes) {
          for (const node of scheduledNodes) {
            try {
              node.stop();
            } catch {
              // The node may have finished already.
            }
          }
          scheduledNodes.length = 0;
        }
        stopActivePlaybackStrings(currentlyPlayingStrings, now);
        return;
      }

      if (!repeat && nextChordIndex === adjChordCount && now >= nextStartTime) {
        stopPlaybackState();
        return;
      }

      while (
        pending[activeIndex + 1] &&
        pending[activeIndex + 1]!.time <= now
      ) {
        activeIndex++;
      }
      const active = pending[activeIndex];
      if (active && active.time <= now) {
        if (active.speed !== appliedSpeed) {
          appliedSpeed = active.speed;
          reportedChordIndex = active.chordIndex;
          setState({
            playbackSpeed: active.speed,
            currentChordIndex: active.chordIndex,
            playbackStartedAtAudioTime: active.time,
          });
        } else if (active.chordIndex !== reportedChordIndex) {
          reportedChordIndex = active.chordIndex;
          setState({ currentChordIndex: active.chordIndex });
        }
      }

      const enableMetronome =
        state.showPlaybackModal &&
        state.audioMetadata.playing &&
        state.playbackMetronomeEnabled;
      if (enableMetronome) {
        metronome ??= createPlaybackMetronome(
          audioContext,
          masterVolumeGainNode,
        );
        metronome.schedule(pending, activeIndex);
      } else if (metronomeEnabled) {
        metronome?.stop();
      }
      metronomeEnabled = enableMetronome;

      if (activeIndex >= 64) {
        pending.splice(0, activeIndex);
        activeIndex = 0;
      }

      await sleepUntilAudioTime(
        audioContext,
        now + MIN_SCHEDULER_SLEEP_SECONDS,
        () => !isSessionValid(),
      );
    }
  } finally {
    metronome?.stop();
  }
}
