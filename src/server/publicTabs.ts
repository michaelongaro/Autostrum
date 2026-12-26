import { cache } from "react";
import { prisma } from "~/server/db";

export const tabCardSelect = {
  id: true,
  title: true,
  genre: true,
  createdAt: true,
  updatedAt: true,
  difficulty: true,
  averageRating: true,
  ratingsCount: true,
  artist: { select: { id: true, name: true, isVerified: true } },
  createdBy: { select: { userId: true, username: true } },
} as const;

export const tabPageSize = 15;
export const newestFirst = [{ createdAt: "desc" }, { id: "desc" }] as const;

export async function getMostRecentAndPopularTabs() {
  const options = { select: tabCardSelect, take: tabPageSize };
  const [mostRecentTabs, mostPopularTabs] = await Promise.all([
    prisma.tab.findMany({ ...options, orderBy: [...newestFirst] }),
    prisma.tab.findMany({
      ...options,
      orderBy: [{ pageViews: "desc" }, { id: "desc" }],
    }),
  ]);
  return { mostRecentTabs, mostPopularTabs };
}

// Only seed the default, public listing. Personalized and filtered queries
// still go through the search router.
export const getPublicTabs = cache(
  async (genre?: string, artist?: { id: number; _count: { Tab: number } }) => {
    const where = { genre, artistId: artist?.id };
    const [count, tabs] = await Promise.all([
      artist && genre === undefined
        ? artist._count.Tab
        : prisma.tab.count({ where }),
      prisma.tab.findMany({
        where,
        select: tabCardSelect,
        take: tabPageSize,
        orderBy: [...newestFirst],
      }),
    ]);
    return {
      count,
      data: { tabs, nextCursor: count > tabPageSize ? 1 : null },
    };
  },
);

export type PublicTabs = Awaited<ReturnType<typeof getPublicTabs>>;
