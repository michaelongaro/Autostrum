import {
  memo,
  useLayoutEffect,
  useMemo,
  useState,
  type RefObject,
} from "react";
import {
  useTabStore,
  useTabStoreShallow,
  type PlaybackLoopDelaySpacerChord,
  type PlaybackStrummedChord,
  type PlaybackTabChord,
} from "~/stores/TabStore";
import { isLoopRangeChordDimmed } from "~/utils/loopRangeHelpers";
import {
  closestPlaybackChordPosition,
  playbackOverscanPx,
  visiblePlaybackCopies,
  type PlaybackViewportLayout,
} from "~/utils/playbackViewport";

interface PlaybackVisibleChords {
  frozenScrollPosition?: number | null;
  chordLayoutData: PlaybackViewportLayout;
  expandedTabData: (
    PlaybackTabChord | PlaybackStrummedChord | PlaybackLoopDelaySpacerChord
  )[];
  chordRepetitions: number[];
  initialPlaceholderWidth: number;
  loopDelay: number;
  scrollPositionRef: RefObject<number>;
  positionReaderRef: RefObject<(() => number | null) | null>;
  isGlideScrubbing: boolean;
  renderChord: (props: {
    chord:
      PlaybackTabChord | PlaybackStrummedChord | PlaybackLoopDelaySpacerChord;
    index: number;
    prevChord?:
      PlaybackTabChord | PlaybackStrummedChord | PlaybackLoopDelaySpacerChord;
    nextChord?:
      PlaybackTabChord | PlaybackStrummedChord | PlaybackLoopDelaySpacerChord;
    isFirstChordInTab: boolean;
    isLastChordInTab: boolean;
    isDimmed: boolean;
    isHighlighted: boolean;
  }) => React.ReactNode;
}

function PlaybackVisibleChords({
  frozenScrollPosition = null,
  chordLayoutData,
  expandedTabData,
  chordRepetitions,
  initialPlaceholderWidth,
  loopDelay,
  scrollPositionRef,
  positionReaderRef,
  isGlideScrubbing,
  renderChord,
}: PlaybackVisibleChords) {
  const { playing, visiblePlaybackContainerWidth, pausedChordIndex } =
    useTabStoreShallow((state) => ({
      playing: state.audioMetadata.playing,
      visiblePlaybackContainerWidth: state.visiblePlaybackContainerWidth,
      pausedChordIndex:
        state.audioMetadata.playing || isGlideScrubbing
          ? 0
          : state.currentChordIndex,
    }));

  const pausedPosition =
    (chordLayoutData.scrollPositions[pausedChordIndex] ?? 0) +
    (chordRepetitions[pausedChordIndex] ?? 0) * chordLayoutData.totalWidth;
  const moving = frozenScrollPosition === null && (playing || isGlideScrubbing);
  const anchorPosition =
    frozenScrollPosition ?? (moving ? null : pausedPosition);
  const overscan = useMemo(
    () => playbackOverscanPx(chordLayoutData),
    [chordLayoutData],
  );
  const [windowCenter, setWindowCenter] = useState(pausedPosition);

  useLayoutEffect(() => {
    let rafId = 0;
    let lastCenter: number | undefined;
    const refresh = () => {
      const position = playing
        ? (positionReaderRef.current?.() ?? scrollPositionRef.current)
        : (anchorPosition ?? scrollPositionRef.current);
      // Fresh timeline sampling is cheap. React only moves the mounted window
      // after consuming a third of its buffer, leaving headroom for the commit.
      if (
        lastCenter === undefined ||
        Math.abs(position - lastCenter) >= overscan / 3
      ) {
        lastCenter = position;
        setWindowCenter(position);
      }
      if (moving) rafId = requestAnimationFrame(refresh);
    };
    refresh();
    return () => cancelAnimationFrame(rafId);
  }, [
    anchorPosition,
    playing,
    chordLayoutData,
    moving,
    overscan,
    positionReaderRef,
    scrollPositionRef,
  ]);

  const center = anchorPosition ?? windowCenter;
  const visibleChords = useMemo(
    () =>
      visiblePlaybackCopies(
        chordLayoutData,
        center,
        visiblePlaybackContainerWidth,
        overscan,
      ),
    [chordLayoutData, center, visiblePlaybackContainerWidth, overscan],
  );
  return (
    <>
      {visibleChords.map(({ index, repetition, left }) => {
        const chord = expandedTabData[index];
        if (!chord) return null;
        return (
          <VisiblePlaybackChord
            key={repetition + ":" + index}
            index={index}
            repetition={repetition}
            center={center}
            chordLayoutData={chordLayoutData}
            width={chordLayoutData.chordWidths[index] ?? 0}
            left={left + initialPlaceholderWidth}
            chord={chord}
            prevChord={expandedTabData[index - 1]}
            nextChord={expandedTabData[index + 1]}
            isFirstChordInTab={
              chord.isFirstChordInTab === true &&
              (loopDelay !== 0 || (index === 0 && repetition === 0))
            }
            isLastChordInTab={
              chord.isLastChordInTab === true && loopDelay !== 0
            }
            renderChord={renderChord}
          />
        );
      })}
    </>
  );
}

type RenderChord = PlaybackVisibleChords["renderChord"];
type VisiblePlaybackChordProps = Omit<
  Parameters<RenderChord>[0],
  "isDimmed" | "isHighlighted"
> & {
  repetition: number;
  center: number;
  chordLayoutData: PlaybackViewportLayout;
  width: number;
  left: number;
  renderChord: RenderChord;
};

const VisiblePlaybackChord = memo(function VisiblePlaybackChord({
  index,
  repetition,
  center,
  chordLayoutData,
  width,
  left,
  renderChord,
  chord,
  prevChord,
  nextChord,
  isFirstChordInTab,
  isLastChordInTab,
}: VisiblePlaybackChordProps) {
  const isHighlighted = useTabStore((state) => {
    const { audioMetadata, currentChordIndex } = state;
    if (!state.currentlyPlayingMetadata || audioMetadata.editingLoopRange)
      return false;
    const { scrollPositions, totalWidth } = chordLayoutData;
    const activePosition = closestPlaybackChordPosition(
      currentChordIndex,
      scrollPositions,
      totalWidth,
      center,
    );
    const activeRepetition =
      totalWidth > 0
        ? Math.round(
            (activePosition - (scrollPositions[currentChordIndex] ?? 0)) /
              totalWidth,
          )
        : 0;
    return (
      repetition < activeRepetition ||
      (repetition === activeRepetition &&
        (index < currentChordIndex ||
          (index === currentChordIndex && audioMetadata.playing)))
    );
  });
  const isDimmed = useTabStore(
    (state) =>
      state.audioMetadata.editingLoopRange &&
      isLoopRangeChordDimmed({
        index,
        draftStartIndex: state.draftLoopStartIndex,
        draftEndIndex: state.draftLoopEndIndex,
      }),
  );

  return (
    <div style={{ position: "absolute", width, left }}>
      {renderChord({
        chord,
        index,
        prevChord,
        nextChord,
        isFirstChordInTab,
        isLastChordInTab,
        isDimmed,
        isHighlighted,
      })}
    </div>
  );
});

export default memo(PlaybackVisibleChords);
