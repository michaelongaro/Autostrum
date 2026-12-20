"use client";

import ArtistProfile from "~/components/Artist/ArtistProfile";
import type { Artist } from "~/generated/browser";
import type { PublicTabs } from "~/server/publicTabs";

export default function ArtistPage({
  initialArtist,
  initialTabs,
}: {
  initialArtist: Artist | null;
  initialTabs?: PublicTabs;
}) {
  return (
    <ArtistProfile
      uniqueKey="artistProfileWithId"
      initialArtist={initialArtist}
      initialTabs={initialTabs}
    />
  );
}
