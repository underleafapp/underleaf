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

export const draftsRouter = createRouter()

const draftList = withDatabase<Parameters<typeof handleDraftList>[1]>(
  ({ request, env, sessionUser, logger }) => handleDraftList(request, env, sessionUser, logger),
)

const draftBatchDelete = withDatabase<Parameters<typeof handleDraftBatchDelete>[1]>(
  ({ request, env, sessionUser, logger }) => handleDraftBatchDelete(request, env, sessionUser, logger),
)

const draftGet = withDatabase<Parameters<typeof handleDraftGet>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleDraftGet(request, env, param("id"), sessionUser, logger),
)

const draftPut = withDatabase<Parameters<typeof handleDraftPut>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleDraftPut(request, env, param("id"), sessionUser, logger),
)

const draftDelete = withDatabase<Parameters<typeof handleDraftDelete>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleDraftDelete(request, env, param("id"), sessionUser, logger),
)

const snapshotList = withDatabase<Parameters<typeof handleSnapshotList>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleSnapshotList(request, env, param("id"), sessionUser, logger),
)

const snapshotSave = withDatabase<Parameters<typeof handleSnapshotSave>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleSnapshotSave(request, env, param("id"), sessionUser, logger),
)

const snapshotDelete = withDatabase<Parameters<typeof handleSnapshotDelete>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleSnapshotDelete(request, env, param("id"), sessionUser, logger),
)

const versionList = withDatabaseAndStorage<Parameters<typeof handleVersionList>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleVersionList(request, env, param("id"), sessionUser, logger),
)

const versionGet = withDatabaseAndStorage<Parameters<typeof handleVersionGet>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleVersionGet(request, env, param("id"), param("version"), sessionUser, logger),
)

// Register the static metadata route before the :id routes to document that
// `metadata` is not interpreted as a draft id.
const draftMetadata = withDatabase<Parameters<typeof handleDraftMetadata>[1]>(
  ({ request, env, sessionUser, logger }) => handleDraftMetadata(request, env, sessionUser, logger),
)

registerRoute(draftsRouter, "/drafts/metadata", { PATCH: draftMetadata })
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
