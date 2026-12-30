// Native OfflineAudioContext checks against the bundled, recorded guitar
// samples. Bundled into a browser expression by verifyGuitarEffects.mjs.
import {
  playNoteColumn,
  stopActivePlaybackStrings,
} from "~/utils/playGeneratedAudioHelpers";
import { noteLengthMultipliers } from "~/utils/noteLengthMultipliers";

const tuning = [64, 59, 55, 50, 45, 40];
function column(
  note,
  { pm = "", chordEffects = "", string = 0, palmMuteSettings } = {},
) {
  const col = [
    pm,
    "",
    "",
    "",
    "",
    "",
    "",
    chordEffects,
    "quarter",
    "120",
    "auto",
  ];
  col[string + 1] = note;
  if (palmMuteSettings) col[11] = JSON.stringify(palmMuteSettings);
  return col;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function rms(buffer, start, end) {
  const from = Math.floor(start * buffer.sampleRate);
  const to = Math.min(buffer.length, Math.floor(end * buffer.sampleRate));
  let energy = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = from; i < to; i++) energy += samples[i] ** 2;
  }
  return Math.sqrt(energy / Math.max(1, (to - from) * buffer.numberOfChannels));
}

function peak(buffer) {
  let maximum = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    for (const sample of buffer.getChannelData(channel))
      maximum = Math.max(maximum, Math.abs(sample));
  }
  return maximum;
}

function centsFromExpected(buffer, start, expectedHz) {
  const samples = buffer.getChannelData(0);
  const offset = Math.floor(start * buffer.sampleRate);
  const frames = 4096;
  const minLag = Math.floor(buffer.sampleRate / (expectedHz * 1.15));
  const maxLag = Math.ceil(buffer.sampleRate / (expectedHz * 0.85));
  const correlations = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let correlation = 0,
      energyA = 0,
      energyB = 0;
    for (let i = 0; i < frames; i++) {
      const a = samples[offset + i],
        b = samples[offset + i + lag];
      correlation += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    correlations.push(correlation / Math.sqrt(energyA * energyB));
  }
  const best = correlations.indexOf(Math.max(...correlations));
  let lag = minLag + best;
  if (best > 0 && best < correlations.length - 1) {
    const before = correlations[best - 1],
      center = correlations[best],
      after = correlations[best + 1];
    lag += (0.5 * (before - after)) / (before - 2 * center + after);
  }
  return 1200 * Math.log2(buffer.sampleRate / lag / expectedHz);
}

async function loadInstrument(
  context,
  name,
  format,
  midiNumbers = [
    36, 38, 40, 42, 45, 47, 50, 52, 55, 57, 59, 61, 64, 66, 67, 69, 71, 73,
  ],
) {
  const response = await fetch(`/sounds/instruments/${name}-${format}.js`);
  assert(response.ok, `Unable to fetch ${name}-${format}`);
  const script = await response.text();
  // Evaluate only the project's bundled soundfont registry, as its loader does.
  const encoded = Function(
    "MIDI",
    `${script}; return MIDI.Soundfont[${JSON.stringify(name)}];`,
  )({ Soundfont: {} });
  const buffers = {};
  for (const midi of midiNumbers) {
    const pitchClasses = [
      "C",
      "Db",
      "D",
      "Eb",
      "E",
      "F",
      "Gb",
      "G",
      "Ab",
      "A",
      "Bb",
      "B",
    ];
    const noteName = `${pitchClasses[midi % 12]}${Math.floor(midi / 12) - 1}`;
    assert(encoded[noteName], `Missing ${noteName} in ${name}`);
    const raw = atob(encoded[noteName].split(",")[1]);
    const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
    buffers[midi] = await context.decodeAudioData(bytes.buffer);
  }
  return { name, buffers };
}

async function render(
  instrument,
  notes,
  {
    bpm = 120,
    pauseAt,
    hardStopAt,
    holdFallback = false,
    duration = 4.5,
    tuning: noteTuning = tuning,
    capo = 0,
    sampleRate = 48000,
    isolateString = false,
    useColumnRhythm = false,
    variationSeed,
  } = {},
) {
  const context = new OfflineAudioContext(
    2,
    Math.ceil(sampleRate * duration),
    sampleRate,
  );
  if (holdFallback) {
    for (const [factory, param] of [
      ["createGain", "gain"],
      ["createBiquadFilter", "frequency"],
      ["createBufferSource", "detune"],
    ]) {
      const create = context[factory].bind(context);
      context[factory] = () => {
        const node = create();
        node[param].cancelAndHoldAtTime = undefined;
        return node;
      };
    }
  }
  const oscillators = [];
  const createOscillator = context.createOscillator.bind(context);
  context.createOscillator = () => {
    const oscillator = createOscillator();
    oscillators.push(oscillator);
    return oscillator;
  };
  let destination = context.destination;
  if (hardStopAt !== undefined) {
    destination = context.createGain();
    destination.connect(context.destination);
    destination.gain.setValueAtTime(0, hardStopAt);
  }
  const sources = [];
  const sourceStarts = [];
  const createBufferSource = context.createBufferSource.bind(context);
  context.createBufferSource = () => {
    const source = createBufferSource();
    sources.push(source);
    const start = source.start.bind(source);
    source.start = (...args) => {
      if (
        isolateString &&
        !Object.values(instrument.buffers).includes(source.buffer)
      )
        source.disconnect();
      sourceStarts.push({ source, time: args[0], offset: args[1] ?? 0 });
      start(...args);
    };
    return source;
  };
  const strings = Array(6).fill(undefined);
  const scheduledNodes = [];
  const columns = notes.map((note) =>
    typeof note === "string" ? column(note) : note,
  );
  let nextStart = 0.2;
  columns.forEach((currColumn, index) => {
    const effectiveBpm = useColumnRhythm
      ? Number(currColumn[9]) / noteLengthMultipliers[currColumn[8]]
      : bpm;
    void playNoteColumn({
      tuning: noteTuning,
      capo,
      bpm: effectiveBpm,
      targetStartTime: nextStart,
      variationSeed:
        variationSeed === undefined ? undefined : variationSeed + index,
      thirdPrevColumn: columns[index - 3],
      secondPrevColumn: columns[index - 2],
      prevColumn: columns[index - 1],
      currColumn,
      nextColumn: columns[index + 1],
      audioContext: context,
      masterVolumeGainNode: destination,
      currentInstrument: instrument,
      currentlyPlayingStrings: strings,
      scheduledNodes,
    });
    nextStart += 60 / effectiveBpm;
  });
  if (pauseAt !== undefined) stopActivePlaybackStrings(strings, pauseAt);
  if (hardStopAt !== undefined) stopActivePlaybackStrings(strings, hardStopAt);
  const guitarSources = sources.filter((source) =>
    Object.values(instrument.buffers).includes(source.buffer),
  );
  const buffer = await context.startRendering();
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    assert(
      buffer.getChannelData(channel).every(Number.isFinite),
      "Rendered non-finite samples",
    );
  }
  assert(peak(buffer) < 1, `Clipped audio: peak ${peak(buffer)}`);
  assert(
    scheduledNodes.length === 0,
    "Ended voices retained in cancellation registry",
  );
  return {
    buffer,
    guitarSourceCount: guitarSources.length,
    oscillatorCount: oscillators.length,
    guitarStarts: sourceStarts.filter((event) =>
      guitarSources.includes(event.source),
    ),
  };
}

function createAuditionPanel(context, renders) {
  document.getElementById("guitar-effects-audition")?.remove();
  const panel = document.createElement("section");
  panel.id = "guitar-effects-audition";
  panel.setAttribute("aria-label", "Guitar effects audition");
  Object.assign(panel.style, {
    position: "fixed",
    bottom: "20px",
    right: "20px",
    zIndex: "9999",
    maxWidth: "410px",
    padding: "18px",
    borderRadius: "12px",
    background: "#172323",
    color: "#f1f5f0",
    font: "14px system-ui",
    boxShadow: "0 8px 30px #0006",
  });
  const title = document.createElement("div");
  title.textContent = "Guitar effects • recorded steel-string samples";
  title.style.marginBottom = "10px";
  panel.append(title);
  let playing;
  const stop = () => {
    playing?.stop();
    playing = undefined;
  };
  for (const [name, buffer] of Object.entries(renders)) {
    const button = document.createElement("button");
    button.textContent = name;
    Object.assign(button.style, {
      padding: "6px 9px",
      margin: "3px",
      border: "1px solid #8aab9a",
      borderRadius: "5px",
      background: "#254338",
      color: "white",
      cursor: "pointer",
    });
    button.onclick = async () => {
      stop();
      await context.resume();
      playing = context.createBufferSource();
      playing.buffer = buffer;
      const gain = context.createGain();
      gain.gain.value = 0.8;
      playing.connect(gain);
      gain.connect(context.destination);
      playing.start();
      playing.onended = () => {
        gain.disconnect();
      };
    };
    panel.append(button);
  }
  const close = document.createElement("button");
  close.textContent = "Close audition";
  close.style.display = "block";
  close.style.marginTop = "10px";
  close.onclick = () => {
    stop();
    panel.remove();
    void context.close();
  };
  panel.append(close);
  document.body.append(panel);
}

async function measureInstrumentLegatoLevels(instrument) {
  const results = [];
  const targets = {
    5: (await render(instrument, ["5"])).buffer,
    7: (await render(instrument, ["7"])).buffer,
  };
  for (const bpm of [60, 120, 240]) {
    for (const [effect, notes, target] of [
      ["hammer", ["5h", "7"], 7],
      ["pull", ["7p", "5"], 5],
      ["slide-up", ["5/", "7"], 7],
      ["slide-down", ["7\\", "5"], 5],
      ["hammer-pull-chain", ["5h", "7p", "5h", "7p", "5"], 5],
      ["delayed-hammer", ["5", "h", "7"], 7],
      ["delayed-pull", ["7", "p", "5"], 5],
      ["delayed-slide", ["5", "/", "7"], 7],
    ]) {
      const { buffer, guitarSourceCount, guitarStarts } = await render(
        instrument,
        notes,
        {
          bpm,
          duration: 0.2 + (notes.length * 60) / bpm + 3.2,
        },
      );
      const targetTime = 0.2 + ((notes.length - 1) * 60) / bpm;
      const targetRms = rms(buffer, targetTime + 0.2, targetTime + 0.3);
      const freshRms = rms(targets[target], 0.4, 0.5);
      results.push({
        instrument: instrument.name,
        bpm,
        effect,
        guitarSourceCount,
        targetLevelRatio: +(targetRms / freshRms).toFixed(3),
      });
      assert(
        guitarStarts.slice(1).every((event) => event.offset > 0),
        `${instrument.name}: a refreshed legato sample replayed the pick attack`,
      );
    }
  }
  return results;
}

export async function measureLegatoLevels() {
  const context = new AudioContext();
  const results = [];
  for (const name of [
    "acoustic_guitar_nylon",
    "acoustic_guitar_steel",
    "electric_guitar_clean",
    "electric_guitar_jazz",
  ]) {
    const instrument = await loadInstrument(context, name, "ogg");
    results.push(...(await measureInstrumentLegatoLevels(instrument)));
  }
  await context.close();
  return results;
}

function relativeDifference(bufferA, startA, bufferB, startB, seconds) {
  const samplesA = bufferA.getChannelData(0);
  const samplesB = bufferB.getChannelData(0);
  const fromA = Math.round(startA * bufferA.sampleRate);
  const fromB = Math.round(startB * bufferB.sampleRate);
  let difference = 0;
  let energy = 0;
  for (let i = 0; i < Math.round(seconds * bufferA.sampleRate); i++) {
    difference += (samplesA[fromA + i] - samplesB[fromB + i]) ** 2;
    energy += samplesA[fromA + i] ** 2;
  }
  return Math.sqrt(difference / Math.max(energy, 1e-12));
}

export async function runDeadNoteAudioChecks() {
  const decodeContext = new AudioContext();
  const results = [];
  const audition = {};
  try {
    for (const name of [
      "acoustic_guitar_nylon",
      "acoustic_guitar_steel",
      "electric_guitar_clean",
      "electric_guitar_jazz",
    ]) {
      for (const format of ["ogg", "mp3"]) {
        const instrument = await loadInstrument(decodeContext, name, format);
        const options = {
          duration: 0.65,
          sampleRate: format === "ogg" ? 48000 : 44100,
        };
        const label = `${name}-${format}`;
        const strings = [];
        for (let string = 0; string < 6; string++) {
          const { buffer } = await render(
            instrument,
            [column("x", { string })],
            options,
          );
          assert(
            rms(buffer, 0.2, 0.24) > 0.0001,
            `${label}: silent string ${string}`,
          );
          assert(rms(buffer, 0, 0.199) === 0, `${label}: early dead note`);
          assert(
            rms(buffer, 0.31, 0.6) < 0.00001,
            `${label}: dead-note ringing`,
          );
          strings.push(buffer);
        }
        const body = await render(instrument, [column("x", { string: 5 })], {
          ...options,
          isolateString: true,
        });
        const stringBodyRatio =
          rms(body.buffer, 0.2, 0.24) / rms(strings[5], 0.2, 0.24);
        assert(
          stringBodyRatio > 0.15,
          `${label}: string body is masked by contact noise`,
        );
        const samePitch = [55, 55, 55, 55, 55, 55];
        const treble = await render(instrument, [column("x")], {
          ...options,
          tuning: samePitch,
        });
        const bass = await render(instrument, [column("x", { string: 5 })], {
          ...options,
          tuning: samePitch,
        });
        const stringDifference = relativeDifference(
          treble.buffer,
          0.2,
          bass.buffer,
          0.2,
          0.08,
        );
        assert(
          stringDifference > 0.05,
          `${label}: physical strings sound identical at the same pitch`,
        );

        const retuned = await render(instrument, [column("x", { string: 5 })], {
          ...options,
          tuning: [64, 59, 55, 50, 45, 42],
        });
        const capo = await render(instrument, [column("x", { string: 5 })], {
          ...options,
          capo: 2,
        });
        assert(
          relativeDifference(retuned.buffer, 0.2, capo.buffer, 0.2, 0.08) <
            0.00001,
          `${label}: capo and tuning disagree`,
        );
        for (const midi of [36, 38]) {
          const lower = await render(instrument, [column("x", { string: 5 })], {
            ...options,
            tuning: [64, 59, 55, 50, 45, midi],
          });
          assert(
            rms(lower.buffer, 0.2, 0.24) > 0.0001,
            `${label}: silent lower tuning`,
          );
        }

        const repeated = await render(instrument, ["x", "x", "x", "x"], {
          ...options,
          bpm: 600,
        });
        const variationDifference = relativeDifference(
          repeated.buffer,
          0.2,
          repeated.buffer,
          0.3,
          0.06,
        );
        assert(
          variationDifference > 0.03,
          `${label}: repeated attacks sound identical`,
        );
        for (const pauseAt of [0.19, 0.205]) {
          const paused = await render(instrument, ["x", "x", "x"], {
            ...options,
            bpm: 600,
            pauseAt,
          });
          assert(
            rms(paused.buffer, pauseAt + 0.026, 0.6) < 0.00001,
            `${label}: dead-note audio survives pause`,
          );
        }
        const replaced = await render(instrument, ["0", "x"], {
          ...options,
          bpm: 600,
        });
        assert(
          rms(replaced.buffer, 0.41, 0.6) < 0.00001,
          `${label}: x did not choke the ringing string`,
        );
        for (const note of [
          column("x", { pm: "start" }),
          column("x."),
          column("x", { chordEffects: "." }),
        ]) {
          const short = await render(instrument, [note], options);
          assert(
            rms(short.buffer, 0.27, 0.6) < 0.00001,
            `${label}: shortened dead note rings`,
          );
        }
        let maxPeak = Math.max(...strings.map(peak));
        for (const chordEffects of [">", "v>", "^>"]) {
          const chord = column("x", { chordEffects });
          for (let index = 1; index < 7; index++) chord[index] = "x";
          const strum = await render(instrument, [chord], options);
          maxPeak = Math.max(maxPeak, peak(strum.buffer));
        }
        results.push({
          instrument: name,
          format,
          sampleRate: options.sampleRate,
          stringDifference,
          variationDifference,
          stringBodyRatio,
          maxPeak,
        });
        if (name === "acoustic_guitar_steel" && format === "ogg") {
          const sequence = await render(
            instrument,
            Array.from({ length: 6 }, (_, index) =>
              column("x", { string: 5 - index }),
            ),
            { duration: 3.4 },
          );
          audition["Dead notes: low E → high E"] = sequence.buffer;
          audition["Dead notes: repeated attacks"] = repeated.buffer;
        }
      }
    }
    window.__deadNoteAudioChecks = { results, audition };
    createAuditionPanel(decodeContext, audition);
    return { configurations: results.length, results };
  } catch (error) {
    await decodeContext.close();
    throw error;
  }
}

export async function runNoteStopAudioChecks() {
  const decodeContext = new AudioContext();
  const results = [];
  const audition = {};
  try {
    // A steady signal makes the rendered release measurable sample by sample.
    for (const sampleRate of [44100, 48000]) {
      const constant = decodeContext.createBuffer(
        1,
        sampleRate * 2,
        sampleRate,
      );
      constant.getChannelData(0).fill(0.2);
      const instrument = { buffers: { 59: constant, 69: constant } };
      for (const holdFallback of [false, true]) {
        const { buffer } = await render(instrument, ["5"], {
          pauseAt: 0.4,
          duration: 0.8,
          sampleRate,
          holdFallback,
        });
        const samples = buffer.getChannelData(0);
        let maxError = 0;
        for (
          let frame = Math.ceil(0.4 * sampleRate);
          frame < samples.length;
          frame++
        ) {
          const expected =
            0.18 * Math.max(0, 1 - (frame / sampleRate - 0.4) / 0.025);
          maxError = Math.max(maxError, Math.abs(samples[frame] - expected));
        }
        assert(maxError < 0.00002, `Release discontinuity: ${maxError}`);
        assert(rms(buffer, 0.426, 0.8) === 0, "Release did not reach zero");
        results.push({ sampleRate, holdFallback, maxError });
      }

      const chord = column("5", { chordEffects: "v." });
      chord[2] = "0";
      for (const [note, bpm, duration, fade] of [
        ["5.", 120, 0.32, 0.1],
        ["5.", 960, 0.06, 0.025],
        [chord, 120, 0.32, 0.1],
      ]) {
        const { buffer, guitarStarts } = await render(instrument, [note], {
          bpm,
          sampleRate,
          duration: 0.6,
        });
        const starts = guitarStarts.map(({ time }) => time);
        assert(
          starts.length === (note === chord ? 2 : 1),
          "Missing staccato strings",
        );
        const samples = buffer.getChannelData(0);
        let maxError = 0;
        for (
          let frame = Math.ceil((starts[0] + duration - fade) * sampleRate);
          frame < samples.length;
          frame++
        ) {
          const expected = starts.reduce((level, start) => {
            const elapsed = frame / sampleRate - (start + duration - fade);
            const progress = Math.max(0, Math.min(elapsed / fade, 1));
            return level + 0.18 * (0.5 + 0.5 * Math.cos(Math.PI * progress));
          }, 0);
          maxError = Math.max(maxError, Math.abs(samples[frame] - expected));
        }
        // The envelope uses linear segments to approximate the cosine.
        assert(maxError < 0.004, `Staccato fade error: ${maxError}`);
        assert(
          rms(buffer, starts.at(-1) + duration + 0.001, 0.6) === 0,
          "Staccato fade did not reach zero",
        );
      }
    }
    const staccatoChord = column("", { chordEffects: "v." });
    staccatoChord.splice(1, 6, "0", "0", "0", "2", "2", "0");
    for (const name of [
      "acoustic_guitar_nylon",
      "acoustic_guitar_steel",
      "electric_guitar_clean",
      "electric_guitar_jazz",
    ]) {
      for (const format of ["ogg", "mp3"]) {
        const instrument = await loadInstrument(decodeContext, name, format);
        for (const [label, note] of [
          ["note", "5."],
          ["chord", staccatoChord],
        ]) {
          const { buffer, guitarStarts } = await render(instrument, [note], {
            duration: 0.6,
          });
          const firstPick = guitarStarts[0].time;
          const lastPick = guitarStarts.at(-1).time;
          const attack = rms(buffer, firstPick + 0.014, firstPick + 0.044);
          const tail = rms(buffer, lastPick + 0.258, lastPick + 0.278);
          assert(
            attack > 0 && tail >= 0.1 * attack,
            `${name}-${format}: staccato ${label} tail is too quiet`,
          );
          assert(
            rms(buffer, lastPick + 0.321, 0.6) === 0,
            `${name}-${format}: staccato ${label} rings beyond the fade`,
          );
        }
        const faded = await render(instrument, ["5~", "7~", "9"], {
          pauseAt: 0.4,
          duration: 1.5,
        });
        assert(
          rms(faded.buffer, 0.426, 1.5) === 0,
          `${name}-${format}: audio survives pause`,
        );
        for (const note of ["x", column("", { chordEffects: "s" })]) {
          const canceled = await render(instrument, [note], {
            pauseAt: 0.19,
            duration: 0.6,
          });
          assert(
            peak(canceled.buffer) === 0,
            `${name}-${format}: queued percussion leaked`,
          );
        }
        results.push({ instrument: name, format, silentAfterRelease: true });
        if (name === "acoustic_guitar_steel" && format === "ogg") {
          audition["Abrupt stop"] = (
            await render(instrument, ["5"], {
              hardStopAt: 0.7,
              duration: 1.15,
            })
          ).buffer;
          audition["25 ms fade"] = (
            await render(instrument, ["5"], {
              pauseAt: 0.7,
              duration: 1.15,
            })
          ).buffer;
        }
      }
    }
    window.__noteStopAudioChecks = { results, audition };
    createAuditionPanel(decodeContext, audition);
    return { configurations: results.length, results };
  } catch (error) {
    await decodeContext.close();
    throw error;
  }
}

export async function runCombinationAudioChecks() {
  const decodeContext = new AudioContext();
  const results = [];
  try {
    for (const name of [
      "acoustic_guitar_nylon",
      "acoustic_guitar_steel",
      "electric_guitar_clean",
      "electric_guitar_jazz",
    ]) {
      for (const format of ["ogg", "mp3"]) {
        const instrument = await loadInstrument(decodeContext, name, format);
        for (const sampleRate of [44100, 48000]) {
          for (const bpm of [480, 960]) {
            const options = { bpm, sampleRate };
            const label = `${name}-${format}/${sampleRate}/${bpm}`;
            const vibrato = await render(
              instrument,
              ["5~h", "7~p", "5~h", "7~"],
              options,
            );
            assert(
              vibrato.oscillatorCount === vibrato.guitarSourceCount,
              `${label}: vibrato restarted without a sample refresh`,
            );
            const bend = await render(
              instrument,
              ["3/", "5b", "7", "r"],
              options,
            );
            assert(
              bend.guitarSourceCount === 1,
              `${label}: slide/bend/release replayed pick attack`,
            );
            const pitchError = centsFromExpected(
              bend.buffer,
              0.2 + (4 * 60) / bpm,
              440,
            );
            assert(
              Math.abs(pitchError) < 18,
              `${label}: release missed pitch: ${pitchError}`,
            );
            const mixed = [
              column("5>h", { pm: "start" }),
              "7~p",
              "5.b",
              "7",
              "r",
              "x",
              column("", { chordEffects: "s>." }),
              "5~",
            ];
            const rapid = await render(instrument, mixed, options);
            const canceled = await render(instrument, mixed, {
              ...options,
              pauseAt: 0.2 + (1.5 * 60) / bpm,
            });
            assert(
              rms(canceled.buffer, 0.2 + (1.5 * 60) / bpm + 0.026, 4.5) === 0,
              `${label}: mixed effects survived pause`,
            );
            // A future transition must not rewrite the already-scheduled sound.
            // Test both native holds and the explicit automation-history fallback.
            for (const holdFallback of [false, true]) {
              for (const first of [column("5h", { pm: "start" }), "5~h"]) {
                const alone = await render(instrument, [first], {
                  ...options,
                  holdFallback,
                });
                const connected = await render(instrument, [first, "7p", "5"], {
                  ...options,
                  holdFallback,
                });
                let error = 0;
                const end = Math.floor((0.2 + 60 / bpm - 0.002) * sampleRate);
                for (let channel = 0; channel < 2; channel++) {
                  const a = alone.buffer.getChannelData(channel);
                  const b = connected.buffer.getChannelData(channel);
                  for (let frame = 0; frame < end; frame++)
                    error = Math.max(error, Math.abs(a[frame] - b[frame]));
                }
                assert(
                  error < 0.00002,
                  `${label}: future transition rewrote prior audio (${error}, fallback=${holdFallback}, note=${JSON.stringify(first)})`,
                );
              }
            }
            results.push({
              instrument: name,
              format,
              sampleRate,
              bpm,
              peak: peak(rapid.buffer),
              releaseErrorCents: pitchError,
              checks: 8,
            });
          }
        }
      }
    }
    return {
      passed: results.reduce((sum, result) => sum + result.checks, 0),
      results,
    };
  } finally {
    await decodeContext.close();
  }
}

async function checkPalmMuteArticulation(instrument, sampleRate) {
  const label = `${instrument.name}/${sampleRate}`;
  let checks = 0;
  const check = (condition, message) => {
    assert(condition, `${label}: ${message}`);
    checks++;
  };
  const options = { duration: 0.9, sampleRate };
  const picked = column("0", { pm: "start" });
  const slow = await render(instrument, [picked], { ...options, bpm: 120 });
  const fast = await render(instrument, [picked], { ...options, bpm: 960 });
  const regular = await render(instrument, ["0"], {
    ...options,
    hardStopAt: 0.7,
  });
  // Compare equal early-note windows: full-note energy would penalize a
  // deliberately short articulation simply for having less sustain.
  const levelRatio =
    rms(slow.buffer, 0.2, 0.275) / rms(regular.buffer, 0.2, 0.275);
  check(
    levelRatio >= 0.75 && levelRatio <= 1.05,
    `palm-muted attack should be close to regular-note level (ratio ${levelRatio})`,
  );
  check(
    relativeDifference(slow.buffer, 0.2, fast.buffer, 0.2, 0.6) < 1e-7,
    "note spacing changes the palm damping curve",
  );

  for (const holdFallback of [false, true]) {
    const contactOptions = {
      ...options,
      bpm: 480,
      hardStopAt: 0.85,
      holdFallback,
    };
    const low = column("0", { string: 5 });
    const control = await render(instrument, [low, column("")], contactOptions);
    const contact = await render(
      instrument,
      [low, column("", { pm: "start" })],
      contactOptions,
    );
    check(
      relativeDifference(control.buffer, 0.2, contact.buffer, 0.2, 0.124) <
        1e-6,
      "future palm contact changes the preceding audio during lookahead",
    );
    check(
      rms(contact.buffer, 0.7, 0.8) === 0 &&
        rms(control.buffer, 0.7, 0.8) > 0.00001,
      "palm contact fails to damp a previously ringing unpicked string",
    );
    const selective = await render(
      instrument,
      [
        low,
        column("", {
          pm: "start",
          palmMuteSettings: { strings: [0] },
        }),
      ],
      contactOptions,
    );
    check(
      relativeDifference(control.buffer, 0.2, selective.buffer, 0.2, 0.6) <
        1e-7,
      "selective palm contact damps an uncovered string",
    );
    const paused = await render(instrument, [picked, picked], {
      ...options,
      bpm: 480,
      pauseAt: 0.27,
      holdFallback,
    });
    check(
      rms(paused.buffer, 0.3, 0.8) === 0,
      "palm bands or queued notes survive pause",
    );
  }

  const repeats = await render(instrument, [picked, picked], {
    ...options,
    bpm: 240,
  });
  check(
    relativeDifference(repeats.buffer, 0.2, repeats.buffer, 0.45, 0.2) > 0.005,
    "repeated palm plucks have identical waveforms",
  );
  check(
    Math.abs(repeats.guitarStarts[1].time - 0.45) < 1e-9 &&
      repeats.guitarStarts[0].offset === repeats.guitarStarts[1].offset,
    "palm variation shifts timing or sample onset",
  );

  for (const effect of ["/", "h", "p"]) {
    const phrase = await render(
      instrument,
      [column(`0${effect}`, { pm: "start" }), column("2", { pm: "end" })],
      { ...options, bpm: 480 },
    );
    check(
      phrase.guitarSourceCount === 1,
      `muted ${effect} unnecessarily refreshes its live string`,
    );
  }
  const light = await render(
    instrument,
    [
      column("0", {
        pm: "start",
        palmMuteSettings: { depth: 0.05 },
      }),
    ],
    options,
  );
  const firm = await render(
    instrument,
    [
      column("0", {
        pm: "start",
        palmMuteSettings: { depth: 0.95 },
      }),
    ],
    options,
  );
  check(
    rms(light.buffer, 0.35, 0.45) > rms(firm.buffer, 0.35, 0.45) * 2,
    "mute depth does not control the decay",
  );

  const chord = column("0", { pm: "start", chordEffects: "v>" });
  for (let string = 1; string <= 6; string++) chord[string] = "0";
  await render(
    instrument,
    Array.from({ length: 8 }, () => chord),
    {
      ...options,
      bpm: 960,
      duration: 1.2,
    },
  ); // render also asserts finite audio, headroom and complete cleanup.
  checks++;

  // A controlled harmonic probe verifies the DSP itself rather than relying
  // on an unmuted recording's pre-existing spectral decay.
  const fundamental = 440 * 2 ** ((64 - 69) / 12);
  const context = new OfflineAudioContext(2, sampleRate, sampleRate);
  const probe = context.createBuffer(2, sampleRate, sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const samples = probe.getChannelData(channel);
    for (let index = 0; index < samples.length; index++) {
      const phase = (2 * Math.PI * fundamental * index) / sampleRate;
      samples[index] = 0.2 * Math.sin(phase) + 0.08 * Math.sin(phase * 8);
    }
  }
  const synthetic = {
    ...instrument,
    buffers: { ...instrument.buffers, 64: probe },
  };
  const shaped = await render(synthetic, [picked], options);
  const amplitude = (start, end, hz) => {
    const samples = shaped.buffer.getChannelData(0);
    let real = 0,
      imaginary = 0;
    const from = Math.round(start * sampleRate),
      to = Math.round(end * sampleRate);
    for (let index = from; index < to; index++) {
      const phase = (2 * Math.PI * hz * index) / sampleRate;
      real += samples[index] * Math.cos(phase);
      imaginary += samples[index] * Math.sin(phase);
    }
    return Math.hypot(real, imaginary) / (to - from);
  };
  const ratio = (start, end) =>
    amplitude(start, end, fundamental * 8) / amplitude(start, end, fundamental);
  check(
    ratio(0.28, 0.31) < ratio(0.205, 0.225) * 0.5,
    "upper harmonics fail to decay faster than the fundamental",
  );
  check(
    Math.abs(centsFromExpected(shaped.buffer, 0.26, fundamental)) < 5,
    `palm shaping shifts the fundamental pitch (${centsFromExpected(shaped.buffer, 0.26, fundamental)} cents)`,
  );
  return checks;
}

export async function runPalmMuteAudioChecks(importedPhrase) {
  const context = new AudioContext();
  const results = [];
  const importedResults = [];
  let articulationChecks = 0;
  try {
    for (const name of [
      "acoustic_guitar_nylon",
      "acoustic_guitar_steel",
      "electric_guitar_clean",
      "electric_guitar_jazz",
    ]) {
      for (const format of ["ogg", "mp3"]) {
        const pitches = new Set(
          Array.from({ length: 47 }, (_, index) => 40 + index),
        );
        for (const note of importedPhrase?.notes ?? []) {
          for (let string = 0; string < 6; string++) {
            const fret = Number.parseInt(note[string + 1]);
            if (Number.isFinite(fret))
              pitches.add(
                importedPhrase.tuning[string] + importedPhrase.capo + fret,
              );
          }
        }
        const instrument = await loadInstrument(context, name, format, [
          ...pitches,
        ]);
        for (const sampleRate of [44100, 48000]) {
          for (const midi of pitches) {
            const noteTuning = [midi, 59, 55, 50, 45, 40];
            const dry = await render(instrument, ["0"], {
              duration: 0.7,
              hardStopAt: 0.6,
              tuning: noteTuning,
              sampleRate,
            });
            const dryLevel = rms(dry.buffer, 0.2, 0.5);
            for (const bpm of [364, 960]) {
              const muted = await render(
                instrument,
                [column("0", { pm: "start" })],
                { bpm, duration: 0.7, tuning: noteTuning, sampleRate },
              );
              const attack = rms(muted.buffer, 0.2, 0.275);
              const ratio = attack / dryLevel;
              assert(
                attack > 0.0001 && ratio >= 0.1,
                `${name}-${format}/${sampleRate}/${bpm}: palm-muted MIDI ${midi} loses its attack (level ratio ${ratio})`,
              );
              assert(
                rms(muted.buffer, 0.55, 0.65) === 0,
                `${name}-${format}: palm-muted note rings past its cutoff`,
              );
              results.push({
                instrument: name,
                format,
                midi,
                sampleRate,
                bpm,
                ratio,
              });
            }
          }
          articulationChecks += await checkPalmMuteArticulation(
            instrument,
            sampleRate,
          );
          if (importedPhrase) {
            const length = importedPhrase.notes.reduce(
              (sum, note) =>
                sum + (60 * noteLengthMultipliers[note[8]]) / Number(note[9]),
              0,
            );
            const rendered = await render(instrument, importedPhrase.notes, {
              tuning: importedPhrase.tuning,
              capo: importedPhrase.capo,
              sampleRate,
              useColumnRhythm: true,
              duration: length + 0.7,
            });
            let start = 0.2;
            let minimumAttack = Infinity;
            for (const note of importedPhrase.notes) {
              const interval =
                (60 * noteLengthMultipliers[note[8]]) / Number(note[9]);
              const attack = rms(
                rendered.buffer,
                start,
                start + Math.min(interval, 0.075),
              );
              assert(
                attack > 0.0001,
                `${name}-${format}/${sampleRate}: imported palm-muted column is silent at ${start}s`,
              );
              minimumAttack = Math.min(minimumAttack, attack);
              start += interval;
            }
            importedResults.push({
              instrument: name,
              format,
              sampleRate,
              columns: importedPhrase.notes.length,
              sampleAttacks: rendered.guitarSourceCount,
              minimumAttack,
            });
          }
        }
      }
    }
    return {
      passed: results.length * 2 + articulationChecks,
      articulationChecks,
      minimumAttackRatio: Math.min(...results.map((result) => result.ratio)),
      importedResults,
    };
  } finally {
    await context.close();
  }
}

export async function runAudioChecks() {
  const decodeContext = new AudioContext();
  const results = [];
  const audition = {};
  for (const name of [
    "acoustic_guitar_nylon",
    "acoustic_guitar_steel",
    "electric_guitar_clean",
    "electric_guitar_jazz",
  ]) {
    for (const format of ["ogg", "mp3"]) {
      const instrument = await loadInstrument(decodeContext, name, format);
      const dry = await render(instrument, ["5"]);
      const accent = await render(instrument, ["5>"]);
      const muted = await render(instrument, [column("5", { pm: "start" })]);
      const short = await render(instrument, ["5."], { bpm: 240 });
      const hammerPull = await render(instrument, ["5h", "7p", "5"]);
      const slide = await render(instrument, ["5/", "7"]);
      const bendRelease = await render(instrument, ["5b", "7", "r"]);
      const vibrato = await render(instrument, ["5b~", "7"]);
      const handVibrato = await render(instrument, ["5~"]);
      const percussion = await render(instrument, [
        "x",
        column("", { chordEffects: "s" }),
      ]);
      const pause = await render(instrument, ["5~", "7~", "9"], {
        pauseAt: 0.4,
      });
      const strum = (direction) => [
        "",
        "0",
        "0",
        "1",
        "2",
        "2",
        "0",
        direction,
      ];
      const phrase = ["5", "5", strum("v>"), strum("^>")];
      const options = { bpm: 240 };
      const plain = await render(instrument, phrase, options);
      const varied = await render(instrument, phrase, {
        ...options,
        variationSeed: 10,
      });
      const hardPickDb =
        20 *
        Math.log10(rms(varied.buffer, 0.3, 0.4) / rms(plain.buffer, 0.3, 0.4));
      const softPickDb =
        20 *
        Math.log10(
          rms(varied.buffer, 0.55, 0.65) / rms(plain.buffer, 0.55, 0.65),
        );
      const settledPitchDifference =
        centsFromExpected(varied.buffer, 0.33, 440) -
        centsFromExpected(plain.buffer, 0.33, 440);
      assert(
        hardPickDb > 0.15 &&
          hardPickDb < 0.55 &&
          softPickDb < -0.15 &&
          softPickDb > -0.55,
        "Unexpected pick gain in dB (" + hardPickDb + ", " + softPickDb + ")",
      );
      assert(
        Math.abs(settledPitchDifference) < 1,
        "Picked note stays detuned after settling",
      );
      const beforeStart = rms(vibrato.buffer, 0, 0.19);
      const dryRms = rms(dry.buffer, 0.25, 0.35);
      const accentRatio = rms(accent.buffer, 0.25, 0.35) / dryRms;
      const mutedTail = rms(muted.buffer, 0.6, 0.7);
      const vibratoOffsets = Array.from({ length: 20 }, (_, index) => {
        const time = 0.5 + index * 0.025;
        return (
          centsFromExpected(handVibrato.buffer, time, 440) -
          centsFromExpected(dry.buffer, time, 440)
        );
      });
      const vibratoRange =
        Math.max(...vibratoOffsets) - Math.min(...vibratoOffsets);
      const pitchErrors = [
        centsFromExpected(hammerPull.buffer, 0.27, 440),
        centsFromExpected(hammerPull.buffer, 0.79, 440 * 2 ** (2 / 12)),
        centsFromExpected(hammerPull.buffer, 1.29, 440),
        centsFromExpected(slide.buffer, 0.94, 440 * 2 ** (2 / 12)),
        centsFromExpected(bendRelease.buffer, 0.6, 440 * 2 ** (2 / 12)),
        centsFromExpected(bendRelease.buffer, 1.6, 440),
      ];
      assert(dryRms > 0.0001, `${name}-${format}: no guitar signal`);
      assert(
        beforeStart === 0,
        `${name}-${format}: vibrato sounds before scheduled note`,
      );
      assert(
        Math.abs(accentRatio - 1.22) < 0.01,
        `${name}-${format}: unbalanced accent`,
      );
      assert(
        mutedTail < dryRms * 0.001,
        `${name}-${format}: palm mute sustains too long`,
      );
      assert(
        rms(short.buffer, 0.414, 0.5) < 0.00001,
        `${name}-${format}: staccato sustains too long`,
      );
      assert(
        rms(pause.buffer, 0.45, 2) < 0.00001,
        `${name}-${format}: scheduled audio survives pause`,
      );
      assert(
        hammerPull.guitarStarts.slice(1).every((event) => event.offset > 0),
        `${name}-${format}: legato replayed the pick attack`,
      );
      assert(
        slide.guitarStarts.slice(1).every((event) => event.offset > 0),
        `${name}-${format}: slide replayed the pick attack`,
      );
      assert(
        bendRelease.guitarSourceCount === 1,
        `${name}-${format}: release restarted the sample`,
      );
      const legatoLevels = await measureInstrumentLegatoLevels(instrument);
      for (const level of legatoLevels) {
        assert(
          level.targetLevelRatio >= 0.75 && level.targetLevelRatio <= 1.15,
          `${name}-${format}: ${level.effect} at ${level.bpm} BPM has target level ratio ${level.targetLevelRatio}`,
        );
      }
      assert(
        pitchErrors.every((error) => Math.abs(error) < 18),
        `${name}-${format}: incorrect pitch ${pitchErrors}`,
      );
      assert(
        vibratoRange > 15 && vibratoRange < 55,
        `${name}-${format}: unrealistic vibrato range ${vibratoRange}`,
      );
      results.push({
        instrument: name,
        format,
        accentRatio: +accentRatio.toFixed(3),
        maxPitchErrorCents: +Math.max(...pitchErrors.map(Math.abs)).toFixed(2),
        palmMuteTailRms: +mutedTail.toFixed(7),
        vibratoRangeCents: +vibratoRange.toFixed(2),
        minLegatoLevelRatio: Math.min(
          ...legatoLevels.map((level) => level.targetLevelRatio),
        ),
        maxLegatoLevelRatio: Math.max(
          ...legatoLevels.map((level) => level.targetLevelRatio),
        ),
        maxPeak: +Math.max(
          ...[
            dry,
            accent,
            muted,
            short,
            hammerPull,
            slide,
            bendRelease,
            vibrato,
            percussion,
            varied,
          ].map((result) => peak(result.buffer)),
        ).toFixed(3),
        checks: 13 + legatoLevels.length,
      });
      if (name === "acoustic_guitar_steel" && format === "ogg") {
        Object.assign(audition, {
          "Plain pluck": dry.buffer,
          "Hammer / pull": hammerPull.buffer,
          Slide: slide.buffer,
          "Bend / release": bendRelease.buffer,
          "Bend + vibrato": vibrato.buffer,
          Vibrato: handVibrato.buffer,
          "Palm mute": muted.buffer,
          "Dead note / slap": percussion.buffer,
        });
      }
    }
  }
  createAuditionPanel(decodeContext, audition);
  window.__guitarEffectsAudioChecks = { results, audition };
  return {
    passed: results.reduce((total, result) => total + result.checks, 0),
    results,
  };
}
