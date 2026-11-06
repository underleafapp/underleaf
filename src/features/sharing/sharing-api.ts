import { z } from "zod"
import { apiRequestParsed } from "@/lib/api-client"

const roleSchema = z.enum(["owner", "editor", "viewer"])
export type DocumentRole = z.infer<typeof roleSchema>
export type MemberRole = Exclude<DocumentRole, "owner">

const memberSchema = z.object({
  email: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  role: roleSchema,
  pending: z.boolean(),
  you: z.boolean(),
})
export type DocumentMember = z.infer<typeof memberSchema>

const membersSchema = z.object({ role: roleSchema, members: z.array(memberSchema) })
export type DocumentMembers = z.infer<typeof membersSchema>

const sharedSchema = z.object({
  documents: z.array(z.object({
    id: z.string(),
    title: z.string(),
    updatedAt: z.number(),
    role: z.enum(["editor", "viewer"]),
    owner: z.object({ name: z.string().nullable(), email: z.string(), avatarUrl: z.string().nullable() }),
  })),
})
export type SharedDocument = z.infer<typeof sharedSchema>["documents"][number]

const leftSchema = z.object({ left: z.literal(true) })

const membersPath = (documentId: string) => `/api/drafts/${encodeURIComponent(documentId)}/members`
const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

export function listMembers(documentId: string, signal?: AbortSignal): Promise<DocumentMembers> {
  return apiRequestParsed(membersPath(documentId), membersSchema, { signal, timeoutMs: 10_000 })
}

export function inviteMember(documentId: string, email: string, role: MemberRole): Promise<DocumentMembers> {
  return apiRequestParsed(membersPath(documentId), membersSchema, jsonInit("POST", { email, role }))
}

export function changeMemberRole(documentId: string, email: string, role: MemberRole): Promise<DocumentMembers> {
  return apiRequestParsed(membersPath(documentId), membersSchema, jsonInit("PATCH", { email, role }))
}

export function removeMember(documentId: string, email: string): Promise<DocumentMembers> {
  return apiRequestParsed(`${membersPath(documentId)}?email=${encodeURIComponent(email)}`, membersSchema, { method: "DELETE" })
}

export async function leaveDocument(documentId: string, email: string): Promise<void> {
  await apiRequestParsed(`${membersPath(documentId)}?email=${encodeURIComponent(email)}`, leftSchema, { method: "DELETE" })
}

export async function listSharedWithMe(signal?: AbortSignal): Promise<SharedDocument[]> {
  return (await apiRequestParsed<z.infer<typeof sharedSchema>>("/api/drafts/shared", sharedSchema, { signal, timeoutMs: 10_000 })).documents
}
