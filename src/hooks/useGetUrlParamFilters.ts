import { useRouteLocation } from "~/hooks/useRouteLocation";
import { genreColors } from "~/utils/genreColors";
import { tuningNotes } from "~/utils/tunings";

const validKeys = new Set([
  "filters",
  "username",
  "name",
  "id",
  "search",
  "genre",
  "tuning",
  "capo",
  "difficulty",
  "sortBy",
]);

// Parse during render so server-rendered results use the same query key
// as the hydrated grid, including when navigating between genres.
export default function useGetUrlParamFilters() {
  const { query } = useRouteLocation();
  const { search, genre, tuning, capo, difficulty, sortBy } = query;
  if (
    Object.keys(query).some((key) => !validKeys.has(key)) ||
    (search !== undefined &&
      (typeof search !== "string" || search.length > 50)) ||
    (genre !== undefined &&
      (typeof genre !== "string" || !genreColors.has(genre))) ||
    (tuning !== undefined &&
      (typeof tuning !== "string" ||
        (tuning !== "custom" && !tuningNotes.includes(tuning)))) ||
    (capo !== undefined && capo !== "true" && capo !== "false") ||
    (difficulty !== undefined &&
      (typeof difficulty !== "string" || !/^[1-5]$/.test(difficulty))) ||
    (sortBy !== undefined &&
      sortBy !== "relevance" &&
      sortBy !== "newest" &&
      sortBy !== "oldest" &&
      sortBy !== "mostPopular" &&
      sortBy !== "leastPopular")
  ) {
    return { renderSearch404: true, sortBy: "newest" } as const;
  }

  return {
    searchQuery: search || undefined,
    genre,
    tuning,
    capo: capo === undefined ? undefined : capo === "true",
    difficulty: difficulty ? Number(difficulty) : undefined,
    sortBy: sortBy ?? (search ? "relevance" : "newest"),
    renderSearch404: false,
  } as const;
}
