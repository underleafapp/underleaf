import { z } from "zod"

/** Opaque IDs are validated once at the transport boundary and branded in core code. */
export type BrandedId<Name extends string> = string & { readonly __brand: Name }
export type DraftId = BrandedId<"DraftId">
export type SessionId = BrandedId<"SessionId">
export type TurnId = BrandedId<"TurnId">
export type SubmissionId = BrandedId<"SubmissionId">
export type UploadId = BrandedId<"UploadId">

const resourceId = z.string().trim().min(1).max(256).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/)
export const draftIdSchema = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/).transform((value) => value as DraftId)
export const sessionIdSchema = resourceId.transform((value) => value as SessionId)
export const turnIdSchema = resourceId.transform((value) => value as TurnId)
export const submissionIdSchema = resourceId.transform((value) => value as SubmissionId)
export const uploadIdSchema = z.string().trim().regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{21})$/i).transform((value) => value as UploadId)

export function asDraftId(value: string): DraftId { return value as DraftId }
export function asSessionId(value: string): SessionId { return value as SessionId }
export function asTurnId(value: string): TurnId { return value as TurnId }
export function asSubmissionId(value: string): SubmissionId { return value as SubmissionId }
export function asUploadId(value: string): UploadId { return value as UploadId }
