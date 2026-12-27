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
        const tab = await tx.tab.findUnique({
          where: { id: input.tabId },
          select: { createdByUserId: true },
        });
        if (!tab) throw new TRPCError({ code: "NOT_FOUND" });
        const added = await tx.bookmark.createMany({
          data: {
            tabId: input.tabId,
            tabCreatorUserId: tab.createdByUserId,
            bookmarkedByUserId: ctx.auth.userId,
          },
          skipDuplicates: true,
        });
        if (added.count && tab.createdByUserId) {
          await tx.user.update({
            where: { userId: tab.createdByUserId },
            data: { totalBookmarksReceived: { increment: 1 } },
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
