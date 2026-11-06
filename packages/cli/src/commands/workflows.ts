import { writeAtomicFile } from "@underleaf/runtime-node/files/io"
import { z } from "zod"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@underleaf/document-core/schema"
import type { ImportPreviewRequest } from "@underleaf/application-core/import"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import type { CliCommandHandler } from "../context"
import { CliInputError, flagBoolean, flagValue, numericFlag, requiredFlag } from "../arguments"
import { operationId, parseDocumentTarget, parseRevisionExpectation, parseTargetString, readBoundedInputFile, readJsonInput, resolveCliOutputPath } from "../helpers"

const TEMPLATE_DEFINITION_SCHEMA = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(2000).optional(),
  state: DOCUMENT_SNAPSHOT_DATA_SCHEMA,
}).strict()

export const workflowCommands: Readonly<Record<string, CliCommandHandler>> = {
  "assets list": async ({ runtime, args, signal }) => runtime.assets.list({
    target: parseDocumentTarget(args),
    cursor: flagValue(args, "cursor"),
    limit: numericFlag(args, "limit", 50, { min: 1, max: 100 }),
  }, signal),
  "assets read": async ({ runtime, args, signal }) => {
    const target = parseDocumentTarget(args)
    const requestedOutputPath = flagValue(args, "out")
    if (!requestedOutputPath) throw new CliInputError("Choose '--out' to save the asset bytes to a local file.")
    const outputPath = await resolveCliOutputPath(args, requestedOutputPath)
    const { asset, bytes } = await runtime.assets.read({ target, assetId: requiredFlag(args, "asset-id") }, signal)
    const digest = await writeAtomicFile(outputPath, bytes, { overwrite: flagBoolean(args, "overwrite"), signal })
    return { asset, path: outputPath, sha256: digest, byteLength: bytes.byteLength }
  },
  "assets add": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    const bytes = await readBoundedInputFile(requiredFlag(args, "source"))
    return runtime.assets.add({
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
      nodeId: requiredFlag(args, "node-id"),
      mimeType: flagValue(args, "mime-type") ?? inferMimeType(requiredFlag(args, "source")),
      fileName: flagValue(args, "file-name"),
      bytes,
    }, actor, signal)
  },
  "assets replace": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    const source = requiredFlag(args, "source")
    const bytes = await readBoundedInputFile(source)
    return runtime.assets.replace({
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
      assetId: requiredFlag(args, "asset-id"),
      mimeType: flagValue(args, "mime-type") ?? inferMimeType(source),
      fileName: flagValue(args, "file-name"),
      bytes,
    }, actor, signal)
  },
  "assets remove": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.assets.remove({
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
      assetId: requiredFlag(args, "asset-id"),
    }, actor, signal)
  },
  "templates list": async ({ runtime, args, signal }) => runtime.templates.list({
    profile: profileFor(args),
    query: flagValue(args, "query"),
    cursor: flagValue(args, "cursor"),
    limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }),
  }, signal),
  "templates get": async ({ runtime, args, signal }) => runtime.templates.read({ profile: profileFor(args), templateId: requiredFlag(args, "template-id") }, signal),
  "templates save": async ({ runtime, actor, args, signal }) => {
    const definition = TEMPLATE_DEFINITION_SCHEMA.safeParse(await readJsonInput(requiredFlag(args, "definition")))
    if (!definition.success) throw new CliInputError("Template definition JSON must contain title, optional description, and a valid native state.")
    const templateId = flagValue(args, "template-id")
    return runtime.templates.save({
      profile: profileFor(args),
      ...(templateId ? { templateId, expectedRevision: requiredFlag(args, "expect-template-revision") } : {}),
      operationId: operationId(args),
      definition: definition.data,
    }, actor, signal)
  },
  "templates apply": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    const profile = flagValue(args, "template-profile") ?? (target.kind === "cloud" ? target.profile : undefined)
    if (!profile) throw new CliInputError("Applying a template to a local document requires '--template-profile'.")
    return runtime.templates.apply({
      profile,
      templateId: requiredFlag(args, "template-id"),
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
    }, actor, signal)
  },
  "templates delete": async ({ runtime, actor, args, signal }) => runtime.templates.delete({
    profile: profileFor(args),
    templateId: requiredFlag(args, "template-id"),
    operationId: operationId(args),
    expectedRevision: requiredFlag(args, "expect-template-revision"),
  }, actor, signal),
  "templates publish": async ({ runtime, actor, args, signal }) => runtime.templates.publish({
    profile: profileFor(args),
    templateId: requiredFlag(args, "template-id"),
    operationId: operationId(args),
    expectedRevision: requiredFlag(args, "expect-template-revision"),
  }, actor, signal),
  "templates upvote": async ({ runtime, actor, args, signal }) => runtime.templates.upvote({
    profile: profileFor(args),
    templateId: requiredFlag(args, "template-id"),
    operationId: operationId(args),
  }, actor, signal),
  "import start": async ({ runtime, args, signal }) => runtime.imports.start(await importRequest(args), { signal }),
  "import preview": async ({ runtime, args, signal }) => runtime.imports.preview(await importRequest(args), { signal }),
  "import read": async ({ runtime, args, signal }) => runtime.imports.readReview(requiredFlag(args, "review-id"), {
    offset: numericFlag(args, "offset", 0, { min: 0, max: 1_000_000 }),
    limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }),
  }, { signal }),
  "import commit": async ({ runtime, args, signal }) => {
    const targetValue = flagValue(args, "target")
    const destination = newImportDestination(args)
    if (targetValue && destination) throw new CliInputError("Choose either an existing '--target' or a new destination, not both.")
    const target = targetValue ? parseDocumentTarget(args) : undefined
    return runtime.imports.commit({
      reviewId: requiredFlag(args, "review-id"),
      sourceDigest: requiredFlag(args, "source-digest"),
      operationId: operationId(args),
      ...(target ? { target, expectedRevision: parseRevisionExpectation(args, target) } : {}),
      ...(destination ? { destination } : {}),
      ...(flagValue(args, "selected-items") ? { selectedItemIds: flagValue(args, "selected-items")!.split(",").map((value) => value.trim()).filter(Boolean) } : {}),
    }, { signal })
  },
  "history list": async ({ runtime, args, signal }) => runtime.history.list({
    target: parseDocumentTarget(args),
    cursor: flagValue(args, "cursor"),
    limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }),
  }, signal),
  "history get": async ({ runtime, args, signal }) => runtime.history.read({
    target: parseDocumentTarget(args),
    snapshotId: requiredFlag(args, "snapshot-id"),
    offset: numericFlag(args, "offset", 0, { min: 0, max: 1_000_000 }),
    limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }),
    maxBytes: numericFlag(args, "max-bytes", 250_000, { min: 1024, max: 2_000_000 }),
  }, signal),
  "history snapshot": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.history.create({ target, expectedRevision: parseRevisionExpectation(args, target), operationId: operationId(args), reason: flagValue(args, "reason") }, actor, signal)
  },
  "history diff": async ({ runtime, args, signal }) => runtime.history.diff({
    target: parseDocumentTarget(args),
    fromSnapshotId: requiredFlag(args, "from-snapshot"),
    toSnapshotId: flagValue(args, "to-snapshot"),
  }, signal),
  "history restore": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    const version = flagValue(args, "version")
    if (version !== undefined && !/^\d+$/.test(version)) throw new CliInputError("Option '--version' must be a version number from 'history list'.")
    const snapshotId = version !== undefined ? `v${version}` : requiredFlag(args, "snapshot-id")
    return runtime.history.restore({ target, snapshotId, expectedRevision: parseRevisionExpectation(args, target), operationId: operationId(args) }, actor, signal)
  },
  push: async ({ runtime, args, signal }) => runtime.copies.toCloud({
    localTarget: requireLocalTarget(requiredFlag(args, "local-target"), flagValue(args, "root")),
    profile: profileFor(args),
    operationId: operationId(args),
  }, signal),
  pull: async ({ runtime, args, signal }) => runtime.copies.toFile({
    cloudTarget: requireCloudTarget(requiredFlag(args, "cloud-target"), flagValue(args, "profile")),
    destinationPath: requiredFlag(args, "out"),
    overwrite: flagBoolean(args, "overwrite"),
  }, signal),
}

function profileFor(args: Parameters<CliCommandHandler>[0]["args"]): string {
  return requiredFlag(args, "profile")
}

function requireLocalTarget(value: string, localRoot?: string): Extract<DocumentTarget, { kind: "local" }> {
  const target = parseTargetString(value, undefined, localRoot)
  if (target.kind !== "local") throw new CliInputError("The selected target must be a local file.")
  return target
}

function requireCloudTarget(value: string, profile?: string): Extract<DocumentTarget, { kind: "cloud" }> {
  const target = parseTargetString(value, profile)
  if (target.kind !== "cloud") throw new CliInputError("The selected target must be a cloud document.")
  return target
}

function newImportDestination(args: Parameters<CliCommandHandler>[0]["args"]) {
  const profile = flagValue(args, "create-profile")
  const path = flagValue(args, "create-path")
  if (profile && path) throw new CliInputError("An import destination must be cloud or local, not both.")
  if (profile) return { kind: "cloud" as const, profile }
  if (path) return { kind: "local" as const, path }
  return undefined
}

async function importRequest(args: Parameters<CliCommandHandler>[0]["args"]): Promise<ImportPreviewRequest> {
  const targetValue = flagValue(args, "target")
  const destination = newImportDestination(args)
  if (targetValue && destination) throw new CliInputError("Choose either an existing '--target' or a new destination, not both.")
  const sourcePath = requiredFlag(args, "source")
  const bytes = await readBoundedInputFile(sourcePath)
  return {
    source: { fileName: baseName(sourcePath), mimeType: flagValue(args, "mime-type") ?? inferMimeType(sourcePath), bytes },
    ...(targetValue ? { target: parseDocumentTarget(args) } : {}),
    ...(destination ? { destination } : {}),
  }
}

function inferMimeType(filePath: string): string {
  const extension = baseName(filePath).split(".").at(-1)?.toLowerCase()
  const types: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
    md: "text/markdown", markdown: "text/markdown", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    html: "text/html", htm: "text/html", typ: "text/plain", json: "application/json",
  }
  return extension ? types[extension] ?? "application/octet-stream" : "application/octet-stream"
}

function baseName(filePath: string): string {
  const normalized = filePath.replaceAll("\\", "/")
  return normalized.slice(normalized.lastIndexOf("/") + 1) || "file"
}
