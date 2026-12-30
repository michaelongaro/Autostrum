import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { serializableTransaction } from "~/server/api/transactions";

const bookmarkInput = z.object({
  tabId: z.number().int().positive(),
  // Accepted for older clients; the database determines the recipient.
  tabCreatorUserId: z.string().optional(),
});

export const bookmarkRouter = createTRPCRouter({
  addBookmark: protectedProcedure
    .input(bookmarkInput)
    .mutation(({ input, ctx }) =>
      serializableTransaction(ctx.prisma, async (tx) => {
        const [tab] = await tx.$queryRaw<
          { createdByUserId: string | null; inserted: boolean }[]
        >`
          WITH inserted AS (
            INSERT INTO "Bookmark" ("tabId", "tabCreatorUserId", "bookmarkedByUserId")
            SELECT id, "createdByUserId", ${ctx.auth.userId}
            FROM "Tab" WHERE id = ${input.tabId}
            ON CONFLICT DO NOTHING
            RETURNING "tabId"
          )
          SELECT "createdByUserId", EXISTS (SELECT 1 FROM inserted) AS inserted
          FROM "Tab" WHERE id = ${input.tabId}
        `;
        if (!tab) throw new TRPCError({ code: "NOT_FOUND" });
        if (tab.inserted && tab.createdByUserId) {
          await tx.user.update({
            where: { userId: tab.createdByUserId },
            data: { totalBookmarksReceived: { increment: 1 } },
            select: { id: true },
          });
        }
      }),
    ),
  removeBookmark: protectedProcedure
    .input(bookmarkInput)
    .mutation(({ input, ctx }) =>
      serializableTransaction(ctx.prisma, async (tx) => {
        const [bookmark] = await tx.$queryRaw<
          { tabCreatorUserId: string | null }[]
        >`
          DELETE FROM "Bookmark"
          WHERE "bookmarkedByUserId" = ${ctx.auth.userId}
            AND "tabId" = ${input.tabId}
          RETURNING "tabCreatorUserId"
        `;
        if (bookmark?.tabCreatorUserId != null) {
          await tx.user.update({
            where: { userId: bookmark.tabCreatorUserId },
            data: { totalBookmarksReceived: { decrement: 1 } },
          });
        }
      }),
    ),
});
