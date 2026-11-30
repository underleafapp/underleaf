import type { AgentStep } from './local-agent-store';

/** [while running, once done] */
type Label = readonly [string, string];

const TOOL_LABELS: Readonly<Record<string, Label>> = {
  underleaf_apply: ['Editing the document', 'Edited the document'],
  underleaf_render: ['Rendering the PDF', 'Rendered the PDF'],
  underleaf_asset: ['Updating images', 'Updated images'],
  underleaf_document: ['Managing documents', 'Managed documents'],
  underleaf_import: ['Importing a file', 'Imported a file'],
  underleaf_template: ['Applying a template', 'Applied a template'],
  underleaf_history: ['Working with versions', 'Worked with versions'],
  underleaf_job: ['Checking a render', 'Checked a render'],
  web_search: ['Searching the web', 'Searched the web'],
  file_change: ['Changing files', 'Tried to change files'],
};

function readLabel(action: string | undefined): Label {
  if (action === 'document_read') return ['Reading the document', 'Read the document'];
  if (action?.startsWith('document_check')) return ['Checking the document', 'Checked the document'];
  if (action?.startsWith('history_')) return ['Looking at versions', 'Looked at versions'];
  return ['Looking things up', 'Looked things up'];
}

/** A plain-language line for one step the agent took. */
export function agentStepLabel(step: AgentStep): string {
  const running = step.status === 'running';
  if (step.name === 'shell') return `${running ? 'Running' : 'Ran'} ${step.action ?? 'a command'}`;
  const label = step.name === 'underleaf_read' ? readLabel(step.action) : TOOL_LABELS[step.name];
  if (!label) return step.action ? `${step.name} · ${step.action}` : step.name;
  return running ? `${label[0]}…` : label[1];
}

/** What kind of step it is, for its icon. */
export type AgentStepKind = 'read' | 'edit' | 'check' | 'render' | 'image' | 'history' | 'search' | 'shell' | 'file' | 'other';

export function agentStepKind(step: Pick<AgentStep, 'name' | 'action'>): AgentStepKind {
  switch (step.name) {
    case 'underleaf_apply': return 'edit';
    case 'underleaf_render':
    case 'underleaf_job': return 'render';
    case 'underleaf_asset': return 'image';
    case 'underleaf_history': return 'history';
    case 'underleaf_document':
    case 'underleaf_import':
    case 'underleaf_template':
    case 'file_change': return 'file';
    case 'web_search': return 'search';
    case 'shell': return 'shell';
    case 'underleaf_read':
      if (step.action?.startsWith('document_check')) return 'check';
      if (step.action?.startsWith('history_')) return 'history';
      return 'read';
    default: return 'other';
  }
}
