import withPageScrollTarget from "~/components/Layout/withPageScrollTarget";
import { getPublicTabs } from "~/server/publicTabs";
import { genreColors } from "~/utils/genreColors";
import { createMetadata } from "~/utils/metadata";
import { routeUrl } from "~/utils/routeUrl";
import PageClient from "./page-client";

type Props = {
  params: Promise<{ filters: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function getListing({ params, searchParams }: Props) {
  const [{ filters }, query] = await Promise.all([params, searchParams]);
  if (filters.length !== 1 || filters[0] !== "filters") return null;

  const { genre } = query;
  if (
    Object.keys(query).some((key) => key !== "genre") ||
    (genre !== undefined &&
      (typeof genre !== "string" || !genreColors.has(genre)))
  ) {
    return null;
  }
  return { genre, tabs: await getPublicTabs(genre) };
}

export async function generateMetadata(props: Props) {
  const listing = await getListing(props);
  const genre = listing?.genre;
  return createMetadata({
    title: genre ? `${genre} Guitar Tabs | Autostrum` : "Search | Autostrum",
    description: genre
      ? `Browse ${genre} guitar tabs with interactive playback. Filter songs by difficulty, tuning, or capo and play along at your own speed.`
      : "Search guitar tabs by song or artist. Filter by genre, tuning, capo, and difficulty to find your next song to learn on Autostrum.",
    path: listing ? routeUrl("/search/filters", { genre }) : undefined,
    noIndex: !listing?.tabs.count,
  });
}

async function Page(props: Props) {
  const listing = await getListing(props);
  return <PageClient genre={listing?.genre} initialTabs={listing?.tabs} />;
}

export default withPageScrollTarget(Page);
