import withPageScrollTarget from "~/components/Layout/withPageScrollTarget";
import PageClient from "./page-client";
import { getPublicTabs } from "~/server/publicTabs";
import { artistMetadata, getArtist } from "~/server/profileMetadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string; id?: string }>;
}) {
  return artistMetadata(await params);
}

async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ name: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ name, id }, query] = await Promise.all([params, searchParams]);
  const artist = await getArtist(name, id);
  const initialTabs =
    artist && !Object.keys(query).length
      ? await getPublicTabs(undefined, artist.id)
      : undefined;
  return <PageClient initialArtist={artist} initialTabs={initialTabs} />;
}

export default withPageScrollTarget(Page);
