import { useLayoutEffect, useState, type ReactNode } from 'react';
import { FileTextIcon, GearSixIcon, PlusIcon, TrashIcon } from '@underleaf/document-export/product-icons';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { SettingGroup, SettingRow } from '@/components/ui/inspector';
import { Kbd } from '@/components/ui/kbd';
import { EmptyState, PanelHeader, SidebarItem } from '@/components/ui/panel';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SearchField } from '@/components/ui/search-field';
import { Segmented } from '@/components/ui/segmented';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Swatch } from '@/components/ui/swatch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { UpdateProgressBar, UpdateProgressRing } from '@/features/app-update/update-progress';
import { Chipi } from '@/features/chipi/chipi';
import { AgentWelcome } from '@/features/local-agent/agent-welcome';
import { ChoicePreview, SpeechBubble } from '@/features/onboarding/welcome-scene';
import { DocumentTab } from '@/features/page-settings/document-tab';
import { ACCENTS, type AccentId } from '@/lib/app-accent';
import { cn } from '@/lib/utils';

const sections = ['Inspector', 'Controls', 'Overlays', 'Agent', 'Library', 'Onboarding', 'Foundations'] as const;
type Section = typeof sections[number];

function Sample({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-3 border-b border-line py-5 last:border-0">
    <h2 className="text-ui font-semibold">{title}</h2>
    <div className="flex flex-wrap items-center gap-3">{children}</div>
  </section>;
}

function Controls({ title }: { title: string }) {
  const [on, setOn] = useState(true);
  return <>
    <Sample title="Actions">
      <Button variant="brand" onClick={() => toast.success('Document created')}><PlusIcon />New document</Button>
      <Button onClick={() => setOn(!on)}>Apply</Button>
      <Button variant="outline" onClick={() => setOn(false)}>Cancel</Button>
      <Button variant="secondary" disabled>Unavailable</Button>
      <Button variant="destructive" onClick={() => toast('Moved to Trash')}><TrashIcon />Delete</Button>
      <IconButton aria-label="Settings" tooltip="Settings" aria-pressed={on} onClick={() => setOn(!on)}><GearSixIcon /></IconButton>
    </Sample>
    <Sample title="Control heights">
      {(['xs', 'sm', 'default', 'lg'] as const).map((size, i) =>
        <Button size={size} variant="outline" key={size} onClick={() => setOn(!on)}>{24 + i * 4} px</Button>)}
    </Sample>
    <Sample title="Fields">
      <SearchField aria-label="Search documents" />
      <Input aria-label="Title" defaultValue={title} key={title} />
      <Input aria-label="Invalid field" aria-invalid defaultValue="Invalid value" />
      <Textarea aria-label="Summary" placeholder="Add a summary" />
    </Sample>
    <SettingGroup>
      <SettingRow title={title} hint="Show in the document outline">
        <Switch checked={on} aria-label="Show in outline" onCheckedChange={setOn} />
      </SettingRow>
      <SettingRow title="Include in export"><Checkbox checked={on} ariaLabel="Include in export" onCheckedChange={setOn} /></SettingRow>
    </SettingGroup>
    <Sample title="Feedback">
      <Spinner /><Button loading>Saving</Button><Badge variant="secondary">Draft</Badge><Kbd>⌘ K</Kbd>
      <UpdateProgressRing fraction={0.65} /><UpdateProgressBar className="w-32" fraction={0.65} />
    </Sample>
  </>;
}

function Overlays() {
  const [pages, setPages] = useState(true);
  return <Sample title="Menus and dialogs">
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>File</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => toast('Copy created')}>Duplicate</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => toast('Moved to Trash')}>Move to Trash</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>View</PopoverTrigger>
      <PopoverContent><SettingRow title="Show pages" wide><Switch checked={pages} aria-label="Show pages" onCheckedChange={setPages} /></SettingRow></PopoverContent>
    </Popover>
    <Dialog>
      <DialogTrigger render={<Button />}>Export</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Export a copy</DialogTitle><DialogDescription>Preview the export controls.</DialogDescription></DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
          <DialogClose render={<Button variant="brand" />} onClick={() => toast('Export preview closed')}>Done</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </Sample>;
}

function Foundations() {
  return <>
    <Sample title="Ink, accent and fills">
      {['foreground', 'muted-foreground', 'brand', 'destructive', 'line', 'fill-hover', 'fill-pressed', 'fill-selected'].map(name =>
        <div key={name} className="w-28 text-xs"><div className="mb-1 h-10 rounded-md ring-1 ring-line" style={{ background: `var(--${name})` }} />{name}</div>)}
    </Sample>
    <Sample title="Type">
      <div className="space-y-2"><p className="font-title text-2xl">The shape of a river</p>
        <p className="text-sm font-semibold">Document settings</p><p className="text-ui">Page numbers</p>
        <p className="text-xs text-muted-foreground">Start on the second page</p><p className="text-2xs text-muted-foreground">Edited yesterday</p></div>
    </Sample>
    <Sample title="Spacing">
      {[2, 4, 6, 8, 12, 16, 20, 24, 32].map(px => <div className="text-center text-xs tabular-nums" key={px}><div className="mx-auto mb-2 h-6 bg-brand" style={{ width: px }} />{px}</div>)}
    </Sample>
    <Sample title="Edges and elevation">
      <div className="surface-group p-4">Group</div><div className="surface-inset p-4">Inset</div>
      <div className="native-toolbar flex max-w-full flex-wrap">
        {['Text', 'Lists', 'Insert', 'More', 'Ask Chipi'].map(label => <Button key={label} variant="ghost" size="sm">{label}</Button>)}
      </div>
      <div className="native-menu">
        <div className="native-menu-row flex items-center" data-highlighted="">Undo <span data-menu-hint>⌘Z</span></div>
        <div className="native-menu-row flex items-center">Redo</div>
      </div>
      <div className="ul-sheet bg-background p-3 text-foreground">Light paper <Button size="sm" variant="brand">Keep</Button></div>
      <div className="ul-sheet bg-background p-3 text-foreground" data-dark-paper="">Dark paper <Button size="sm" variant="brand">Keep</Button></div>
      <div className="surface-floating p-4">Popover</div><div className="surface-panel p-4">Dialog</div>
    </Sample>
    <Sample title="Chipi">
      {(['idle', 'happy', 'curious', 'thinking', 'wave', 'sleepy'] as const).map(mood =>
        <Chipi key={mood} label={mood} mood={mood} tone="brand" size={40} />)}
    </Sample>
  </>;
}

function Preview({ section, title }: { section: Section; title: string }) {
  const [prompt, setPrompt] = useState('');
  const [theme, setTheme] = useState('system');
  switch (section) {
    case 'Inspector': return <div className="mx-auto max-w-[380px]">
      <Tabs defaultValue="document">
        <TabsList className="mx-3 flex-none self-stretch w-auto">
          <TabsTrigger value="agent">Agent</TabsTrigger><TabsTrigger value="document">Document</TabsTrigger>
        </TabsList>
        <TabsContent value="document"><DocumentTab /></TabsContent>
        <TabsContent value="agent"><Preview section="Agent" title={title} /></TabsContent>
      </Tabs>
    </div>;
    case 'Controls': return <Controls title={title} />;
    case 'Overlays': return <Overlays />;
    case 'Foundations': return <Foundations />;
    case 'Agent': return <div className="mx-auto max-w-[380px]">
      <AgentWelcome hasSelection={false} onPick={setPrompt} />
      <Textarea aria-label="Draft prompt" placeholder="Ask for an edit…" value={prompt} onChange={e => setPrompt(e.target.value)} />
    </div>;
    case 'Library': return <>
      <PanelHeader title={title}><SearchField aria-label="Search library" className="w-36" /></PanelHeader>
      <EmptyState icon={<FileTextIcon className="size-7 text-muted-foreground" />} title="No documents yet">
        <Button className="mt-4" size="sm" variant="brand" onClick={() => toast('Document preview')}>New document</Button>
      </EmptyState>
    </>;
    case 'Onboarding': return <div className="mx-auto max-w-sm space-y-4 py-8">
      <Chipi size={68} mood="wave" tone="brand" />
      <SpeechBubble title="Choose a look" line="You can change it later in Settings." tail={false} />
      <div className="h-32"><ChoicePreview theme={theme as 'light' | 'dark' | 'system'} /></div>
      <Segmented label="Theme choice" value={theme} onChange={setTheme} options={['light','dark','system'].map(value => ({ value, label: value }))} />
    </div>;
  }
}

export default function Playground() {
  const [section, setSection] = useState<Section>('Inspector');
  const [dark, setDark] = useState(false);
  const [accent, setAccent] = useState<AccentId>('orange');
  const [platform, setPlatform] = useState('mac');
  const [narrow, setNarrow] = useState(false);
  const [long, setLong] = useState(false);
  // Portals share the preview theme. Never write the person's saved preferences.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const classes = ['desktop-app', 'dark', 'os-win'].map(name => [name, root.classList.contains(name)] as const);
    const original = root.dataset.accent;
    root.classList.add('desktop-app');
    root.classList.toggle('dark', dark);
    root.classList.toggle('os-win', platform === 'win');
    if (accent === 'orange') delete root.dataset.accent;
    else root.dataset.accent = accent;
    return () => {
      for (const [name, enabled] of classes) root.classList.toggle(name, enabled);
      if (original === undefined) delete root.dataset.accent;
      else root.dataset.accent = original;
    };
  }, [accent, dark, platform]);
  return <TooltipProvider>
    <div className="flex h-dvh flex-col bg-desk text-ui text-foreground md:flex-row">
      <nav aria-label="Design system" className="flex shrink-0 gap-1 overflow-auto p-3 md:w-52 md:flex-col">
        <h1 className="hidden px-2 pb-4 pt-2 font-title text-xl md:block">Underleaf Design</h1>
        {sections.map(name => <SidebarItem key={name} aria-current={section === name ? 'page' : undefined} onClick={() => setSection(name)}>{name}</SidebarItem>)}
      </nav>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <header className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-3">
          <span className="text-xs text-muted-foreground">Platform preview uses local fonts</span>
          <Segmented label="Platform" className="w-56" value={platform} onChange={setPlatform}
            options={[{ value: 'mac', label: 'macOS' }, { value: 'win', label: 'Windows' }, { value: 'linux', label: 'Linux' }]} />
          <div role="radiogroup" aria-label="Accent" className="flex gap-2">{ACCENTS.map(option =>
            <Swatch key={option.id} color={option.swatch} aria-label={option.label} aria-checked={accent === option.id} onClick={() => setAccent(option.id)} />)}</div>
          <Button size="xs" variant="ghost" aria-pressed={dark} onClick={() => setDark(!dark)}>Dark</Button>
          <Button size="xs" variant="ghost" aria-pressed={narrow} onClick={() => setNarrow(!narrow)}>Narrow</Button>
          <Button size="xs" variant="ghost" aria-pressed={long} onClick={() => setLong(!long)}>Long labels</Button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto" key={section}>
          <div className={cn('mx-auto py-5', narrow ? 'max-w-[300px]' : 'max-w-2xl px-4')}>
            <Preview section={section} title={long ? 'Notes from the field trip to the southern end of the river valley' : 'Field notes'} />
          </div>
        </div>
      </main>
    </div><Toaster />
  </TooltipProvider>;
}
