import extractNumber from "~/utils/extractNumber";
import type Soundfont from "soundfont-player";
import {
  applyPalmMuteContact,
  playGuitarNote,
  playGuitarPercussion,
  stopGuitarStrings,
  type GuitarTransition as TetheredMetadata,
} from "~/utils/guitarEffects";
import {
  normalizePalmMuteSettings,
  parsePalmMuteSettings,
} from "~/utils/palmMuteAudio";
import {
  chordEffectCharsForNoteAudio,
  isStrumEffect,
  parseCompiledStrumSpread,
  resolveEffectiveStrumSpreadSeconds,
} from "~/utils/strumEffectHelpers";

export type StoppablePlaybackNode = { stop(when?: number): void };
const TUNING_PREVIEW_NOTE_DELAY_SECONDS = 0.35;
const MAX_STRUM_TIMING_VARIATION_SECONDS = 0.002;
const ONLY_FRET_NUMBER = /^[0-9]+$/;

export function registerScheduledPlaybackNode(
  scheduledNodes: StoppablePlaybackNode[] | undefined,
  node: StoppablePlaybackNode | null | undefined,
) {
  if (scheduledNodes && node) scheduledNodes.push(node);
}

export function stopAllScheduledPlaybackNodes(
  scheduledNodes: StoppablePlaybackNode[],
  stopTime: number,
) {
  for (const node of scheduledNodes) {
    try {
      node.stop(stopTime);
    } catch {
      // Node may already have stopped.
    }
  }
}

export function stopActivePlaybackStrings(
  activePlaybackStrings:
    (Soundfont.Player | AudioBufferSourceNode | undefined)[] | null | undefined,
  stopTime: number,
) {
  if (activePlaybackStrings) stopGuitarStrings(activePlaybackStrings, stopTime);
}

interface PlayNote {
  tuning: number[];
  stringIdx: number;
  fret: number;
  fretted: boolean;
  bpm: number;
  startTime: number;
  effects: string[];
  palmMuteDepth?: number;
  tetheredMetadata?: TetheredMetadata;
  pluckBaseNote: boolean;
  pickStrength?: number;
  singleNote: boolean;
  audioContext: AudioContext;
  currentInstrument: Soundfont.Player | null;
  masterVolumeGainNode: GainNode;
  currentlyPlayingStrings: (
    Soundfont.Player | AudioBufferSourceNode | undefined
  )[];
  acousticSteelOverrideForPreview?: Soundfont.Player;
  scheduledNodes?: StoppablePlaybackNode[];
}

function playNote({
  tuning,
  stringIdx,
  fret,
  fretted,
  bpm,
  startTime,
  effects,
  palmMuteDepth,
  tetheredMetadata,
  pluckBaseNote,
  pickStrength,
  singleNote,
  audioContext,
  currentInstrument,
  masterVolumeGainNode,
  currentlyPlayingStrings,
  acousticSteelOverrideForPreview,
  scheduledNodes,
}: PlayNote) {
  const instrument = acousticSteelOverrideForPreview ?? currentInstrument;
  if (!instrument) return;
  playGuitarNote({
    instrument,
    midi: tuning[stringIdx]! + fret,
    fret,
    fretted,
    stringIdx,
    bpm,
    startTime,
    effects,
    palmMuteDepth,
    transition: tetheredMetadata,
    pluckBaseNote,
    pickStrength,
    singleNote,
    audioContext,
    destination: masterVolumeGainNode,
    strings: currentlyPlayingStrings,
    scheduledNodes,
  });
}

function columnHasNoNotes(column: string[]) {
  for (let i = 1; i < 7; i++) {
    if (column[i] !== "") return false;
  }

  return true;
}

function soundsInColumn(
  note: string | undefined,
  prevNote: string | undefined,
  secondPrevNote: string | undefined,
): note is string {
  if (!note || note === "h" || note === "p" || note === "/" || note === "\\")
    return false;
  // A bare fret after a bend gives its target pitch without sounding again.
  if (prevNote?.includes("b") && ONLY_FRET_NUMBER.test(note)) return false;
  return (
    note !== "r" ||
    Boolean(prevNote?.includes("b") || secondPrevNote?.includes("b"))
  );
}

function countSoundedNotes(
  currColumn: string[],
  prevColumn: string[] | undefined,
  secondPrevColumn: string[] | undefined,
): number {
  let count = 0;
  for (let index = 1; index < 7; index++) {
    if (
      soundsInColumn(
        currColumn[index],
        prevColumn?.[index],
        secondPrevColumn?.[index],
      )
    ) {
      count++;
    }
  }
  return count;
}

function signedVariation(seed: number, lane: number): number {
  // Separate the stroke, each string's strength, and each string's timing.
  let hash = seed * 16 + lane + 0x9e3779b9;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 0x80000000 - 1;
}

interface PlayNoteColumn {
  tuning: number[];
  capo: number;
  bpm: number;
  targetStartTime?: number;
  thirdPrevColumn?: string[];
  secondPrevColumn?: string[];
  prevColumn?: string[];
  currColumn: string[];
  nextColumn?: string[];
  audioContext: AudioContext;
  masterVolumeGainNode: GainNode;
  currentInstrument: Soundfont.Player | null;
  currentlyPlayingStrings: (
    Soundfont.Player | AudioBufferSourceNode | undefined
  )[];
  acousticSteelOverrideForPreview?: Soundfont.Player;
  forTuningPreview?: boolean;
  variationSeed?: number;
  scheduledNodes?: StoppablePlaybackNode[];
  isSessionValid?: () => boolean;
  onNoteStart?: (stringIndex: number) => void;
}

function playNoteColumn({
  tuning,
  capo,
  bpm,
  targetStartTime,
  thirdPrevColumn,
  secondPrevColumn,
  prevColumn,
  currColumn,
  nextColumn,
  audioContext,
  masterVolumeGainNode,
  currentInstrument,
  currentlyPlayingStrings,
  acousticSteelOverrideForPreview,
  forTuningPreview,
  variationSeed,
  scheduledNodes,
  isSessionValid,
  onNoteStart,
}: PlayNoteColumn) {
  return new Promise<void>((resolve) => {
    const chordDuration = 60 / bpm;
    const scheduledStartTime = targetStartTime ?? audioContext.currentTime;
    const soundedNotes = countSoundedNotes(
      currColumn,
      prevColumn,
      secondPrevColumn,
    );
    const scheduledEndTime =
      scheduledStartTime +
      (forTuningPreview
        ? soundedNotes * TUNING_PREVIEW_NOTE_DELAY_SECONDS
        : chordDuration);
    const secondsUntilScheduledEnd =
      scheduledEndTime - audioContext.currentTime;

    const resolveDelayMs = Math.max(0, secondsUntilScheduledEnd * 1000);

    setTimeout(() => {
      resolve();
    }, resolveDelayMs);

    const palmMute = currColumn[0]
      ? normalizePalmMuteSettings(parsePalmMuteSettings(currColumn[11]))
      : undefined;
    applyPalmMuteContact(currentlyPlayingStrings, scheduledStartTime, palmMute);

    // I think it's better to group "r" and "s" here
    // because I don't think you want to be super aggresive on deleting the prev
    // notes if they exist in column ux wise if someone were to add an "s" to [7]
    // while editing
    if (
      columnHasNoNotes(currColumn) ||
      currColumn[7]?.includes("s") ||
      currColumn[7] === "r"
    ) {
      if (currColumn[7]?.includes("s")) {
        const instrument = acousticSteelOverrideForPreview ?? currentInstrument;
        if (instrument)
          playGuitarPercussion({
            instrument,
            kind: "slap",
            midi: tuning[5]! + capo,
            stringIdx: 5,
            accented: currColumn[7].includes(">"),
            staccato: currColumn[7].includes("."),
            palmMuted: Boolean(palmMute?.strings.includes(5)),
            startTime: scheduledStartTime,
            audioContext,
            destination: masterVolumeGainNode,
            strings: currentlyPlayingStrings,
            scheduledNodes,
          });
      } else if (currColumn[7] === "r") {
        stopGuitarStrings(currentlyPlayingStrings, scheduledStartTime);
      }
      return;
    }

    const spread = parseCompiledStrumSpread(currColumn[10]);
    let strumSpacing = 0;
    if (isStrumEffect(currColumn[7])) {
      if (forTuningPreview) {
        strumSpacing = TUNING_PREVIEW_NOTE_DELAY_SECONDS;
      } else if (soundedNotes > 1) {
        const totalSpread = resolveEffectiveStrumSpreadSeconds({
          effects: currColumn[7],
          bpm,
          strumSpreadAuto: spread.mode !== "manual",
          strumSpreadSeconds:
            spread.mode === "manual" ? spread.seconds : undefined,
        });
        strumSpacing = totalSpread / (soundedNotes - 1);
      }
    }
    const seed = forTuningPreview ? undefined : variationSeed;
    const strokeStrength = seed === undefined ? 0 : signedVariation(seed, 0);
    // Limit the offset relative to the gap so even fast strums retain their order.
    const timingVariation =
      spread.mode === "manual"
        ? 0
        : Math.min(MAX_STRUM_TIMING_VARIATION_SECONDS, strumSpacing / 4);
    let notesPlayedSoFar = 0;

    const allInlineEffects = /[hp\/\\\\br~>.x]/g;
    const tetherEffects = /^[hp\/\\\\]$/;
    const containsNumber = /\d/;

    for (let index = 1; index < 7; index++) {
      // 1-6 is actually starting with "high e" normally, so reverse it if you want
      // to start with "low e" aka downwards strum
      const stringIdx = currColumn[7]?.includes("v") ? 7 - index : index;
      const adjustedStringIdx = stringIdx - 1; // adjusting for 0-indexing
      const secondPrevNote = secondPrevColumn?.[stringIdx];
      const prevNote = prevColumn?.[stringIdx];
      const currNote = currColumn[stringIdx];
      if (!soundsInColumn(currNote, prevNote, secondPrevNote)) continue;

      const strumIndex = notesPlayedSoFar++;
      const interiorString = strumIndex > 0 && strumIndex < soundedNotes - 1;
      const timingOffset =
        seed !== undefined && interiorString && timingVariation > 0
          ? signedVariation(seed, 7 + adjustedStringIdx) * timingVariation
          : 0;
      const noteStartTime =
        scheduledStartTime + strumSpacing * strumIndex + timingOffset;
      const pickStrength =
        seed === undefined
          ? undefined
          : soundedNotes === 1
            ? strokeStrength
            : 0.7 * strokeStrength +
              0.3 * signedVariation(seed, 1 + adjustedStringIdx);

      if (currNote.startsWith("x")) {
        const instrument = acousticSteelOverrideForPreview ?? currentInstrument;
        if (instrument)
          playGuitarPercussion({
            instrument,
            kind: "dead",
            midi: tuning[adjustedStringIdx]! + capo,
            stringIdx: adjustedStringIdx,
            accented: Boolean(
              currColumn[7]?.includes(">") ||
              currColumn[stringIdx]?.includes(">"),
            ),
            staccato: currColumn[stringIdx]?.includes("."),
            palmMuted: Boolean(palmMute?.strings.includes(adjustedStringIdx)),
            startTime: noteStartTime,
            pickStrength,
            audioContext,
            destination: masterVolumeGainNode,
            strings: currentlyPlayingStrings,
            scheduledNodes,
          });
        continue;
      }

      const thirdPrevNote = thirdPrevColumn?.[stringIdx];
      const nextNote = nextColumn?.[stringIdx];

      const prevNoteHadTetherEffect =
        prevNote && tetherEffects.test(prevNote.at(-1) || "");

      const currNoteEffects = currNote.match(allInlineEffects);

      let fret = extractNumber(currNote) + capo;

      let tetheredMetadata: TetheredMetadata | undefined = undefined;

      let transitionFromFret = undefined;
      let transitionToFret = undefined;
      let incomingEffect: TetheredMetadata["incomingEffect"];
      let pluckBaseNote = true;
      let effect:
        "h" | "p" | "/" | "\\" | "b" | "r" | "arbitrarySlide" | undefined =
        undefined;

      const lastBend = [prevNote, secondPrevNote, thirdPrevNote].find((note) =>
        note?.includes("b"),
      );

      if (currNote?.includes("b")) {
        transitionToFret =
          nextNote && containsNumber.test(nextNote)
            ? extractNumber(nextNote) + capo
            : Math.min(22, extractNumber(currNote) + 2) + capo;
        effect = "b";
        pluckBaseNote =
          !prevNote?.includes("r") ||
          !lastBend ||
          extractNumber(currNote) !== extractNumber(lastBend);
      } else if (currNote?.includes("r")) {
        effect = "r";
        pluckBaseNote = false;
        if (currNote === "r" && lastBend) {
          // In 3b 5 r, the numeric column is the held bend target. In 3b r,
          // infer the whole-step target used when scheduling the bend.
          fret =
            secondPrevNote?.includes("b") &&
            prevNote &&
            containsNumber.test(prevNote)
              ? extractNumber(prevNote) + capo
              : Math.min(22, extractNumber(lastBend) + 2) + capo;
        }
        transitionToFret = lastBend
          ? extractNumber(lastBend) + capo
          : Math.max(0, extractNumber(currNote) - 2) + capo;
      }

      if (
        secondPrevNote &&
        (prevNote === "/" ||
          prevNote === "\\" ||
          prevNote === "h" ||
          prevNote === "p")
      ) {
        transitionFromFret = extractNumber(secondPrevNote) + capo;
        incomingEffect = prevNote;
        effect ??= incomingEffect;
      }

      // pre-note arbitrary slide up/down
      else if (currNote.startsWith("/") || currNote.startsWith("\\")) {
        if (currNote.startsWith("/")) {
          let baseFret = extractNumber(currNote);

          if (baseFret <= 2) {
            baseFret = 0;
          } else {
            baseFret -= 2;
          }

          fret = baseFret + capo;
        } else {
          let baseFret = extractNumber(currNote);

          if (baseFret >= 20) {
            baseFret = 22;
          } else {
            baseFret += 2;
          }

          fret = baseFret + capo;
        }

        transitionToFret = extractNumber(currNote) + capo;
        effect = "arbitrarySlide";
      }

      // post-note arbitrary slide up
      else if (currNote?.at(-1) === "/" && !nextNote) {
        let baseFret = extractNumber(currNote);

        if (baseFret >= 20) {
          baseFret = 22;
        } else {
          baseFret += 2;
        }

        transitionToFret = baseFret + capo;
        effect = "arbitrarySlide";
      }
      // post-note arbitrary slide down
      else if (currNote?.at(-1) === "\\" && !nextNote) {
        let baseFret = extractNumber(currNote);

        if (baseFret <= 2) {
          baseFret = 0;
        } else {
          baseFret -= 2;
        }

        transitionToFret = baseFret + capo;
        effect = "arbitrarySlide";
      }

      // handling hp/\ tethered effects
      else if (prevNote && prevNoteHadTetherEffect) {
        transitionFromFret = extractNumber(prevNote) + capo;
        incomingEffect = prevNote.at(-1)! as "h" | "p" | "/" | "\\";
        effect ??= incomingEffect;
      }

      if (effect) {
        tetheredMetadata = {
          effect,
          incomingEffect,
          pluckBaseNote,
          transitionFromFret,
          transitionToFret,
        };
      }

      const effects = [
        ...(palmMute?.strings.includes(adjustedStringIdx) ? ["PM"] : []),
      ];

      if (currNoteEffects) {
        currNoteEffects.forEach((effect) => {
          effects.push(effect);
        });
      }

      if (currColumn[7] !== "") {
        // Chord-effect `~` is arpeggio (spread), not vibrato. Vibrato `~` only
        // comes from the fret note via currNoteEffects above.
        chordEffectCharsForNoteAudio(currColumn[7]!).forEach((effect) => {
          effects.push(effect);
        });
      }

      // Vibrato can continue a held bend without another pick attack.
      if (!currNote?.includes("b") && !currNote?.includes("r")) {
        pluckBaseNote = !(
          currNote?.includes("~") &&
          (prevNote?.includes("b") ||
            (secondPrevNote?.includes("b") &&
              prevNote &&
              ONLY_FRET_NUMBER.test(prevNote)))
        );
      }

      playNote({
        tuning,
        stringIdx: adjustedStringIdx,
        fret,
        fretted:
          (effect === "arbitrarySlide" ? (transitionToFret ?? fret) : fret) >
          capo,
        bpm,
        startTime: noteStartTime,
        pickStrength,
        singleNote: soundedNotes === 1,
        effects,
        palmMuteDepth: palmMute?.depth,
        tetheredMetadata,
        pluckBaseNote,
        audioContext,
        currentInstrument,
        masterVolumeGainNode,
        currentlyPlayingStrings,
        acousticSteelOverrideForPreview,
        scheduledNodes,
      });

      if (onNoteStart) {
        const delayMs = Math.max(
          0,
          (noteStartTime - audioContext.currentTime) * 1000,
        );

        setTimeout(() => {
          if (!isSessionValid || isSessionValid()) {
            onNoteStart(adjustedStringIdx);
          }
        }, delayMs);
      }
    }
  });
}

export { playNoteColumn };
