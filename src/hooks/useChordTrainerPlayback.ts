import { useCallback, useEffect, useRef, useState } from "react";
import { useIsomorphicLayoutEffect } from "@react-hookz/web";
import type Soundfont from "soundfont-player";
import type { ChordTrainerPreset } from "~/data/tools/chordTrainerPresets";
import type { ChordTrainerStrummingPattern } from "~/data/tools/chordTrainerStrummingPatterns";
import { useTabStoreApi, type TabState } from "~/stores/TabStore";
import {
  APPEND_CHUNK_SIZE,
  CHORD_ITEM_WIDTH,
  PATTERN_KEEP_PAST_GROUPS,
  PATTERN_TOTAL_CHORD_WIDTH,
  TOTAL_CHORD_WIDTH,
  appendQueue,
  buildInitialQueue,
  getCenteredChordIndex,
  getChordStartScrollX,
  getInitialQueueLength,
  getPatternItemStride,
  getPatternLength,
  getPatternPlayheadProgress,
  getPatternTrimCount,
  getPatternVisualScrollX,
  shouldExtendPatternQueue,
  type ChordTrainerQueueItem,
} from "~/utils/chordTrainerQueue";
import {
  playNoteColumn,
  stopActivePlaybackStrings,
} from "~/utils/playGeneratedAudioHelpers";
import { DEFAULT_TUNING, parse } from "~/utils/tunings";

const STANDARD_TUNING = parse(DEFAULT_TUNING);
const MIN_EDGE_OPACITY = 0.18;
const PATTERN_SLIDE_MS = 380;
const EMPTY_PLAYING_STRINGS: (
  Soundfont.Player | AudioBufferSourceNode | undefined
)[] = [undefined, undefined, undefined, undefined, undefined, undefined];

interface UseChordTrainerPlaybackArgs {
  selectedChords: ChordTrainerPreset[];
  strummingPattern: ChordTrainerStrummingPattern;
  tempo: number;
  audioEnabled: boolean;
  /** Watched only so toggling color-coding pauses and parks on the current chord. */
  colorCoded: boolean;
}

function stopPlayingStrings(
  currentlyPlayingStrings: (
    Soundfont.Player | AudioBufferSourceNode | undefined
  )[],
  audioContext: AudioContext | null,
) {
  stopActivePlaybackStrings(
    currentlyPlayingStrings,
    audioContext?.currentTime ?? 0,
  );
}

function playQueuedChord({
  chord,
  bpm,
  strum,
  variationSeed,
  audioEnabled,
  currentlyPlayingStrings,
  audioSystem,
}: {
  audioSystem: Pick<
    TabState,
    "audioContext" | "masterVolumeGainNode" | "currentInstrument"
  >;
  chord: ChordTrainerPreset;
  bpm: number;
  strum: string;
  variationSeed: number;
  audioEnabled: boolean;
  currentlyPlayingStrings: (
    Soundfont.Player | AudioBufferSourceNode | undefined
  )[];
}) {
  if (!strum || !audioEnabled) return;

  const { audioContext, masterVolumeGainNode, currentInstrument } = audioSystem;

  if (
    audioContext?.state !== "running" ||
    !masterVolumeGainNode ||
    !currentInstrument
  )
    return;

  void playNoteColumn({
    tuning: STANDARD_TUNING,
    capo: 0,
    bpm: bpm * 1.4,
    variationSeed,
    currColumn: ["", ...chord.frets, strum, "quarter", `${bpm * 1.4}`],
    audioContext,
    masterVolumeGainNode,
    currentInstrument,
    currentlyPlayingStrings,
  }).catch((error: unknown) => {
    console.error("Unable to play chord trainer audio:", error);
  });
}

function useChordTrainerPlayback({
  selectedChords,
  strummingPattern,
  tempo,
  audioEnabled,
  colorCoded,
}: UseChordTrainerPlaybackArgs) {
  const store = useTabStoreApi();
  // Remaining refs are the imperative playback engine: DOM nodes, rAF, and
  // the scroll/queue values that rAF mutates between React commits. Config
  // is not mirrored into refs because changing it pauses and parks on the
  // current chord.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sliderContainerRef = useRef<HTMLDivElement | null>(null);
  const currentlyPlayingStringsRef = useRef<
    (Soundfont.Player | AudioBufferSourceNode | undefined)[]
  >(EMPTY_PLAYING_STRINGS.slice());
  const queueRef = useRef<ChordTrainerQueueItem[]>([]);
  const scrollXRef = useRef(0);
  const visualScrollXRef = useRef(0);
  const stageWidthRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const lastTriggeredIndexRef = useRef(-1);
  const queueMutationPendingRef = useRef(false);
  const pendingTrimCountRef = useRef(0);
  const isPlayingRef = useRef(false);
  const playRequestIdRef = useRef(0);
  const currentItemIndexRef = useRef(0);

  const [queue, setQueue] = useState<ChordTrainerQueueItem[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentItemIndex, setCurrentItemIndex] = useState(0);

  const selectedChordKey = selectedChords.map((chord) => chord.id).join(",");
  const patternId = strummingPattern.id;
  const patternLength = getPatternLength(strummingPattern);
  const isPatternVisualizer = strummingPattern.showIcons;

  const commitItemIndex = useCallback((index: number) => {
    if (currentItemIndexRef.current === index) return;
    currentItemIndexRef.current = index;
    setCurrentItemIndex(index);
  }, []);

  const updateStrumPlayhead = useCallback(() => {
    if (!isPatternVisualizer) return;

    const stageElement = stageRef.current;
    if (!stageElement) return;

    const row = stageElement.querySelector<HTMLElement>(
      "[data-strum-pattern-row]",
    );
    const playhead = stageElement.querySelector<HTMLElement>(
      "[data-strum-playhead]",
    );
    if (!row || !playhead) return;

    const rowWidth = row.offsetWidth;
    if (rowWidth <= 0) return;

    const progress = getPatternPlayheadProgress(
      scrollXRef.current,
      patternLength,
    );
    playhead.dataset.progress = progress.toFixed(4);
    playhead.style.transform = `translate3d(${(progress * rowWidth).toFixed(3)}px, 0, 0) translateX(-50%)`;
  }, [isPatternVisualizer, patternLength]);

  const updateStreamStyles = useCallback(
    (scrollX: number) => {
      const stageElement = stageRef.current;
      const sliderElement = sliderContainerRef.current;
      if (!stageElement || !sliderElement) return;

      const stageWidth = stageWidthRef.current || stageElement.clientWidth;
      if (!stageWidth) return;

      const stride = getPatternItemStride(isPatternVisualizer);
      const baseOffset = stageWidth / 2 - CHORD_ITEM_WIDTH / 2;
      const centerX = stageWidth / 2;
      const maxDistance = centerX + CHORD_ITEM_WIDTH / 2;

      sliderElement.style.transform = `translate3d(${(baseOffset - scrollX).toFixed(3)}px, 0, 0)`;

      const children = Array.from(sliderElement.children) as HTMLDivElement[];

      children.forEach((child, index) => {
        const itemCenter =
          baseOffset - scrollX + index * stride + CHORD_ITEM_WIDTH / 2;
        const distanceRatio = Math.min(
          Math.abs(itemCenter - centerX) / maxDistance,
          1,
        );
        const opacity = Math.max(1 - distanceRatio * 0.82, MIN_EDGE_OPACITY);
        const blur = distanceRatio > 0.75 ? (distanceRatio - 0.75) * 4 : 0;

        child.style.opacity = opacity.toFixed(3);
        child.style.filter = `blur(${blur.toFixed(2)}px)`;
        child.style.zIndex = `${Math.round((1 - distanceRatio) * 100)}`;
      });

      updateStrumPlayhead();
    },
    [isPatternVisualizer, updateStrumPlayhead],
  );

  const stopAnimationFrame = useCallback(() => {
    if (rafRef.current === null) return;

    window.cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const pausePlayback = useCallback(() => {
    playRequestIdRef.current += 1;
    isPlayingRef.current = false;
    stopAnimationFrame();
    lastFrameTimeRef.current = null;

    const currentIndex = getCenteredChordIndex(scrollXRef.current);
    scrollXRef.current = getChordStartScrollX(currentIndex);
    lastTriggeredIndexRef.current = currentIndex - 1;
    commitItemIndex(currentIndex);
    visualScrollXRef.current = isPatternVisualizer
      ? getPatternVisualScrollX(currentIndex, patternLength)
      : scrollXRef.current;
    updateStreamStyles(visualScrollXRef.current);
    stopPlayingStrings(
      currentlyPlayingStringsRef.current,
      store.getState().audioContext,
    );
    setIsPlaying(false);
  }, [
    store,
    commitItemIndex,
    isPatternVisualizer,
    patternLength,
    stopAnimationFrame,
    updateStreamStyles,
  ]);

  const resetPlaybackHead = useCallback(() => {
    scrollXRef.current = 0;
    visualScrollXRef.current = 0;
    lastFrameTimeRef.current = null;
    lastTriggeredIndexRef.current = -1;
    currentItemIndexRef.current = 0;
    queueMutationPendingRef.current = false;
    pendingTrimCountRef.current = 0;
  }, []);

  const resetQueue = useCallback(() => {
    playRequestIdRef.current += 1;
    isPlayingRef.current = false;
    stopAnimationFrame();
    resetPlaybackHead();
    queueRef.current = [];
    stopPlayingStrings(
      currentlyPlayingStringsRef.current,
      store.getState().audioContext,
    );
    setQueue([]);
    setCurrentItemIndex(0);
    setIsPlaying(false);
    updateStreamStyles(0);
  }, [store, resetPlaybackHead, stopAnimationFrame, updateStreamStyles]);

  const rebuildQueue = useCallback(
    (chords: ChordTrainerPreset[], pattern: ChordTrainerStrummingPattern) => {
      playRequestIdRef.current += 1;
      isPlayingRef.current = false;
      stopAnimationFrame();
      resetPlaybackHead();
      stopPlayingStrings(
        currentlyPlayingStringsRef.current,
        store.getState().audioContext,
      );

      const nextQueue = buildInitialQueue(chords, pattern);
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      setCurrentItemIndex(0);
      setIsPlaying(false);
    },
    [store, resetPlaybackHead, stopAnimationFrame],
  );

  const prevPatternIdRef = useRef(patternId);
  const prevSelectedChordKeyRef = useRef(selectedChordKey);

  useIsomorphicLayoutEffect(() => {
    const patternChanged = prevPatternIdRef.current !== patternId;
    const chordsChanged = prevSelectedChordKeyRef.current !== selectedChordKey;
    prevPatternIdRef.current = patternId;
    prevSelectedChordKeyRef.current = selectedChordKey;

    if (selectedChords.length === 0) {
      resetQueue();
      return;
    }

    if (queueRef.current.length === 0 || patternChanged || chordsChanged) {
      rebuildQueue(selectedChords, strummingPattern);
    }
  }, [
    patternId,
    rebuildQueue,
    resetQueue,
    selectedChordKey,
    selectedChords,
    strummingPattern,
  ]);

  useIsomorphicLayoutEffect(() => {
    const trimCount = pendingTrimCountRef.current;
    if (trimCount > 0) {
      // Rewind timing/visual scroll in the same frame as the DOM catch-up
      // so the infinite strip does not jump when old items unmount.
      scrollXRef.current -= trimCount * TOTAL_CHORD_WIDTH;
      lastTriggeredIndexRef.current -= trimCount;
      if (isPatternVisualizer) {
        visualScrollXRef.current -= getPatternVisualScrollX(
          trimCount,
          patternLength,
        );
      }
      pendingTrimCountRef.current = 0;
    }

    queueRef.current = queue;
    queueMutationPendingRef.current = false;
    updateStreamStyles(
      isPatternVisualizer ? visualScrollXRef.current : scrollXRef.current,
    );
  }, [isPatternVisualizer, patternLength, queue, updateStreamStyles]);

  useEffect(() => {
    pausePlayback();
  }, [audioEnabled, colorCoded, pausePlayback, tempo]);

  useEffect(() => {
    const stageElement = stageRef.current;
    if (!stageElement || typeof ResizeObserver === "undefined") return;

    stageWidthRef.current = stageElement.clientWidth;
    updateStreamStyles(
      isPatternVisualizer ? visualScrollXRef.current : scrollXRef.current,
    );

    const observer = new ResizeObserver(([entry]) => {
      stageWidthRef.current =
        entry?.contentRect.width ?? stageElement.clientWidth;
      updateStreamStyles(
        isPatternVisualizer ? visualScrollXRef.current : scrollXRef.current,
      );
    });

    observer.observe(stageElement);

    return () => observer.disconnect();
  }, [isPatternVisualizer, updateStreamStyles]);

  useEffect(() => {
    if (!isPlaying || !isPlayingRef.current || selectedChords.length === 0) {
      stopAnimationFrame();
      lastFrameTimeRef.current = null;
      return;
    }

    const msPerStrum = (60 / tempo) * 1000 * strummingPattern.beatsPerStrum;
    const velocity = TOTAL_CHORD_WIDTH / msPerStrum;

    const tick = (time: number) => {
      if (!isPlayingRef.current) return;
      if (audioEnabled && store.getState().audioContext?.state !== "running") {
        pausePlayback();
        return;
      }

      if (lastFrameTimeRef.current === null) {
        lastFrameTimeRef.current = time;
      }

      const deltaTime = Math.min(time - lastFrameTimeRef.current, 32);
      lastFrameTimeRef.current = time;

      scrollXRef.current += velocity * deltaTime;

      const currentCenterIndex = getCenteredChordIndex(scrollXRef.current);

      if (currentCenterIndex > lastTriggeredIndexRef.current) {
        for (
          let index = lastTriggeredIndexRef.current + 1;
          index <= currentCenterIndex;
          index++
        ) {
          const targetChord = queueRef.current[index];
          if (targetChord) {
            playQueuedChord({
              audioSystem: store.getState(),
              chord: targetChord.chord,
              bpm: tempo,
              strum: targetChord.strum,
              variationSeed: Number.parseInt(
                targetChord.instanceId.slice(0, 8),
                16,
              ),
              audioEnabled,
              currentlyPlayingStrings: currentlyPlayingStringsRef.current,
            });
          }
        }

        lastTriggeredIndexRef.current = currentCenterIndex;
      }

      const shouldExtend = isPatternVisualizer
        ? shouldExtendPatternQueue(
            currentCenterIndex,
            queueRef.current.length,
            patternLength,
          )
        : currentCenterIndex + 18 >= queueRef.current.length;

      if (
        shouldExtend &&
        !queueMutationPendingRef.current &&
        selectedChords.length > 0
      ) {
        queueMutationPendingRef.current = true;
        const appendCount = isPatternVisualizer
          ? patternLength * 4
          : APPEND_CHUNK_SIZE;
        setQueue((currentQueue) =>
          appendQueue(
            currentQueue,
            selectedChords,
            strummingPattern,
            appendCount,
          ),
        );
      }

      const keepPastItems = isPatternVisualizer
        ? PATTERN_KEEP_PAST_GROUPS * patternLength
        : 8;
      const minQueueLength = getInitialQueueLength(
        isPatternVisualizer,
        patternLength,
      );
      const targetVisualScrollX = isPatternVisualizer
        ? getPatternVisualScrollX(currentCenterIndex, patternLength)
        : scrollXRef.current;
      const slideSettled =
        !isPatternVisualizer ||
        Math.abs(targetVisualScrollX - visualScrollXRef.current) < 0.5;

      let trimmedThisFrame = false;

      if (
        !queueMutationPendingRef.current &&
        slideSettled &&
        currentCenterIndex > keepPastItems &&
        queueRef.current.length > minQueueLength + APPEND_CHUNK_SIZE
      ) {
        const trimCount = isPatternVisualizer
          ? getPatternTrimCount(currentCenterIndex, patternLength)
          : currentCenterIndex - keepPastItems;
        if (trimCount > 0) {
          queueMutationPendingRef.current = true;
          pendingTrimCountRef.current = trimCount;
          trimmedThisFrame = true;
          setQueue((currentQueue) => {
            const trimmedQueue = currentQueue.slice(trimCount);
            return appendQueue(
              trimmedQueue,
              selectedChords,
              strummingPattern,
              trimCount,
            );
          });
          commitItemIndex(currentCenterIndex - trimCount);
        }
      }

      if (isPatternVisualizer) {
        const remaining = targetVisualScrollX - visualScrollXRef.current;
        const maxStep =
          (PATTERN_TOTAL_CHORD_WIDTH / PATTERN_SLIDE_MS) * deltaTime;

        if (Math.abs(remaining) <= maxStep) {
          visualScrollXRef.current = targetVisualScrollX;
        } else {
          visualScrollXRef.current += Math.sign(remaining) * maxStep;
        }

        updateStreamStyles(visualScrollXRef.current);
      } else {
        updateStreamStyles(scrollXRef.current);
      }

      if (!trimmedThisFrame) {
        commitItemIndex(currentCenterIndex);
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      stopAnimationFrame();
    };
  }, [
    store,
    audioEnabled,
    commitItemIndex,
    isPatternVisualizer,
    isPlaying,
    patternLength,
    pausePlayback,
    selectedChords,
    stopAnimationFrame,
    strummingPattern,
    tempo,
    updateStreamStyles,
  ]);

  useEffect(() => {
    const currentlyPlayingStrings = currentlyPlayingStringsRef.current;

    return () => {
      playRequestIdRef.current += 1;
      isPlayingRef.current = false;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      stopPlayingStrings(
        currentlyPlayingStrings,
        store.getState().audioContext,
      );
    };
  }, [store]);

  useEffect(
    () =>
      store.getState().subscribeAudioLifecycle((event) => {
        if (event !== "ready" && event !== "foreground") pausePlayback();
      }),
    [store, pausePlayback],
  );

  const togglePlayback = useCallback(async () => {
    if (isPlayingRef.current) {
      pausePlayback();
      return;
    }

    if (queueRef.current.length === 0 || selectedChords.length === 0) {
      return;
    }

    const requestId = ++playRequestIdRef.current;
    if (audioEnabled) {
      const ready = await store.getState().ensureAudioSystemReady();
      if (!ready || requestId !== playRequestIdRef.current) return;
    }

    isPlayingRef.current = true;
    setIsPlaying(true);
  }, [store, audioEnabled, pausePlayback, selectedChords.length]);

  return {
    stageRef,
    sliderContainerRef,
    queue,
    currentItemIndex,
    isPlaying,
    pausePlayback,
    togglePlayback,
  };
}

export default useChordTrainerPlayback;
