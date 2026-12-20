"use client";
import { useAppPreferencesStore } from "~/stores/AppPreferencesStore";

import { useAuth } from "@clerk/nextjs";
import { motion } from "framer-motion";
import Image from "next/image";
import Link from "next/link";
import GuitarImage from "public/explore/header.jpg";
import { BsGridFill } from "react-icons/bs";
import { FaRankingStar } from "react-icons/fa6";
import { IoFlash, IoStatsChart } from "react-icons/io5";
import superjson from "superjson";
import GenreCards from "~/components/Explore/GenreCards";
import WeeklyFeaturedUsers from "~/components/Explore/WeeklyFeaturedUsers";
import { GridTabCardContent } from "~/components/Search/GridTabCard";
import { Button } from "~/components/ui/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
} from "~/components/ui/carousel";
import { Separator } from "~/components/ui/separator";
import type { getExploreData } from "~/server/explorePage";
import { api } from "~/utils/api";

function Explore({ json }: { json: string }) {
  const { weeklyFeaturedUsers, tabs } =
    superjson.parse<Awaited<ReturnType<typeof getExploreData>>>(json);

  const { userId } = useAuth();

  const { color, theme } = useAppPreferencesStore((state) => ({
    color: state.color,
    theme: state.theme,
  }));

  const { data: currentUser } = api.user.getById.useQuery(userId!, {
    enabled: !!userId,
  });

  const { data: mostRecentAndPopularTabs } =
    api.search.getMostRecentAndPopularTabs.useQuery(undefined, {
      initialData: tabs,
    });

  return (
    <motion.div
      key={"explore"}
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      className="baseVertFlex my-12 min-h-[650px] w-full max-w-[1400px] !justify-start md:my-24 md:w-3/4 md:p-0 xl:w-8/12"
    >
      <div className="baseVertFlex w-full gap-4">
        <div className="baseFlex relative w-full gap-4 px-2 md:px-0">
          <h1 className="baseFlex absolute left-6 top-8 text-3xl font-semibold tracking-tight text-primary-foreground md:left-8 md:top-14 md:text-4xl">
            Explore
          </h1>

          <Image
            unoptimized
            src={GuitarImage}
            loading="eager"
            alt={"Decorative acoustic guitar header"}
            className="h-24 w-full rounded-lg object-cover object-top md:h-36 md:rounded-xl"
          />
        </div>

        <div className="baseVertFlex w-full !items-start !justify-start gap-8 border-y bg-background py-4 shadow-lg md:rounded-xl md:border">
          {/* weekly featured users */}
          <div className="baseVertFlex w-full !items-start gap-4 py-1 md:py-4">
            <div className="baseVertFlex gap-0 px-5 md:gap-1 md:px-8">
              <div className="baseFlex gap-2">
                <FaRankingStar className="size-5 text-foreground md:size-6" />
                <span className="text-lg font-bold md:text-[1.35rem]">
                  Weekly Featured Users
                </span>
              </div>
              <Separator className="w-full bg-primary" />
            </div>

            <WeeklyFeaturedUsers
              weeklyFeaturedUsers={weeklyFeaturedUsers}
              currentUser={currentUser}
            />
          </div>

          {/* Recently added tabs carousel */}
          <div className="baseVertFlex w-full !items-start gap-4 py-1 md:py-4">
            <div className="baseFlex w-full !items-baseline !justify-between gap-2 px-5 md:px-8">
              <div className="baseVertFlex gap-0 md:gap-1">
                <div className="baseFlex gap-2">
                  <IoFlash className="size-4 text-foreground md:size-5" />
                  <span className="text-lg font-bold md:text-[1.35rem]">
                    Recently Added
                  </span>
                </div>
                <Separator className="w-full bg-primary" />
              </div>

              <Button
                role="link"
                variant={"link"}
                nativeButton={false}
                render={
                  <Link
                    prefetch={false}
                    href={"/search/filters"}
                    className="!h-6 !px-0 !py-0 text-foreground"
                  >
                    View more
                  </Link>
                }
              />
            </div>

            <Carousel
              opts={{
                dragFree: true,
                align: "start",
              }}
              className="w-full"
            >
              <CarouselContent className="mr-4 items-start justify-start pb-1 md:mr-8">
                {mostRecentAndPopularTabs.mostRecentTabs.map((tab) => (
                  <CarouselItem
                    key={tab.id}
                    className="basis-auto first:ml-4 md:first:ml-8"
                  >
                    <GridTabCardContent
                      pathname="/explore"
                      minimalTab={tab}
                      animateOnMount={false}
                      currentUser={currentUser}
                      color={color}
                      theme={theme}
                    />
                  </CarouselItem>
                ))}
              </CarouselContent>
            </Carousel>
          </div>

          {/* Most popular tabs carousel */}
          <div className="baseVertFlex w-full !items-start gap-4 py-1 md:py-4">
            <div className="baseFlex w-full !items-baseline !justify-between gap-2 px-5 md:px-8">
              <div className="baseVertFlex gap-0 md:gap-1">
                <div className="baseFlex gap-2">
                  <IoStatsChart className="size-4 text-foreground md:size-5" />
                  <span className="text-lg font-bold md:text-[1.35rem]">
                    Most Popular
                  </span>
                </div>
                <Separator className="w-full bg-primary" />
              </div>

              <Button
                role="link"
                variant={"link"}
                nativeButton={false}
                render={
                  <Link
                    prefetch={false}
                    href={"/search/filters?sortBy=mostPopular"}
                    className="!h-6 !px-0 !py-0 text-foreground"
                  >
                    View more
                  </Link>
                }
              />
            </div>

            <Carousel
              opts={{
                dragFree: true,
                align: "start",
              }}
              className="w-full"
            >
              <CarouselContent className="mr-4 items-start justify-start pb-1 md:mr-8">
                {mostRecentAndPopularTabs.mostPopularTabs.map((tab) => (
                  <CarouselItem
                    key={tab.id}
                    className="basis-auto first:ml-4 md:first:ml-8"
                  >
                    <GridTabCardContent
                      pathname="/explore"
                      minimalTab={tab}
                      animateOnMount={false}
                      currentUser={currentUser}
                      color={color}
                      theme={theme}
                    />
                  </CarouselItem>
                ))}
              </CarouselContent>
            </Carousel>
          </div>

          <div className="baseVertFlex w-full !items-start gap-4 px-5 py-1 md:px-8 md:py-5">
            <div className="baseVertFlex gap-0 md:gap-1">
              <div className="baseFlex gap-2">
                <BsGridFill className="size-4 text-foreground md:size-5" />
                <span className="text-lg font-bold md:text-[1.35rem]">
                  Genres
                </span>
              </div>
              <Separator className="w-full bg-primary" />
            </div>

            <div className="grid w-full grid-cols-2 place-items-center gap-4 lg:grid-cols-3 2xl:grid-cols-4">
              <GenreCards />
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export default Explore;
