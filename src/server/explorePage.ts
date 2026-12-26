import { prisma } from "./db";
import { getMostRecentAndPopularTabs, tabCardSelect } from "./publicTabs";

export async function getExploreData() {
  const [weeklyFeaturedUsers, tabs] = await Promise.all([
    getWeeklyFeaturedUsers(),
    getMostRecentAndPopularTabs(),
  ]);
  return { weeklyFeaturedUsers, tabs };
}

async function getWeeklyFeaturedUsers() {
  const featuredUsers = await prisma.weeklyFeaturedUser.findMany({
    relationLoadStrategy: "join",
    orderBy: { id: "asc" },
    select: { user: true },
    take: 5,
  });

  const pinnedTabIds = featuredUsers.flatMap(({ user }) =>
    user.pinnedTabId ? [user.pinnedTabId] : [],
  );
  const pinnedTabs =
    pinnedTabIds.length > 0
      ? await prisma.tab.findMany({
          where: { id: { in: pinnedTabIds } },
          select: tabCardSelect,
        })
      : [];

  return featuredUsers.map(({ user }) => ({
    ...user,
    pinnedTab: pinnedTabs.find((tab) => tab.id === user.pinnedTabId) ?? null,
  }));
}
