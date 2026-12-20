"use client";

import { motion } from "framer-motion";
import SearchResults from "~/components/Search/SearchResults";
import styles from "~/components/Search/SearchResults.module.css";

import type { PublicTabs } from "~/server/publicTabs";

function FilteredQueryExplore({
  genre,
  initialTabs,
}: {
  genre?: string;
  initialTabs?: PublicTabs;
}) {
  return (
    <motion.div
      key={"search"}
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      className={`${styles.pageShell} baseVertFlex my-12 min-h-[calc(100dvh-4rem-6rem)] !justify-start md:my-24 md:min-h-[calc(100dvh-4rem-12rem)]`}
    >
      <div className="baseVertFlex w-full gap-4">
        <div className="baseFlex w-full !justify-between gap-4 px-4 md:px-0">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
            {genre ? `${genre} Guitar Tabs` : "Search"}
          </h1>
        </div>

        <SearchResults initialTabs={initialTabs} />
      </div>
    </motion.div>
  );
}

export default FilteredQueryExplore;
