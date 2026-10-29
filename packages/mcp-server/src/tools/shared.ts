import { z } from "zod"

export const OPERATION_ID = z.string().trim().min(1).max(128).optional()
export const PROFILE = z.string().trim().min(1).max(64)
