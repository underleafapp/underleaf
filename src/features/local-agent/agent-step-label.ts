import type { AgentStep } from './local-agent-store';

/** [while running, once done] */
type Label = readonly [string, string];

const TOOL_LABELS: Readonly<Record<string, Label>> = {
  underleaf_apply: ['Editing the document', 'Edited the document'],
  underleaf_asset: ['Updating images', 'Updated images'],
  underleaf_document: ['Managing documents', 'Managed documents'],
  underleaf_history: ['Working with versions', 'Worked with versions'],
  underleaf_run: ['Running a command', 'Ran a command'],
  underleaf_sources: ['Reading your files', 'Read your files'],
  web_search: ['Searching the web', 'Searched the web'],
  file_change: ['Changing files', 'Changed files'],
  file_read: ['Reading a file', 'Read a file'],
};

function readLabel(action: string | undefined): Label {
  if (action === 'document_preview') return ['Previewing the pages', 'Previewed the pages'];
  if (action === 'editor_context') return ['Checking the selection', 'Checked the selection'];
  if (action === 'document_read') return ['Reading the document', 'Read the document'];
  if (action?.startsWith('document_check')) return ['Checking the document', 'Checked the document'];
  if (action?.startsWith('history_')) return ['Looking at versions', 'Looked at versions'];
  return ['Looking things up', 'Looked things up'];
}

/** Only the tool's own name counts (`underleaf_read`, `mcp_underleaf_underleaf_read`), never a path such as `Underleaf/Documents`. */
const TOOL_NAME = /underleaf_(read|apply|asset|document|history|sources|run)\b/i;

/**
 * The tool a step used, from whatever name the agent reported: Claude says
 * `underleaf_read`, Codex the same, and Antigravity a title such as
 * "Run mcp_underleaf_underleaf_read". Anything else is returned as it came.
 */
function toolKey(name: string): string {
  const match = TOOL_NAME.exec(name);
  return match ? `underleaf_${match[1]!.toLowerCase()}` : name;
}

const APPLY_LABELS: Readonly<Record<string, Label>> = {
  comment: ['Writing a comment', 'Left a comment'],
  comment_resolve: ['Resolving a comment', 'Resolved a comment'],
  suggest_change: ['Suggesting an edit', 'Suggested an edit'],
};

const GENERIC: Label = ['Working on it', 'Worked on it'];

function labelFor(step: Pick<AgentStep, 'name' | 'action'>): Label {
  const key = toolKey(step.name);
  if (key === 'underleaf_read') return readLabel(step.action);
  if (key === 'underleaf_sources' && step.action === 'list') return ['Looking through your files', 'Looked through your files'];
  if (key === 'underleaf_apply') return (step.action && APPLY_LABELS[step.action]) || TOOL_LABELS.underleaf_apply!;
  if (key === 'underleaf_document' && step.action === 'export_pdf') return ['Exporting the PDF', 'Exported the PDF'];
  return TOOL_LABELS[key] ?? GENERIC;
}

/** A plain-language line for one step the agent took. Tool names and commands never show. */
export function agentStepLabel(step: AgentStep): string {
  const running = step.status === 'running';
  const label: Label = step.name === 'shell' ? ['Running a command', 'Ran a command'] : labelFor(step);
  // A failed call did not do what it says: "Tried editing the document", never "Edited the document".
  if (step.status === 'failed') return `Tried ${label[0].charAt(0).toLowerCase()}${label[0].slice(1)}`;
  return running ? `${label[0]}…` : label[1];
}

/** Errors worded for the agent, about the shape of its call. The person can do nothing with them. */
const CALL_ERROR = /^(Invalid (input|option|UUID)|Unrecognized key|Too (small|big)|The tool input|The operations arrived|An earlier operation|expectedRevision)/;

/** Why a step failed, for the person: the agent's own call mistakes in plain words, any other reason as given. */
export function agentStepFailure(error: string): string {
  return CALL_ERROR.test(error) ? 'The assistant sent something Underleaf could not use, so nothing was changed.' : error;
}

/** What kind of step it is, for its icon. */
export type AgentStepKind = 'read' | 'edit' | 'check' | 'render' | 'image' | 'history' | 'search' | 'shell' | 'file' | 'other';

export function agentStepKind(step: Pick<AgentStep, 'name' | 'action'>): AgentStepKind {
  switch (toolKey(step.name)) {
    case 'underleaf_apply': return 'edit';
    case 'underleaf_asset': return 'image';
    case 'underleaf_history': return 'history';
    case 'underleaf_document': return step.action === 'export_pdf' ? 'render' : 'read';
    case 'file_change':
    case 'file_read': return 'file';
    case 'underleaf_sources': return 'read';
    case 'web_search': return 'search';
    case 'shell':
    case 'underleaf_run': return 'shell';
    case 'underleaf_read':
      if (step.action?.startsWith('document_check')) return 'check';
      if (step.action?.startsWith('history_')) return 'history';
      return 'read';
    default: return 'other';
  }
}

/** What a step was for, so a comment left after a failed edit does not count as that edit made good. */
const stepAim = (step: AgentStep): string => {
  const key = toolKey(step.name);
  return key === 'underleaf_apply' && step.action && APPLY_LABELS[step.action] ? `${key} ${step.action}` : key;
};

/**
 * Steps that failed and were never made good. Agents often try a call, get an error (a stale revision, an
 * invalid argument) and make the same call again successfully; that run did not fail, so a failure followed by a
 * finished step of the same tool and aim is not counted.
 */
export function unrecoveredFailures(steps: readonly AgentStep[]): AgentStep[] {
  return steps.filter((step, index) => step.status === 'failed' && !steps.slice(index + 1).some((later) => later.status === 'done' && stepAim(later) === stepAim(step)));
}
