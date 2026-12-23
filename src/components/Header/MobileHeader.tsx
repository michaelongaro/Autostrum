import { SignInButton, SignOutButton, useAuth } from "@clerk/nextjs";
import { AnimatePresence, motion } from "framer-motion";
import { Squash as Hamburger } from "hamburger-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BiSearchAlt2 } from "react-icons/bi";
import { FaUser } from "react-icons/fa";
import { IoColorPalette } from "react-icons/io5";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { VisuallyHidden } from "~/components/ui/visually-hidden";
import { useAppPreferencesStore } from "~/stores/AppPreferencesStore";
import { getProfileImageSrc } from "~/utils/profileImage";

import { useCallback, useEffect, useState } from "react";
import { BsPlus } from "react-icons/bs";
import { CiCompass1 } from "react-icons/ci";
import { IoMdSettings } from "react-icons/io";
import { IoBookmark, IoStatsChart } from "react-icons/io5";
import { PiMetronome } from "react-icons/pi";
import HeaderLogo from "~/components/Header/HeaderLogo";
import ThemePicker from "~/components/Header/ThemePicker";
import SearchInput from "~/components/Search/SearchInput";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/components/ui/accordion";
import { Button } from "~/components/ui/button";
import Logo from "~/components/ui/icons/Logo";
import TuningFork from "~/components/ui/icons/TuningFork";
import { Separator } from "~/components/ui/separator";
import Spinner from "~/components/ui/Spinner";
import { useTabStoreShallow } from "~/stores/TabStore";
import { api } from "~/utils/api";
import { getTabDocument } from "~/utils/drafts/tabDraftState";
import { registerModalTouchGuard } from "~/utils/modalTouchGuard";
import { saveTabForSignIn } from "~/utils/tabSignInHandoff";

function MobileHeader() {
  const { userId, isSignedIn } = useAuth();
  const asPath = usePathname();

  const { showMobileHeaderModal, setShowMobileHeaderModal } =
    useTabStoreShallow((state) => ({
      showMobileHeaderModal: state.showMobileHeaderModal,
      setShowMobileHeaderModal: state.setShowMobileHeaderModal,
    }));
  const { color, theme } = useAppPreferencesStore((state) => ({
    color: state.color,
    theme: state.theme,
  }));

  const { data: currentUser, isLoading: isLoadingCurrentUser } =
    api.user.getById.useQuery(userId!, {
      enabled: !!userId,
    });

  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [userProfileImageLoaded, setUserProfileImageLoaded] = useState(false);
  // The menu and backdrop are separate DOM branches. Scope scrolling to the
  // actual menu and keep the guard attached until its exit animation unmounts.
  const menuRef = useCallback((element: HTMLDivElement | null) => {
    if (element) return registerModalTouchGuard(element);
  }, []);

  useEffect(() => {
    setShowMobileSearch(false);
    setShowMobileHeaderModal(false);
  }, [asPath, setShowMobileHeaderModal]);

  return (
    <nav className="sticky left-0 top-0 z-[49] flex h-16 w-full items-center justify-center lg:hidden">
      <div className="absolute z-[49] flex h-16 w-full items-start justify-between overflow-clip border-b border-b-primary/50 bg-header p-2 shadow-sm shadow-primary/10">
        <Link
          prefetch={false}
          href={"/"}
          className="baseFlex h-12 pl-2 transition-[filter] hover:brightness-[1.05] active:brightness-[0.95]"
        >
          <HeaderLogo width={150} height={50} />
        </Link>

        <div className="baseFlex gap-3">
          <Dialog
            open={showMobileSearch}
            onOpenChange={setShowMobileSearch}
            modal={true}
          >
            <DialogTrigger
              render={
                <Button
                  aria-label="Search"
                  variant="text"
                  onClick={() => setShowMobileSearch(true)}
                  className="!px-0"
                >
                  <BiSearchAlt2 className="size-[26px]" />
                </Button>
              }
            />

            <VisuallyHidden>
              <DialogTitle>Search</DialogTitle>
              <DialogDescription>
                Search for your favorite songs and artists here.
              </DialogDescription>
            </VisuallyHidden>

            <DialogContent
              renderCloseButton={false}
              className="baseVertFlex size-full max-h-[100dvh] max-w-[100vw] !justify-start !rounded-none border-none p-0 data-[ending-style]:!scale-100 data-[starting-style]:!scale-100"
            >
              <SearchInput setShowMobileSearch={setShowMobileSearch} />
            </DialogContent>
          </Dialog>

          <Hamburger
            label="Toggle navigation menu"
            toggled={showMobileHeaderModal}
            onToggle={setShowMobileHeaderModal}
            easing="ease-in-out"
            rounded
            size={28}
          />
        </div>
      </div>

      <AnimatePresence mode="wait">
        {showMobileHeaderModal && (
          <motion.div
            ref={menuRef}
            data-slot="mobile-header-menu"
            key={"mobileHamburgerMenu"}
            initial={{
              opacity: 0,
              transform: "translateY(-100%)",
              transition: {
                opacity: { duration: 0.2, ease: "easeInOut" },
                transform: { duration: 0.35, ease: "easeInOut" },
              },
            }}
            animate={{
              opacity: 1,
              transform: "translateY(0%)",
              transition: {
                opacity: { duration: 0.2, ease: "easeInOut" },
                transform: { duration: 0.35, ease: "easeInOut" },
              },
            }}
            exit={{
              opacity: 0,
              transition: {
                opacity: { duration: 0.2, ease: "easeInOut" },
              },
            }}
            className={`baseVertFlex fixed top-16 z-[-1] max-h-[80dvh] w-full max-w-lg !justify-start overflow-y-auto rounded-b-2xl shadow-lg ${theme === "light" ? "bg-header" : "mobileHeaderGradient"}`}
          >
            <div className="baseVertFlex my-4 h-full max-w-[348px] gap-4">
              <div className="baseFlex w-full gap-4">
                <Button
                  role="link"
                  variant={"mobileNavigation"}
                  size={"lg"}
                  style={{
                    backgroundColor: asPath.includes("/explore")
                      ? "hsl(var(--accent))"
                      : undefined,
                    color: asPath.includes("/explore")
                      ? "hsl(var(--accent-foreground))"
                      : undefined,
                  }}
                  nativeButton={false}
                  render={
                    <Link
                      prefetch={false}
                      href={"/explore"}
                      className="baseFlex w-[165px] gap-2 text-[1.13rem]"
                    >
                      <CiCompass1 className="size-5 stroke-[0.5px]" />
                      Explore
                    </Link>
                  }
                />

                <Button
                  role="link"
                  variant={"mobileNavigation"}
                  size={"lg"}
                  style={{
                    backgroundColor: asPath.includes("/create")
                      ? "hsl(var(--accent))"
                      : undefined,
                    color: asPath.includes("/create")
                      ? "hsl(var(--accent-foreground))"
                      : undefined,
                  }}
                  nativeButton={false}
                  render={
                    <Link
                      prefetch={false}
                      href={"/create"}
                      className="baseFlex w-[165px] gap-[0.14rem] text-[1.13rem]"
                    >
                      <BsPlus className="size-7" />
                      Create
                    </Link>
                  }
                />
              </div>

              <div className="baseVertFlex w-full max-w-[348px] gap-2">
                <div className="baseFlex w-full gap-4">
                  <Button
                    role="link"
                    variant={"mobileNavigation"}
                    size={"lg"}
                    style={{
                      backgroundColor: asPath.includes("/tools")
                        ? "hsl(var(--accent))"
                        : undefined,
                      color: asPath.includes("/tools")
                        ? "hsl(var(--accent-foreground))"
                        : undefined,
                    }}
                    nativeButton={false}
                    render={
                      <Link
                        prefetch={false}
                        href={"/tools"}
                        className="baseFlex w-[165px] gap-[6px]"
                      >
                        <PiMetronome className="size-5 shrink-0" />
                        Tools
                      </Link>
                    }
                  />
                  <Button
                    role="link"
                    variant={"mobileNavigation"}
                    size={"lg"}
                    style={{
                      backgroundColor: asPath.includes("/tuner")
                        ? "hsl(var(--accent))"
                        : undefined,
                      color: asPath.includes("/tuner")
                        ? "hsl(var(--accent-foreground))"
                        : undefined,
                    }}
                    nativeButton={false}
                    render={
                      <Link
                        prefetch={false}
                        href={"/tuner"}
                        className="baseFlex w-[165px] gap-[7px]"
                      >
                        <TuningFork className="size-4" />
                        Tuner
                      </Link>
                    }
                  />
                </div>
              </div>

              <Separator className="h-[1px] w-full bg-foreground/75" />

              <Accordion className="w-full max-w-[348px]">
                <AccordionItem
                  value="opened"
                  className="baseVertFlex relative w-full"
                >
                  <AccordionTrigger className="baseFlex w-full !justify-start gap-2">
                    <IoColorPalette className="size-5 !rotate-0" />

                    <span>
                      {color.charAt(0).toUpperCase() + color.slice(1)}
                    </span>

                    <Separator
                      orientation="vertical"
                      className="h-4 w-[1px] bg-foreground/50"
                    />

                    <span>
                      {theme.charAt(0).toUpperCase() + theme.slice(1)}
                    </span>
                  </AccordionTrigger>

                  <AccordionContent animated={true} className="w-full">
                    <ThemePicker />
                  </AccordionContent>
                </AccordionItem>
              </Accordion>

              <Separator className="h-[1px] w-full bg-foreground/75" />

              <AnimatePresence mode="popLayout">
                {(isSignedIn === undefined || isLoadingCurrentUser) && (
                  <motion.div
                    key="loadingAuth"
                    initial={{
                      opacity: 0,
                      transition: {
                        opacity: {
                          duration: 0.2,
                          delay: 0.1,
                          ease: "easeInOut",
                        },
                      },
                    }}
                    animate={{
                      opacity: 1,
                      transition: {
                        opacity: {
                          duration: 0.2,
                          delay: 0.1,
                          ease: "easeInOut",
                        },
                      },
                    }}
                    exit={{
                      opacity: 0,
                      transition: {
                        opacity: {
                          duration: 0.2,
                          ease: "easeInOut",
                        },
                      },
                    }}
                    className="baseFlex h-[50px] w-full"
                  >
                    <Spinner className="size-5" />
                  </motion.div>
                )}

                {isSignedIn === false && (
                  <motion.div
                    key="notSignedIn"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{
                      opacity: { duration: 0.1, ease: "easeInOut" },
                    }}
                    className="baseFlex h-[50px] w-full"
                  >
                    <SignInButton mode="modal">
                      <Button
                        variant={"mobileNavigation"}
                        className="baseFlex h-10 gap-2 px-8"
                        onClick={() => {
                          if (asPath.split("?")[0] === "/create")
                            saveTabForSignIn(getTabDocument());
                        }}
                      >
                        <FaUser className="size-4" />
                        Sign in
                      </Button>
                    </SignInButton>
                  </motion.div>
                )}

                {isSignedIn && currentUser && (
                  <motion.div
                    key="signedIn"
                    initial={{
                      opacity: 0,
                      height: "50px",
                      transition: {
                        opacity: {
                          duration: 0.2,
                          delay: 0.1,
                          ease: "easeInOut",
                        },
                        height: {
                          duration: 0.2,
                          ease: "easeInOut",
                        },
                      },
                    }}
                    animate={{
                      opacity: 1,
                      height: "auto",
                      transition: {
                        opacity: {
                          duration: 0.2,
                          delay: 0.1,
                          ease: "easeInOut",
                        },
                        height: {
                          duration: 0.2,
                          ease: "easeInOut",
                        },
                      },
                    }}
                    exit={{
                      opacity: 0,
                      height: "50px",
                      transition: {
                        opacity: {
                          duration: 0.2,
                          ease: "easeInOut",
                        },
                        height: {
                          duration: 0.2,
                          delay: 0.1,
                          ease: "easeInOut",
                        },
                      },
                    }}
                    className="baseVertFlex w-full max-w-[348px] !items-start gap-4"
                  >
                    <div className="baseFlex w-full !justify-between gap-4">
                      <Button
                        role="link"
                        variant={"link"}
                        size={"lg"}
                        nativeButton={false}
                        render={
                          <Link
                            prefetch={false}
                            href={`
                /user/${currentUser.username}/filters
                `}
                            className="baseFlex !h-10 gap-2 !px-0"
                          >
                            <div className="grid shrink-0 grid-cols-1 grid-rows-1">
                              <Image
                                unoptimized
                                src={getProfileImageSrc(
                                  currentUser.profileImageUrl,
                                )}
                                alt={`${currentUser.username}'s profile picture`}
                                width={300}
                                height={300}
                                onLoad={() => {
                                  setTimeout(() => {
                                    setUserProfileImageLoaded(true);
                                  }, 100); // unsure if this is necessary, but it felt too flickery without it
                                }}
                                style={{
                                  opacity: userProfileImageLoaded ? 1 : 0,
                                  transition: "opacity 0.3s ease-in-out",
                                }}
                                className="col-start-1 col-end-2 row-start-1 row-end-2 !size-8 rounded-full object-cover object-center"
                              />

                              <AnimatePresence>
                                {!userProfileImageLoaded && (
                                  <motion.div
                                    key={"gridTabCardSkeletonImageLoader-lg"}
                                    initial={{ opacity: 1 }}
                                    animate={{ opacity: 0 }}
                                    exit={{ opacity: 0 }}
                                    transition={{ duration: 0.3 }}
                                    className="pulseAnimation z-10 col-start-1 col-end-2 row-start-1 row-end-2 size-8 rounded-full"
                                  ></motion.div>
                                )}
                              </AnimatePresence>
                            </div>

                            <p className="text-lg font-medium">
                              {currentUser.username}
                            </p>
                          </Link>
                        }
                      />

                      <SignOutButton>
                        <Button
                          role="link"
                          variant={"link"}
                          nativeButton={false}
                          render={
                            <Link
                              prefetch={false}
                              href={`/`}
                              className="baseFlex !p-0"
                            >
                              Sign out
                            </Link>
                          }
                        />
                      </SignOutButton>
                    </div>

                    <div className="baseFlex w-full gap-4">
                      <Button
                        role="link"
                        variant={"mobileNavigation"}
                        size={"lg"}
                        style={{
                          backgroundColor: asPath.includes("/profile/settings")
                            ? "hsl(var(--accent))"
                            : undefined,
                          color: asPath.includes("/profile/settings")
                            ? "hsl(var(--accent-foreground))"
                            : undefined,
                        }}
                        nativeButton={false}
                        render={
                          <Link
                            prefetch={false}
                            href={`/profile/settings`}
                            className="baseFlex w-[165px] gap-2"
                          >
                            <IoMdSettings className="size-[18px]" />
                            Settings
                          </Link>
                        }
                      />

                      <Button
                        role="link"
                        variant={"mobileNavigation"}
                        size={"lg"}
                        style={{
                          backgroundColor: asPath.includes(
                            "/profile/statistics",
                          )
                            ? "hsl(var(--accent))"
                            : undefined,
                          color: asPath.includes("/profile/statistics")
                            ? "hsl(var(--accent-foreground))"
                            : undefined,
                        }}
                        nativeButton={false}
                        render={
                          <Link
                            prefetch={false}
                            href={`/profile/statistics`}
                            className="baseFlex w-[165px] gap-2"
                          >
                            <IoStatsChart className="size-4" />
                            Statistics
                          </Link>
                        }
                      />
                    </div>

                    <div className="baseFlex w-full gap-4">
                      <Button
                        role="link"
                        variant={"mobileNavigation"}
                        size={"lg"}
                        style={{
                          backgroundColor: asPath.includes("/profile/tabs")
                            ? "hsl(var(--accent))"
                            : undefined,
                          color: asPath.includes("/profile/tabs")
                            ? "hsl(var(--accent-foreground))"
                            : undefined,
                        }}
                        nativeButton={false}
                        render={
                          <Link
                            prefetch={false}
                            href={`/profile/tabs/filters`}
                            className="baseFlex w-[165px] gap-2"
                          >
                            <Logo className="size-3.5" />
                            Tabs
                          </Link>
                        }
                      />

                      <Button
                        role="link"
                        variant={"mobileNavigation"}
                        size={"lg"}
                        style={{
                          backgroundColor: asPath.includes("/profile/bookmarks")
                            ? "hsl(var(--accent))"
                            : undefined,
                          color: asPath.includes("/profile/bookmarks")
                            ? "hsl(var(--accent-foreground))"
                            : undefined,
                        }}
                        nativeButton={false}
                        render={
                          <Link
                            prefetch={false}
                            href={`/profile/bookmarks/filters`}
                            className="baseFlex w-[165px] gap-2 !px-0"
                          >
                            <IoBookmark className="size-4 shrink-0" />
                            Bookmarks
                          </Link>
                        }
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </nav>
  );
}

export default MobileHeader;
