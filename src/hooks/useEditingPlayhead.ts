import { useEffect, type RefObject } from "react";
import { useTabStoreApi, type Metadata } from "~/stores/TabStore";
import {
  findPlaybackSegmentIndex,
  getPlaybackCumulativeSeconds,
} from "~/utils/playbackTimeline";

interface PlayheadPosition {
  x: number;
  y: number;
  width: number;
  height?: number;
}

type Location = Metadata["location"];
type Store = ReturnType<typeof useTabStoreApi>;
type PaintPlayhead = (
  current: number,
  next: number | undefined,
  progress: number,
  paused: boolean,
) => void;

function locationKey(section: number, subsection: number, sequence?: number) {
  return `${section}:${subsection}:${sequence ?? ""}`;
}

function keyForLocation(location: Location) {
  return locationKey(
    location.sectionIndex,
    location.subSectionIndex,
    location.chordSequenceIndex,
  );
}

function isPlayable(entry: Metadata) {
  return entry.type === "tab" || entry.type === "strum";
}

function createPlayheadClock(store: Store) {
  const targets = new Map<string, Set<PaintPlayhead>>();
  let previousTargets: Set<PaintPlayhead> | undefined;
  let frame: number | undefined;
  let lastFrameTime = 0;
  let anchorTime: number | null = null;
  let anchorIndex = 0;
  let elapsedMs = 0;
  let audioStarted = false;

  function paint(
    metadata: Metadata[],
    index: number,
    cumulative?: number[],
    elapsed?: number,
    paused = false,
  ) {
    const entry = metadata[index];
    const key = entry && keyForLocation(entry.location);
    const activeTargets = key === undefined ? undefined : targets.get(key);
    if (previousTargets !== activeTargets) {
      previousTargets?.forEach((paint) => paint(-1, undefined, 0, false));
      previousTargets = activeTargets;
    }
    if (!entry || !activeTargets) return;

    let nextChord: number | undefined;
    let progress = 0;
    if (cumulative && elapsed !== undefined) {
      const start = cumulative[index] ?? 0;
      const duration = (cumulative[index + 1] ?? start) - start;
      if (duration > 0)
        progress = Math.max(0, Math.min(1, (elapsed - start) / duration));

      // Ornamentals share a timestamp with the next played chord. Stop at
      // the end of this staff/sequence instead of searching later sections.
      for (let next = index + 1; next < metadata.length; next++) {
        const candidate = metadata[next]!;
        if (keyForLocation(candidate.location) !== key) break;
        if (!isPlayable(candidate)) continue;
        if (candidate.location.chordIndex > entry.location.chordIndex) {
          nextChord = candidate.location.chordIndex;
        }
        break;
      }
    }

    activeTargets.forEach((paint) =>
      paint(entry.location.chordIndex, nextChord, progress, paused),
    );
  }

  function sync() {
    frame = undefined;
    const state = store.getState();
    const {
      currentlyPlayingMetadata: metadata,
      currentChordIndex,
      audioContext,
      audioMetadata,
    } = state;
    if (
      !metadata?.length ||
      state.showPlaybackModal ||
      audioMetadata.editingLoopRange
    ) {
      previousTargets?.forEach((paint) => paint(-1, undefined, 0, false));
      previousTargets = undefined;
      return;
    }

    if (!audioMetadata.playing || !audioContext || anchorTime === null) {
      paint(metadata, currentChordIndex, undefined, undefined, true);
      return;
    }

    const now = performance.now();
    const delta = Math.min(100, Math.max(0, now - lastFrameTime));
    lastFrameTime = now;
    const audioElapsedMs = Math.max(
      0,
      (audioContext.currentTime - anchorTime) * 1000,
    );
    if (audioContext.state === "running") {
      if (!audioStarted && audioContext.currentTime >= anchorTime) {
        audioStarted = true;
        elapsedMs = audioElapsedMs;
      } else if (audioStarted) {
        elapsedMs += delta;
        // Smooth over AudioContext clock quantization on iOS.
        elapsedMs +=
          (audioElapsedMs - elapsedMs) * (1 - Math.exp(-delta / 500));
      }
    } else if (audioStarted) {
      elapsedMs += delta;
    }

    const cumulative = getPlaybackCumulativeSeconds(
      metadata,
      state.playbackSpeed,
    );
    const total = cumulative[metadata.length] ?? 0;
    if (audioStarted && total > 0) {
      const absolute =
        (cumulative[anchorIndex % metadata.length] ?? 0) + elapsedMs / 1000;
      const elapsed = state.looping
        ? absolute % total
        : Math.min(absolute, total);
      let index = findPlaybackSegmentIndex(
        cumulative,
        metadata.length,
        elapsed,
      );
      // The editing compiler appends a zero-duration end marker.
      while (index > 0 && !isPlayable(metadata[index]!)) index--;
      paint(metadata, index, cumulative, elapsed);
    } else {
      paint(metadata, currentChordIndex);
    }
    frame = requestAnimationFrame(sync);
  }

  function update(state: ReturnType<Store["getState"]>) {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    if (anchorTime !== state.playbackStartedAtAudioTime) {
      anchorTime = state.playbackStartedAtAudioTime;
      anchorIndex = state.currentChordIndex;
      lastFrameTime = performance.now();
      audioStarted = false;
      elapsedMs = 0;
    }
    refresh();
  }

  function refresh() {
    // Store subscribers can run before React mounts the newly pinned row.
    if (frame === undefined) frame = requestAnimationFrame(sync);
  }

  const unsubscribe = store.subscribe((state, previous) => {
    if (
      state.audioMetadata.playing !== previous.audioMetadata.playing ||
      state.playbackStartedAtAudioTime !==
        previous.playbackStartedAtAudioTime ||
      state.showPlaybackModal !== previous.showPlaybackModal ||
      state.audioMetadata.editingLoopRange !==
        previous.audioMetadata.editingLoopRange ||
      state.currentlyPlayingMetadata !== previous.currentlyPlayingMetadata ||
      (!state.audioMetadata.playing &&
        state.currentChordIndex !== previous.currentChordIndex)
    )
      update(state);
  });
  update(store.getState());

  return {
    refresh,
    register(key: string, paint: PaintPlayhead) {
      let callbacks = targets.get(key);
      if (!callbacks) {
        callbacks = new Set();
        targets.set(key, callbacks);
      }
      callbacks.add(paint);
      if (frame === undefined) update(store.getState());
      return () => {
        callbacks.delete(paint);
        if (callbacks.size === 0) targets.delete(key);
        if (targets.size === 0) {
          unsubscribe();
          if (frame !== undefined) cancelAnimationFrame(frame);
          clocks.delete(store);
        }
      };
    },
  };
}

const clocks = new WeakMap<Store, ReturnType<typeof createPlayheadClock>>();

export function useEditingPlayhead({
  enabled = true,
  sectionIndex,
  subSectionIndex,
  chordSequenceIndex,
  containerRef,
  playheadRef,
  measure,
}: {
  enabled?: boolean;
  sectionIndex: number;
  subSectionIndex: number;
  chordSequenceIndex?: number;
  containerRef: RefObject<HTMLElement | null>;
  playheadRef: RefObject<HTMLDivElement | null>;
  measure: (
    container: HTMLElement,
    chordIndex: number,
  ) => PlayheadPosition | null;
}) {
  const store = useTabStoreApi();

  useEffect(() => {
    const playhead = playheadRef.current;
    const container = containerRef.current;
    if (!enabled || !playhead || !container) return;

    let clock = clocks.get(store);
    if (!clock) {
      clock = createPlayheadClock(store);
      clocks.set(store, clock);
    }

    let currentIndex = -1;
    let nextIndex: number | undefined;
    let currentPosition: PlayheadPosition | null = null;
    let nextPosition: PlayheadPosition | null = null;
    let lastDocument = store.getState().tabData;
    let lastTuning = store.getState().tuning;
    let dirty = true;
    const invalidate = () => {
      dirty = true;
      clock?.refresh();
    };
    const resize = new ResizeObserver(invalidate);
    const mutations = new MutationObserver(invalidate);

    const unregister = clock.register(
      locationKey(sectionIndex, subSectionIndex, chordSequenceIndex),
      (current, next, progress, paused) => {
        if (current < 0) {
          playhead.style.opacity = "0";
          resize.disconnect();
          mutations.disconnect();
          currentIndex = -1;
          dirty = true;
          return;
        }

        if (currentIndex < 0) {
          resize.observe(container);
          mutations.observe(container, { childList: true, subtree: true });
        }
        const { tabData, tuning } = store.getState();
        if (
          dirty ||
          current !== currentIndex ||
          next !== nextIndex ||
          tabData !== lastDocument ||
          tuning !== lastTuning
        ) {
          currentIndex = current;
          nextIndex = next;
          lastDocument = tabData;
          lastTuning = tuning;
          currentPosition = measure(container, current);
          nextPosition = next === undefined ? null : measure(container, next);
          dirty = false;
        }

        if (!currentPosition) {
          playhead.style.opacity = "0";
          return;
        }
        const { x, y, width, height } = currentPosition;
        const distance =
          nextPosition &&
          Math.abs(nextPosition.y - y) <= 40 &&
          nextPosition.x > x
            ? nextPosition.x - x
            : width / 2;
        const left = x - 1 + (paused ? -10 : distance * progress);
        if (playhead.style.opacity !== "1") playhead.style.opacity = "1";
        if (height !== undefined && playhead.style.height !== `${height}px`) {
          playhead.style.height = `${height}px`;
        }
        playhead.style.transform = `translate3d(${left}px, ${y}px, 0)`;
      },
    );

    return () => {
      unregister();
      playhead.style.opacity = "0";
      resize.disconnect();
      mutations.disconnect();
    };
  }, [
    enabled,
    sectionIndex,
    subSectionIndex,
    chordSequenceIndex,
    containerRef,
    playheadRef,
    measure,
    store,
  ]);
}
