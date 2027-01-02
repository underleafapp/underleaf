import { beforeEach, describe, expect, it } from 'vitest';

import { QUESTS, currentQuest, measureDocument, questsFor, type TourSnapshot } from './quests';
import { TOUR_STORAGE_KEY, useTourStore } from './tour-store';
import { lineRuns, outermostBlock, pickRun, visibleBox } from './tour-spotlight';

const base: TourSnapshot = {
  title: 'Untitled',
  textLength: 0,
  boldCount: 0,
  headingCount: 0,
  codeCount: 0,
  publishingKey: '{}',
  commandMenuOpen: false,
  panelOpen: false,
  panelTab: 'format',
  exportOpen: false,
  agentComposerFocused: false,
  agentComposerUsable: true,
};
const quest = (id: string) => QUESTS.find((candidate) => candidate.id === id)!;

describe('measureDocument', () => {
  it('counts text, bold runs, headings and code blocks anywhere in the tree', () => {
    expect(measureDocument([
      { type: 'h1', children: [{ text: 'Title' }] },
      { type: 'p', children: [{ text: 'Hello ' }, { text: 'world', bold: true }, { type: 'inline_equation', texExpression: 'x', children: [{ text: '' }] }] },
      { type: 'blockquote', children: [{ type: 'h2', children: [{ text: '  ' , bold: true }] }] },
      { type: 'code_block', lang: 'python', children: [{ type: 'code_line', children: [{ text: 'x=1' }] }] },
    ])).toEqual({ textLength: 18, boldCount: 5, headingCount: 2, codeCount: 1 });
  });

  it('ignores junk', () => {
    expect(measureDocument([null, 3, { children: 'nope' }])).toEqual({ textLength: 0, boldCount: 0, headingCount: 0, codeCount: 0 });
  });
});

describe('quests', () => {
  it('needs a real new name', () => {
    const name = quest('name');
    expect(name.done({ ...base, title: 'Untitled document' }, base)).toBe(false);
    expect(name.done({ ...base, title: '  ' }, base)).toBe(false);
    expect(name.done({ ...base, title: 'Moon base plans' }, base)).toBe(true);
    expect(name.done({ ...base, title: 'Same' }, { ...base, title: 'Same' })).toBe(false);
  });

  it('only counts what was added after the quest began', () => {
    const start = { ...base, textLength: 400, boldCount: 3, headingCount: 2, codeCount: 1 };
    expect(quest('write').done({ ...start, textLength: 405 }, start)).toBe(false);
    expect(quest('write').done({ ...start, textLength: 412 }, start)).toBe(true);
    expect(quest('bold').done(start, start)).toBe(false);
    expect(quest('bold').done({ ...start, boldCount: 4 }, start)).toBe(true);
    expect(quest('heading').done({ ...start, headingCount: 3 }, start)).toBe(true);
    expect(quest('code').done({ ...start, codeCount: 2 }, start)).toBe(true);
  });

  it('notices a new look, the agent tab, the palette and export', () => {
    expect(quest('style').done({ ...base, publishingKey: '{"accent":"red"}' }, base)).toBe(true);
    expect(quest('palette').done({ ...base, commandMenuOpen: true }, base)).toBe(true);
    expect(quest('export').done({ ...base, exportOpen: true }, base)).toBe(true);
  });

  it('walks the panel quests from the panel button to the tab to the panel', () => {
    const style = quest('style');
    expect(style.target(base)).toBe('[aria-label="Sidebar"]');
    expect(style.target({ ...base, panelOpen: true, panelTab: 'info' })).toBe('[data-tour="panel-tab-format"]');
    expect(style.target({ ...base, panelOpen: true })).toBe('[aria-label="Document panel"]');
  });

  it('keeps Chipi and PDF preview in the desktop tour and finishes the browser tour after the palette', () => {
    const browser = questsFor('browser');
    const app = questsFor('app');
    const finished = ['name', 'write', 'bold', 'heading', 'code', 'style', 'palette'];
    expect(currentQuest(browser, finished)).toBeUndefined();
    expect(currentQuest(app, finished)?.id).toBe('agent');
    expect(currentQuest(app, [...finished, 'agent'])?.id).toBe('export');
  });

  it('moves to the first quest not finished', () => {
    const quests = questsFor('app');
    expect(currentQuest(quests, [])?.id).toBe('name');
    expect(currentQuest(quests, ['name', 'bold'])?.id).toBe('write');
    expect(currentQuest(quests, quests.map((candidate) => candidate.id))).toBeUndefined();
  });
});

describe('the Agent quest', () => {
  const agent = quest('agent');
  const onAgent = { ...base, panelOpen: true, panelTab: 'agent' };

  it('needs a click into the message box, even when the panel was already on Agent', () => {
    expect(agent.done(onAgent, base)).toBe(false);
    expect(agent.done(onAgent, onAgent)).toBe(false);
    expect(agent.done({ ...onAgent, agentComposerFocused: true }, onAgent)).toBe(true);
    expect(agent.done({ ...onAgent, agentComposerFocused: true }, { ...onAgent, agentComposerFocused: true })).toBe(false);
    expect(agent.done({ ...base, panelTab: 'agent', agentComposerFocused: true }, base)).toBe(false);
  });

  it('counts opening the tab when no assistant is installed and the box is disabled', () => {
    const disabled = { agentComposerUsable: false };
    expect(agent.done({ ...onAgent, ...disabled }, { ...base, ...disabled })).toBe(true);
    expect(agent.done({ ...onAgent, ...disabled }, { ...onAgent, ...disabled })).toBe(false);
  });

  it('points at the panel button, then the tab, then the message box', () => {
    expect(agent.target(base)).toBe('[aria-label="Sidebar"]');
    expect(agent.target({ ...base, panelOpen: true })).toBe('[data-tour="panel-tab-agent"]');
    expect(agent.target(onAgent)).toContain('textarea');
  });
});

describe('a paragraph broken across pages', () => {
  const lines = [{ top: 100, bottom: 120 }, { top: 120, bottom: 140 }, { top: 140, bottom: 160 }, { top: 400, bottom: 420 }, { top: 420, bottom: 440 }, { top: 300, bottom: 300 }];
  const runs = lineRuns(lines);

  it('splits its lines at the page gap', () => {
    expect(runs).toEqual([{ top: 100, bottom: 160 }, { top: 400, bottom: 440 }]);
  });

  it('lights the part with the caret, else the last part above the toolbar', () => {
    expect(pickRun(runs, 430, 800)).toEqual({ top: 400, bottom: 440 });
    expect(pickRun(runs, 110, 800)).toEqual({ top: 100, bottom: 160 });
    expect(pickRun(runs, null, 800)).toEqual({ top: 400, bottom: 440 });
    expect(pickRun(runs, null, 300)).toEqual({ top: 100, bottom: 160 });
    expect(pickRun([], null, 300)).toBeUndefined();
  });
});

describe('outermostBlock', () => {
  it('climbs from the caret to the top-level block, staying inside the editor', () => {
    document.body.innerHTML = `
      <div id="editor"><div data-block-id="table"><div data-block-id="cell"><span id="caret">x</span></div></div><p id="loose">y</p></div>
      <div data-block-id="outside"><span id="away">z</span></div>`;
    const editor = document.getElementById('editor')!;
    expect(outermostBlock(document.getElementById('caret')!.firstChild, editor)?.getAttribute('data-block-id')).toBe('table');
    expect(outermostBlock(document.getElementById('loose'), editor)).toBeNull();
    expect(outermostBlock(document.getElementById('away'), editor)).toBeNull();
    expect(outermostBlock(null, editor)).toBeNull();
  });
});

describe('on a busy document', () => {
  const paragraph = (...leaves: Array<{ text: string; bold?: boolean }>) => ({ type: 'p', children: leaves });
  const busy = [
    { type: 'h1', children: [{ text: 'Report' }] },
    paragraph({ text: 'Already ' }, { text: 'bold', bold: true }, { text: ' text here.' }),
    { type: 'code_block', children: [{ type: 'code_line', children: [{ text: 'x = 1' }] }] },
  ];
  const snap = (children: unknown[], extra: Partial<TourSnapshot> = {}): TourSnapshot => ({ ...base, title: 'Report', ...measureDocument(children), ...extra });
  const start = snap(busy);

  it('counts nothing the document already held', () => {
    for (const id of ['name', 'write', 'bold', 'heading', 'code', 'style', 'palette', 'export']) {
      expect(quest(id).done(start, start), id).toBe(false);
    }
  });

  it('sees a word bolded right next to bold text, which merges into one run', () => {
    const after = snap([busy[0], paragraph({ text: 'Already ' }, { text: 'bold text', bold: true }, { text: ' here.' }), busy[2]]);
    expect(after.textLength).toBe(start.textLength);
    expect(quest('bold').done(after, start)).toBe(true);
  });

  it('sees a paragraph turned into a heading and a second code block', () => {
    const turned = snap([busy[0], { type: 'h2', children: busy[1]!.children }, busy[2]]);
    expect(quest('heading').done(turned, start)).toBe(true);
    expect(quest('code').done(snap([...busy, busy[2]!]), start)).toBe(true);
  });

  it('needs a different, real name when the document already has one', () => {
    expect(quest('name').done(snap(busy, { title: 'Report' }), start)).toBe(false);
    expect(quest('name').done(snap(busy, { title: 'Untitled' }), start)).toBe(false);
    expect(quest('name').done(snap(busy, { title: 'Final report' }), start)).toBe(true);
  });
});

describe('useTourStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useTourStore.setState({ status: 'unseen', finished: [] });
  });

  it('starts fresh, records finished quests once and remembers them', () => {
    const tour = useTourStore.getState();
    tour.start();
    tour.finish('name');
    tour.finish('name');
    expect(useTourStore.getState()).toMatchObject({ status: 'active', finished: ['name'] });
    expect(JSON.parse(localStorage.getItem(TOUR_STORAGE_KEY)!)).toEqual({ status: 'active', finished: ['name'] });
    tour.pause();
    expect(useTourStore.getState().status).toBe('paused');
    const run = useTourStore.getState().run;
    tour.start();
    expect(useTourStore.getState().finished).toEqual([]);
    expect(useTourStore.getState().run).toBe(run + 1);
  });
});

describe('visibleBox', () => {
  const viewport = { width: 1000, height: 800 };
  it('pads the box and clips it to the window', () => {
    expect(visibleBox({ top: 100, left: 100, right: 200, bottom: 140 }, viewport)).toEqual({ top: 94, left: 94, width: 112, height: 52 });
    expect(visibleBox({ top: -500, left: 0, right: 1200, bottom: 2000 }, viewport)).toEqual({ top: 4, left: 4, width: 992, height: 792 });
  });
  it('is null for something scrolled out of view', () => {
    expect(visibleBox({ top: 900, left: 10, right: 50, bottom: 950 }, viewport)).toBeNull();
  });
});
