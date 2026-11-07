import { z } from "zod";
import { memoryQuerySchema } from "../shared/memory-query.ts";

export const localProjectQuerySchema = z.object({
  local_project: z.union([z.literal(""), z.string().regex(/^[a-f0-9]{64}$/)]).default(""),
});
export const localMemoryQuerySchema = memoryQuerySchema.extend(localProjectQuerySchema.shape);
