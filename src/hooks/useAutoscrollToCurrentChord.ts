import { useEffect, useRef, type RefObject } from "react";
import { useTabStoreShallow } from "~/stores/TabStore";
import scrollChordIntoView, {
  getChordElement,
  getChordViewportMargins,
  isLargeViewport,
} from "~/utils/scrollChordIntoView";

function useAutoscrollToCurrentChord(
  autoscrollEnabled: boolean,
  scrollContainerRef?: RefObject<HTMLElement | null>,
) {
  // Document-relative coordinates stay stable while the scroll is in flight.
  const previousRowRef = useRef<{ top: number; sectionIndex: number } | null>(
    null,
  );

  const {
    editing,
    currentlyPlayingMetadata,
    currentChordIndex,
    audioMetadata,
    interactingWithAudioProgressSlider,
  } = useTabStoreShallow((state) => ({
    editing: state.editing,
    currentlyPlayingMetadata: state.currentlyPlayingMetadata,
    currentChordIndex: state.currentChordIndex,
    audioMetadata: state.audioMetadata,
    interactingWithAudioProgressSlider:
      state.interactingWithAudioProgressSlider,
  }));

  useEffect(() => {
    if (
      !editing ||
      !audioMetadata.playing ||
      !autoscrollEnabled ||
      !currentlyPlayingMetadata?.[currentChordIndex] // Safety check
    ) {
      previousRowRef.current = null;
      return;
    }
    if (currentChordIndex === 0 && !previousRowRef.current) return;

    const currentChordLocation =
      currentlyPlayingMetadata[currentChordIndex].location;
    const currentElement = getChordElement(currentChordLocation);

    if (!currentElement) return;

    const rect = currentElement.getBoundingClientRect();
    const scrollContainer = scrollContainerRef?.current;
    const containerRect = scrollContainer?.getBoundingClientRect();
    const top =
      scrollContainer && containerRect
        ? scrollContainer.scrollTop + rect.top - containerRect.top
        : window.scrollY + rect.top;
    const { sectionIndex, chordSequenceIndex, chordIndex } =
      currentChordLocation;
    const previous = previousRowRef.current;
    if (
      previous?.sectionIndex === sectionIndex &&
      Math.abs(previous.top - top) < 50
    )
      return;
    previousRowRef.current = { top, sectionIndex };

    if (scrollContainer && containerRect) {
      if (
        rect.top < containerRect.top + 16 ||
        rect.bottom > containerRect.bottom - 16
      ) {
        scrollContainer.scrollTo({
          top: top - (scrollContainer.clientHeight - rect.height) / 2,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
        });
      }
      return;
    }

    const { topMargin, bottomMargin } = getChordViewportMargins();
    const large = isLargeViewport();
    const outOfView =
      rect.top < topMargin || rect.bottom > window.innerHeight - bottomMargin;
    const firstChordOfNewStrummingSection =
      chordSequenceIndex !== undefined &&
      previous?.sectionIndex !== sectionIndex &&
      chordIndex === 0;

    if (large || outOfView || firstChordOfNewStrummingSection) {
      scrollChordIntoView({
        location: currentChordLocation,
        rect,
        instant:
          previous !== null &&
          Math.abs(previous.top - top) > window.innerHeight * 3,
        align: large
          ? "center"
          : firstChordOfNewStrummingSection
            ? "belowHeader"
            : "comfortable",
      });
    }
  }, [
    editing,
    currentlyPlayingMetadata,
    currentChordIndex,
    autoscrollEnabled,
    audioMetadata,
    interactingWithAudioProgressSlider,
    scrollContainerRef,
  ]);
}

export default useAutoscrollToCurrentChord;
