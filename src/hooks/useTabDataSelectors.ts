import { useMemo } from "react";
import {
  useTabStore,
  useTabStoreShallow,
  type ChordSection,
  type ChordSequence,
  type FullNoteLengths,
  type TabMeasureLine,
  type TabNote,
  type TabSection,
} from "~/stores/TabStore";
import { getMeasureLineBpmDisplay } from "~/utils/measureLineBpm";
import { beamBreaksAtTabColumn } from "~/utils/noteLengthBeaming";
import {
  getTabPalmMuteValues,
  type PalmMuteValue,
} from "~/utils/palmMuteEditing";
import type { TabState } from "~/stores/tab/types";
import sectionIsEffectivelyEmpty from "~/utils/sectionIsEffectivelyEmpty";
import { isTabMeasureLine, isTabNote } from "~/utils/tabNoteHelpers";

/**
 * Fine-grained tabData selectors for the editing tree.
 *
 * Rules of thumb (keep re-renders local):
 * - Parents map by ID/type lists, never by full section/subsection objects.
 * - Leaves select only the column/fields they render.
 * - Event handlers should read their session through `useTabDataGetter()` or
 *   `useTabStoreApi().getState()` instead of widening a React subscription.
 * - Prefer primitives / ID arrays so `useTabStoreShallow`
 *   keeps results stable across unrelated immer updates.
 */

const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_TYPE_ARRAY: ("tab" | "chord" | "note" | "measureLine")[] = [];
const EMPTY_PALM_MUTE_ARRAY: (PalmMuteValue | null)[] = [];

/** PM controls update on coverage/structure edits without subscribing to frets or playback. */
export const useTabPalmMuteValues = (
  sectionIndex: number,
  subSectionIndex: number,
  enabled: boolean,
) =>
  useTabStoreShallow((state) => {
    if (!enabled) return EMPTY_PALM_MUTE_ARRAY;
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    return sub?.type === "tab"
      ? getTabPalmMuteValues(sub.data)
      : EMPTY_PALM_MUTE_ARRAY;
  });

/**
 * Section IDs only — stable across nested note edits (immer structural sharing
 * keeps sibling section objects intact; useShallow keeps this ID list stable).
 */
export const useSectionIds = () => {
  return useTabStoreShallow(
    (state) => state.tabData.map((section) => section.id) ?? EMPTY_STRING_ARRAY,
  );
};

/**
 * Section titles only — primitive list stays useShallow-stable across nested
 * note edits (sibling section objects are structurally shared by immer).
 */
export const useSectionTitles = () => {
  return useTabStoreShallow(
    (state) =>
      state.tabData.map((section) => section.title) ?? EMPTY_STRING_ARRAY,
  );
};

/** Stable choices: fret edits do not invalidate section-picker UI. */
export const useSectionOptions = () => {
  const ids = useSectionIds();
  const titles = useSectionTitles();
  return useMemo(
    () => ids.map((id, index) => ({ id, title: titles[index] ?? "" })),
    [ids, titles],
  );
};

export const useSectionTitle = (sectionIndex: number) => {
  return useTabStoreShallow(
    (state) => state.tabData[sectionIndex]?.title ?? "",
  );
};

export const useSectionId = (sectionIndex: number) => {
  return useTabStoreShallow((state) => state.tabData[sectionIndex]?.id ?? "");
};

export const useSubSectionIds = (sectionIndex: number) => {
  return useTabStoreShallow((state) => {
    const section = state.tabData[sectionIndex];
    if (!section) return EMPTY_STRING_ARRAY;
    return section.data.map((sub) => sub.id);
  });
};

export const useSubSectionTypes = (sectionIndex: number) => {
  return useTabStoreShallow((state) => {
    const section = state.tabData[sectionIndex];
    if (!section) return EMPTY_TYPE_ARRAY as ("tab" | "chord")[];
    return section.data.map((sub) => sub.type);
  });
};

export const useSectionDataLength = (sectionIndex: number) => {
  return useTabStoreShallow(
    (state) => state.tabData[sectionIndex]?.data.length ?? 0,
  );
};

export const useSectionData = (sectionIndex: number) => {
  return useTabStoreShallow((state) => state.tabData[sectionIndex]!);
};

export const useSubSectionData = (
  sectionIndex: number,
  subSectionIndex: number,
) => {
  return useTabStoreShallow((state) => {
    // May be undefined while AnimatePresence keeps an exiting child mounted.
    return state.tabData[sectionIndex]?.data[subSectionIndex];
  });
};

export const useTabSubSectionData = (
  sectionIndex: number,
  subSectionIndex: number,
): TabSection | undefined => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    return sub?.type === "tab" ? sub : undefined;
  });
};

/** Primitive fields for TabSection chrome — avoids re-rendering on note edits. */
export const useTabSubSectionMeta = (
  sectionIndex: number,
  subSectionIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "tab") {
      return {
        id: "",
        bpm: -1,
        repetitions: 1,
        baseNoteLength: "quarter" as const,
        columnCount: 0,
      };
    }
    return {
      id: sub.id,
      bpm: sub.bpm,
      repetitions: sub.repetitions,
      baseNoteLength: sub.baseNoteLength,
      columnCount: sub.data.length,
    };
  });
};

/** Single primitive — e.g. measure-line BPM placeholder fallback. */
export const useTabSubSectionBpm = (
  sectionIndex: number,
  subSectionIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    return sub?.type === "tab" ? sub.bpm : -1;
  });
};

/**
 * Sticky measure-line BPM display: whether to show the above-staff label and
 * the effective before/after BPMs (placeholder uses bpmBefore).
 */
export const useMeasureLineBpmDisplay = (
  sectionIndex: number,
  subSectionIndex: number,
  columnIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "tab") {
      return {
        show: false,
        bpm: state.bpm,
        bpmBefore: state.bpm,
        bpmAfter: state.bpm,
      };
    }

    return getMeasureLineBpmDisplay({
      columns: sub.data,
      measureLineIndex: columnIndex,
      subSectionBpm: sub.bpm,
      baselineBpm: state.bpm,
    });
  });
};

function createTabColumnListSelector<T extends string>(
  sectionIndex: number,
  subSectionIndex: number,
  project: (column: TabSection["data"][number]) => T,
) {
  let previousData: TabSection["data"] | undefined;
  let value: T[] = [];
  return (state: TabState) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    const data = sub?.type === "tab" ? sub.data : undefined;
    if (data !== previousData) {
      previousData = data;
      // Fret edits change the source array without changing its structure.
      // Check the projection once per edit, then reuse it on playback ticks.
      if (!data) value = [];
      else if (
        data.length !== value.length ||
        data.some((column, index) => project(column) !== value[index])
      ) {
        value = data.map(project);
      }
    }
    return value;
  };
}

function useTabColumnList<T extends string>(
  sectionIndex: number,
  subSectionIndex: number,
  project: (column: TabSection["data"][number]) => T,
) {
  const select = useMemo(
    () => createTabColumnListSelector(sectionIndex, subSectionIndex, project),
    [sectionIndex, subSectionIndex, project],
  );
  return useTabStore(select);
}

const columnId = (column: TabSection["data"][number]) => column.id;
const columnType = (column: TabSection["data"][number]) => column.type;

export const useTabColumnIds = (
  sectionIndex: number,
  subSectionIndex: number,
) => useTabColumnList(sectionIndex, subSectionIndex, columnId);

export const useTabColumnTypes = (
  sectionIndex: number,
  subSectionIndex: number,
) => useTabColumnList(sectionIndex, subSectionIndex, columnType);

/** Single column — only this column's subscribers re-render when it changes. */
export const useTabNoteColumnData = (
  sectionIndex: number,
  subSectionIndex: number,
  columnIndex: number,
): TabNote | undefined => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "tab") return undefined;
    const column = sub.data[columnIndex];
    return column && isTabNote(column) ? column : undefined;
  });
};

export const useTabMeasureLineColumnData = (
  sectionIndex: number,
  subSectionIndex: number,
  columnIndex: number,
): TabMeasureLine | undefined => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "tab") return undefined;
    const column = sub.data[columnIndex];
    return column && isTabMeasureLine(column) ? column : undefined;
  });
};

/**
 * Neighbor metadata for note-length beams / delete guards — primitives only so
 * unrelated string edits in this column don't pull neighbors along, and
 * neighbor note-length edits do update this column's guide.
 */
export const useTabColumnNeighborMeta = (
  sectionIndex: number,
  subSectionIndex: number,
  columnIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "tab") {
      return {
        columnCount: 0,
        baseNoteLength: "quarter" as const,
        previousNoteLength: undefined as FullNoteLengths | undefined,
        nextNoteLength: undefined as FullNoteLengths | undefined,
        previousIsRestStrum: undefined as boolean | undefined,
        nextIsRestStrum: undefined as boolean | undefined,
        previousIsMeasureLine: false,
        nextIsMeasureLine: false,
        isFirstInGroup: true,
        isLastInGroup: true,
        breakBeamWithPrevious: true,
        breakBeamWithNext: true,
      };
    }

    const previousColumn =
      columnIndex > 0 ? sub.data[columnIndex - 1] : undefined;
    const nextColumn =
      columnIndex < sub.data.length - 1 ? sub.data[columnIndex + 1] : undefined;

    const previousColumnIsPlayable =
      previousColumn !== undefined && isTabNote(previousColumn);
    const nextColumnIsPlayable =
      nextColumn !== undefined && isTabNote(nextColumn);

    const previousIsMeasureLine =
      previousColumn !== undefined && isTabMeasureLine(previousColumn);
    const nextIsMeasureLine =
      nextColumn !== undefined && isTabMeasureLine(nextColumn);

    const isLastColumn = columnIndex === sub.data.length - 1;
    const beamBreaks = beamBreaksAtTabColumn(sub.data, columnIndex);

    return {
      columnCount: sub.data.length,
      baseNoteLength: sub.baseNoteLength,
      previousNoteLength: previousColumnIsPlayable
        ? previousColumn.noteLength
        : undefined,
      nextNoteLength: nextColumnIsPlayable ? nextColumn.noteLength : undefined,
      previousIsRestStrum: previousColumnIsPlayable
        ? previousColumn.chordEffects === "r"
        : undefined,
      nextIsRestStrum: nextColumnIsPlayable
        ? nextColumn.chordEffects === "r"
        : undefined,
      previousIsMeasureLine,
      nextIsMeasureLine,
      isFirstInGroup: columnIndex === 0 || previousIsMeasureLine,
      isLastInGroup: isLastColumn || nextIsMeasureLine,
      breakBeamWithPrevious: beamBreaks.breakWithPrevious,
      breakBeamWithNext: beamBreaks.breakWithNext,
    };
  });
};

export const useChordSubSectionData = (
  sectionIndex: number,
  subSectionIndex: number,
): ChordSection | undefined => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    return sub?.type === "chord" ? sub : undefined;
  });
};

export const useChordSubSectionMeta = (
  sectionIndex: number,
  subSectionIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "chord") {
      return {
        id: "",
        bpm: -1,
        repetitions: 1,
        sequenceCount: 0,
      };
    }
    return {
      id: sub.id,
      bpm: sub.bpm,
      repetitions: sub.repetitions,
      sequenceCount: sub.data.length,
    };
  });
};

export const useChordSequenceIds = (
  sectionIndex: number,
  subSectionIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "chord") return EMPTY_STRING_ARRAY;
    return sub.data.map((sequence) => sequence.id);
  });
};

export const useChordSequenceData = (
  sectionIndex: number,
  subSectionIndex: number,
  chordSequenceIndex: number,
): ChordSequence | undefined => {
  return useTabStoreShallow((state) => {
    // May be undefined while AnimatePresence keeps an exiting child mounted
    // after the chord subsection / sequence was deleted from the store.
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "chord") return undefined;
    return sub.data[chordSequenceIndex];
  });
};

export const useChordSequenceParentBpm = (
  sectionIndex: number,
  subSectionIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    return sub?.type === "chord" ? sub.bpm : -1;
  });
};

export const useColumnData = (
  sectionIndex: number,
  subSectionIndex: number,
  columnIndex: number,
): string[] | undefined => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    if (sub?.type !== "chord") return undefined;
    return sub.data[columnIndex]?.data;
  });
};

export const useTabDataSubSectionLength = (sectionIndex: number) => {
  return useTabStoreShallow(
    (state) => state.tabData[sectionIndex]?.data.length ?? 0,
  );
};

export const useTabDataLength = () => {
  return useTabStore((state) => state.tabData.length);
};

export const useChordSequenceLength = (
  sectionIndex: number,
  subSectionIndex: number,
) => {
  return useTabStoreShallow((state) => {
    const sub = state.tabData[sectionIndex]?.data[subSectionIndex];
    return sub?.type === "chord" ? sub.data.length : 0;
  });
};

/** Derived emptiness for play-button disabled state without whole-section sub. */
export const useSectionIsEffectivelyEmpty = (
  sectionIndex: number,
  subSectionIndex?: number,
) => {
  return useTabStoreShallow((state) => {
    const section = state.tabData[sectionIndex];
    if (!section) return true;
    return sectionIsEffectivelyEmpty(section, subSectionIndex);
  });
};
