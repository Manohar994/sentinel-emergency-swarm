import { z } from "zod";

export const HealthStatusSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("sentinel-server"),
  timestamp: z.string().datetime(),
  environment: z.enum(["development", "test", "production"]),
  databaseAdapter: z.enum(["memory", "firestore", "redis"]),
});

export type HealthStatus = z.infer<typeof HealthStatusSchema>;
