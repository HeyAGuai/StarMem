import { z } from "zod";
import { memoryTypes } from "./types.ts";

export const memoryQuerySchema = z.object({
  q: z.string().max(200).default(""),
  state: z.string().max(40).default(""),
  type: z.enum(["", ...memoryTypes]).default(""),
  validity: z.enum(["", "active", "needs_review", "superseded"]).default(""),
  tab: z.enum(["all", "recent", "mine", "review"]).default("all"),
  sort: z.enum(["updated", "newest", "oldest"]).default("updated"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
export type MemoryQuery = z.infer<typeof memoryQuerySchema>;
