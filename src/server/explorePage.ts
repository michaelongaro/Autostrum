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
  // get the five weekly featured users' userIds
  const featuredUserIds = await prisma.weeklyFeaturedUser.findMany({
    orderBy: { id: "asc" },
    select: {
      userId: true,
    },
    take: 5,
  });

  // get the user data for the weekly featured users
  const featuredUsers = await prisma.user.findMany({
    where: {
      userId: {
        in: featuredUserIds.map((user) => user.userId),
      },
    },
  });

  const featuredUserPinnedTabIds = [];

  for (const user of featuredUsers) {
    // if the user has a pinned tab, add it to the array
    if (user.pinnedTabId) {
      featuredUserPinnedTabIds.push(user.pinnedTabId);
    }
  }

  // get each user's pinned tab
  const minimalPinnedTabs = await prisma.tab.findMany({
    where: {
      id: {
        in: featuredUserPinnedTabIds.map((id) => id),
      },
    },
    select: tabCardSelect,
  });

  // combine the user data with their pinned tabs
  const orderedUsers = featuredUserIds.flatMap(({ userId }) => {
    const user = featuredUsers.find((candidate) => candidate.userId === userId);
    return user ? [user] : [];
  });
  const weeklyFeaturedUsers = orderedUsers.map((user) => {
    const pinnedTab = minimalPinnedTabs.find(
      (tab) => tab.id === user.pinnedTabId,
    );

    return {
      ...user,
      pinnedTab: pinnedTab || null, // if no pinned tab, set to null
    };
  });

  return weeklyFeaturedUsers;
}
