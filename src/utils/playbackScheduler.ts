import type Soundfont from "soundfont-player";
import type { FullNoteLengths } from "~/stores/TabStore";
import { noteLengthMultipliers } from "~/utils/noteLengthMultipliers";
import {
  playNoteColumn,
  stopActivePlaybackStrings,
} from "~/utils/playGeneratedAudioHelpers";
import { createPlaybackMetronome } from "~/utils/playbackMetronome";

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

function getEntryCompletionTime(
  entry: PlaybackTimelineEntry,
  previousCompletionTime: number,
): number {
  if (entry.startTime !== null) {
    return entry.startTime + entry.duration;
  }

  return previousCompletionTime;
}

function getActiveChordIndexForTime(
  timeline: PlaybackTimelineEntry[],
  now: number,
  timelineAnchorTime: number,
): number | null {
  if (timeline.length === 0) return null;

  let previousCompletionTime = timelineAnchorTime;
  let activeChordIndex = timeline[0]!.chordIndex;

  for (const entry of timeline) {
    if (entry.startTime !== null) {
      if (entry.startTime <= now) {
        activeChordIndex = entry.chordIndex;
        previousCompletionTime = entry.startTime + entry.duration;
        continue;
      }

      break;
    }

    const completionTime = getEntryCompletionTime(
      entry,
      previousCompletionTime,
    );

    if (completionTime <= now) {
      activeChordIndex = entry.chordIndex;
      previousCompletionTime = completionTime;
      continue;
    }

    break;
  }

  return activeChordIndex;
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
  playbackSessionId: number;
  editing: boolean;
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
  resetAudioRangeToStart: (mode: "editing" | "playback") => void;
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
  resetAudioRangeToStart,
  clearBreakOnNextChord,
  editing,
}: RunPlaybackSchedulerArgs): Promise<void> {
  // clamp a stale resume index so we never start past the end of the tab,
  // which would otherwise produce an empty timeline
  const safeStartChordIndex =
    startChordIndex >= adjChordCount || startChordIndex < 0
      ? 0
      : startChordIndex;

  let timeline = buildPlaybackTimeline({
    compiledChords,
    fromChordIndex: safeStartChordIndex,
    adjChordCount,
    playbackSpeed,
    startTime: playbackStartTime,
    loopDelayChordCount,
  });

  let scheduledIndex = 0;
  let processedIndex = 0;
  let lastCompletionTime = playbackStartTime;
  let timelineAnchorTime = playbackStartTime;
  let segmentEndTime = playbackStartTime;
  let lastReportedChordIndex = getState().currentChordIndex;
  let scheduledPlaybackSpeed = playbackSpeed;
  let appliedPlaybackSpeed = playbackSpeed;
  const speedChanges: { time: number; speed: number }[] = [];

  for (const entry of timeline) {
    if (entry.startTime !== null) {
      segmentEndTime = entry.startTime + entry.duration;
    }
  }

  const metronome = createPlaybackMetronome({
    audioContext,
    destination: masterVolumeGainNode,
    timeline,
    repeatTimeline: buildPlaybackTimeline({
      compiledChords,
      fromChordIndex: 0,
      adjChordCount,
      playbackSpeed,
      startTime: 0,
      loopDelayChordCount,
    }),
  });
  // One cancellation handle per session; finished clicks remove themselves.
  scheduledNodes?.push(metronome);

  const maybeUpdateCurrentChordIndex = (nextChordIndex: number | null) => {
    if (nextChordIndex === null || nextChordIndex === lastReportedChordIndex) {
      return;
    }

    lastReportedChordIndex = nextChordIndex;
    setState({ currentChordIndex: nextChordIndex });
  };

  const stopAllScheduledAudio = () => {
    if (scheduledNodes) {
      for (const node of scheduledNodes) {
        try {
          node.stop();
        } catch {
          // node may have already finished/been stopped
        }
      }
      scheduledNodes.length = 0;
    }

    stopActivePlaybackStrings(
      currentlyPlayingStrings,
      audioContext.currentTime,
    );
  };

  const stopPlaybackState = () => {
    const { audioMetadata } = getState();
    setState({
      currentChordIndex: 0,
      playbackStartedAtAudioTime: null,
      audioMetadata: {
        ...audioMetadata,
        playing: false,
      },
    });
  };

  try {
    while (isSessionValid()) {
      const now = audioContext.currentTime;
      const horizon = now + PLAYBACK_SCHEDULE_LOOKAHEAD_SECONDS;
      const state = getState();
      const requestedSpeed = state.requestedPlaybackSpeed;
      if (
        Number.isFinite(requestedSpeed) &&
        requestedSpeed > 0 &&
        requestedSpeed !== scheduledPlaybackSpeed
      ) {
        // Never cancel/retrigger a buffered guitar voice: later notes may
        // already have scheduled releases or legato changes on that voice.
        // Change tempo at the first note that has not been sent to Web Audio.
        const nextEntry = timeline
          .slice(scheduledIndex)
          .find((entry) => entry.startTime !== null);
        const changeTime = nextEntry?.startTime ?? segmentEndTime;
        const durationRatio = scheduledPlaybackSpeed / requestedSpeed;
        for (let index = scheduledIndex; index < timeline.length; index++) {
          const entry = timeline[index]!;
          if (entry.startTime !== null) {
            entry.startTime =
              changeTime + (entry.startTime - changeTime) * durationRatio;
          }
          entry.duration *= durationRatio;
          entry.effectiveBpm /= durationRatio;
          entry.metronomeBpm /= durationRatio;
        }
        segmentEndTime =
          changeTime + (segmentEndTime - changeTime) * durationRatio;
        metronome.changeSpeed(changeTime, durationRatio);
        const pendingChange = speedChanges.at(-1);
        if (pendingChange?.time === changeTime) {
          pendingChange.speed = requestedSpeed;
        } else {
          speedChanges.push({ time: changeTime, speed: requestedSpeed });
        }
        scheduledPlaybackSpeed = requestedSpeed;
      }

      let appliedSpeed: number | undefined;
      while (speedChanges[0] && speedChanges[0].time <= now) {
        appliedSpeed = speedChanges.shift()!.speed;
      }
      if (appliedSpeed !== undefined && appliedSpeed !== appliedPlaybackSpeed) {
        appliedPlaybackSpeed = appliedSpeed;
        const activeIndex = getActiveChordIndexForTime(
          timeline,
          now,
          timelineAnchorTime,
        );
        const activeEntry = timeline.find(
          (entry) => entry.chordIndex === activeIndex,
        );
        // At the loop endpoint the next iteration reanchors to chord zero.
        const atLoopEnd = now >= segmentEndTime;
        lastReportedChordIndex = atLoopEnd ? 0 : (activeIndex ?? 0);
        setState({
          playbackSpeed: appliedSpeed,
          currentChordIndex: lastReportedChordIndex,
          playbackStartedAtAudioTime: atLoopEnd
            ? segmentEndTime
            : (activeEntry?.startTime ?? now),
        });
      }
      metronome.schedule(
        state.showPlaybackModal &&
          state.audioMetadata.playing &&
          state.playbackMetronomeEnabled,
        (state.looping || state.showPlaybackModal) &&
          state.audioMetadata.playing,
      );

      if (now < segmentEndTime) {
        maybeUpdateCurrentChordIndex(
          getActiveChordIndexForTime(timeline, now, timelineAnchorTime),
        );
      }

      // schedule everything inside the lookahead window
      while (scheduledIndex < timeline.length && isSessionValid()) {
        const entry = timeline[scheduledIndex]!;

        if (entry.startTime !== null && entry.startTime > horizon) {
          break;
        }

        if (entry.startTime !== null && entry.currColumn.length > 0) {
          void playNoteColumn({
            tuning,
            capo,
            bpm: entry.effectiveBpm,
            targetStartTime: entry.startTime,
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

        scheduledIndex++;
      }

      // process ALL entries that have completed by `now` (not just one),
      // so we recover immediately after background-tab timer throttling
      while (processedIndex < timeline.length && isSessionValid()) {
        const entry = timeline[processedIndex]!;
        const completionTime = getEntryCompletionTime(
          entry,
          lastCompletionTime,
        );

        if (now < completionTime) break;

        const { breakOnNextChord } = getState();

        if (breakOnNextChord) {
          clearBreakOnNextChord();
          // silence audio already scheduled within the lookahead window,
          // otherwise up to a second of notes keeps playing after "pause"
          stopAllScheduledAudio();
          return;
        }

        if (entry.isLastInCompiledSequence) {
          resetAudioRangeToStart(editing ? "editing" : "playback");
        }

        lastCompletionTime = completionTime;
        processedIndex++;
      }

      if (processedIndex >= timeline.length) {
        const lastEntry = timeline[timeline.length - 1];
        const { looping, showPlaybackModal, audioMetadata } = getState();

        // empty timeline (e.g. empty compiledChords): make sure we don't
        // leave the UI stuck in a "playing" state
        if (!lastEntry) {
          stopPlaybackState();
          return;
        }

        if (
          lastEntry.chordIndex === adjChordCount - 1 &&
          (looping || showPlaybackModal) &&
          audioMetadata.playing &&
          isSessionValid()
        ) {
          maybeUpdateCurrentChordIndex(0);

          timeline = buildPlaybackTimeline({
            compiledChords,
            fromChordIndex: 0,
            adjChordCount,
            playbackSpeed: scheduledPlaybackSpeed,
            startTime: segmentEndTime,
            loopDelayChordCount,
          });

          scheduledIndex = 0;
          processedIndex = 0;
          lastCompletionTime = segmentEndTime;
          timelineAnchorTime = segmentEndTime;

          for (const entry of timeline) {
            if (entry.startTime !== null) {
              segmentEndTime = entry.startTime + entry.duration;
            }
          }

          continue;
        }

        if (lastEntry.chordIndex === adjChordCount - 1 && !looping) {
          stopPlaybackState();
        }

        return;
      }

      const nextUnscheduledEntry = timeline[scheduledIndex];
      const nextUnprocessedEntry = timeline[processedIndex];

      let wakeTime = now + MIN_SCHEDULER_SLEEP_SECONDS;

      if (nextUnscheduledEntry && nextUnscheduledEntry.startTime !== null) {
        const scheduleWake =
          nextUnscheduledEntry.startTime - PLAYBACK_SCHEDULE_LOOKAHEAD_SECONDS;
        wakeTime = Math.min(wakeTime, scheduleWake);
      }

      if (nextUnprocessedEntry) {
        const processWake = getEntryCompletionTime(
          nextUnprocessedEntry,
          lastCompletionTime,
        );
        wakeTime = Math.min(wakeTime, processWake);
      }

      wakeTime = Math.max(now + MIN_SCHEDULER_SLEEP_SECONDS, wakeTime);

      await sleepUntilAudioTime(
        audioContext,
        wakeTime,
        () => !isSessionValid(),
      );
    }
  } finally {
    metronome.stop();
  }
}
