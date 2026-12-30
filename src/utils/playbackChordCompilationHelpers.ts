import { generateBeatLabels } from "~/utils/getBeatIndicator";
import { getSectionIndexFromId } from "~/utils/getSectionIndexFromId";
import { noteLengthMultipliers } from "~/utils/noteLengthMultipliers";
import type {
  Chord,
  ChordSection,
  ChordSequence,
  FullNoteLengths,
  PlaybackLoopDelaySpacerChord,
  PlaybackMetadata,
  PlaybackStrummedChord,
  PlaybackTabChord,
  Section,
  SectionProgression,
  TabSection,
} from "~/stores/tab/types";
import getBpmForChord from "./getBpmForChord";
import getRepetitions from "./getRepetitions";
import { applyStickyMeasureLineBpm } from "./measureLineBpm";
import { PLAYBACK_TAB_MEASURE_LINE_WIDTH_PX } from "./playbackTabGeometry";
import {
  isTabNote,
  isTabMeasureLine,
  tabColumnToArray,
} from "./tabNoteHelpers";

interface ExpandFullTab {
  tabData: Section[];
  sectionProgression: SectionProgression[];
  chords: Chord[];
  baselineBpm: number;
  playbackSpeed: number;
  setPlaybackMetadata: (playbackMetadata: PlaybackMetadata[] | null) => void;
  startLoopIndex: number;
  endLoopIndex: number;
  loopDelay: number;
  visiblePlaybackContainerWidth: number;
}

type PlaybackChord =
  PlaybackTabChord | PlaybackStrummedChord | PlaybackLoopDelaySpacerChord;

interface ExpandedTab {
  chords: PlaybackChord[];
  artificialLoopsNecessary: number;
}

type ExpansionInputs = Omit<
  ExpandFullTab,
  "playbackSpeed" | "setPlaybackMetadata"
>;

interface CachedExpansion {
  inputs: ExpansionInputs;
  result: ExpandedTab;
  baseMetadata: PlaybackMetadata[];
  startSeconds: number;
  playbackSpeed?: number;
  timedMetadata?: PlaybackMetadata[];
}

const expansionCache = new WeakMap<ExpandFullTab["tabData"], CachedExpansion>();

function expandFullTab({
  playbackSpeed,
  setPlaybackMetadata,
  ...inputs
}: ExpandFullTab) {
  let cached = expansionCache.get(inputs.tabData);
  if (!cached || !matchesExpansionInputs(inputs, cached.inputs)) {
    cached = compileExpansion(inputs);
    expansionCache.set(inputs.tabData, cached);
  }

  if (!cached.timedMetadata || cached.playbackSpeed !== playbackSpeed) {
    const offset = Math.floor(cached.startSeconds / playbackSpeed);
    cached.timedMetadata = cached.baseMetadata.map((entry) => ({
      ...entry,
      elapsedSeconds: Math.floor(entry.elapsedSeconds / playbackSpeed) - offset,
    }));
    cached.playbackSpeed = playbackSpeed;
  }

  setPlaybackMetadata(cached.timedMetadata);
  return cached.result;
}

function matchesExpansionInputs(
  inputs: ExpansionInputs,
  previous: ExpansionInputs,
) {
  return (
    inputs.chords === previous.chords &&
    inputs.baselineBpm === previous.baselineBpm &&
    inputs.startLoopIndex === previous.startLoopIndex &&
    inputs.endLoopIndex === previous.endLoopIndex &&
    inputs.loopDelay === previous.loopDelay &&
    inputs.visiblePlaybackContainerWidth ===
      previous.visiblePlaybackContainerWidth &&
    (inputs.sectionProgression === previous.sectionProgression ||
      (inputs.sectionProgression.length ===
        previous.sectionProgression.length &&
        inputs.sectionProgression.every(({ sectionId, repetitions }, index) => {
          const other = previous.sectionProgression[index];
          return (
            sectionId === other?.sectionId && repetitions === other.repetitions
          );
        })))
  );
}

function compileExpansion(inputs: ExpansionInputs): CachedExpansion {
  const {
    tabData,
    sectionProgression,
    chords,
    baselineBpm,
    startLoopIndex,
    endLoopIndex,
    loopDelay,
    visiblePlaybackContainerWidth,
  } = inputs;
  const compiledChords: (PlaybackTabChord | PlaybackStrummedChord)[] = [];
  const metadata: PlaybackMetadata[] = [];
  const elapsedSeconds = { value: 0 }; // getting around pass by value/reference issues by storing in an object

  for (const sectionProg of sectionProgression) {
    const sectionIndex = getSectionIndexFromId(tabData, sectionProg.sectionId);
    const sectionRepetitions = getRepetitions(sectionProg?.repetitions);

    for (
      let sectionRepeatIdx = 0;
      sectionRepeatIdx < sectionRepetitions;
      sectionRepeatIdx++
    ) {
      const section = tabData[sectionIndex]?.data;
      if (!section) continue;

      expandSection({
        section,
        sectionIndex,
        sectionRepeatIndex: sectionRepeatIdx,
        baselineBpm,
        compiledChords,
        metadata,
        chords,
        elapsedSeconds,
      });
    }
  }

  const compiledChordsMappedToLoopRange: PlaybackChord[] = compiledChords.slice(
    startLoopIndex,
    endLoopIndex === -1 ? compiledChords.length : endLoopIndex + 1,
  );

  const metadataMappedToLoopRange = metadata.slice(
    startLoopIndex,
    endLoopIndex === -1 ? metadata.length : endLoopIndex + 1,
  );

  const startSeconds = metadataMappedToLoopRange[0]?.elapsedSeconds ?? 0;
  const first = compiledChordsMappedToLoopRange.at(0);
  const last = compiledChordsMappedToLoopRange.at(-1);
  if (first) first.isFirstChordInTab = true;
  if (last) last.isLastChordInTab = true;

  // appending loop-delay spacers:
  // using quarter-note duration so it's simply addings loopDelay-number
  // of spacer chords, also to keep visual width added at a minimum.
  for (let i = 0; metadataMappedToLoopRange.length > 0 && i < loopDelay; i++) {
    compiledChordsMappedToLoopRange.push({
      type: "loopDelaySpacer",
      data: {
        bpm: 60,
      },
    });

    metadataMappedToLoopRange.push({
      location: {
        ...metadataMappedToLoopRange.at(-1)!.location,
        chordIndex: metadataMappedToLoopRange.at(-1)!.location.chordIndex + 1,
      },
      bpm: 60,
      noteLengthMultiplier: 1,
      noteLength: "quarter",
      elapsedSeconds: metadataMappedToLoopRange.at(-1)!.elapsedSeconds,
      type: "ornamental",
    });
  }

  let artificialLoopsNecessary = 1;

  const getChordWidth = (curr: PlaybackChord) => {
    if (curr.type === "tab") {
      if (curr.data.chordData.includes("|")) {
        return PLAYBACK_TAB_MEASURE_LINE_WIDTH_PX;
      }
      if (curr.data.chordData[0] === "-1") {
        return 16;
      }
      return 34;
    }

    if (curr.type === "loopDelaySpacer") {
      return 34;
    }

    if (curr.type === "strum" && curr.data.strumIndex === -1) {
      return 16;
    }

    return 40;
  };

  // Baseline includes loop-delay spacers so L visual copies == L * compiledChords.length.
  const baselineTotalChordsWidth = compiledChordsMappedToLoopRange.reduce(
    (acc, curr) => acc + getChordWidth(curr),
    0,
  );

  // Copies share immutable chord data and timestamps. Only their position in
  // the strip differs. Keep the baseline separate as the output grows.
  if (
    baselineTotalChordsWidth > 0 &&
    baselineTotalChordsWidth < visiblePlaybackContainerWidth * 2
  ) {
    artificialLoopsNecessary = Math.ceil(
      (visiblePlaybackContainerWidth * 2) / baselineTotalChordsWidth,
    );
    const baselineLength = compiledChordsMappedToLoopRange.length;
    for (let copy = 1; copy < artificialLoopsNecessary; copy++) {
      for (let index = 0; index < baselineLength; index++) {
        compiledChordsMappedToLoopRange.push(
          compiledChordsMappedToLoopRange[index]!,
        );
        metadataMappedToLoopRange.push(metadataMappedToLoopRange[index]!);
      }
    }
  }

  return {
    inputs,
    startSeconds,
    baseMetadata: metadataMappedToLoopRange,
    result: {
      chords: compiledChordsMappedToLoopRange,
      artificialLoopsNecessary,
    },
  };
}

interface ExpandSection {
  section: (TabSection | ChordSection)[];
  sectionIndex: number;
  sectionRepeatIndex: number;
  baselineBpm: number;
  compiledChords: (PlaybackTabChord | PlaybackStrummedChord)[];
  metadata: PlaybackMetadata[];
  chords: Chord[];
  elapsedSeconds: { value: number };
}

function expandSection({
  section,
  sectionIndex,
  sectionRepeatIndex,
  baselineBpm,
  compiledChords,
  metadata,
  chords,
  elapsedSeconds,
}: ExpandSection) {
  for (
    let subSectionIndex = 0;
    subSectionIndex < section.length;
    subSectionIndex++
  ) {
    const subSection = section[subSectionIndex];
    const subSectionRepetitions = getRepetitions(subSection?.repetitions);

    if (!subSection) continue;

    for (
      let subSectionRepeatIdx = 0;
      subSectionRepeatIdx < subSectionRepetitions;
      subSectionRepeatIdx++
    ) {
      if (subSection?.type === "tab") {
        expandTabSection({
          subSection,
          subSectionRepeatIndex: subSectionRepeatIdx,
          sectionIndex,
          sectionRepeatIndex,
          subSectionIndex,
          baselineBpm,
          compiledChords,
          metadata,
          elapsedSeconds,
        });
      } else {
        expandChordSection({
          subSection,
          subSectionRepeatIndex: subSectionRepeatIdx,
          sectionIndex,
          sectionRepeatIndex,
          subSectionIndex,
          baselineBpm,
          compiledChords,
          metadata,
          chords,
          elapsedSeconds,
        });
      }
    }
  }
}

interface ExpandTabSection {
  subSection: TabSection;
  subSectionIndex: number;
  subSectionRepeatIndex: number;
  sectionIndex: number;
  sectionRepeatIndex: number;
  baselineBpm: number;
  compiledChords: (PlaybackTabChord | PlaybackStrummedChord)[];
  metadata: PlaybackMetadata[];
  elapsedSeconds: { value: number };
}

function expandTabSection({
  subSection,
  subSectionIndex,
  subSectionRepeatIndex,
  sectionIndex,
  sectionRepeatIndex,
  baselineBpm,
  compiledChords,
  metadata,
  elapsedSeconds,
}: ExpandTabSection) {
  const data = subSection.data;
  let currentBpm = getBpmForChord(subSection.bpm, baselineBpm);

  for (let chordIdx = 0; chordIdx < data.length; chordIdx++) {
    const column = data[chordIdx]!;
    const chordArray = tabColumnToArray(column);

    const isANote = isTabNote(column);
    const isAMeasureLine = isTabMeasureLine(column);

    const prevChord = compiledChords?.at(-1);
    const prevChordIsAMeasureLine = isTabMeasureLine(data[chordIdx - 1]!); // TODO: do actual type checking here
    const nextChordIsAMeasureLine = isTabMeasureLine(data[chordIdx + 1]!);

    let showBpm =
      compiledChords.length === 0 ||
      (prevChord?.data.bpm !== currentBpm && !prevChordIsAMeasureLine);

    if (isAMeasureLine) {
      const bpmBefore = currentBpm;
      currentBpm = applyStickyMeasureLineBpm(currentBpm, column.bpmAfterLine);
      // Only show BPM above the measure line when tempo actually changes
      showBpm = bpmBefore !== currentBpm;
    }

    const chordData: PlaybackTabChord = {
      type: "tab",
      // Match editor/static: measure lines are beam-group boundaries
      isFirstChord: chordIdx === 0 || prevChordIsAMeasureLine,
      isLastChord: chordIdx === data.length - 1 || nextChordIsAMeasureLine,
      data: {
        chordData: chordArray,
        bpm: currentBpm,
        showBpm,
      },
    };

    const noteLength = isANote
      ? column.noteLength
      : ("quarter" as FullNoteLengths);

    const noteLengthMultiplier = noteLengthMultipliers[noteLength] ?? 1;

    // Update BPM in array for playback
    chordArray[9] = `${currentBpm}`;

    metadata.push({
      location: {
        sectionIndex,
        sectionRepeatIndex,
        subSectionIndex,
        subSectionRepeatIndex,
        chordIndex: chordIdx,
      },
      bpm: currentBpm,
      noteLengthMultiplier,
      noteLength,
      elapsedSeconds: elapsedSeconds.value,
      type: isAMeasureLine ? "ornamental" : "tab",
    });

    if (!isAMeasureLine) {
      elapsedSeconds.value += 60 / (currentBpm / noteLengthMultiplier);
    }

    chordData.data.chordData = chordArray;

    compiledChords.push(chordData);
  }
}

interface ExpandChordSection {
  subSection: ChordSection;
  subSectionIndex: number;
  subSectionRepeatIndex: number;
  sectionIndex: number;
  sectionRepeatIndex: number;
  baselineBpm: number;
  compiledChords: (PlaybackTabChord | PlaybackStrummedChord)[];
  metadata: PlaybackMetadata[];
  chords: Chord[];
  elapsedSeconds: { value: number };
}

function expandChordSection({
  subSection,
  subSectionIndex,
  subSectionRepeatIndex,
  sectionIndex,
  sectionRepeatIndex,
  baselineBpm,
  compiledChords,
  metadata,
  chords,
  elapsedSeconds,
}: ExpandChordSection) {
  const chordSection = subSection.data;

  for (
    let chordSequenceIndex = 0;
    chordSequenceIndex < chordSection.length;
    chordSequenceIndex++
  ) {
    const chordSequence = chordSection[chordSequenceIndex];

    if (!chordSequence) continue;
    expandChordSequence({
      chordSequence,
      subSectionIndex,
      subSectionRepeatIndex,
      sectionIndex,
      sectionRepeatIndex,
      chordSequenceIndex,
      baselineBpm,
      subSectionBpm: subSection.bpm,
      compiledChords,
      metadata,
      chords,
      elapsedSeconds,
    });
  }
}

interface ExpandChordSequence {
  chordSequence: ChordSequence;
  subSectionIndex: number;
  subSectionRepeatIndex: number;
  sectionIndex: number;
  sectionRepeatIndex: number;
  chordSequenceIndex: number;
  baselineBpm: number;
  subSectionBpm: number;
  compiledChords: (PlaybackTabChord | PlaybackStrummedChord)[];
  metadata: PlaybackMetadata[];
  chords: Chord[];
  elapsedSeconds: { value: number };
}

function expandChordSequence({
  chordSequence,
  subSectionIndex,
  subSectionRepeatIndex,
  sectionIndex,
  sectionRepeatIndex,
  chordSequenceIndex,
  baselineBpm,
  subSectionBpm,
  compiledChords,
  metadata,
  chords,
  elapsedSeconds,
}: ExpandChordSequence) {
  const chordSequenceRepetitions = getRepetitions(chordSequence?.repetitions);

  for (
    let chordSequenceRepeatIdx = 0;
    chordSequenceRepeatIdx < chordSequenceRepetitions;
    chordSequenceRepeatIdx++
  ) {
    let lastSpecifiedChordName: string | undefined = undefined;

    // get the corresponding array of beat indicies, so that you can directly
    // index for them and attach the correct beat index in playbackChordSequence below.
    const strumsWithNoteLengths = chordSequence.strummingPattern.strums.map(
      (strum) => {
        return strum.noteLength;
      },
    );
    const beatIndicies = generateBeatLabels(strumsWithNoteLengths);

    for (let chordIdx = 0; chordIdx < chordSequence.data.length; chordIdx++) {
      // immediately add fake "spacer" strum if chordIdx === 0, excluding the first chord
      // since we want the highlighted line to be right at the start of the first chord

      let chordName = chordSequence.data[chordIdx];
      let chordNameToUse = "";

      // Check if current chordName is not empty and not the same as the last specified chord
      if (
        chordName !== "" &&
        chordName !== undefined &&
        chordName !== lastSpecifiedChordName
      ) {
        lastSpecifiedChordName = chordName;
        chordNameToUse = chordName; // Assign the chord name because it changed
      } else if (
        chordName === "" &&
        chordSequence.strummingPattern.strums[chordIdx]?.strum !== ""
      ) {
        // If chordName is empty but there's a strum, use last specified chordName internally
        chordName = lastSpecifiedChordName || "";
        chordNameToUse = ""; // Do not assign to avoid cluttering the UI
      } else {
        // ChordName is empty and there's no strum, assign empty string
        chordNameToUse = "";
      }

      const chordBpm = getBpmForChord(
        chordSequence.bpm,
        baselineBpm,
        subSectionBpm,
      );

      const noteLength =
        chordSequence.strummingPattern.strums[chordIdx]?.noteLength ??
        "quarter";

      const noteLengthMultiplier = noteLengthMultipliers[noteLength];

      metadata.push({
        location: {
          sectionIndex,
          sectionRepeatIndex,
          subSectionIndex,
          subSectionRepeatIndex,
          chordSequenceIndex,
          chordSequenceRepeatIndex: chordSequenceRepeatIdx,
          chordIndex: chordIdx,
        },
        bpm: chordBpm,
        noteLengthMultiplier,
        noteLength: noteLength,
        elapsedSeconds: elapsedSeconds.value,
        type: "strum",
      });

      elapsedSeconds.value += 60 / (chordBpm / noteLengthMultiplier);

      const prevChord = compiledChords?.at(-1);

      // Look up chord color from the chords array
      const matchingChord = chords.find((c) => c.name === chordName);
      const chordColor = matchingChord?.color ?? "";

      const playbackChordSequence: PlaybackStrummedChord = {
        type: "strum",
        isFirstChord: chordIdx === 0,
        isLastChord: chordIdx === chordSequence.data.length - 1,
        baseNoteLength: chordSequence.strummingPattern.baseNoteLength,
        data: {
          strumIndex: chordIdx,
          chordName: chordNameToUse,
          chordColor,
          palmMute:
            chordSequence.strummingPattern.strums[chordIdx]?.palmMute ?? "",
          strum: chordSequence.strummingPattern.strums[chordIdx]?.strum ?? "",
          noteLength:
            chordSequence.strummingPattern.strums[chordIdx]?.noteLength ??
            "quarter",
          beatIndicator: beatIndicies[chordIdx] ?? "",
          bpm: Number(
            getBpmForChord(chordSequence.bpm, baselineBpm, subSectionBpm),
          ),
          // TODO: check this logic, might be flaky
          showBpm: Boolean(
            compiledChords.length === 0 ||
            prevChord?.data.bpm !==
              Number(
                getBpmForChord(chordSequence.bpm, baselineBpm, subSectionBpm),
              ),
          ),
        },
      };

      compiledChords.push(playbackChordSequence);
    }
  }
}

export { expandFullTab };
