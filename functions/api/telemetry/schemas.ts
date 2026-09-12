import { z } from "zod"

const telemetryText = z.string().max(8_000).optional()

export const clientLogBodySchema = z.object({
  events: z.array(z.object({
    timestamp: z.number().finite().optional(),
    level: z.string().max(32).optional(),
    message: z.string().max(8_000).optional(),
    url: telemetryText,
    userAgent: telemetryText,
    context: z.record(z.string(), z.unknown()).optional(),
  }).passthrough()).min(1).max(20),
  traceId: z.string().max(200).optional(),
  environment: z.string().max(100).optional(),
}).passthrough()

export const clientErrorBodySchema = z.object({
  message: z.string().trim().min(1).max(8_000),
  name: telemetryText,
  stack: telemetryText,
  cause: telemetryText,
  componentStack: telemetryText,
  url: z.string().max(1_000).optional(),
  userAgent: telemetryText,
  timestamp: z.number().finite().optional(),
  traceId: z.string().max(200).optional(),
}).passthrough()

export const webVitalBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  value: z.number().finite(),
  rating: z.string().max(20).optional(),
  delta: z.number().finite().optional(),
  id: z.string().max(200).optional(),
  url: z.string().max(500).optional(),
  userAgent: telemetryText,
  route: z.string().max(80).optional(),
}).passthrough()

export type ClientLogBody = z.infer<typeof clientLogBodySchema>
export type ClientErrorBody = z.infer<typeof clientErrorBodySchema>
export type WebVitalBody = z.infer<typeof webVitalBodySchema>
