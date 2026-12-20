import { notFound } from "next/navigation";
import superjson from "superjson";
import { getTabPageData } from "~/server/tabPage";
import { createMetadata } from "~/utils/metadata";
import StructuredData from "~/components/StructuredData";
import { getCanonicalUrl } from "~/utils/seo";
import PageClient from "./page-client";
import withPageScrollTarget from "~/components/Layout/withPageScrollTarget";

type Props = { params: Promise<{ id: string; title: string }> };

export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props) {
  const data = await getTabPageData((await params).id);
  return data
    ? createMetadata(data.metadata)
    : createMetadata({ title: "Tab not found | Autostrum", noIndex: true });
}

async function Page({ params }: Props) {
  const data = await getTabPageData((await params).id);
  if (!data) notFound();
  const { relatedArtist, tab, metadata } = data;
  const trail = [
    { name: "Guitar Tabs", path: "/explore" },
    ...(relatedArtist
      ? [
          {
            name: relatedArtist.name,
            path: `/artist/${encodeURIComponent(relatedArtist.name)}/${relatedArtist.id}/filters`,
          },
        ]
      : []),
    { name: tab.title, path: metadata.path },
  ];
  return (
    <>
      <StructuredData
        data={{
          "@type": "BreadcrumbList",
          itemListElement: trail.map(({ name, path }, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name,
            item: getCanonicalUrl(path),
          })),
        }}
      />
      <PageClient
        tabJson={superjson.stringify(data.tab)}
        relatedTabSections={data.relatedTabSections}
        relatedArtist={data.relatedArtist}
      />
    </>
  );
}

export default withPageScrollTarget(Page);
