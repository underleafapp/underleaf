import { z } from "zod"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { RuntimeError } from "../errors"
import type { AuthService } from "../auth/service"

const reservationSchema = z.object({ allowed: z.boolean(), remaining: z.number().int().nonnegative() }).strict()

/** DOCX uses the website's authoritative weekly reservation, including local exports. */
export async function reserveDocxExport(auth: AuthService, target: DocumentTarget, operationId: string, requestHash: string, signal?: AbortSignal): Promise<void> {
  const profile = target.kind === "cloud" ? target.profile : await auth.profiles.defaultProfile() ?? "default"
  const reservation = await auth.request(profile, "/api/exports/check-docx", reservationSchema, { method: "POST", body: { operationId, requestHash }, signal })
  if (!reservation.allowed) throw new RuntimeError("FORBIDDEN", "The weekly DOCX export limit has been reached or this account cannot export DOCX. Choose another format or check your account.")
}
