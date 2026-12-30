import { useCallback, type RefObject } from "react";
import { useEditingPlayhead } from "~/hooks/useEditingPlayhead";
import {
  EDITING_TAB_PALM_MUTE_HEIGHT_PX,
  EDITING_TAB_STAFF_LINE_HEIGHT_PX,
  EDITING_TAB_STAFF_LINE_INSET_PX,
} from "~/utils/editingTabGeometry";
import { getElementCssZoomForRect } from "~/utils/staticTabGeometry";

interface ChordLayoutPos {
  x: number;
  y: number;
  width: number;
}

function measureChordPosition(
  container: HTMLElement,
  sectionIndex: number,
  subSectionIndex: number,
  chordIndex: number,
): ChordLayoutPos | null {
  const element = container.querySelector<HTMLElement>(
    `#section${sectionIndex}-subSection${subSectionIndex}-chord${chordIndex}`,
  );
  if (!element) return null;

  const containerRect = container.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  // Transforms use local layout pixels. Rects already include the editor's
  // CSS zoom, so convert them before positioning a playhead inside that editor.
  const zoom = getElementCssZoomForRect(container, 1, container.offsetHeight);

  return {
    x: (rect.left - containerRect.left + rect.width / 2) / zoom,
    y:
      (rect.top - containerRect.top) / zoom +
      EDITING_TAB_PALM_MUTE_HEIGHT_PX +
      EDITING_TAB_STAFF_LINE_INSET_PX,
    width: rect.width / zoom,
  };
}

export function useEditingTabPlayhead({
  sectionIndex,
  subSectionIndex,
  containerRef,
  playheadRef,
  measurePosition = measureChordPosition,
}: {
  sectionIndex: number;
  subSectionIndex: number;
  containerRef: RefObject<HTMLElement | null>;
  playheadRef: RefObject<HTMLDivElement | null>;
  measurePosition?: typeof measureChordPosition;
}) {
  const measure = useCallback(
    (container: HTMLElement, chord: number) =>
      measurePosition(container, sectionIndex, subSectionIndex, chord),
    [measurePosition, sectionIndex, subSectionIndex],
  );
  useEditingPlayhead({
    sectionIndex,
    subSectionIndex,
    containerRef,
    playheadRef,
    measure,
  });
}

export const EDITING_TAB_PLAYHEAD_HEIGHT_PX = EDITING_TAB_STAFF_LINE_HEIGHT_PX;
