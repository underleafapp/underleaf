import { z } from "zod"
import { OPERATION_ENVELOPE_SCHEMA, AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import type { CliCommandHandler } from "../context"
import { CliInputError, flagBoolean, flagValue, numericFlag, requiredFlag } from "../arguments"
import { operationId, parseDocumentTarget, parseRevisionExpectation, readBoundedInputFile, readJsonInput } from "../helpers"

function readFormat(args: Parameters<CliCommandHandler>[0]["args"]): "json" | "compact" {
  const format = flagValue(args, "format")
  if (format === undefined || format === "json" || format === "compact") return format ?? "json"
  throw new CliInputError("Option '--format' for reads must be 'json' or 'compact'.")
}

export const documentCommands: Readonly<Record<string, CliCommandHandler>> = {
  "documents list": async ({ runtime, actor, args, signal }) => {
    const profile = flagValue(args, "profile")
    const rootPath = flagValue(args, "root")
    if ((profile === undefined) === (rootPath === undefined)) throw new CliInputError("Choose exactly one document scope with '--profile' or '--root'.")
    return runtime.documents.list({
      scope: profile !== undefined ? { kind: "cloud", profile } : { kind: "local", rootPath: rootPath as string },
      ...(flagValue(args, "query") ? { query: flagValue(args, "query") } : {}),
      ...(flagValue(args, "cursor") ? { cursor: flagValue(args, "cursor") } : {}),
      limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }),
      includeTrashed: flagBoolean(args, "include-trashed"),
    }, actor, signal)
  },
  "documents get": async ({ runtime, args, signal }) => runtime.documents.read({
    target: parseDocumentTarget(args),
    format: readFormat(args),
    offset: numericFlag(args, "offset", 0, { min: 0, max: 1_000_000 }),
    limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }),
    maxBytes: numericFlag(args, "max-bytes", 250_000, { min: 1024, max: 2_000_000 }),
    ...(flagValue(args, "revision") ? { expectedRevision: flagValue(args, "revision") } : {}),
  }, signal),
  "documents create": async ({ runtime, actor, args, signal }) => {
    const from = flagValue(args, "from")
    const profile = flagValue(args, "profile")
    const root = flagValue(args, "root")
    const title = flagValue(args, "title") ?? "Untitled document"
    if (!from && flagValue(args, "out")) throw new CliInputError("'--out' requires '--from'. Blank creation generates a unique native file inside '--root' and returns its path.")
    if (profile && flagValue(args, "out")) throw new CliInputError("Cloud creation uses '--profile' and does not accept '--out'.")
    if (from) {
      const destination = profile
        ? { kind: "cloud" as const, profile }
        : flagValue(args, "out")
          ? { kind: "local" as const, path: flagValue(args, "out") as string }
          : null
      if (!destination) throw new CliInputError("Importing into a new local document requires '--out'; cloud creation requires '--profile'.")
      const bytes = await readBoundedInputFile(from, DOCUMENT_POLICY.maxRequestBytes)
      const review = await runtime.imports.preview({
        source: { fileName: basename(from), mimeType: mimeFromName(from), bytes },
        destination,
      }, { signal })
      return runtime.imports.commit({ reviewId: review.reviewId, sourceDigest: review.sourceDigest, operationId: operationId(args), destination }, { signal })
    }
    if ((profile === undefined) === (root === undefined)) throw new CliInputError("Choose exactly one create scope with '--profile' or '--root'.")
    return runtime.documents.create({
      scope: profile ? { kind: "cloud", profile } : { kind: "local", rootPath: root as string },
      operationId: operationId(args),
      title,
    }, actor, signal)
  },
  "documents rename": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.documents.rename({ target, title: requiredFlag(args, "title"), operationId: operationId(args), expectedRevision: parseRevisionExpectation(args, target) }, actor, signal)
  },
  "documents duplicate": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.documents.duplicate({ target, operationId: operationId(args), expectedRevision: parseRevisionExpectation(args, target) }, actor, signal)
  },
  "documents star": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.documents.setStarred({ target, starred: flagBoolean(args, "starred", true), operationId: operationId(args), expectedRevision: parseRevisionExpectation(args, target) }, actor, signal)
  },
  "documents trash": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.documents.trash({ target, operationId: operationId(args), expectedRevision: parseRevisionExpectation(args, target) }, actor, signal)
  },
  "documents restore": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.documents.restore({ target, operationId: operationId(args), expectedRevision: parseRevisionExpectation(args, target) }, actor, signal)
  },
  "documents delete": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    if (!flagBoolean(args, "force")) throw new CliInputError("Permanent deletion requires the explicit '--force' option.")
    return runtime.documents.delete({ target, operationId: operationId(args), expectedRevision: parseRevisionExpectation(args, target) }, actor, signal)
  },
  "document read": async ({ runtime, args, signal }) => runtime.documents.read({
    target: parseDocumentTarget(args),
    format: readFormat(args),
    offset: numericFlag(args, "offset", 0, { min: 0, max: 1_000_000 }),
    limit: numericFlag(args, "limit", 20, { min: 1, max: 100 }),
    maxBytes: numericFlag(args, "max-bytes", 250_000, { min: 1024, max: 2_000_000 }),
  }, signal),
  "document write": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    const markdownPath = requiredFlag(args, "markdown")
    let markdown: string
    try {
      markdown = new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedInputFile(markdownPath, DOCUMENT_POLICY.maxRequestBytes))
    } catch (error) {
      if (error instanceof CliInputError) throw error
      throw new CliInputError(`Input file '${markdownPath}' must be readable UTF-8 Markdown.`)
    }
    const after = flagValue(args, "after")
    const before = flagValue(args, "before")
    const replace = flagValue(args, "replace")
    if ([after, before, replace].filter((value) => value !== undefined).length > 1) throw new CliInputError("Choose at most one of '--after', '--before' and '--replace'.")
    const nodeIds = replace === undefined ? [] : replace.split(",").map((id) => id.trim()).filter(Boolean)
    if (replace !== undefined && !nodeIds.length) throw new CliInputError("Option '--replace' needs a comma-separated list of node IDs.")
    const operation = replace !== undefined
      ? { name: "replaceWithMarkdown", args: { nodeIds, markdown } }
      : { name: "insertMarkdown", args: { markdown, ...(after ? { afterId: after } : {}), ...(before ? { beforeId: before } : {}) } }
    const envelope = OPERATION_ENVELOPE_SCHEMA.parse({
      apiVersion: AGENT_API_VERSION,
      operationId: operationId(args),
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operations: [operation],
    })
    return runtime.operations.apply(envelope, actor, signal)
  },
  "document apply": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    const operations = await readJsonInput(requiredFlag(args, "operations"), DOCUMENT_POLICY.maxRequestBytes)
    const envelope = OPERATION_ENVELOPE_SCHEMA.parse({
      apiVersion: AGENT_API_VERSION,
      operationId: operationId(args),
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operations,
    })
    return runtime.operations.apply(envelope, actor, signal)
  },
  "bibliography import": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    const onConflict = flagValue(args, "on-conflict")
    if (onConflict !== undefined && onConflict !== "skip" && onConflict !== "replace") throw new CliInputError("Option '--on-conflict' must be 'skip' or 'replace'.")
    const bibtexPath = requiredFlag(args, "bibtex")
    let bibtex: string
    try {
      bibtex = new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedInputFile(bibtexPath, DOCUMENT_POLICY.maxRequestBytes))
    } catch (error) {
      if (error instanceof CliInputError) throw error
      throw new CliInputError(`Input file '${bibtexPath}' must be readable UTF-8 BibTeX.`)
    }
    const bibliographyId = flagValue(args, "bibliography-id")
    const envelope = OPERATION_ENVELOPE_SCHEMA.parse({
      apiVersion: AGENT_API_VERSION,
      operationId: operationId(args),
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operations: [{ name: "importBibtex", args: { bibtex, ...(bibliographyId ? { bibliographyId } : {}), ...(onConflict ? { onConflict } : {}) } }],
    })
    return runtime.operations.apply(envelope, actor, signal)
  },
  "document diff": async ({ runtime, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.history.diff({
      target,
      fromSnapshotId: requiredFlag(args, "from-snapshot"),
      ...(flagValue(args, "to-snapshot") ? { toSnapshotId: flagValue(args, "to-snapshot") } : {}),
    }, signal)
  },
  "document undo": async ({ runtime, actor, args, signal }) => {
    const target = parseDocumentTarget(args)
    return runtime.history.undo({
      target,
      expectedRevision: parseRevisionExpectation(args, target),
      operationId: operationId(args),
      steps: numericFlag(args, "steps", 1, { min: 1, max: 50 }),
    }, actor, signal)
  },
  "operation receipt": async ({ runtime, args, signal }) => runtime.operations.receipt({
    target: parseDocumentTarget(args),
    operationId: requiredFlag(args, "operation-id"),
  }, signal),
  check: async ({ runtime, args, signal }) => {
    const target = parseDocumentTarget(args)
    const against = flagValue(args, "against")
    if (against === undefined) {
      if (flagBoolean(args, "no-render")) throw new CliInputError("'--no-render' only applies with '--against'.")
      return runtime.documents.check(target, signal)
    }
    // A built-in spec id, else a JSON file.
    const spec = runtime.documents.formatSpecs().some((item) => item.id === against) ? against : await readJsonInput(against, DOCUMENT_POLICY.maxRequestBytes)
    const report = await runtime.documents.checkAgainst({ target, spec: spec as string, measure: !flagBoolean(args, "no-render") }, signal)
    const errors = report.diagnostics.filter((item) => item.severity === "error").length
    // `ok: false` plus an error code makes the process exit non-zero.
    return report.clean ? report : { ...report, ok: false, error: { code: "DOCUMENT_INVALID", message: `${errors} error${errors === 1 ? "" : "s"}: the document does not meet ${report.spec.name}. Fix them and run the check again.` } }
  },
  "publishing get": async ({ runtime, args, signal }) => {
    const document = await runtime.documents.capture(parseDocumentTarget(args), signal)
    return { target: document.target, revision: document.revision, publishing: document.document.publishing }
  },
  "publishing set": async ({ runtime, actor, args, signal }) => applyMetadata(runtime, actor, args, signal, "setPublishing", "publishing"),
  "variables get": async ({ runtime, args, signal }) => {
    const document = await runtime.documents.capture(parseDocumentTarget(args), signal)
    return { target: document.target, revision: document.revision, variables: document.document.variables }
  },
  "variables set": async ({ runtime, actor, args, signal }) => applyMetadata(runtime, actor, args, signal, "setVariables", "variables"),
}

async function applyMetadata(
  runtime: Parameters<CliCommandHandler>[0]["runtime"],
  actor: Parameters<CliCommandHandler>[0]["actor"],
  args: Parameters<CliCommandHandler>[0]["args"],
  signal: AbortSignal | undefined,
  operationName: "setPublishing" | "setVariables",
  argumentName: "publishing" | "variables",
) {
  const target = parseDocumentTarget(args)
  const value = await readJsonInput(requiredFlag(args, argumentName), DOCUMENT_POLICY.maxRequestBytes)
  const schema = operationName === "setPublishing"
    ? z.object({}).passthrough()
    : z.array(z.object({ key: z.string(), value: z.string() }).strict()).max(200)
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new CliInputError(`The '${argumentName}' file does not match the expected document settings shape.`)
  const envelope = OPERATION_ENVELOPE_SCHEMA.parse({
    apiVersion: AGENT_API_VERSION,
    operationId: operationId(args),
    target,
    expectedRevision: parseRevisionExpectation(args, target),
    operations: [{ name: operationName, args: { [argumentName]: parsed.data } }],
  })
  return runtime.operations.apply(envelope, actor, signal)
}

function basename(filePath: string): string {
  const normalized = filePath.replaceAll("\\", "/")
  return normalized.slice(normalized.lastIndexOf("/") + 1) || "import"
}

function mimeFromName(filePath: string): string {
  const extension = basename(filePath).split(".").at(-1)?.toLowerCase()
  const types: Record<string, string> = {
    md: "text/markdown", markdown: "text/markdown", pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    html: "text/html", htm: "text/html", typ: "text/plain", underleaf: "application/vnd.underleaf.document+json", json: "application/json",
  }
  return extension ? types[extension] ?? "application/octet-stream" : "application/octet-stream"
}
