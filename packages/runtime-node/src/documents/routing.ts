import type { DocumentRepository, DocumentLifecyclePort } from "@underleaf/application-core/documents"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { CloudDocuments } from "../cloud/documents"
import { CloudLifecycle } from "../cloud/lifecycle"
import { LocalDocumentRepository } from "./local-repository"
import { LocalLifecycle } from "./local-lifecycle"
import { RuntimeError } from "../errors"

export function createRoutingRepository(local: LocalDocumentRepository, cloud: CloudDocuments): DocumentRepository {
  const repository = (target: DocumentTarget): DocumentRepository => {
    if (target.kind === "local") return local
    if (target.kind === "cloud") return cloud
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Use the browser connection for an open page, or choose a cloud document or local file.")
  }
  return {
    read: (target, options, signal) => repository(target).read(target, options, signal),
    findMutationReceipt: (target, operationId, signal) => repository(target).findMutationReceipt(target, operationId, signal),
    commitMutation: (request, signal) => repository(request.target).commitMutation(request, signal),
  }
}

export function createRoutingLifecycle(local: LocalLifecycle, cloud: CloudLifecycle): DocumentLifecyclePort {
  const lifecycle = (kind: string): DocumentLifecyclePort => {
    if (kind === "local") return local
    if (kind === "cloud") return cloud
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Choose a local or cloud document for its lifecycle operations.")
  }
  return {
    list: (request, actor, signal) => lifecycle(request.scope.kind).list(request, actor, signal),
    create: (request, signal) => lifecycle(request.scope.kind).create(request, signal),
    rename: (request, signal) => lifecycle(request.target.kind).rename(request, signal),
    duplicate: (request, signal) => lifecycle(request.target.kind).duplicate(request, signal),
    setStarred: (request, signal) => lifecycle(request.target.kind).setStarred(request, signal),
    trash: (request, signal) => lifecycle(request.target.kind).trash(request, signal),
    restore: (request, signal) => lifecycle(request.target.kind).restore(request, signal),
    delete: (request, signal) => lifecycle(request.target.kind).delete(request, signal),
  }
}
