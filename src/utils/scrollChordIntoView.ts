const STICKY_HEADER_HEIGHT_PX = 64;
const MOBILE_TOP_SCROLL_PADDING_PX = 20;
const DESKTOP_TOP_SCROLL_PADDING_PX = 28;
const MOBILE_BOTTOM_VIEWPORT_PADDING_PX = 24;
const DESKTOP_BOTTOM_VIEWPORT_PADDING_PX = 32;

interface ScrollChordIntoView {
  location: {
    sectionIndex: number;
    subSectionIndex: number;
    chordSequenceIndex?: number;
    chordIndex: number;
  };
  rect?: DOMRect;
  instant?: boolean;
  align?: "comfortable" | "belowHeader" | "center";
}

export function getChordElement({
  sectionIndex,
  subSectionIndex,
  chordSequenceIndex,
  chordIndex,
}: ScrollChordIntoView["location"]): HTMLElement | null {
  if (chordSequenceIndex !== undefined) {
    return document.getElementById(
      `section${sectionIndex}-subSection${subSectionIndex}-chordSequence${chordSequenceIndex}-chord${chordIndex}`,
    );
  }

  return document.getElementById(
    `section${sectionIndex}-subSection${subSectionIndex}-chord${chordIndex}`,
  );
}

/** Matches Tailwind `lg`: width ≥ 1024, regardless of viewport height. */
export function isLargeViewport(): boolean {
  return window.innerWidth >= 1024;
}

export function getChordViewportMargins(): {
  topMargin: number;
  bottomMargin: number;
} {
  const isAboveLargeViewport = window.innerWidth >= 1024;
  const topMargin =
    STICKY_HEADER_HEIGHT_PX +
    (isAboveLargeViewport
      ? DESKTOP_TOP_SCROLL_PADDING_PX
      : MOBILE_TOP_SCROLL_PADDING_PX);
  const bottomMargin = isAboveLargeViewport
    ? DESKTOP_BOTTOM_VIEWPORT_PADDING_PX
    : MOBILE_BOTTOM_VIEWPORT_PADDING_PX;

  return { topMargin, bottomMargin };
}

function getComfortableChordOffset(rect: DOMRect): number {
  const { topMargin } = getChordViewportMargins();
  const preferredTopOffset = Math.round(
    window.innerHeight * 0.24 - rect.height / 2,
  );

  return Math.max(topMargin, preferredTopOffset);
}

function getCenteredChordOffset(rect: DOMRect): number {
  return Math.round(window.innerHeight / 2 - rect.height / 2);
}

export default function scrollChordIntoView({
  location,
  rect = getChordElement(location)?.getBoundingClientRect(),
  instant = false,
  align = "comfortable",
}: ScrollChordIntoView) {
  if (!rect) return;

  const offset =
    align === "belowHeader"
      ? getChordViewportMargins().topMargin
      : align === "center"
        ? getCenteredChordOffset(rect)
        : getComfortableChordOffset(rect);

  // Native scrolling replaces an in-flight scroll when a new row takes over.
  window.scrollTo({
    top: window.scrollY + rect.top - offset,
    behavior:
      instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
  });
}
