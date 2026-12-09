import { useLocalStorageValue } from "@react-hookz/web";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useMemo, useState, type ReactNode } from "react";
import { isMobileOnly } from "react-device-detect";
import {
  BsFillVolumeDownFill,
  BsFillVolumeMuteFill,
  BsFillVolumeUpFill,
} from "react-icons/bs";
import { GoChevronDown, GoChevronUp } from "react-icons/go";
import { IoMdSettings } from "react-icons/io";
import { RiArrowGoBackFill } from "react-icons/ri";
import { TiArrowLoop } from "react-icons/ti";
import { Button } from "~/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "~/components/ui/drawer";
import { Label } from "~/components/ui/label";
import PlaybackSpeedPopover from "~/components/ui/PlaybackSpeedPopover";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { Direction, getTrackBackground, Range } from "~/components/ui/Range";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Separator } from "~/components/ui/separator";
import { Switch } from "~/components/ui/switch";
import { Toggle } from "~/components/ui/toggle";
import { VisuallyHidden } from "~/components/ui/visually-hidden";
import useAutoscrollToCurrentChord from "~/hooks/useAutoscrollToCurrentChord";
import useGetLocalStorageValues from "~/hooks/useGetLocalStorageValues";
import useViewportWidthBreakpoint from "~/hooks/useViewportWidthBreakpoint";
import { useTabStoreShallow } from "~/stores/TabStore";
import { cn } from "~/utils/cn";
import formatSecondsToMinutes from "~/utils/formatSecondsToMinutes";
import scrollChordIntoView, {
  isLargeViewport,
} from "~/utils/scrollChordIntoView";
import { AUDIO_CONTROLS_BOTTOM_OFFSET } from "./AudioControlsStickyBounds";
import PlayButtonIcon from "./PlayButtonIcon";

const opacityAndScaleVariants = {
  expanded: {
    opacity: 1,
    scale: 1,
  },
  closed: {
    opacity: 0,
    scale: 0.75,
  },
};

function AudioControls() {
  const [visibility, setVisibility] = useState<"expanded" | "minimized">(
    "expanded",
  );
  const minimized = visibility === "minimized";

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerHandleDisabled, setDrawerHandleDisabled] = useState(false);

  const localStorageVolume = useLocalStorageValue("autostrum-volume");
  const localStorageAutoscroll = useLocalStorageValue("autostrum-autoscroll");
  const localStorageLooping = useLocalStorageValue("autostrum-looping");

  const volume = useGetLocalStorageValues().volume;
  const autoscrollEnabled = useGetLocalStorageValues().autoscroll;
  const looping = useGetLocalStorageValues().looping;

  const aboveLargeViewportWidth = useViewportWidthBreakpoint(1024);

  useAutoscrollToCurrentChord(autoscrollEnabled);

  const {
    bpm,
    currentInstrumentName,
    setCurrentInstrumentName,
    playbackSpeed,
    requestedPlaybackSpeed,
    setPlaybackSpeed,
    currentChordIndex,
    setCurrentChordIndex,
    currentlyPlayingMetadata,
    audioMetadata,
    setAudioMetadata,
    currentInstrument,
    setInteractingWithAudioProgressSlider,
    playTab,
    pauseAudio,
    fetchingFullTabData,
    tabIsEffectivelyEmpty,
    updateMasterVolumeGainNode,
  } = useTabStoreShallow((state) => ({
    bpm: state.bpm,
    currentInstrumentName: state.currentInstrumentName,
    setCurrentInstrumentName: state.setCurrentInstrumentName,
    playbackSpeed: state.playbackSpeed,
    requestedPlaybackSpeed: state.requestedPlaybackSpeed,
    setPlaybackSpeed: state.setPlaybackSpeed,
    currentChordIndex: state.currentChordIndex,
    setCurrentChordIndex: state.setCurrentChordIndex,
    currentlyPlayingMetadata: state.currentlyPlayingMetadata,
    audioMetadata: state.audioMetadata,
    setAudioMetadata: state.setAudioMetadata,
    currentInstrument: state.currentInstrument,
    setInteractingWithAudioProgressSlider:
      state.setInteractingWithAudioProgressSlider,
    playTab: state.playTab,
    pauseAudio: state.pauseAudio,
    fetchingFullTabData: state.fetchingFullTabData,
    tabIsEffectivelyEmpty: state.tabIsEffectivelyEmpty,
    updateMasterVolumeGainNode: state.updateMasterVolumeGainNode,
  }));

  const chordDurations = useMemo(() => {
    if (!currentlyPlayingMetadata) return [];
    return currentlyPlayingMetadata.map((metadata) => {
      const { bpm, noteLengthMultiplier } = metadata;
      return 60 / ((bpm / Number(noteLengthMultiplier)) * playbackSpeed);
    });
  }, [currentlyPlayingMetadata, playbackSpeed]);

  function handlePlayButtonClick() {
    if (audioMetadata.playing) {
      pauseAudio();
    } else {
      if (currentlyPlayingMetadata?.[currentChordIndex] && autoscrollEnabled) {
        scrollChordIntoView({
          location: currentlyPlayingMetadata[currentChordIndex].location,
          align: isLargeViewport() ? "center" : "comfortable",
        });
      }

      void playTab({ location: audioMetadata.location });
    }
  }

  const disablePlayButton =
    fetchingFullTabData ||
    audioMetadata.editingLoopRange ||
    bpm === -1 ||
    currentlyPlayingMetadata === null ||
    currentlyPlayingMetadata.length === 0 ||
    // idk why this last condition is going over my head right now, make sure it makes sense before commit
    // maybe doesn't hurt anything, but could be covering some of the statements above,
    // so maybe try to leverage it's "complete"ness of it's check through the tab?
    (tabIsEffectivelyEmpty && !audioMetadata.location);

  return (
    <AudioControlsFrame
      minimized={minimized}
      onExpand={() => setVisibility("expanded")}
    >
      <div className="baseVertFlex w-full p-2 lg:px-6 lg:py-2">
        {/* mobile top layer: return to tab, minimize, audio slider */}
        {!aboveLargeViewportWidth && (
          <div className="grid w-full grid-cols-12 place-items-center">
            {/* return to tab, v/^ chevron */}
            {/* conditional "move selected section back to entire tab" */}

            {/* not sure if this will work, just want  */}
            <div className="baseFlex col-span-5 w-full">
              <AnimatePresence mode="wait">
                {audioMetadata.location !== null && (
                  <motion.div
                    key={"returnToEntireTabButton"}
                    variants={opacityAndScaleVariants}
                    initial="closed"
                    animate="expanded"
                    exit="closed"
                    transition={{ duration: 0.15 }}
                  >
                    <Button
                      variant="ghost" // or secondary maybe
                      onClick={() => {
                        pauseAudio(true);

                        setAudioMetadata({
                          ...audioMetadata,
                          playing: false,
                          location: null,
                          startLoopIndex: 0,
                          endLoopIndex: -1,
                          editingLoopRange: false,
                        });
                      }}
                      className="baseFlex h-[28px] gap-2 !py-0 px-1"
                    >
                      <RiArrowGoBackFill className="h-3.5 w-3.5" />
                      <p className="text-xs">Play whole tab</p>
                    </Button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* minimize */}
            <Button
              variant={"ghost"}
              aria-label="Minimize audio controls"
              aria-expanded={true}
              className="col-span-2 h-7 w-7 p-0"
              onClick={() => setVisibility("minimized")}
            >
              <GoChevronDown className="h-5 w-5" />
            </Button>

            {!isMobileOnly && (
              <div className="baseFlex col-span-5 w-full gap-2">
                <AnimatePresence mode="popLayout" initial={false}>
                  {volume === 0 && (
                    <motion.div
                      key="muteIcon"
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      className="baseFlex"
                    >
                      <BsFillVolumeMuteFill
                        size={"1.5rem"}
                        className="shrink-0"
                      />
                    </motion.div>
                  )}
                  {volume > 0 && volume < 1 ? (
                    <motion.div
                      key="lowVolumeIcon"
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      className="baseFlex"
                    >
                      <BsFillVolumeDownFill
                        size={"1.5rem"}
                        className="shrink-0"
                      />
                    </motion.div>
                  ) : null}
                  {volume >= 1 ? (
                    <motion.div
                      key="highVolumeIcon"
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      className="baseFlex"
                    >
                      <BsFillVolumeUpFill
                        size={"1.5rem"}
                        className="shrink-0"
                      />
                    </motion.div>
                  ) : null}
                </AnimatePresence>

                <Range
                  label="Slider to control the playback volume"
                  min={0}
                  max={100}
                  step={1}
                  values={[volume * 50]} // 100 felt too quiet/narrow of a volume range
                  disabled={disablePlayButton}
                  onChange={(values) => {
                    const volume = values[0]! / 50; // 100 felt too quiet/narrow of a volume range
                    localStorageVolume.set(`${volume}`);
                    updateMasterVolumeGainNode(volume);
                  }}
                  renderTrack={({ props, children, disabled }) => (
                    <div
                      onMouseDown={props.onMouseDown}
                      onTouchStart={props.onTouchStart}
                      style={{
                        ...props.style,
                        display: "flex",
                        width: "100%",
                        justifyContent: "center",
                        margin: "0 0.35rem",
                      }}
                    >
                      <div
                        ref={props.ref}
                        style={{
                          height: "8px",
                          borderRadius: "4px",
                          filter: disabled ? "brightness(0.75)" : "none",
                          alignSelf: "center",
                          background: getTrackBackground({
                            values: [volume * 50],
                            colors: [
                              "hsl(var(--primary))",
                              "hsl(var(--gray)/0.75)",
                            ],
                            min: 0,
                            max: 100,
                          }),
                        }}
                        className={`relative w-full`}
                      >
                        {children}
                      </div>
                    </div>
                  )}
                  renderThumb={({ props }) => {
                    const { key, ...restOfProps } = props;
                    return (
                      <div
                        key={key}

                        {...restOfProps}
                        className="!z-20 size-[18px] rounded-full border bg-primary"
                      />
                    );
                  }}
                />
              </div>
            )}
          </div>
        )}
        {/* desktop top layer: instrument, speed  + volume slider */}
        {aboveLargeViewportWidth && (
          <div className="baseFlex w-full !justify-between">
            {/* instrument, speed selects*/}
            <DesktopInstrumentAndSpeedSelects />

            {/* conditional "move selected section back to entire tab" */}
            <AnimatePresence mode="wait">
              {audioMetadata.location !== null && (
                <motion.div
                  key={"mobileReturnToEntireTabButton"}
                  variants={opacityAndScaleVariants}
                  initial="closed"
                  animate="expanded"
                  exit="closed"
                  transition={{ duration: 0.15 }}
                >
                  <Button
                    variant="ghost" // or secondary maybe
                    onClick={() => {
                      pauseAudio(true);

                      setAudioMetadata({
                        ...audioMetadata,
                        playing: false,
                        location: null,
                        startLoopIndex: 0,
                        endLoopIndex: -1,
                        editingLoopRange: false,
                      });
                    }}
                    className="baseFlex gap-2"
                  >
                    <RiArrowGoBackFill className="h-4 w-4" />
                    <span>Play whole tab</span>
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* autoscroll toggle + volume slider*/}
            <div className="baseFlex gap-2">
              <Toggle
                data-audio-toggle=""
                variant={"outline"}
                pressed={autoscrollEnabled}
                onPressedChange={(value) =>
                  localStorageAutoscroll.set(String(value))
                }
              >
                Autoscroll
              </Toggle>

              <Popover>
                <PopoverTrigger
                  render={
                    <Button
                      aria-label="Playback volume"
                      variant="outline"
                      className="p-2 text-panel-foreground"
                    >
                      <AnimatePresence mode="popLayout" initial={false}>
                        {volume === 0 && (
                          <motion.div
                            key="muteIcon"
                            initial={{ opacity: 0, scale: 0.5 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.5 }}
                            className="baseFlex"
                          >
                            <BsFillVolumeMuteFill
                              size={"1.5rem"}
                              className="shrink-0"
                            />
                          </motion.div>
                        )}
                        {volume > 0 && volume < 1 ? (
                          <motion.div
                            key="lowVolumeIcon"
                            initial={{ opacity: 0, scale: 0.5 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.5 }}
                            className="baseFlex"
                          >
                            <BsFillVolumeDownFill
                              size={"1.5rem"}
                              className="shrink-0"
                            />
                          </motion.div>
                        ) : null}
                        {volume >= 1 ? (
                          <motion.div
                            key="highVolumeIcon"
                            initial={{ opacity: 0, scale: 0.5 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.5 }}
                            className="baseFlex"
                          >
                            <BsFillVolumeUpFill
                              size={"1.5rem"}
                              className="shrink-0"
                            />
                          </motion.div>
                        ) : null}
                      </AnimatePresence>
                    </Button>
                  }
                />
                <PopoverContent
                  className="baseVertFlex h-40 w-[54px] gap-2 pb-2 pt-4"
                  side="top"
                >
                  <Range
                    label="Slider to control the playback volume"
                    direction={Direction.Up}
                    min={0}
                    max={100}
                    step={1}
                    values={[volume * 50]} // 100 felt too quiet/narrow of a volume range
                    onChange={(values) => {
                      const volume = values[0]! / 50; // 100 felt too quiet/narrow of a volume range
                      localStorageVolume.set(`${volume}`);
                      updateMasterVolumeGainNode(volume);
                    }}
                    renderTrack={({ props, children }) => (
                      <div
                        onMouseDown={props.onMouseDown}
                        onTouchStart={props.onTouchStart}
                        style={{
                          ...props.style,
                          display: "flex",
                          width: "100%",
                          height: "100%",
                          justifyContent: "center",
                          margin: "0.25rem 0",
                        }}
                      >
                        <div
                          ref={props.ref}
                          style={{
                            width: "8px",
                            borderRadius: "4px",
                            alignSelf: "center",
                            background: getTrackBackground({
                              values: [volume * 50],
                              colors: [
                                "hsl(var(--primary))",
                                "hsl(var(--gray)/0.75)",
                              ],
                              min: 0,
                              max: 100,
                              direction: Direction.Up,
                            }),
                          }}
                          className={`relative h-full`}
                        >
                          {children}
                        </div>
                      </div>
                    )}
                    renderThumb={({ props }) => {
                      const { key, ...restOfProps } = props;
                      return (
                        <div
                          key={key}
                          {...restOfProps}
                          className="!z-20 size-[18px] rounded-full border bg-primary"
                        />
                      );
                    }}
                  />
                  <span>{Math.floor(volume * 50)}%</span>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        )}
        {/* bottom layer: play/pause, range, loop toggle, minimize */}
        <div className="baseFlex mt-2 w-full !justify-between gap-4">
          {/* play/pause button */}
          <Button
            variant="audio"
            aria-label="Play/Pause"
            size={aboveLargeViewportWidth ? "default" : "sm"}
            disabled={disablePlayButton}
            onClick={handlePlayButtonClick}
            className="!h-9"
          >
            <PlayButtonIcon
              uniqueLocationKey="audioControls"
              currentInstrument={currentInstrument}
              audioMetadata={audioMetadata}
              forceShowLoadingSpinner={fetchingFullTabData}
            />
          </Button>

          <div className="baseFlex w-9/12 gap-2">
            <span className="mr-2">
              {formatSecondsToMinutes(
                currentlyPlayingMetadata?.[currentChordIndex]?.elapsedSeconds ??
                  0,
              )}
            </span>

            <Range
              label="Slider to control the progress within the current tab"
              step={1}
              min={0}
              max={
                currentlyPlayingMetadata
                  ? currentlyPlayingMetadata.length - 1
                  : 1
              }
              values={[
                Math.min(
                  currentChordIndex +
                    (audioMetadata.playing &&
                    currentChordIndex !==
                      (currentlyPlayingMetadata?.length ?? 1) - 1
                      ? 1
                      : 0),
                  (currentlyPlayingMetadata?.length ?? 1) - 1,
                ),
              ]}
              disabled={disablePlayButton}
              onChange={(values) => {
                if (audioMetadata.playing) {
                  pauseAudio();
                }

                setCurrentChordIndex(values[0] ?? 0);
              }}
              onFinalChange={() => {
                if (
                  currentlyPlayingMetadata?.[currentChordIndex] &&
                  autoscrollEnabled
                ) {
                  scrollChordIntoView({
                    location:
                      currentlyPlayingMetadata[currentChordIndex].location,
                    align: isLargeViewport() ? "center" : "comfortable",
                  });
                }
              }}
              renderTrack={({ props, children, disabled }) => (
                <div
                  onMouseDown={props.onMouseDown}
                  onTouchStart={props.onTouchStart}
                  onPointerDown={() => {
                    setInteractingWithAudioProgressSlider(true);
                    if (audioMetadata.playing) pauseAudio();
                  }}
                  onPointerUp={() => {
                    setInteractingWithAudioProgressSlider(false);
                  }}
                  style={{
                    ...props.style,
                    display: "flex",
                    width: "100%",
                    justifyContent: "center",
                  }}
                >
                  <div
                    ref={props.ref}
                    style={{
                      height: "8px",
                      borderRadius: "4px",
                      filter: disabled ? "brightness(0.75)" : "none",
                      alignSelf: "center",
                    }}
                    className={`relative w-full bg-neutral-200 transition-[filter] mobileLandscape:w-[95%]`}
                  >
                    <div className="absolute left-0 top-0 h-full w-full overflow-hidden rounded-[4px]">
                      <div
                        id="editingSliderTrack"
                        style={{
                          transform: `scaleX(${Math.min(
                            (currentChordIndex +
                              (audioMetadata.playing &&
                              currentChordIndex !==
                                (currentlyPlayingMetadata?.length ?? 1) - 1
                                ? 1
                                : 0)) /
                              ((currentlyPlayingMetadata?.length ?? 1) - 1 ||
                                1),
                            1,
                          )})`,
                          transitionProperty: "transform",
                          transitionTimingFunction: "linear",
                          transitionDuration: `${
                            audioMetadata.playing
                              ? `${chordDurations[currentChordIndex] ?? 0}s`
                              : "0s"
                          }`,
                        }}
                        className="absolute left-0 top-0 z-10 h-full w-full origin-left rounded-[4px] bg-primary will-change-transform"
                      ></div>
                    </div>
                    {children}
                  </div>
                </div>
              )}
              renderThumb={({ props }) => {
                const { key, ...restOfProps } = props;
                return (
                  <div
                    key={key}
                    {...restOfProps}
                    id="editingSliderThumb"
                    style={{
                      ...props.style,
                      transitionProperty: "transform",
                      transitionTimingFunction: "linear",
                      transitionDuration: `${
                        audioMetadata.playing
                          ? `${chordDurations[currentChordIndex] ?? 0}s`
                          : "0s"
                      }`,
                    }}
                    className="!z-20 size-[18px] rounded-full border border-foreground/50 bg-primary will-change-transform"
                  />
                );
              }}
            />

            <span className="ml-2">
              {formatSecondsToMinutes(
                currentlyPlayingMetadata?.at(-1)?.elapsedSeconds ?? 0,
              )}
            </span>
          </div>

          {aboveLargeViewportWidth ? (
            <>
              <Toggle
                data-audio-toggle=""
                variant={"outline"}
                aria-label="Loop toggle"
                disabled={audioMetadata.playing}
                pressed={looping}
                className="h-8 px-2 py-1"
                onPressedChange={(value) => {
                  setAudioMetadata({
                    ...audioMetadata,
                    startLoopIndex: 0,
                    endLoopIndex: -1,
                    editingLoopRange: false,
                  });

                  localStorageLooping.set(String(value));
                }}
              >
                <TiArrowLoop className="h-6 w-6" />
              </Toggle>

              <Button
                variant={"ghost"}
                aria-label="Minimize audio controls"
                aria-expanded={true}
                className="h-8 w-8 p-0"
                onClick={() => setVisibility("minimized")}
              >
                <GoChevronDown className="h-5 w-5" />
              </Button>
            </>
          ) : (
            <Drawer
              open={drawerOpen}
              onOpenChange={(open) => {
                if (open && audioMetadata.playing) {
                  pauseAudio();
                }

                setDrawerOpen(open);
              }}
              swipeDisabled={drawerHandleDisabled}
              disablePointerDismissal={drawerHandleDisabled} // bad UX to allow drawer to be moved when a nested select/popover is open
            >
              <DrawerTrigger
                render={
                  <Button
                    aria-label="Audio settings"
                    disabled={audioMetadata.editingLoopRange}
                    size="sm"
                    variant={"outline"}
                    className="px-2 py-1 text-panel-foreground"
                  >
                    <IoMdSettings className="size-[18px]" />
                  </Button>
                }
              />

              <DrawerContent className="baseVertFlex z-50 !items-start gap-4 p-4 pb-6">
                <VisuallyHidden>
                  <DrawerTitle>Audio settings</DrawerTitle>
                  <DrawerDescription>
                    Change the instrument, playback speed, and other audio
                    settings.
                  </DrawerDescription>
                </VisuallyHidden>

                <div className="baseVertFlex w-full !items-start gap-1">
                  <div className="baseFlex gap-2 font-medium">
                    <IoMdSettings className="size-4" />
                    Audio settings
                  </div>
                  <Separator className="w-full bg-primary" />
                </div>

                <div className="baseFlex mt-2 w-full !justify-between gap-4">
                  <Label htmlFor="instrument">Instrument</Label>
                  <Select
                    onOpenChange={(isOpen) => setDrawerHandleDisabled(isOpen)}
                    value={currentInstrumentName}
                    onValueChange={(value) => {
                      if (value === null) return;
                      pauseAudio();

                      setCurrentInstrumentName(value);
                    }}
                  >
                    <SelectTrigger id="instrument" className="w-52 border-ring">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={"acoustic_guitar_nylon"}>
                        Acoustic guitar - Nylon
                      </SelectItem>

                      <SelectItem value={"acoustic_guitar_steel"}>
                        Acoustic guitar - Steel
                      </SelectItem>

                      <SelectItem value={"electric_guitar_clean"}>
                        Electric guitar - Clean
                      </SelectItem>

                      <SelectItem value={"electric_guitar_jazz"}>
                        Electric guitar - Jazz
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="baseFlex w-full !justify-between gap-4">
                  <Label htmlFor="speed">Speed</Label>
                  <PlaybackSpeedPopover
                    id="speed"
                    playbackSpeed={requestedPlaybackSpeed}
                    onOpenChange={(isOpen) => setDrawerHandleDisabled(isOpen)}
                    onPlaybackSpeedChange={setPlaybackSpeed}
                    triggerClassName="w-[85px] border-ring"
                    side="top"
                  />
                </div>

                <div className="baseFlex w-full !justify-between gap-4">
                  <Label htmlFor="autoscroll">Autoscroll</Label>
                  <Switch
                    id="autoscroll"
                    checked={autoscrollEnabled}
                    onCheckedChange={(value) =>
                      localStorageAutoscroll.set(String(value))
                    }
                  />
                </div>

                <div className="baseFlex w-full !justify-between gap-4">
                  <Label htmlFor="loop">Loop</Label>
                  <Switch
                    id="loop"
                    disabled={audioMetadata.playing}
                    checked={looping}
                    onCheckedChange={(value) => {
                      setAudioMetadata({
                        ...audioMetadata,
                        startLoopIndex: 0,
                        endLoopIndex: -1,
                        editingLoopRange: false,
                      });

                      localStorageLooping.set(String(value));
                    }}
                  />
                </div>
              </DrawerContent>
            </Drawer>
          )}
        </div>
      </div>
    </AudioControlsFrame>
  );
}

export default AudioControls;

// Keep both views mounted so sliding them never reflows the tab or resets
// playback/settings state. Clip translated controls without adding page overflow.
function AudioControlsFrame({
  minimized,
  onExpand,
  children,
}: {
  minimized: boolean;
  onExpand: () => void;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const transition = {
    duration: reduceMotion ? 0 : 0.3,
    ease: "easeInOut" as const,
  };
  // Matching calc() shapes let Motion interpolate continuously in both directions.
  const visibleY = "calc(0% + 0rem)";
  const offscreenY = `calc(100% + ${parseFloat(AUDIO_CONTROLS_BOTTOM_OFFSET) + 1.5}rem)`;

  return (
    <motion.div
      key="audioControls"
      data-audio-controls={minimized ? "minimized" : "expanded"}
      variants={{
        expanded: {
          y: visibleY,
        },
        closed: {
          y: offscreenY,
        },
      }}
      initial="closed"
      animate="expanded"
      exit="closed"
      transition={transition}
      style={{ bottom: AUDIO_CONTROLS_BOTTOM_OFFSET }}
      className="baseFlex pointer-events-none sticky z-30 w-[95vw] max-w-[500px] lg:max-w-[825px] xl:w-10/12"
    >
      {/* Padding gives the rings and shadows room inside the animation clips.
          Matching negative margins keep both controls in place. */}
      <div className="-m-6 box-content w-full overflow-clip p-6">
        <motion.div
          inert={minimized}
          aria-hidden={minimized}
          initial={false}
          animate={{ y: minimized ? offscreenY : visibleY }}
          transition={transition}
          className={cn(
            "relative w-full overflow-hidden rounded-xl bg-panel text-panel-foreground shadow-md",
            "[html[data-theme=light]_&]:ring-1 [html[data-theme=light]_&]:ring-border",
            minimized ? "pointer-events-none" : "pointer-events-auto",
          )}
        >
          {children}
        </motion.div>
      </div>
      <div
        className="absolute -m-6 box-content w-16 overflow-clip p-6"
        style={{ bottom: `calc(-1 * ${AUDIO_CONTROLS_BOTTOM_OFFSET})` }}
      >
        <motion.div
          inert={!minimized}
          aria-hidden={!minimized}
          initial={false}
          animate={{
            y: minimized ? visibleY : offscreenY,
            visibility: "visible",
            transitionEnd: { visibility: minimized ? "visible" : "hidden" },
          }}
          transition={transition}
          className={cn(
            "baseFlex w-16 rounded-t-xl bg-panel text-panel-foreground shadow-xl",
            "[html[data-theme=light]_&]:ring-1 [html[data-theme=light]_&]:ring-border",
            minimized ? "pointer-events-auto" : "pointer-events-none",
          )}
        >
          <Button
            variant="ghost"
            aria-label="Expand audio controls"
            aria-expanded={false}
            className="h-7 w-full rounded-b-none rounded-t-xl p-0"
            onClick={onExpand}
          >
            <GoChevronUp className="size-5" />
          </Button>
        </motion.div>
      </div>
    </motion.div>
  );
}

function DesktopInstrumentAndSpeedSelects() {
  const {
    currentInstrumentName,
    setCurrentInstrumentName,
    requestedPlaybackSpeed,
    setPlaybackSpeed,
    editingLoopRange,
    pauseAudio,
  } = useTabStoreShallow((state) => ({
    currentInstrumentName: state.currentInstrumentName,
    setCurrentInstrumentName: state.setCurrentInstrumentName,
    requestedPlaybackSpeed: state.requestedPlaybackSpeed,
    setPlaybackSpeed: state.setPlaybackSpeed,
    editingLoopRange: state.audioMetadata.editingLoopRange,
    pauseAudio: state.pauseAudio,
  }));

  return (
    <div className="baseFlex gap-4">
      <div className="baseFlex gap-2">
        <Label htmlFor="instrument" className="shrink-0">
          Instrument
        </Label>
        <Select
          disabled={editingLoopRange}
          value={currentInstrumentName}
          onValueChange={(value) => {
            if (value === null) return;
            pauseAudio();

            setCurrentInstrumentName(value);
          }}
        >
          <SelectTrigger
            id="instrument"
            className="focus:ring-1 focus:ring-panel-foreground/75"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent side="top">
            <SelectItem value={"acoustic_guitar_nylon"}>
              Acoustic guitar - Nylon
            </SelectItem>

            <SelectItem value={"acoustic_guitar_steel"}>
              Acoustic guitar - Steel
            </SelectItem>

            <SelectItem value={"electric_guitar_clean"}>
              Electric guitar - Clean
            </SelectItem>

            <SelectItem value={"electric_guitar_jazz"}>
              Electric guitar - Jazz
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="baseFlex gap-2">
        <Label htmlFor="speed" className="shrink-0">
          Speed
        </Label>
        <PlaybackSpeedPopover
          id="speed"
          disabled={editingLoopRange}
          playbackSpeed={requestedPlaybackSpeed}
          onPlaybackSpeedChange={setPlaybackSpeed}
          triggerClassName="w-[85px] focus-visible:ring-panel-foreground/75"
          side="top"
        />
      </div>
    </div>
  );
}
