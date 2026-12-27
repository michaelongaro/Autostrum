// Offline router regression check; no database, Clerk, or network access.
// Run: node scripts/verifySearchPageCounts.mjs
// Before comparison: node scripts/verifySearchPageCounts.mjs --baseline <git-ref>
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const baselineIndex = process.argv.indexOf("--baseline");
const baseline = baselineIndex < 0 ? null : process.argv[baselineIndex + 1];
if (baselineIndex >= 0 && !baseline)
  throw new Error("Supply a baseline git ref");
const routerUrl = pathToFileURL(
  resolve(root, "src/server/api/routers/search.ts"),
).href;
const baselineSource = baseline
  ? execFileSync(
      "git",
      ["show", `${baseline}:src/server/api/routers/search.ts`],
      { cwd: root, encoding: "utf8" },
    )
  : null;

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stubs = {
      "~/server/db": "export const prisma = {};",
      "@clerk/nextjs/server":
        "export const auth = async () => ({userId:null});",
      "@vercel/functions": "export const waitUntil = () => {};",
    };
    if (stubs[specifier])
      return {
        url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`,
        shortCircuit: true,
      };
    if (specifier.startsWith("~/"))
      specifier = pathToFileURL(resolve(root, "src", specifier.slice(2))).href;
    if (
      (specifier.startsWith(".") || specifier.startsWith("file:")) &&
      context.parentURL
    ) {
      const url = new URL(specifier, context.parentURL);
      if (
        url.protocol === "file:" &&
        !existsSync(fileURLToPath(url)) &&
        existsSync(`${fileURLToPath(url)}.ts`)
      )
        return { url: `${url.href}.ts`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (
      url.startsWith("file:") &&
      url.endsWith(".ts") &&
      !url.includes("/node_modules/")
    )
      return {
        format: "module",
        source: ts.transpileModule(
          url === routerUrl && baselineSource !== null
            ? baselineSource
            : readFileSync(fileURLToPath(url), "utf8"),
          {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.ESNext,
            },
          },
        ).outputText,
        shortCircuit: true,
      };
    return nextLoad(url, context);
  },
});

try {
  const { searchRouter } = await import(routerUrl);
  const { tabCardSelect } = await import("../src/server/publicTabs.ts");
  const { tuningNotes } = await import("../src/utils/tunings.ts");
  let checked = 0;
  let finalPages = 0;
  let fallbackPages = 0;

  async function checkPage({
    limit,
    total,
    cursor,
    sortBy,
    bookmarks,
    tuning,
  }) {
    const offset = cursor * limit;
    const rows = Array.from({ length: total }, (_, id) => ({
      id,
      title: `Fixture ${id}`,
      genre: "Rock",
      difficulty: 2,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      averageRating: 0,
      ratingsCount: 0,
      artist:
        id % 2 ? { id: 7, name: "Fixture Artist", isVerified: false } : null,
      createdBy: id % 2 ? { userId: "owner", username: "fixture" } : null,
    }));
    const input = {
      limit,
      cursor,
      sortBy,
      searchQuery: sortBy === "relevance" ? "  " : " Fixture ",
      genre: "Rock",
      difficulty: 2,
      tuning,
      capo: bookmarks,
      usernameToSelectFrom: "fixture",
      artistIdToSelectFrom: 7,
      ...(bookmarks ? { bookmarkedByUserId: "owner" } : {}),
    };
    const where = {
      ...(sortBy === "relevance"
        ? {}
        : { title: { contains: "Fixture", mode: "insensitive" } }),
      genre: "Rock",
      tuning: tuning === "custom" ? { notIn: tuningNotes } : tuning,
      difficulty: 2,
      capo: bookmarks ? { gt: 0 } : { equals: 0 },
      createdBy: { username: "fixture" },
      artistId: 7,
      ...(bookmarks
        ? { bookmarks: { some: { bookmarkedByUserId: "owner" } } }
        : {}),
    };
    const orderBy = {
      newest: [{ createdAt: "desc" }, { id: "desc" }],
      oldest: [{ createdAt: "asc" }, { id: "asc" }],
      mostPopular: [{ pageViews: "desc" }, { id: "desc" }],
      leastPopular: [{ pageViews: "asc" }, { id: "asc" }],
      relevance: [{ id: "asc" }],
    }[sortBy];
    const bookmarkDateSort = bookmarks && ["newest", "oldest"].includes(sortBy);
    const calls = [];
    const jobs = [];
    let now = 0;
    // Lazy thenables model Prisma queries. A virtual clock measures dependency
    // ordering without wall-clock noise: page = 40ms, count = 70ms.
    function query(kind, args, value, duration) {
      return {
        then(fulfilled, rejected) {
          calls.push({ kind, args, startedAt: now });
          return new Promise((resolve) => {
            jobs.push({ at: now + duration, resolve: () => resolve(value) });
          }).then(fulfilled, rejected);
        },
      };
    }
    const page = rows.slice(offset, offset + limit + 1);
    const prisma = {
      tab: {
        findMany: (args) => query("tabs", args, page, 40),
        count: (args) => query("count", args, total, 70),
      },
      bookmark: {
        findMany: (args) =>
          query(
            "bookmarks",
            args,
            page.map((tab) => ({ tab })),
            40,
          ),
      },
    };
    const caller = searchRouter.createCaller({
      auth: { userId: "owner" },
      prisma,
    });
    let settled = false;
    const result = caller.getInfiniteTabsBySearchQuery(input);
    void result.then(
      () => (settled = true),
      () => (settled = true),
    );
    for (let turn = 0; !settled && turn < 10; turn++) {
      await new Promise(setImmediate);
      if (jobs.length === 0) continue;
      now = Math.min(...jobs.map((job) => job.at));
      for (const job of jobs.filter((job) => job.at === now)) {
        jobs.splice(jobs.indexOf(job), 1);
        job.resolve();
      }
    }
    assert(settled, "router must finish after resolving its mocked queries");
    const response = await result;
    assert.deepEqual(response, {
      data: {
        tabs: rows.slice(offset, offset + limit),
        nextCursor: offset + limit < total ? cursor + 1 : null,
      },
      count: total,
    });
    const finalPage =
      cursor === 0 ? total <= limit : total > offset && total <= offset + limit;
    const expectCount = baseline !== null || !finalPage;
    assert.equal(calls.length, expectCount ? 2 : 1);
    const pageCall = calls.find((call) => call.kind !== "count");
    assert.equal(pageCall.kind, bookmarkDateSort ? "bookmarks" : "tabs");
    assert.deepEqual(pageCall.args, {
      where: bookmarkDateSort
        ? {
            bookmarkedByUserId: "owner",
            tab: { ...where, bookmarks: undefined },
          }
        : where,
      orderBy: bookmarkDateSort
        ? [
            { createdAt: sortBy === "newest" ? "desc" : "asc" },
            { tabId: sortBy === "newest" ? "desc" : "asc" },
          ]
        : orderBy,
      take: limit + 1,
      skip: offset,
      select: bookmarkDateSort
        ? { tab: { select: tabCardSelect } }
        : tabCardSelect,
    });
    if (expectCount) {
      const countCall = calls.find((call) => call.kind === "count");
      assert.deepEqual(countCall.args, { where });
      assert.equal(countCall.startedAt, baseline ? 0 : 40);
    }
    assert.equal(now, baseline ? 70 : expectCount ? 110 : 40);
    checked++;
    if (finalPage) finalPages++;
    else fallbackPages++;
  }

  for (const limit of [1, 3, 50]) {
    for (const sortBy of [
      "newest",
      "oldest",
      "mostPopular",
      "leastPopular",
      "relevance",
    ]) {
      for (const bookmarks of [false, true]) {
        for (const tuning of ["custom", tuningNotes[0]]) {
          for (const [total, cursor] of [
            [0, 0], // Empty first page.
            [limit - 1, 0], // Short first page.
            [limit, 0], // Full first page without a lookahead row.
            [limit + 1, 0], // First page with overflow.
            [limit + 1, 1], // Short or full nonempty final page.
            [limit * 2, 1], // Exactly full final page.
            [limit * 3, 1], // Middle page with overflow.
            [limit * 2, 2], // Empty page exactly at the end.
            [0, 4], // Empty dataset with an old cursor.
            [2, 4], // Cursor beyond the last page.
          ])
            await checkPage({
              limit,
              total,
              cursor,
              sortBy,
              bookmarks,
              tuning,
            });
        }
      }
    }
  }

  for (const userId of [null, "another-user"]) {
    const caller = searchRouter.createCaller({ auth: { userId }, prisma: {} });
    for (const sortBy of ["newest", "relevance"]) {
      await assert.rejects(
        caller.getInfiniteTabsBySearchQuery({
          sortBy,
          searchQuery: "Fixture",
          bookmarkedByUserId: "owner",
        }),
        (error) => error.code === (userId ? "FORBIDDEN" : "UNAUTHORIZED"),
      );
    }
  }
  console.log(
    `PASS (${baseline ?? "working tree"}): ${checked} standard search cases; ${finalPages} final pages, ${fallbackPages} fallback pages; bookmark authorization before queries.`,
  );
  console.log(
    baseline
      ? "Before: all pages use 2 queries; modeled 40ms page + 70ms count complete in 70ms concurrently."
      : "After: final pages use 1 query (40ms); overflow/deep-empty use 2 queries sequentially (110ms). Synthetic timings, not database benchmarks.",
  );
} finally {
  hooks.deregister();
}
