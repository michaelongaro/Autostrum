import { cache } from "react";
import { prisma } from "~/server/db";
import { decodeRouteSegment } from "~/utils/decodeRouteSegment";
import { createMetadata } from "~/utils/metadata";

export const getArtist = cache(async (name: string, id?: string) => {
  if (
    id !== undefined &&
    (!/^\d+$/.test(id) || Number(id) < 1 || Number(id) > 2147483647)
  )
    return null;
  return prisma.artist.findFirst({
    where: id
      ? { id: Number(id) }
      : { name: { equals: decodeRouteSegment(name), mode: "insensitive" } },
    include: { _count: { select: { Tab: true } } },
  });
});

export async function artistMetadata(params: { name: string; id?: string }) {
  const artist = await getArtist(params.name, params.id);
  const name = artist?.name ?? decodeRouteSegment(params.name);
  return createMetadata({
    title: `${name} | Autostrum`,
    noIndex: !artist?._count.Tab,
    description: `Discover guitar tabs by ${name}. Listen to interactive playback and learn their songs at your own pace on Autostrum.`,
    path: artist
      ? `/artist/${encodeURIComponent(name)}/${artist.id}/filters`
      : `/artist/${encodeURIComponent(name)}/filters`,
  });
}

export async function userMetadata(username: string) {
  const hasTabs = await prisma.tab.findFirst({
    where: { createdBy: { username } },
    select: { id: true },
  });
  return createMetadata({
    title: `${username} | Autostrum`,
    noIndex: !hasTabs,
    description: `Explore guitar tabs created by ${username}. Listen, practice, and discover their music on Autostrum.`,
    path: `/user/${encodeURIComponent(username)}/filters`,
  });
}
