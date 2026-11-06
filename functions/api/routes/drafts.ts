import { handleDraftDelete, handleDraftGet, handleDraftPut } from "../drafts/[id]"
import {
  handleSnapshotDelete,
  handleSnapshotList,
  handleSnapshotSave,
} from "../drafts/[id]/snapshots/index"
import { handleVersionGet, handleVersionList } from "../_services/drafts/versions/service"
import { handleDraftBatchDelete, handleDraftList } from "../drafts/index"
import { handleDraftMetadata } from "../drafts/metadata"
import { createRouter, registerRoute, withDatabase, withDatabaseAndStorage } from "./route"
import {
  handleMemberInvite,
  handleMemberRemove,
  handleMembersList,
  handleMemberUpdate,
  handleSharedWithMe,
  withDocumentRole,
  type SharingEnv,
} from "../sharing/service"
import type { DocumentAccess } from "../sharing/access"

/** Tell the editor which role the caller has, alongside the document. */
async function withAccess(response: Promise<Response>, access: DocumentAccess | null): Promise<Response> {
  const result = await response
  if (!access || !result.ok) return result
  const body = await result.json() as Record<string, unknown>
  const headers = new Headers(result.headers)
  headers.delete("Content-Length")
  return new Response(JSON.stringify({ ...body, _access: { role: access.role } }), { status: result.status, headers })
}

export const draftsRouter = createRouter()

const draftList = withDatabase<Parameters<typeof handleDraftList>[1]>(
  ({ request, env, sessionUser, logger }) => handleDraftList(request, env, sessionUser, logger),
)

const draftBatchDelete = withDatabase<Parameters<typeof handleDraftBatchDelete>[1]>(
  ({ request, env, sessionUser, logger }) => handleDraftBatchDelete(request, env, sessionUser, logger),
)

// Members of a shared document read and write it as its owner; see sharing/access.ts.
const draftGet = withDatabase<Parameters<typeof handleDraftGet>[1]>(withDocumentRole("viewer", ({ param }) => param("id"),
  async ({ request, env, param, sessionUser, logger }, access) => withAccess(handleDraftGet(request, env, param("id"), sessionUser, logger), access),
))

const draftPut = withDatabase<Parameters<typeof handleDraftPut>[1]>(withDocumentRole("editor", ({ param }) => param("id"),
  ({ request, env, param, sessionUser, logger }) => handleDraftPut(request, env, param("id"), sessionUser, logger),
))

const draftDelete = withDatabase<Parameters<typeof handleDraftDelete>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleDraftDelete(request, env, param("id"), sessionUser, logger),
)

const snapshotList = withDatabase<Parameters<typeof handleSnapshotList>[1]>(withDocumentRole("viewer", ({ param }) => param("id"),
  ({ request, env, param, sessionUser, logger }) => handleSnapshotList(request, env, param("id"), sessionUser, logger),
))

const snapshotSave = withDatabase<Parameters<typeof handleSnapshotSave>[1]>(withDocumentRole("editor", ({ param }) => param("id"),
  ({ request, env, param, sessionUser, logger }) => handleSnapshotSave(request, env, param("id"), sessionUser, logger),
))

const membersList = withDatabase<SharingEnv>(({ request, env, param, sessionUser }) => handleMembersList(request, env, param("id"), sessionUser))
const memberInvite = withDatabase<SharingEnv>(({ request, env, param, sessionUser }) => handleMemberInvite(request, env, param("id"), sessionUser))
const memberUpdate = withDatabase<SharingEnv>(({ request, env, param, sessionUser }) => handleMemberUpdate(request, env, param("id"), sessionUser))
const memberRemove = withDatabase<SharingEnv>(({ request, env, param, sessionUser }) => handleMemberRemove(request, env, param("id"), sessionUser))
const sharedWithMe = withDatabase<SharingEnv>(({ request, env, sessionUser }) => handleSharedWithMe(request, env, sessionUser))

const snapshotDelete = withDatabase<Parameters<typeof handleSnapshotDelete>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleSnapshotDelete(request, env, param("id"), sessionUser, logger),
)

const versionList = withDatabaseAndStorage<Parameters<typeof handleVersionList>[1]>(withDocumentRole("viewer", ({ param }) => param("id"),
  async ({ request, env, param, sessionUser, logger }) => handleVersionList(request, env, param("id"), sessionUser, logger),
))

const versionGet = withDatabaseAndStorage<Parameters<typeof handleVersionGet>[1]>(withDocumentRole("viewer", ({ param }) => param("id"),
  async ({ request, env, param, sessionUser, logger }) => handleVersionGet(request, env, param("id"), param("version"), sessionUser, logger),
))

// Register the static metadata route before the :id routes to document that
// `metadata` is not interpreted as a draft id.
const draftMetadata = withDatabase<Parameters<typeof handleDraftMetadata>[1]>(
  ({ request, env, sessionUser, logger }) => handleDraftMetadata(request, env, sessionUser, logger),
)

registerRoute(draftsRouter, "/drafts/metadata", { PATCH: draftMetadata })
registerRoute(draftsRouter, "/drafts/shared", { GET: sharedWithMe })
registerRoute(draftsRouter, "/drafts/:id/members", {
  GET: membersList,
  POST: memberInvite,
  PATCH: memberUpdate,
  DELETE: memberRemove,
})
registerRoute(draftsRouter, "/drafts", {
  GET: draftList,
  DELETE: draftBatchDelete,
})
registerRoute(draftsRouter, "/drafts/:id/snapshots", {
  GET: snapshotList,
  POST: snapshotSave,
  DELETE: snapshotDelete,
})
registerRoute(draftsRouter, "/drafts/:id/versions", { GET: versionList })
registerRoute(draftsRouter, "/drafts/:id/versions/:version", { GET: versionGet })
registerRoute(draftsRouter, "/drafts/:id", {
  GET: draftGet,
  PUT: draftPut,
  DELETE: draftDelete,
})
