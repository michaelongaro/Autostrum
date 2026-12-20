import withPageScrollTarget from "~/components/Layout/withPageScrollTarget";
import StructuredData from "~/components/StructuredData";
import { SITE_URL } from "~/utils/seo";
import PageClient from "./page-client";
import { createMetadata } from "~/utils/metadata";

export const metadata = createMetadata({ path: "/" });

function Page() {
  return (
    <>
      <StructuredData
        data={{ "@type": "WebSite", name: "Autostrum", url: SITE_URL }}
      />
      <PageClient />
    </>
  );
}

export default withPageScrollTarget(Page);
