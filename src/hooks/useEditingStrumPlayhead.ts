import { useCallback, type RefObject } from "react";
import { useEditingPlayhead } from "~/hooks/useEditingPlayhead";

interface StrumLayoutPos {
  x: number;
  y: number;
  width: number;
  height: number;
}

function measureStrumPosition(
  container: HTMLElement,
  sectionIndex: number,
  subSectionIndex: number,
  chordSequenceIndex: number,
  chordIndex: number,
): StrumLayoutPos | null {
  const element = container.querySelector<HTMLElement>(
    `#section${sectionIndex}-subSection${subSectionIndex}-chordSequence${chordSequenceIndex}-chord${chordIndex}`,
  );
  if (!element) return null;

  const spanStart = element.querySelector("[data-strum-playhead-span-start]");
  const spanEnd = element.querySelector("[data-strum-playhead-span-end]");
  if (!spanStart || !spanEnd) return null;

  const containerRect = container.getBoundingClientRect();
  const columnRect = element.getBoundingClientRect();
  const startRect = spanStart.getBoundingClientRect();
  const endRect = spanEnd.getBoundingClientRect();

  const top = startRect.top - containerRect.top;
  const bottom = endRect.bottom - containerRect.top;
  const height = Math.max(1, bottom - top);

  return {
    x: columnRect.left - containerRect.left + columnRect.width / 2,
    y: top,
    height,
    width: columnRect.width,
  };
}

export function useEditingStrumPlayhead({
  enabled,
  sectionIndex,
  subSectionIndex,
  chordSequenceIndex,
  containerRef,
  playheadRef,
}: {
  enabled: boolean;
  sectionIndex: number;
  subSectionIndex: number;
  chordSequenceIndex: number;
  containerRef: RefObject<HTMLElement | null>;
  playheadRef: RefObject<HTMLDivElement | null>;
}) {
  const measure = useCallback(
    (container: HTMLElement, chord: number) =>
      measureStrumPosition(
        container,
        sectionIndex,
        subSectionIndex,
        chordSequenceIndex,
        chord,
      ),
    [sectionIndex, subSectionIndex, chordSequenceIndex],
  );
  useEditingPlayhead({
    enabled,
    sectionIndex,
    subSectionIndex,
    chordSequenceIndex,
    containerRef,
    playheadRef,
    measure,
  });
}
