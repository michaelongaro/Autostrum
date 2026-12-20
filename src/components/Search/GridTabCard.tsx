import { useRouteLocation } from "~/hooks/useRouteLocation";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { FaStar } from "react-icons/fa6";
import DifficultyBars from "~/components/ui/DifficultyBars";
import useViewportWidthBreakpoint from "~/hooks/useViewportWidthBreakpoint";
import type {
  InfiniteQueryParams,
  MinimalTabRepresentation,
} from "~/server/api/routers/search";
import type { UserMetadata } from "~/server/api/routers/user";
import formatDate from "~/utils/formatDate";
import { genreColors } from "~/utils/genreColors";
import BookmarkToggle from "~/components/ui/BookmarkToggle";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Separator } from "~/components/ui/separator";

import { MdModeEditOutline } from "react-icons/md";
import { TbPinned } from "react-icons/tb";
import Verified from "~/components/ui/icons/Verified";
import type { COLORS, THEME } from "~/stores/TabStore";
import { getTabScreenshotGradientMap } from "~/utils/tabScreenshotGradientMap";
import TabScreenshotMasks from "~/components/Search/TabScreenshotMasks";
import { DEFAULT_TAB_SCREENSHOT_RENDERER } from "~/utils/tabScreenshotMasks";
import TabScreenshotImage from "~/components/Search/TabScreenshotImage";

import {
  getCachedMaskAtlas,
  getMaskAtlasSource,
} from "~/utils/tabScreenshotMaskCache";

const loadedTabScreenshotKeys = new Set<string>();
const SCREENSHOT_REVEAL_DELAY_MS = 100;

function getTabScreenshotVersion(updatedAt: unknown) {
  if (updatedAt instanceof Date) {
    return updatedAt.toISOString();
  }

  return new Date(String(updatedAt)).toISOString();
}

function getTabScreenshotCacheKey(
  tabId: number,
  theme: THEME,
  version: string,
) {
  return `${tabId}:${theme}:${version}`;
}

interface GridTabCard {
  active?: boolean;
  animateOnMount?: boolean;
  minimalTab: MinimalTabRepresentation;
  currentUser: UserMetadata | null | undefined;
  color: COLORS;
  theme: THEME;
  largeVariant?: boolean | null;
  eagerScreenshot?: boolean;
  pinnedTabType?: "full" | "withoutScreenshot";
  infiniteQueryParams?: InfiniteQueryParams;
  ref?: React.RefObject<HTMLDivElement>;
}

function GridTabCard(props: GridTabCard) {
  const { query, asPath } = useRouteLocation();
  return (
    <GridTabCardContent
      {...props}
      pathname={asPath}
      username={query.username}
      screenshotRenderer={query.screenshotRenderer}
    />
  );
}

export function GridTabCardContent({
  active = true,
  minimalTab,
  currentUser,
  color,
  theme,
  largeVariant,
  eagerScreenshot,
  pinnedTabType,
  infiniteQueryParams,
  ref,
  pathname,
  username,
  screenshotRenderer: requestedRenderer,
  animateOnMount = true,
}: GridTabCard & {
  pathname: string;
  username?: string | string[];
  screenshotRenderer?: string | string[];
}) {
  const isAboveExtraSmallViewportWidth = useViewportWidthBreakpoint(450);
  const screenshotFilterId = `tab-screenshot-${useId()}`;
  const screenshotGradientMap = getTabScreenshotGradientMap(color, theme);
  const screenshotRenderer =
    requestedRenderer === "gradient-map" || requestedRenderer === "masks"
      ? requestedRenderer
      : DEFAULT_TAB_SCREENSHOT_RENDERER;
  const screenshotVersion = getTabScreenshotVersion(minimalTab.updatedAt);
  const screenshotCacheKey = getTabScreenshotCacheKey(
    minimalTab.id,
    theme,
    screenshotVersion,
  );
  // A decoded atlas works in every theme. Do not hide it while the fallback
  // JPEG for a newly selected light/dark mode is still loading.
  const screenshotMaskCacheKey = `${minimalTab.id}:masks:${screenshotVersion}`;
  const [maskState, setMaskState] = useState<{
    key: string;
    status: "ready" | "error";
  } | null>(() =>
    loadedTabScreenshotKeys.has(`${screenshotMaskCacheKey}:fallback`)
      ? { key: screenshotMaskCacheKey, status: "error" }
      : null,
  );
  const revealMasks = useCallback(() => {
    loadedTabScreenshotKeys.delete(`${screenshotMaskCacheKey}:fallback`);
    setMaskState({ key: screenshotMaskCacheKey, status: "ready" });
  }, [screenshotMaskCacheKey]);
  const handleMaskError = useCallback(() => {
    // Legacy tabs may only have JPEGs. Reuse their loaded fallback while
    // retrying the atlas instead of showing a skeleton on every grid visit.
    loadedTabScreenshotKeys.add(`${screenshotMaskCacheKey}:fallback`);
    setMaskState({ key: screenshotMaskCacheKey, status: "error" });
  }, [screenshotMaskCacheKey]);
  const screenshotRevealTimeoutRef = useRef<number | null>(null);
  const [revealedScreenshotCacheKey, setRevealedScreenshotCacheKey] = useState<
    string | null
  >(() =>
    loadedTabScreenshotKeys.has(screenshotCacheKey) ? screenshotCacheKey : null,
  );
  const [failedScreenshotCacheKey, setFailedScreenshotCacheKey] = useState<
    string | null
  >(null);
  const [wasActive, setWasActive] = useState(active);
  const [maskAttempt, setMaskAttempt] = useState(0);
  const [jpegAttempt, setJpegAttempt] = useState(0);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) {
      // Capture may have completed while in table view. Retry failed sources
      // without remounting the renderer for any screenshot already on screen.
      if (
        maskState?.key === screenshotMaskCacheKey &&
        maskState.status === "error"
      ) {
        setMaskAttempt(maskAttempt + 1);
      }
      if (failedScreenshotCacheKey === screenshotCacheKey) {
        setJpegAttempt(jpegAttempt + 1);
      }
    }
  }
  const gradientScreenshotLoaded =
    loadedTabScreenshotKeys.has(screenshotCacheKey) ||
    revealedScreenshotCacheKey === screenshotCacheKey;
  const cachedMaskAtlas = getCachedMaskAtlas(
    getMaskAtlasSource(minimalTab.id, screenshotVersion),
  );
  // A retained, decoded atlas can be rendered immediately on a grid remount.
  const tabScreenshotLoaded =
    screenshotRenderer === "masks"
      ? Boolean(cachedMaskAtlas) ||
        (maskState?.key === screenshotMaskCacheKey &&
          (maskState.status === "ready" ||
            (maskState.status === "error" && gradientScreenshotLoaded)))
      : gradientScreenshotLoaded;
  // A missing atlas can fall back to a JPEG, and a missing JPEG can still use
  // masks. Only stop loading with an error once every usable source failed.
  const tabScreenshotUnavailable =
    !tabScreenshotLoaded &&
    failedScreenshotCacheKey === screenshotCacheKey &&
    (screenshotRenderer === "gradient-map" ||
      (maskState?.key === screenshotMaskCacheKey &&
        maskState.status === "error"));

  useEffect(() => {
    return () => {
      if (screenshotRevealTimeoutRef.current !== null) {
        window.clearTimeout(screenshotRevealTimeoutRef.current);
        screenshotRevealTimeoutRef.current = null;
      }
    };
  }, [screenshotCacheKey]);

  function revealTabScreenshot(cacheKey: string) {
    setFailedScreenshotCacheKey(null);
    loadedTabScreenshotKeys.add(cacheKey);

    if (screenshotRevealTimeoutRef.current !== null) {
      window.clearTimeout(screenshotRevealTimeoutRef.current);
    }

    screenshotRevealTimeoutRef.current = window.setTimeout(() => {
      setRevealedScreenshotCacheKey(cacheKey);
      screenshotRevealTimeoutRef.current = null;
    }, SCREENSHOT_REVEAL_DELAY_MS);
  }

  function handleScreenshotError() {
    if (screenshotRevealTimeoutRef.current !== null) {
      window.clearTimeout(screenshotRevealTimeoutRef.current);
      screenshotRevealTimeoutRef.current = null;
    }
    loadedTabScreenshotKeys.delete(screenshotCacheKey);
    setRevealedScreenshotCacheKey(null);
    setFailedScreenshotCacheKey(screenshotCacheKey);
  }

  function allowedToRenderArtistLink() {
    const isArtistPage = pathname.includes("/artist");
    const isProfileTabsPage = pathname.includes("/profile/tabs");
    const isCreatedByVisitedUser = username === minimalTab.createdBy?.username;
    const isForPinnedTab = pinnedTabType !== undefined;
    const artistIsNotAttached = minimalTab.artist === null;

    if (isArtistPage) return false;

    if (isProfileTabsPage && artistIsNotAttached) return false;

    if (isCreatedByVisitedUser && artistIsNotAttached) return false;

    if (isForPinnedTab && artistIsNotAttached) return false;

    return true;
  }

  function getDynamicWidth() {
    if (largeVariant) return 400;

    if (pinnedTabType !== undefined && !isAboveExtraSmallViewportWidth) {
      return 320;
    }

    if (isAboveExtraSmallViewportWidth) {
      return 330;
    }

    return 280;
  }

  function getDynamicHeight() {
    if (largeVariant) return 185;

    if (pinnedTabType !== undefined || isAboveExtraSmallViewportWidth) {
      return 152;
    }

    return 129;
  }

  const cardWidth = largeVariant
    ? "w-[400px]"
    : pinnedTabType !== undefined
      ? "w-[320px] xs:w-[330px]"
      : "w-[280px] xs:w-[330px]";
  const screenshotHeight = largeVariant
    ? "h-[185px]"
    : pinnedTabType !== undefined
      ? "h-[152px]"
      : "h-[129px] xs:h-[152px]";

  return (
    <motion.div
      ref={ref}
      key={`${minimalTab.id}gridTabCard`}
      initial={!animateOnMount || tabScreenshotLoaded ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className={`baseVertFlex shrink-0 overflow-hidden rounded-md border shadow-sm ${cardWidth}`}
    >
      {/* tab preview screenshot */}
      {pinnedTabType !== "withoutScreenshot" && (
        <div className="relative w-full">
          <Link
            href={`/tab/${minimalTab.id}/${encodeURIComponent(minimalTab.title)}`}
            prefetch={false}
            className={`block cursor-pointer rounded-t-md transition-all ${theme === "light" ? "hover:brightness-95 active:brightness-90" : "hover:brightness-90 active:brightness-[0.8]"} `}
          >
            {/* tab preview screenshot */}
            <div
              className={`relative grid grid-cols-1 grid-rows-1 border-b ${cardWidth} ${screenshotHeight}`}
            >
              <div
                style={{
                  opacity: tabScreenshotLoaded ? 1 : 0,
                  transition: "opacity 0.3s ease-in-out",
                }}
                className="relative col-start-1 col-end-2 row-start-1 row-end-2"
              >
                <svg
                  aria-hidden="true"
                  focusable="false"
                  width="0"
                  height="0"
                  className="pointer-events-none absolute"
                >
                  <defs>
                    <filter
                      id={screenshotFilterId}
                      x="0"
                      y="0"
                      width="100%"
                      height="100%"
                      colorInterpolationFilters="sRGB"
                    >
                      <feComponentTransfer>
                        <feFuncR
                          type="table"
                          tableValues={screenshotGradientMap.red}
                        />
                        <feFuncG
                          type="table"
                          tableValues={screenshotGradientMap.green}
                        />
                        <feFuncB
                          type="table"
                          tableValues={screenshotGradientMap.blue}
                        />
                      </feComponentTransfer>
                    </filter>
                  </defs>
                </svg>
                <TabScreenshotImage
                  key={`${screenshotCacheKey}:${jpegAttempt}`}
                  eager={eagerScreenshot}
                  tabId={minimalTab.id}
                  theme={theme}
                  version={screenshotVersion}
                  sizes={
                    largeVariant
                      ? "400px"
                      : `(min-width: 450px) 330px, ${pinnedTabType !== undefined ? 320 : 280}px`
                  }
                  title={minimalTab.title}
                  filterId={screenshotFilterId}
                  onLoad={() => revealTabScreenshot(screenshotCacheKey)}
                  onError={handleScreenshotError}
                />
                {screenshotRenderer === "masks" && (
                  <TabScreenshotMasks
                    key={`${getMaskAtlasSource(minimalTab.id, screenshotVersion)}:${maskAttempt}`}
                    tabId={minimalTab.id}
                    version={screenshotVersion}
                    width={getDynamicWidth()}
                    // The preview's bottom border occupies one layout pixel.
                    height={getDynamicHeight() - 1}
                    onLoad={revealMasks}
                    onError={handleMaskError}
                  />
                )}
              </div>

              {tabScreenshotUnavailable && (
                <span
                  role="status"
                  className="bg-muted text-muted-foreground absolute inset-0 flex items-center justify-center text-sm"
                >
                  Preview unavailable
                </span>
              )}

              <AnimatePresence>
                {!tabScreenshotLoaded && !tabScreenshotUnavailable && (
                  <motion.div
                    key={`${minimalTab.id}gridTabCardSkeletonImageLoader`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    className="absolute inset-0 z-10 rounded-t-none"
                  >
                    <div className="pulseAnimation size-full rounded-t-none" />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </Link>

          {pathname.includes("/profile/tabs") && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="w-full"
            >
              <Button
                role="link"
                variant={"secondary"}
                nativeButton={false}
                render={
                  <Link
                    prefetch={false}
                    href={`/tab/${minimalTab.id}/edit`}
                    className="absolute right-14 top-2 z-10 !size-10 !p-0"
                  >
                    <MdModeEditOutline className="size-5" />
                  </Link>
                }
              />
            </motion.div>
          )}

          <BookmarkToggle
            tabId={minimalTab.id}
            createdByUserId={minimalTab.createdBy?.userId ?? null}
            currentUser={currentUser}
            showText={false}
            isBookmarked={
              currentUser?.bookmarkedTabIds?.includes(minimalTab.id) ?? false
            }
            infiniteQueryParams={infiniteQueryParams}
            customClassName={"absolute top-2 right-2 size-10 z-10"}
          />
        </div>
      )}

      {/* tab card body */}
      <div className="baseVertFlex w-full gap-1 rounded-b-sm bg-secondary-active/50 p-2.5">
        {/* title */}
        <div className="baseVertFlex w-full min-w-0 !items-start">
          <Button
            role="link"
            variant={"link"}
            nativeButton={false}
            render={
              <Link
                prefetch={false}
                href={`/tab/${minimalTab.id}/${encodeURIComponent(minimalTab.title)}`}
                className="baseFlex !h-5 min-w-0 max-w-full select-all !justify-start !p-0 !font-semibold md:h-6 md:!text-lg"
              >
                <span className="block truncate">{minimalTab.title}</span>
              </Link>
            }
          />
        </div>

        {/* artist/tab creator link --- difficulty */}
        <div
          className={`baseFlex w-full gap-2 ${
            allowedToRenderArtistLink() ? "!justify-between" : "!justify-end"
          }`}
        >
          {allowedToRenderArtistLink() && (
            <>
              {minimalTab.artist || minimalTab.createdBy ? (
                <Button
                  role="link"
                  variant={"link"}
                  nativeButton={false}
                  render={
                    <Link
                      prefetch={false}
                      href={
                        minimalTab.artist
                          ? `/artist/${encodeURIComponent(minimalTab.artist.name)}/${minimalTab.artist.id}/filters`
                          : minimalTab.createdBy
                            ? `/user/${minimalTab.createdBy.username}/filters`
                            : ""
                      }
                      className="baseFlex !h-6 max-w-[60%] !justify-start !p-0 xs:max-w-[65%]"
                    >
                      {minimalTab.artist ? (
                        <div className="baseFlex size-full !justify-start">
                          {minimalTab.artist.isVerified && (
                            <Verified className="mr-[5px] size-4 shrink-0" />
                          )}
                          <span className="max-w-[100%] truncate">
                            {minimalTab.artist.name}
                          </span>
                        </div>
                      ) : (
                        <span className="max-w-[100%] truncate">
                          {minimalTab.createdBy?.username ?? "Anonymous"}
                        </span>
                      )}
                    </Link>
                  }
                />
              ) : (
                <span className="text-sm italic">Anonymous</span>
              )}
            </>
          )}

          <div className="baseFlex gap-2 text-sm">
            Difficulty
            <DifficultyBars difficulty={minimalTab.difficulty} />
          </div>
        </div>

        {/* genre pill --- ratings/createdAt */}
        <div className="baseFlex w-full !justify-between gap-2 text-sm">
          <div className="baseFlex gap-2">
            <Badge
              style={{
                backgroundColor: genreColors
                  .get(minimalTab.genre)
                  ?.replace(/\)$/, " / 0.7)"),
                border: "1px solid",
                borderColor: genreColors.get(minimalTab.genre),
              }}
              className="text-primary-foreground"
            >
              {minimalTab.genre}
            </Badge>

            {pinnedTabType && (
              <Badge className="baseFlex gap-1 border border-action bg-action text-primary-foreground">
                <TbPinned className="size-3" />
                Pinned
              </Badge>
            )}
          </div>

          <div className="baseFlex gap-2">
            {minimalTab.ratingsCount > 0 && (
              <>
                <div className="baseFlex gap-1">
                  {minimalTab.averageRating.toFixed(1)}
                  <FaStar className="size-3" />({minimalTab.ratingsCount})
                </div>
                <Separator
                  className="h-[16px] w-[1px] bg-foreground/50"
                  orientation="vertical"
                />
              </>
            )}
            <time
              dateTime={new Date(minimalTab.createdAt).toISOString()}
              suppressHydrationWarning
            >
              {formatDate(minimalTab.createdAt)}
            </time>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export default GridTabCard;
