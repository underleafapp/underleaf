import { writeAtomicFile } from "@underleaf/runtime-node/files/io"
import { z } from "zod"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@underleaf/document-core/schema"
import type { RuntimeJsonValue } from "@underleaf/application-core/runtime-workflows"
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

const RUNTIME_JSON_VALUE_SCHEMA: z.ZodType<RuntimeJsonValue> = z.lazy(() => z.union([
  z.null(),
  z.boolean(),
  z.number().finite(),
  z.string(),
  z.array(RUNTIME_JSON_VALUE_SCHEMA),
  z.record(z.string(), RUNTIME_JSON_VALUE_SCHEMA),
]))
const RUNTIME_JSON_RECORD_SCHEMA = z.record(z.string(), RUNTIME_JSON_VALUE_SCHEMA)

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
    return runtime.history.restore({ target, snapshotId: requiredFlag(args, "snapshot-id"), expectedRevision: parseRevisionExpectation(args, target), operationId: operationId(args) }, actor, signal)
  },
  "sync status": async ({ runtime, args, signal }) => runtime.sync.status({
    localTarget: requireLocalTarget(flagValue(args, "local-target"), flagValue(args, "root")),
    ...(flagValue(args, "cloud-target") ? { cloudTarget: requireCloudTarget(flagValue(args, "cloud-target") as string, flagValue(args, "profile")) } : {}),
  }, signal),
  "sync pull": async ({ runtime, args, signal }) => runtime.sync.pull({
    cloudTarget: requireCloudTarget(requiredFlag(args, "cloud-target"), flagValue(args, "profile")),
    destinationPath: requiredFlag(args, "out"),
    operationId: operationId(args),
    overwrite: flagBoolean(args, "overwrite"),
  }, signal),
  "sync push": async ({ runtime, args, signal }) => {
    const localTarget = requireLocalTarget(requiredFlag(args, "local-target"), flagValue(args, "root"))
    const cloudValue = flagValue(args, "cloud-target")
    const createProfile = flagValue(args, "profile")
    const create = flagBoolean(args, "create")
    if (cloudValue && create) throw new CliInputError("Choose an existing cloud target or '--create', not both.")
    if (create && ["expect-revision", "expect-version", "file-digest"].some((name) => args.flags.has(name))) {
      throw new CliInputError("A newly created cloud target has no revision; remove '--expect-revision', '--expect-version', and '--file-digest'.")
    }
    if (cloudValue === undefined && (!create || createProfile === undefined)) throw new CliInputError("Choose an explicit '--cloud-target' or both '--create' and '--profile'.")
    if (cloudValue !== undefined && createProfile !== undefined) throw new CliInputError("An existing cloud target already identifies its profile; remove '--profile'.")
    const cloudTarget = cloudValue ? requireCloudTarget(cloudValue, createProfile) : undefined
    const expectedLocalDigest = optionalSha256Flag(args, "expected-local-digest")
    return runtime.sync.push({
      localTarget,
      ...(cloudTarget ? { cloudTarget, expectedRevision: parseRevisionExpectation(args, cloudTarget) } : { createAt: { profile: createProfile as string } }),
      operationId: operationId(args),
      ...(expectedLocalDigest ? { expectedLocalDigest } : {}),
    }, signal)
  },
  "sync resolve": async ({ runtime, args, signal }) => {
    const localTarget = requireLocalTarget(requiredFlag(args, "local-target"), flagValue(args, "root"))
    const cloudTarget = requireCloudTarget(requiredFlag(args, "cloud-target"), flagValue(args, "profile"))
    const resolution = requiredFlag(args, "resolution")
    if (resolution !== "keep-local" && resolution !== "keep-cloud") throw new CliInputError("Resolution must be keep-local or keep-cloud.")
    const expectedLocalDigest = requiredSha256Flag(args, "expected-local-digest")
    const expectationFlags = ["expect-revision", "expect-version", "file-digest"]
    if (resolution === "keep-cloud" && expectationFlags.some((name) => args.flags.has(name))) {
      throw new CliInputError("Keeping the cloud copy needs '--expected-local-digest'; cloud revision flags are only used when keeping local.")
    }
    return runtime.sync.resolve({
      localTarget,
      cloudTarget,
      resolution,
      ...(resolution === "keep-local" ? { expectedRevision: parseRevisionExpectation(args, cloudTarget) } : {}),
      expectedLocalDigest,
      operationId: operationId(args),
    }, signal)
  },
  "ai run": async ({ runtime, actor, args, signal }) => runtime.ai.run({
    target: requireAiCloudTarget(parseDocumentTarget(args)),
    operationId: operationId(args),
    prompt: requiredFlag(args, "prompt"),
    sessionId: flagValue(args, "session-id"),
    ...(flagValue(args, "options") ? { options: parseRuntimeJsonRecord(await readJsonInput(flagValue(args, "options") as string)) } : {}),
  }, actor, signal),
  "ai get-turn": async ({ runtime, args, signal }) => runtime.ai.readTurn({
    profile: profileFor(args),
    sessionId: requiredFlag(args, "session-id"),
    turnId: requiredFlag(args, "turn-id"),
    cursor: flagValue(args, "cursor"),
    limit: numericFlag(args, "limit", 50, { min: 1, max: 100 }),
  }, signal),
  "ai answer": async ({ runtime, actor, args, signal }) => runtime.ai.answer({
    profile: profileFor(args),
    sessionId: requiredFlag(args, "session-id"),
    turnId: requiredFlag(args, "turn-id"),
    resumeHandle: requiredFlag(args, "resume-handle"),
    questionId: requiredFlag(args, "question-id"),
    answer: requiredFlag(args, "answer"),
  }, actor, signal),
  "ai resume": async ({ runtime, actor, args, signal }) => {
    const type = requiredFlag(args, "resume-type")
    const identity = {
      profile: profileFor(args),
      sessionId: requiredFlag(args, "session-id"),
      turnId: requiredFlag(args, "turn-id"),
      resumeHandle: requiredFlag(args, "resume-handle"),
    }
    if (type === "continue") return runtime.ai.resume({ ...identity, type }, actor, signal)
    if (type !== "compile_result") throw new CliInputError("Resume type must be compile_result or continue.")
    if (!args.flags.has("ok")) throw new CliInputError("Compile-result resume requires '--ok true' or '--ok false'.")
    const diagnosticsPath = flagValue(args, "diagnostics")
    const parsedDiagnostics = diagnosticsPath ? parseCompileDiagnostics(await readJsonInput(diagnosticsPath)) : undefined
    const diagnostics = parsedDiagnostics ? [...parsedDiagnostics] : undefined
    return runtime.ai.resume({ ...identity, type, ok: flagBoolean(args, "ok"), ...(diagnostics ? { diagnostics } : {}) }, actor, signal)
  },
  "ai apply": async ({ runtime, actor, args, signal }) => {
    const target = requireAiCloudTarget(parseDocumentTarget(args))
    return runtime.ai.applyTurn({
      profile: target.profile,
      sessionId: requiredFlag(args, "session-id"),
      turnId: requiredFlag(args, "turn-id"),
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
    }, actor, signal)
  },
  "ai status": async ({ runtime, args, signal }) => runtime.ai.readSession({ profile: profileFor(args), sessionId: requiredFlag(args, "session-id"), cursor: flagValue(args, "cursor"), limit: numericFlag(args, "limit", 50, { min: 1, max: 100 }) }, signal),
  "ai steer": async ({ runtime, actor, args, signal }) => runtime.ai.steer({ profile: profileFor(args), sessionId: requiredFlag(args, "session-id"), message: requiredFlag(args, "message"), operationId: operationId(args) }, actor, signal),
  "ai cancel": async ({ runtime, args, signal }) => runtime.ai.cancel({ profile: profileFor(args), sessionId: requiredFlag(args, "session-id") }, signal),
  "sessions list": async ({ runtime, args, signal }) => runtime.ai.listSessions({ profile: profileFor(args), cursor: flagValue(args, "cursor"), limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }) }, signal),
  "sessions get": async ({ runtime, args, signal }) => runtime.ai.readSession({ profile: profileFor(args), sessionId: requiredFlag(args, "session-id"), cursor: flagValue(args, "cursor"), limit: numericFlag(args, "limit", 50, { min: 1, max: 100 }) }, signal),
  "sessions export": async ({ runtime, args, signal }) => {
    const requestedOutputPath = flagValue(args, "out")
    const outputPath = requestedOutputPath ? await resolveCliOutputPath(args, requestedOutputPath) : undefined
    const exported = await runtime.ai.exportSession({
      profile: profileFor(args),
      sessionId: requiredFlag(args, "session-id"),
      cursor: flagValue(args, "cursor"),
      limit: numericFlag(args, "limit", 50, { min: 1, max: 100 }),
      maxBytes: numericFlag(args, "max-bytes", 250_000, { min: 1_024, max: 1_000_000 }),
    }, signal)
    if (!outputPath) return exported
    const content = `${JSON.stringify(exported, null, 2)}\n`
    const sha256 = await writeAtomicFile(outputPath, new TextEncoder().encode(content), { overwrite: flagBoolean(args, "overwrite"), signal })
    return {
      exported: true,
      path: outputPath,
      sha256,
      byteLength: new TextEncoder().encode(content).byteLength,
      session: exported.session,
      pagination: exported.pagination,
    }
  },
}

function parseRuntimeJsonRecord(value: unknown): Readonly<Record<string, RuntimeJsonValue>> {
  const parsed = RUNTIME_JSON_RECORD_SCHEMA.safeParse(value)
  if (!parsed.success) throw new CliInputError("AI options must contain a JSON object with finite JSON values.")
  return parsed.data
}

function parseCompileDiagnostics(value: unknown): readonly string[] {
  const parsed = z.array(z.string().max(10_000)).max(100).safeParse(value)
  if (!parsed.success) throw new CliInputError("Compile diagnostics must be a JSON array of at most 100 strings.")
  return parsed.data
}

function optionalSha256Flag(args: Parameters<CliCommandHandler>[0]["args"], name: string): string | undefined {
  const value = flagValue(args, name)
  if (value !== undefined && !/^[a-f0-9]{64}$/i.test(value)) throw new CliInputError(`Option '--${name}' must be a 64-character SHA-256 digest.`)
  return value
}

function requiredSha256Flag(args: Parameters<CliCommandHandler>[0]["args"], name: string): string {
  const value = optionalSha256Flag(args, name)
  if (!value) throw new CliInputError(`Missing required option '--${name}'.`)
  return value
}

function profileFor(args: Parameters<CliCommandHandler>[0]["args"]): string {
  return requiredFlag(args, "profile")
}

function requireAiCloudTarget(target: DocumentTarget): Extract<DocumentTarget, { kind: "cloud" }> {
  if (target.kind !== "cloud") throw new CliInputError("Underleaf AI requires an explicitly selected cloud document.")
  return target
}

function requireLocalTarget(value: string | undefined, localRoot?: string): Extract<DocumentTarget, { kind: "local" }> {
  if (!value) throw new CliInputError("Choose a local file with '--local-target file:<path>'.")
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
