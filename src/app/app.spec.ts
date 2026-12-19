import { CODEX_RUNS, CodexClient, CodexRun } from "./core/codex-runs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { provideZonelessChangeDetection, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { App } from "./app";
import { AUTH, type AccountAuth } from "./core/auth";
import { AI_CONNECTIONS } from './core/connections';
import { REPOSITORY, Repository } from "./core/repository";
import { Item, ItemDraft } from "./core/models";
import { ItemPanel } from "./ui/item-panel";
import { By } from "@angular/platform-browser";
import { InteractivityChecker } from "@angular/cdk/a11y";
import { CdkDrag, CdkDropList } from "@angular/cdk/drag-drop";
import { PanelState, readPanelState, writePanelState } from './core/panel-state';
import { CardReferences } from './ui/card-references';
import { installNativeDialogStub } from '../testing/native-dialog';

installNativeDialogStub();

if (!HTMLElement.prototype.scrollTo) {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    value(this: HTMLElement, options: ScrollToOptions) {
      this.scrollLeft = options.left ?? this.scrollLeft;
      this.scrollTop = options.top ?? this.scrollTop;
    },
  });
}
if (!HTMLElement.prototype.scrollIntoView) {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value() {} });
}
// jsdom has no layout, but ProseMirror reads range geometry when scrolling to the caret.
if (!Range.prototype.getClientRects) {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
}
if (!Range.prototype.getBoundingClientRect) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
}

function stubMatchMedia(reducedMotion: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
    media: query,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}

beforeEach(() => {
  stubMatchMedia(true);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
});

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.removeItem("devpilot-sidebar-collapsed");
  localStorage.removeItem("devpilot-collapsed-lanes");
  localStorage.removeItem('devpilot-story-sections');
  localStorage.removeItem('devpilot-panels:u1');
  localStorage.removeItem('devpilot-panels:u2');
  localStorage.removeItem('devpilot-display-name:hosted:u1');
  localStorage.removeItem('devpilot-display-name:local:u1');
});
const item: Item = {
  id: "i1",
  project_id: "p1",
  title: "Idea",
  description: "",
  type: "idea",
  priority: "medium",
  status: "ideas",
  archived_at: null,
  created_at: "2026-11-11",
  updated_at: "2026-11-11",
};
async function setup(overrides: Partial<Repository> = {}, codex?: CodexClient, waitForLoad = true, local = false) {
  const user = signal<{ id: string; email: string } | null>({ id: "u1", email: local ? "local-user" : "test@example.invalid" });
  const displayNames = new Map<string, string>();
  const auth = {
    user, local, ready: signal(true), recovery: signal(false),
    readDisplayName: async accountId => ({ name: displayNames.get(accountId) ?? null, readOnly: false }),
    writeDisplayName: async (accountId, name, importOnly) => {
      if (!importOnly || !displayNames.has(accountId)) displayNames.set(accountId, name);
      return { name: displayNames.get(accountId) ?? null, readOnly: false };
    },
  } satisfies Pick<AccountAuth, 'user' | 'local' | 'ready' | 'recovery' | 'readDisplayName' | 'writeDisplayName'>;
  const repo = {
    projects: async () => [
      { id: "p1", owner_id: "u1", name: "DevPilot", created_at: "" },
    ],
    items: async () => [item],
    notes: async () => [],
    ...overrides,
  };
  await TestBed.configureTestingModule({
    imports: [App],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AUTH, useValue: auth },
      { provide: REPOSITORY, useValue: repo },
      { provide: AI_CONNECTIONS, useValue: { list: async () => [], serverUrl: async () => 'http://localhost/mcp' } },
      ...(codex ? [{ provide: CODEX_RUNS, useValue: codex }] : []),
      {
        provide: InteractivityChecker,
        useValue: { isFocusable: () => true, isTabbable: () => true },
      },
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(App);
  const workspaceLoads = vi.spyOn(fixture.componentInstance, 'loadWorkspace');
  fixture.detectChanges();
  await fixture.whenStable();
  const waitForWorkspace = async () => {
    await fixture.whenStable();
    await workspaceLoads.mock.results.at(-1)?.value;
    await fixture.whenStable();
  };
  const waitForReference = async () => {
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.referenceNavigating()).toBe(false));
    await fixture.whenStable();
  };
  if (waitForLoad) await waitForWorkspace();
  return { fixture, user, app: fixture.componentInstance, waitForWorkspace, waitForReference };
}

async function openNoteActions(note: HTMLElement): Promise<HTMLButtonElement[]> {
  note.querySelector<HTMLButtonElement>('[aria-label="Note actions"]')!.click();
  return vi.waitFor(() => {
    const menu = document.querySelector('.note-menu');
    expect(menu).not.toBeNull();
    return Array.from(menu!.querySelectorAll<HTMLButtonElement>('button'));
  });
}

describe('My profile', () => {
  it.each([
    { local: false, label: 'Email address', identity: 'test@example.invalid' },
    { local: true, label: 'Username', identity: 'local-user' },
  ])('edits the display name without changing the read-only $label', async ({ local, label, identity }) => {
    const { fixture, user } = await setup({}, undefined, true, local);
    const host = fixture.nativeElement as HTMLElement;
    const account = host.querySelector<HTMLButtonElement>('#account-trigger')!;
    const openProfile = async () => {
      account.click();
      await fixture.whenStable();
      const actions = Array.from(host.querySelectorAll<HTMLButtonElement>('#account-menu [role="menuitem"]'));
      actions.find(action => action.textContent?.trim() === 'View profile')!.click();
      await fixture.whenStable();
    };

    await openProfile();
    const details = host.querySelector('dp-profile-details')!;
    expect(host.querySelector('.sidebar.show-settings h1')?.textContent?.trim()).toBe('My profile');
    expect(host.querySelector('main.settings-workspace')?.contains(details)).toBe(true);
    const signIn = details.querySelector('.sign-in-details')!;
    expect(signIn.querySelector('dt')?.textContent?.trim()).toBe(label);
    expect(signIn.querySelector('dd')?.textContent?.trim()).toBe(identity);
    expect(signIn.querySelector('input, textarea, [contenteditable]')).toBeNull();

    const profileName = () => host.querySelector('.current-display-name')?.textContent?.trim();
    const field = () => host.querySelector<HTMLInputElement>('input[name="displayName"]');
    const accountLabel = () => account.querySelector('strong')?.textContent?.trim();
    const startEditing = async () => {
      const edit = await vi.waitFor(() => {
        const button = host.querySelector<HTMLButtonElement>('[aria-label="Edit display name"]');
        expect(button).not.toBeNull();
        return button!;
      });
      edit.click();
      await fixture.whenStable();
    };
    const saveName = async (value: string) => {
      const name = field()!;
      name.value = value;
      name.dispatchEvent(new Event('input'));
      name.form!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await fixture.whenStable();
    };
    const originalName = local ? 'local-user' : 'test';
    expect(profileName()).toBe(originalName);
    expect(field()).toBeNull();
    await startEditing();
    expect(field()?.value).toBe(originalName);
    for (const invalid of ['', '   ']) {
      await saveName(invalid);
      expect(field()?.getAttribute('aria-invalid')).toBe('true');
      expect(accountLabel()).toBe(originalName);
    }
    await saveName('  Alex Quinn  ');
    expect(accountLabel()).toBe('Alex Quinn');
    expect(profileName()).toBe('Alex Quinn');
    expect(field()).toBeNull();
    expect(signIn.querySelector('dd')?.textContent?.trim()).toBe(identity);

    host.querySelector<HTMLButtonElement>('#settings-back')!.click();
    await fixture.whenStable();
    expect(host.querySelector('dp-profile-details')).toBeNull();
    expect(host.querySelector('.sidebar.show-settings')).toBeNull();
    expect(host.querySelector<HTMLElement>('.project-view')?.hidden).toBe(false);

    await openProfile();
    expect(profileName()).toBe('Alex Quinn');
    await startEditing();
    expect(field()?.value).toBe('Alex Quinn');
    field()!.value = 'Unsaved name';
    field()!.form!.querySelector<HTMLButtonElement>('button[type="button"]')!.click();
    await fixture.whenStable();
    expect(profileName()).toBe('Alex Quinn');

    user.set({ id: 'u2', email: 'other@example.invalid' });
    await fixture.whenStable();
    expect(accountLabel()).toBe('other');

    user.set(null);
    await fixture.whenStable();
    expect(host.querySelector('dp-profile-details')).toBeNull();
    expect(host.querySelector('#account-trigger')).toBeNull();
  });
});

describe('story panel Escape dismissal', () => {
  it.each([
    { field: 'new story description', existing: false, checklist: false },
    { field: 'new story checklist', existing: false, checklist: true },
    { field: 'existing story checklist', existing: true, checklist: true },
  ])('keeps the $field draft on Escape', async ({ existing, checklist }) => {
    const story = { ...item, acceptance_criteria: [{ text: 'Saved criterion', completed: false }] };
    const { fixture, app } = await setup({ items: async () => [story] });
    app.openItem(existing ? story : null);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    if (checklist) {
      const details = fixture.nativeElement.querySelector('.acceptance-section') as HTMLDetailsElement;
      details.open = true;
      panel.editingCriteria.set(true);
      if (!existing) panel.addCriterion();
      await fixture.whenStable();
    }

    const field = fixture.nativeElement.querySelector(checklist ? '.criterion-editor' : '.description-editor') as HTMLElement;
    const source = field.querySelector('textarea')!;
    source.value = 'Draft text';
    source.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    const editor = field.querySelector<HTMLElement>('.rich-markdown-input')!;
    editor.focus();
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
    await fixture.whenStable();

    expect(app.panel()).not.toBeNull();
    expect(panel.confirmation()).toBeNull();
    expect(document.activeElement).toBe(panel.referenceSheet());
    expect(panel.editingCriteria()).toBe(checklist);
    expect(checklist ? panel.draft.acceptance_criteria?.[0]?.text : panel.draft.description).toBe('Draft text');
    if (existing) expect(app.store.items()[0].acceptance_criteria?.[0]?.text).toBe('Saved criterion');
  });

  it.each([false, true])('keeps the note draft on Escape (editing an existing note: %s)', async editing => {
    const note = { id: 'n1', item_id: item.id, body: 'Saved note', author: 'user' as const, created_at: item.created_at };
    const { fixture, app } = await setup({ notes: async () => [note] });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    if (editing) {
      panel.editNote(note);
      await fixture.whenStable();
    }

    const form = fixture.nativeElement.querySelector(editing ? '.note-edit-form' : '.note-composer') as HTMLElement;
    const source = form.querySelector('textarea')!;
    source.value = 'Unsent note';
    source.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    const editor = form.querySelector<HTMLElement>('.rich-markdown-input')!;
    editor.focus();
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
    await fixture.whenStable();

    expect(document.activeElement).toBe(panel.referenceSheet());
    expect(app.panel()?.item?.id).toBe(item.id);
    expect(panel.editingNote()).toBe(editing ? note.id : null);
    expect(editing ? panel.editNoteBody : panel.noteBody).toBe('Unsent note');
    expect(panel.notes()[0].body).toBe(note.body);
  });

  it('cancels a description draft from the formatted editor on Escape', async () => {
    const story = { ...item, description: 'Saved description' };
    const { fixture, app } = await setup({ items: async () => [story] });
    app.openItem(story);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('#edit-item-description').click();
    await fixture.whenStable();

    const source = fixture.nativeElement.querySelector('[name="description"]') as HTMLTextAreaElement;
    source.value = 'Unsaved description';
    source.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    expect(panel.draft.description).toBe('Unsaved description');
    const editor = fixture.nativeElement.querySelector('.description-editor .rich-markdown-input') as HTMLElement;
    editor.focus();
    // ProseMirror prevents the default action for the native Escape key code.
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
    await fixture.whenStable();

    expect(app.panel()?.item?.id).toBe(story.id);
    expect(panel.draft.description).toBe(story.description);
    expect(fixture.nativeElement.querySelector('.description-editor')).toBeNull();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#edit-item-description'));
  });

  it('clears focus before dismissing a blank new story', async () => {
    const { fixture, app } = await setup();
    app.openItem();
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector('#item-title') as HTMLTextAreaElement;
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(app.panel()).not.toBeNull();
    expect(document.activeElement).not.toBe(input);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(app.panel()).toBeNull();
  });

  it('closes notifications before an underlying story, even from a story input', async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.beginTitleEditing();
    app.activityOpen.set(true);
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector('#item-title') as HTMLTextAreaElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(app.activityOpen()).toBe(false);
    expect(app.panel()).not.toBeNull();
  });

  it('returns through linked workspaces one level at a time', async () => {
    const linked = { ...item, id: 'linked-escape', card_number: 10000029, title: 'Linked story' };
    const { fixture, app } = await setup({ items: async () => [item, linked] });
    for (const fullscreen of [false, true]) {
      app.openItem(item);
      await fixture.whenStable();
      const parent = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
      if (fullscreen) parent.openWorkspace('story');
      await fixture.whenStable();
      TestBed.inject(CardReferences).requested.next(linked);
      await fixture.whenStable();
      await vi.waitFor(() => expect(app.referenceNavigating()).toBe(false));
      await fixture.whenStable();
      expect(app.panel()?.item?.id).toBe(linked.id);
      const sheet = fixture.nativeElement.querySelector('dp-item-panel .item-sheet') as HTMLElement;
      sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await fixture.whenStable();
      await vi.waitFor(() => expect(app.referenceNavigating()).toBe(false));
      await fixture.whenStable();
      expect(app.panel()?.item?.id).toBe(item.id);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await fixture.whenStable();
      expect(app.panel()).toBeNull();
    }
  });

  it('closes from inside the panel and from outside its focus scope', async () => {
    const { fixture, app } = await setup();
    for (const inside of [true, false]) {
      app.openItem(item);
      await fixture.whenStable();
      const target = inside ? fixture.nativeElement.querySelector('.item-sheet') : document;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await fixture.whenStable();
      expect(app.panel()).toBeNull();
    }
  });

  it.each(['Close button', 'Escape'])('dismisses the prepared story via %s while its preview starts', async control => {
    const story: Item = { ...item, status: 'testing' };
    const worktree = {
      root: 'C:/project', path: 'C:/worktree', branch: 'story', target_branch: 'main',
      merge_mode: 'managed' as const, status: 'working' as const, review_head: null, review_base: null,
    };
    const run: CodexRun = { id: 'run1', status: 'review', cwd: worktree.path, thread_id: null, summary: '', pending: [], worktree };
    let prepared!: (result: CodexRun) => void;
    const workspaceAction = vi.fn(() => new Promise<CodexRun>(resolve => { prepared = resolve; }));
    const client: CodexClient = {
      config: async () => ({ cwd: 'C:/project' }), configure: async () => ({ cwd: 'C:/project' }),
      state: async () => run, start: async () => run, reply: async () => run, stop: async () => run, workspaceAction,
    };
    const { fixture, app } = await setup({ items: async () => [story] }, client);
    app.openItem(story);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.openWorkspace('review');
    await fixture.whenStable();
    const closeButton = () => fixture.nativeElement.querySelector('.story-workspace-header [aria-label="Close story"]') as HTMLButtonElement;
    const preparation = panel.codexPanel()!.workspaceAction('prepare');
    fixture.detectChanges();
    expect(closeButton().disabled).toBe(true);

    prepared({ ...run,
      worktree: { ...worktree, status: 'prepared', review_head: 'head', review_base: 'base' },
      preview: { status: 'starting', url: '', error: '' },
    });
    await preparation;
    panel.codexPanel()!.confirmTestedVersion(true);
    fixture.detectChanges();
    const done = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.codex-request button'))
      .find(button => button.textContent?.includes('mark Done'));
    expect(done?.disabled).toBe(false);

    if (control === 'Close button') closeButton().click();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(app.panel()).toBeNull();
    expect(workspaceAction).toHaveBeenCalledExactlyOnceWith(story.id, 'prepare', undefined);
    expect(app.store.items()[0].status).toBe('testing');
  });

  it('keeps unsaved changes behind a discard confirmation on document Escape', async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.draft.description = 'Unfinished description';
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(app.panel()).not.toBeNull();
    expect(panel.confirmation()?.action).toBe('close');
    expect(panel.draft.description).toBe('Unfinished description');
  });

  it('ignores handled Escape and closes shortcuts before the story panel', async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handled.preventDefault();
    document.dispatchEvent(handled);
    expect(app.panel()).not.toBeNull();
    app.shortcutsOpen.set(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(app.shortcutsOpen()).toBe(false);
    expect(app.panel()).not.toBeNull();
  });
});

describe('linked-card back navigation', () => {
  afterEach(() => vi.restoreAllMocks());
  const linked = { ...item, id: 'linked', card_number: 10000028, title: 'Linked story' };

  it('expands into the Story tab with the current draft and returns to the side panel', async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.draft.title = 'Unfinished title';
    fixture.nativeElement.querySelector('[aria-label="Expand story to fullscreen"]').click();
    await fixture.whenStable();
    expect(panel.workspaceView()).toBe('story');
    expect(panel.draft.title).toBe('Unfinished title');
    fixture.nativeElement.querySelector('.story-workspace-header button').click();
    await fixture.whenStable();
    expect(panel.workspaceView()).toBeNull();
    expect(panel.draft.title).toBe('Unfinished title');
  });

  it('omits the inline title hint while a saved note is being edited', async () => {
    const note = { id: 'n1', item_id: item.id, body: 'See #10000028', author: 'user' as const, created_at: item.created_at };
    const { fixture, app } = await setup({ items: async () => [item, linked], notes: async () => [note] });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const hint = () => fixture.nativeElement.querySelector('.notes .card-reference-title') as HTMLElement | null;
    expect(hint()?.textContent).toContain(linked.title);
    panel.editNote(note);
    await fixture.whenStable();
    expect(hint()).toBeNull();
    expect(panel.editNoteBody).toBe(note.body);
    expect(fixture.nativeElement.querySelector('.rich-markdown-container .card-reference-title')).toBeNull();
    panel.cancelNoteEdit();
    await fixture.whenStable();
    expect(hint()?.textContent).toContain(linked.title);
    expect(panel.notes()[0].body).toBe(note.body);
  });

  it.each([false, true])('preserves the alignment and view of linked stories (expanded: %s)', async expanded => {
    const third = { ...linked, id: 'third', card_number: 10000029 };
    const { fixture, app, waitForReference } = await setup({ items: async () => [item, linked, third] });
    const panel = () => fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    app.openItem(item);
    await fixture.whenStable();
    if (expanded) panel().openWorkspace('story');
    await fixture.whenStable();
    for (const story of [linked, third]) {
      TestBed.inject(CardReferences).requested.next(story);
      await waitForReference();
      expect(panel().workspaceView()).toBe('story');
      expect(panel().referenceSheet()?.classList.contains('item-sheet-workspace-right')).toBe(!expanded);
      expect(panel().referenceSheet()?.classList.contains('item-sheet-reference-narrow')).toBe(expanded || story === third);
    }
    app.backToReference();
    await waitForReference();
    expect(panel().item()?.id).toBe(linked.id);
    expect(panel().workspaceView()).toBe('story');
    app.backToReference();
    await waitForReference();
    expect(panel().item()?.id).toBe(item.id);
    expect(panel().workspaceView()).toBe(expanded ? 'story' : null);
  });

  it.each([
    { control: 'workspace Back', selector: '.story-workspace-header button' },
    { control: 'outside click', selector: '.sheet-backdrop' },
  ])('returns through $control, preserves unsaved-change choices, and closes the first card', async ({ selector }) => {
    const { fixture, app } = await setup({ items: async () => [item, linked] });
    const panel = () => fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const close = () => (fixture.nativeElement.querySelector(`dp-item-panel ${selector}`) as HTMLElement).click();
    const settled = async () => {
      await fixture.whenStable();
      await vi.waitFor(() => expect(app.referenceNavigating()).toBe(false));
      await fixture.whenStable();
    };
    app.openItem(item);
    await settled();
    TestBed.inject(CardReferences).requested.next(linked);
    await settled();
    panel().draft.title = 'Unsaved change';
    close();
    expect(panel().confirmation()?.action).toBe('reference');
    panel().cancelConfirmation(null);
    await settled();
    expect(app.panel()?.item?.id).toBe(linked.id);
    close();
    panel().discardConfirmed();
    await settled();
    expect(app.panel()?.item?.id).toBe(item.id);
    expect(app.referenceHistory()).toHaveLength(0);
    (fixture.nativeElement.querySelector('.sheet-header [aria-label="Close story"]') as HTMLButtonElement).click();
    await settled();
    expect(app.panel()).toBeNull();
  });

  it('keeps nested reference visits separate and returns through them in order', async () => {
    const third = { ...linked, id: 'third', card_number: 10000029 };
    const { fixture, app, waitForReference } = await setup({ items: async () => [item, linked, third] });
    const panel = () => fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    app.openItem(item);
    await fixture.whenStable();
    const originalPanel = panel();
    TestBed.inject(CardReferences).requested.next(linked);
    await waitForReference();
    expect(app.panel()?.item?.id).toBe(linked.id);
    expect(panel()).not.toBe(originalPanel);
    expect(panel().referenceEntry()).toBe(true);
    expect(fixture.nativeElement.querySelector('[aria-label="Back to previous story"]')).not.toBeNull();
    TestBed.inject(CardReferences).requested.next(third);
    await waitForReference();
    app.backToReference();
    await waitForReference();
    expect(app.panel()?.item?.id).toBe(linked.id);
    expect(panel().referenceEntry()).toBe(false);
    app.backToReference();
    await waitForReference();
    expect(app.panel()?.item?.id).toBe(item.id);
    expect(app.referenceHistory()).toHaveLength(0);
    expect(panel().canGoBack()).toBe(false);
    app.closeItem();
    expect(app.referenceHistory()).toHaveLength(0);
  });

  it('keeps the current card and history when Back is cancelled, then returns after discard', async () => {
    const { fixture, app, waitForReference } = await setup({ items: async () => [item, linked] });
    const panel = () => fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    app.openItem(item);
    await fixture.whenStable();
    TestBed.inject(CardReferences).requested.next(linked);
    await waitForReference();
    panel().draft.title = 'Unsaved edit';
    app.backToReference();
    expect(panel().confirmation()?.action).toBe('reference');
    panel().cancelConfirmation(null);
    expect(app.panel()?.item?.id).toBe(linked.id);
    expect(app.referenceHistory()).toHaveLength(1);
    app.backToReference();
    panel().discardConfirmed();
    await waitForReference();
    expect(app.panel()?.item?.id).toBe(item.id);
    expect(app.referenceHistory()).toHaveLength(0);
  });

  it('retains the current card if its previous card was removed', async () => {
    const { fixture, app, waitForReference } = await setup({ items: async () => [item, linked] });
    app.openItem(item);
    await fixture.whenStable();
    TestBed.inject(CardReferences).requested.next(linked);
    await waitForReference();
    app.store.items.set([linked]);
    app.backToReference();
    await fixture.whenStable();
    expect(app.panel()?.item?.id).toBe(linked.id);
    expect(app.referenceHistory()).toHaveLength(1);
    expect(app.panelError()).toContain('no longer available');
  });
});
describe('panel restoration after reload', () => {
  const saved: PanelState = {
    version: 1, projectId: 'p1', storyId: 'i1', settingsSection: null,
    connectionProjectId: null, activityOpen: false, shortcutsOpen: false,
    view: 'board', archived: false,
  };

  it.each([
    { view: 'board' as const, archived: false },
    { view: 'list' as const, archived: false },
    { view: 'board' as const, archived: true },
  ])('restores and saves Board, List, and Archive selections: %j', async selection => {
    writePanelState('u1', { ...saved, ...selection });
    const { app, fixture } = await setup();
    expect(app.view()).toBe(selection.view);
    expect(app.archived()).toBe(selection.archived);
    app.closeItem();
    const buttons = fixture.nativeElement.querySelectorAll('.view-tabs button') as NodeListOf<HTMLButtonElement>;
    for (const [index, expected] of [
      { view: 'board', archived: false }, { view: 'list', archived: false }, { view: 'list', archived: true },
    ].entries()) {
      buttons[index].click();
      await fixture.whenStable();
      expect(readPanelState('u1')).toMatchObject(expected);
    }
  });

  it('restores the saved project and story after loading their current data', async () => {
    writePanelState('u1', { ...saved, projectId: 'p2', storyId: 'i2' });
    const { app } = await setup({
      projects: async () => [
        { id: 'p1', owner_id: 'u1', name: 'First', created_at: '' },
        { id: 'p2', owner_id: 'u1', name: 'Second', created_at: '' },
      ],
      items: async id => id === 'p2' ? [{ ...item, id: 'i2', project_id: 'p2' }] : [item],
    });
    expect(app.store.projectId()).toBe('p2');
    expect(app.panel()?.item?.id).toBe('i2');
  });

  it('restores Project Settings and auxiliary panels', async () => {
    writePanelState('u1', { ...saved, storyId: null, settingsSection: 'tool-permissions',
      connectionProjectId: 'p1', activityOpen: true, shortcutsOpen: true });
    const { app } = await setup();
    expect(app.settingsOpen()).toBe(true);
    expect(app.settingsInitialSection()).toBe('tool-permissions');
    expect(app.settingsProject()?.id).toBe('p1');
    expect(app.activityOpen()).toBe(true);
    expect(app.shortcutsOpen()).toBe(true);
  });

  it('restores global Settings without restoring the old project selector', async () => {
    writePanelState('u1', { ...saved, storyId: null, settingsSection: 'notifications', settingsProjectId: 'p1' });
    const { app } = await setup();
    expect(app.settingsInitialSection()).toBe('notifications');
    expect(app.settingsProject()).toBeNull();
    expect(app.settingsSections().map(section => section.id)).toEqual(['appearance', 'notifications']);
  });

  it('uses the settings project to confirm and delete when another project is on the board', async () => {
    const projects = [
      { id: 'p1', owner_id: 'u1', name: 'First', created_at: '' },
      { id: 'p2', owner_id: 'u1', name: 'Second', created_at: '' },
    ];
    const deleteProject = vi.fn(async (_id: string) => {});
    const { app } = await setup({ projects: async () => projects, deleteProject });
    app.openProjectSettings('p2');
    app.showProjectForm('delete', 'p2');
    app.deleteName = 'First';
    await app.saveProject();
    expect(deleteProject).not.toHaveBeenCalled();
    app.deleteName = 'Second';
    await app.saveProject();
    expect(deleteProject).toHaveBeenCalledExactlyOnceWith('p2');
    expect(app.settingsOpen()).toBe(false);
    expect(app.store.projectId()).toBe('p1');
  });

  it('persists closing panels and excludes new-story and project forms', async () => {
    writePanelState('u1', saved);
    const { app, fixture } = await setup();
    app.closeItem();
    app.openProjectSettings('p1', 'ai');
    app.activityOpen.set(true);
    await fixture.whenStable();
    expect(readPanelState('u1')).toMatchObject({ storyId: null, settingsSection: 'ai', activityOpen: true });
    app.closeSettings();
    app.activityOpen.set(false);
    app.openItem();
    app.showProjectForm('delete', 'p1');
    await fixture.whenStable();
    expect(readPanelState('u1')).toEqual({ ...saved, storyId: null, settingsProjectId: null });
    fixture.destroy();
    TestBed.resetTestingModule();
    const reloaded = await setup();
    expect(reloaded.app.panel()).toBeNull();
    expect(reloaded.app.projectForm()).toBeNull();
    expect(reloaded.app.settingsOpen()).toBe(false);
    expect(reloaded.app.activityOpen()).toBe(false);
  });

  it.each([{ projectId: 'missing' }, { storyId: 'missing' }])('falls back to the board for missing saved content: %j', async missing => {
    writePanelState('u1', { ...saved, ...missing, activityOpen: true });
    const { app } = await setup();
    expect(app.panel()).toBeNull();
    expect(app.activityOpen()).toBe(false);
    expect(app.store.projectId()).toBe('p1');
  });

  it('gives explicit story links priority over saved panels', async () => {
    const original = window.location.href;
    window.history.replaceState(null, '', '?story=10000001');
    try {
      writePanelState('u1', { ...saved, storyId: null, settingsSection: 'ai', activityOpen: true, view: 'list', archived: true });
      const { app } = await setup({ items: async () => [{ ...item, card_number: 10000001 }] });
      expect(app.panel()?.item?.card_number).toBe(10000001);
      expect(app.settingsOpen()).toBe(false);
      expect(app.activityOpen()).toBe(false);
      expect(app.view()).toBe('board');
      expect(app.archived()).toBe(false);
    } finally { window.history.replaceState(null, '', original); }
  });

  it('opens a linked project’s tool permissions without changing the board project', async () => {
    const original = window.location.href;
    window.history.replaceState(null, '', '?settings-project=p2#settings-tool-permissions');
    try {
      writePanelState('u1', saved);
      const { app } = await setup({ projects: async () => [
        { id: 'p1', owner_id: 'u1', name: 'First', created_at: '' },
        { id: 'p2', owner_id: 'u1', name: 'Second', created_at: '' },
      ] });
      expect(app.panel()).toBeNull();
      expect(app.settingsOpen()).toBe(true);
      expect(app.settingsInitialSection()).toBe('tool-permissions');
      expect(app.settingsProject()?.id).toBe('p2');
      expect(app.store.projectId()).toBe('p1');
      app.closeSettings();
      expect(window.location.hash).toBe('');
    } finally { window.history.replaceState(null, '', original); }
  });

  it('clears restored panels on an account change without overwriting the previous account', async () => {
    writePanelState('u1', { ...saved, view: 'list', archived: true });
    const { app, user, fixture } = await setup();
    user.set({ id: 'u2', email: 'other@example.invalid' });
    await fixture.whenStable();
    expect(app.panel()).toBeNull();
    expect(readPanelState('u1')?.storyId).toBe('i1');
    expect(readPanelState('u2')?.storyId).toBeNull();
    expect(app.view()).toBe('board');
    expect(app.archived()).toBe(false);
  });

  it('does not overwrite a saved snapshot while workspace loading is pending', async () => {
    writePanelState('u1', saved);
    let finish!: (items: Item[]) => void;
    const loading = new Promise<Item[]>(resolve => { finish = resolve; });
    const { app, waitForWorkspace } = await setup({ items: () => loading }, undefined, false);
    expect(app.store.loading()).toBe(true);
    expect(readPanelState('u1')).toEqual(saved);
    finish([item]);
    await waitForWorkspace();
    expect(app.panel()?.item?.id).toBe('i1');
  });

  it('ignores a previous account restore that finishes after switching accounts', async () => {
    writePanelState('u1', saved);
    let finish!: (items: Item[]) => void;
    const loading = new Promise<Item[]>(resolve => { finish = resolve; });
    let calls = 0;
    const { app, user, fixture, waitForWorkspace } = await setup({ items: () => ++calls === 1 ? loading : Promise.resolve([item]) }, undefined, false);
    user.set({ id: 'u2', email: 'other@example.invalid' });
    await fixture.whenStable();
    finish([item]);
    await waitForWorkspace();
    expect(app.panel()).toBeNull();
    expect(readPanelState('u1')).toEqual(saved);
    expect(readPanelState('u2')?.storyId).toBeNull();
  });

  it('restores and resumes saving panels after retrying a failed startup load', async () => {
    writePanelState('u1', saved);
    let attempts = 0;
    const { app, fixture, waitForWorkspace } = await setup({ projects: async () => {
      if (++attempts === 1) throw new Error('Temporarily unavailable');
      return [{ id: 'p1', owner_id: 'u1', name: 'DevPilot', created_at: '' }];
    } });
    expect(app.store.error()).toBeTruthy();
    expect(readPanelState('u1')).toEqual(saved);
    const retry = fixture.nativeElement.querySelector('.error-banner > button.secondary') as HTMLButtonElement;
    expect(retry).toBeTruthy();
    retry.click();
    await waitForWorkspace();
    expect(attempts).toBe(2);
    expect(app.store.error()).toBe('');
    expect(readPanelState('u1')?.storyId).toBe('i1');
    expect(app.panel()?.item?.id).toBe('i1');
    app.closeItem();
    await fixture.whenStable();
    expect(readPanelState('u1')?.storyId).toBeNull();
  });
});

describe('preview attention notifications', () => {
  it('sends one Windows notification for a new question on the focused open story', async () => {
    const notify = vi.fn<NonNullable<Window['__devpilotNotify']>>().mockResolvedValue(true);
    vi.stubGlobal('__devpilotNotify', notify);
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const keys = ['devpilot-browser-notifications', 'devpilot-browser-notification-claims'];
    const previous = keys.map(key => localStorage.getItem(key));
    try {
      localStorage.setItem(keys[0], JSON.stringify({ enabled: true, question: true }));
      localStorage.removeItem(keys[1]);
      const { app } = await setup({}, undefined, true, true);
      app.openItem(item);
      app['updateCodexRuns']([]);
      const waiting = { item, status: 'waiting' as const, approval: false, project_name: 'Example' };
      app['updateCodexRuns']([waiting]);
      app['updateCodexRuns']([waiting]);
      expect(notify.mock.calls.filter(([args]) => args.kind === 'question')).toHaveLength(1);
    } finally {
      focus.mockRestore();
      visible.mockRestore();
      keys.forEach((key, index) => {
        const value = previous[index];
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      });
    }
  });

  it('counts simultaneous previews once per story and updates when they stop', async () => {
    const { app } = await setup();
    const preview = { status: 'running' as const, url: 'http://127.0.0.1:4321', error: '' };
    const entries = [
      { item: { ...item, id: 'preview-only', status: 'done' as const }, status: 'review' as const, preview, approval: false },
      { item: { ...item, id: 'preview-review', status: 'testing' as const }, status: 'review' as const, preview, approval: false },
      { item: { ...item, id: 'preview-input', next_actor: 'user' as const }, status: 'needs_input' as const, preview, approval: false },
      { item: { ...item, id: 'working-only' }, status: 'running' as const, approval: false },
    ];
    app.codexRuns.set(entries);
    expect(app.activityGroups().find(group => group.key === 'preview')?.entries).toHaveLength(3);
    expect(app.attentionCount()).toBe(3);

    app.codexRuns.set(entries.map(entry => ({ ...entry, preview: { status: 'stopped', url: '', error: '' } })));
    expect(app.activityGroups().find(group => group.key === 'preview')?.entries).toHaveLength(0);
    expect(app.attentionCount()).toBe(2);

    app.codexRuns.set([]);
    expect(app.attentionCount()).toBe(0);
  });
});

describe("board card activation", () => {
  it("ignores the click after a drag but opens on the next deliberate press", async () => {
    const { fixture, app } = await setup();
    const card = fixture.debugElement.query(By.directive(CdkDrag));
    const opener = card.nativeElement.querySelector('.card-open');
    const click = () => opener.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    card.triggerEventHandler('cdkDragStarted');
    click();
    expect(app.panel()).toBeNull();

    const press = new Event('pointerdown', { bubbles: true, cancelable: true });
    opener.dispatchEvent(press);
    // Canceling pointerdown suppresses the mouse events that CDK uses for pickup.
    expect(press.defaultPrevented).toBe(false);
    click();
    expect(app.panel()?.item?.id).toBe(item.id);
  });
});

describe("collapsible lanes", () => {
  it("hides cards and add controls while keeping the lane name, count and accessible toggle", async () => {
    const { fixture } = await setup();
    const lane = fixture.nativeElement.querySelector('.board-column') as HTMLElement;
    const toggle = lane.querySelector('.lane-toggle') as HTMLButtonElement;
    toggle.click();
    await fixture.whenStable();
    expect(lane.classList.contains('lane-collapsed')).toBe(true);
    expect(lane.querySelector('h2')?.textContent).toContain('Ideas');
    expect(lane.querySelector('.count')?.textContent?.trim()).toBe('1');
    expect(lane.querySelector('.column-items')?.hasAttribute('inert')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Expand Ideas lane');
    toggle.click();
    await fixture.whenStable();
    expect(lane.querySelector('.column-items')?.hasAttribute('inert')).toBe(false);
    expect(lane.querySelector('.item-card')).not.toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it("restores browser preferences and keeps project choices independent", async () => {
    localStorage.setItem('devpilot-collapsed-lanes', JSON.stringify({ p1: ['ideas'], p2: ['done'] }));
    const { fixture, app } = await setup({ projects: async () => [
      { id: 'p1', owner_id: 'u1', name: 'First', created_at: '' },
      { id: 'p2', owner_id: 'u1', name: 'Second', created_at: '' },
    ] });
    expect(app.laneCollapsed('ideas')).toBe(true);
    await app.selectProject('p2');
    expect(app.laneCollapsed('ideas')).toBe(false);
    expect(app.laneCollapsed('done')).toBe(true);
    app.toggleLane('todo');
    await app.selectProject('p1');
    await fixture.whenStable();
    expect(app.laneCollapsed('ideas')).toBe(true);
    expect(app.laneCollapsed('todo')).toBe(false);
    expect(JSON.parse(localStorage.getItem('devpilot-collapsed-lanes')!)).toEqual({ p1: ['ideas'], p2: ['done', 'todo'] });
  });

  it("accepts a drop into a collapsed lane and updates its count without expanding", async () => {
    const { fixture, app } = await setup({ saveItem: async (_project, draft) => ({ ...item, ...draft }) });
    const lanes = fixture.debugElement.queryAll(By.directive(CdkDropList));
    const target = lanes.find(lane => lane.injector.get(CdkDropList).data === 'done')!;
    app.toggleLane('done');
    await fixture.whenStable();
    expect(fixture.debugElement.queryAll(By.directive(CdkDropList)).map(lane => lane.nativeElement))
      .toContain(target.nativeElement);
    expect(target.nativeElement.classList.contains('lane-collapsed')).toBe(true);
    const drop = {
      previousContainer: lanes[0].injector.get(CdkDropList),
      container: target.injector.get(CdkDropList),
      item: { data: item },
    };
    target.triggerEventHandler('cdkDropListDropped', { ...drop, isPointerOverContainer: false });
    await fixture.whenStable();
    expect(app.store.items()[0].status).toBe(item.status);

    target.triggerEventHandler('cdkDropListDropped', { ...drop, isPointerOverContainer: true });
    await fixture.whenStable();
    expect(app.store.items()[0].status).toBe('done');
    expect(app.laneCollapsed('done')).toBe(true);
    expect(target.nativeElement.querySelector('.count').textContent.trim()).toBe('1');
    expect(target.nativeElement.querySelector('.item-card')).toBeNull();
  });

  it("ignores malformed saved preferences and still toggles if browser storage is unavailable", async () => {
    localStorage.setItem('devpilot-collapsed-lanes', '{invalid');
    const { app } = await setup();
    expect(app.laneCollapsed('ideas')).toBe(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage unavailable'); });
    try {
      app.toggleLane('ideas');
      expect(app.laneCollapsed('ideas')).toBe(true);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("workspace session lifecycle", () => {
  it("remembers either scroll direction across cards without cancelling on board scrolling", async () => {
    const nextItem = { ...item, id: 'another-card' };
    let finishNotes!: () => void;
    const { fixture, app } = await setup({ items: async () => [item, nextItem], notes: async id => {
      if (id === nextItem.id) await new Promise<void>(resolve => { finishNotes = resolve; });
      return [];
    } });
    const panel = () => fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    for (const direction of ['bottom', 'top'] as const) {
      app.openItem(item);
      await fixture.whenStable();
      panel().startAutoScroll(direction);
      app.panel.set(null);
      await fixture.whenStable();
      expect(fixture.debugElement.query(By.directive(ItemPanel))).toBeNull();
      const board = fixture.nativeElement.querySelector('.board-column') as HTMLElement;
      board.dispatchEvent(new Event('wheel', { bubbles: true }));
      board.dispatchEvent(new Event('scroll', { bubbles: true }));
      board.dispatchEvent(new Event('touchmove', { bubbles: true }));
      app.openItem(nextItem);
      await fixture.whenStable();
      expect(panel().autoScroll()).toBe(direction);
      const root = panel().scrollArea()!.nativeElement;
      Object.defineProperties(root, {
        scrollHeight: { configurable: true, value: 1200 },
        clientHeight: { configurable: true, value: 400 },
      });
      root.scrollTop = 200;
      panel().updateScrollPosition();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(root.scrollTop).toBe(direction === 'bottom' ? 800 : 0);
      const arrow = fixture.nativeElement.querySelector(
        `.card-scroll-controls [aria-label="Scroll to ${direction}"]`) as HTMLButtonElement;
      expect(arrow.getAttribute('aria-pressed')).toBe('true');
      root.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: direction === 'bottom' ? -1 : 1 }));
      expect(panel().autoScroll()).toBeNull();
      finishNotes();
      app.panel.set(null);
      await fixture.whenStable();
      app.openItem(item);
      await fixture.whenStable();
      expect(panel().autoScroll()).toBeNull();
    }
  });
  it.each([false, true])('keeps the notes in reach on load (manual scroll: %s)', async manualScroll => {
    let finishNotes!: () => void;
    const loading = new Promise<void>(resolve => { finishNotes = resolve; });
    const { fixture, app } = await setup({ notes: async () => {
      await loading;
      return [{ id: 'n1', item_id: item.id, body: 'Loaded note', created_at: '2026-11-13', author: 'user' }];
    } });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const root = panel.scrollArea()!.nativeElement;
    const notesSection = root.querySelector<HTMLElement>('.notes')!;
    Object.defineProperties(root, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 400 },
    });
    root.scrollTop = 800;
    vi.spyOn(notesSection, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 740 - root.scrollTop));
    root.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 1 }));
    expect(panel.autoScroll()).toBe('bottom');
    expect(panel.notesLoading()).toBe(true);
    if (manualScroll) {
      root.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -1 }));
      root.scrollTop = 500;
    }

    Object.defineProperty(root, 'scrollHeight', { configurable: true, value: 2000 });
    finishNotes();
    await loading;
    await fixture.whenStable();

    expect(panel.notes()).toHaveLength(1);
    expect(panel.autoScroll()).toBeNull();
    expect(root.scrollTop).toBe(manualScroll ? 500 : 740);
  });
  it("toggles the selected scroll arrow and hides controls without overflow", async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const root = panel.scrollArea()!.nativeElement;
    Object.defineProperties(root, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 400 },
    });
    panel.updateScrollPosition();
    fixture.detectChanges();
    const control = (direction: string) => fixture.nativeElement.querySelector(
      `.card-scroll-controls [aria-label="Scroll to ${direction}"]`) as HTMLButtonElement | null;
    expect(control('bottom')?.getAttribute('aria-pressed')).toBe('false');
    control('bottom')!.click();
    expect(root.scrollTop).toBe(800);
    fixture.detectChanges();
    expect(control('bottom')?.classList.contains('active')).toBe(true);
    control('top')!.click();
    expect(root.scrollTop).toBe(0);
    fixture.detectChanges();
    expect(control('top')?.getAttribute('aria-pressed')).toBe('true');
    expect(control('bottom')?.getAttribute('aria-pressed')).toBe('false');
    for (const direction of ['top', 'bottom'] as const) {
      expect(panel.autoScroll()).toBe(direction);
      root.scrollTop = 300;
      control(direction)!.click();
      fixture.detectChanges();
      expect(panel.autoScroll()).toBeNull();
      expect(control(direction)?.getAttribute('aria-pressed')).toBe('false');
      expect(root.scrollTop).toBe(300);
      control(direction === 'top' ? 'bottom' : 'top')!.click();
      fixture.detectChanges();
    }
    root.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 1 }));
    fixture.detectChanges();
    expect(control('top')?.classList.contains('active')).toBe(false);
    expect(panel.autoScroll()).toBeNull();
    Object.defineProperty(root, 'scrollHeight', { configurable: true, value: 400 });
    panel.updateScrollPosition();
    fixture.detectChanges();
    expect(control('bottom')).toBeNull();
  });
  it("follows new notes only while an arrow is active and stops on manual scrolling", async () => {
    let notes = [{ id: 'n1', item_id: item.id, body: 'Original', created_at: '2026-11-13', author: 'user' as const }];
    const { fixture, app } = await setup({ notes: async () => notes });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const root = panel.scrollArea()!.nativeElement;
    Object.defineProperties(root, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 400 },
    });
    expect(root.scrollTop).toBe(0);
    panel.startAutoScroll('bottom');
    Object.defineProperty(root, 'scrollHeight', { configurable: true, value: 1600 });
    notes = [...notes, { ...notes[0], id: 'n2', body: 'New note' }];
    await panel.loadNotes(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(root.scrollTop).toBe(1200);
    root.dispatchEvent(new TouchEvent('touchstart', { touches: [{ clientY: 100 } as Touch] }));
    root.dispatchEvent(new TouchEvent('touchmove', { touches: [{ clientY: 150 } as Touch] }));
    root.scrollTop = 100;
    notes = [...notes, { ...notes[0], id: 'n3', body: 'Another note' }];
    await panel.loadNotes(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(root.scrollTop).toBe(100);
    expect(panel.autoScroll()).toBeNull();
    panel.startAutoScroll('top');
    notes = notes.slice(1);
    await panel.loadNotes(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(root.scrollTop).toBe(0);
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    expect(panel.autoScroll()).toBeNull();
    panel.startAutoScroll('bottom');
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: 380 });
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 400));
    root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', clientX: 395 }));
    expect(panel.autoScroll()).toBeNull();
  });
  it("only releases a scroll arrow for opposite-direction page and boundary keys, including footer focus", async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const root = panel.scrollArea()!.nativeElement;
    Object.defineProperties(root, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 400 },
    });
    panel.updateScrollPosition();
    fixture.detectChanges();
    const arrow = fixture.nativeElement.querySelector('.card-scroll-arrow') as HTMLButtonElement;
    for (const direction of ['top', 'bottom'] as const) {
      for (const key of ['PageUp', 'PageDown', 'Home', 'End']) {
        for (const target of [root, arrow]) {
          panel.startAutoScroll(direction);
          target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
          const keyDirection = key === 'PageUp' || key === 'Home' ? 'top' : 'bottom';
          expect(panel.autoScroll()).toBe(keyDirection === direction ? direction : null);
          if (target === arrow) {
            const start = direction === 'top' ? 0 : 800;
            const expected = key === 'Home' ? 0 : key === 'End' ? 800
              : Math.max(0, Math.min(800, start + (key === 'PageUp' ? -400 : 400)));
            expect(root.scrollTop).toBe(expected);
          }
        }
      }
    }
    fixture.detectChanges();
    const bottomArrow = fixture.nativeElement.querySelector('[aria-label="Scroll to bottom"]') as HTMLButtonElement;
    expect(bottomArrow.getAttribute('aria-pressed')).toBe('true');
  });
  it("locks page and boundary keys only when already at the requested edge", async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const root = panel.scrollArea()!.nativeElement;
    Object.defineProperties(root, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 400 },
    });
    panel.updateScrollPosition();
    fixture.detectChanges();
    const arrow = fixture.nativeElement.querySelector('.card-scroll-arrow') as HTMLButtonElement;
    for (const target of [root, arrow]) {
      for (const key of ['PageUp', 'Home', 'PageDown', 'End']) {
        const direction = key === 'PageUp' || key === 'Home' ? 'top' : 'bottom';
        panel.stopAutoScroll();
        root.scrollTop = direction === 'top' ? 0 : 800;
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        expect(panel.autoScroll()).toBe(direction);
        fixture.detectChanges();
        const activeArrow = fixture.nativeElement.querySelector(`[aria-label="Scroll to ${direction}"]`) as HTMLButtonElement;
        expect(activeArrow.getAttribute('aria-pressed')).toBe('true');

        panel.stopAutoScroll();
        root.scrollTop = 400;
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        expect(panel.autoScroll()).toBeNull();
      }
    }
  });
  it("preserves scroll following for editing and modified navigation keys", async () => {
    const { fixture, app } = await setup();
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const root = panel.scrollArea()!.nativeElement;
    const textarea = root.querySelector('textarea')!;
    for (const key of ['PageUp', 'PageDown', 'Home', 'End']) {
      panel.startAutoScroll('bottom');
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      expect(panel.autoScroll()).toBe('bottom');
      for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
        root.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, [modifier]: true }));
        expect(panel.autoScroll()).toBe('bottom');
      }
      const prevented = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      prevented.preventDefault();
      root.dispatchEvent(prevented);
      expect(panel.autoScroll()).toBe('bottom');
    }
  });
  it("refreshes notes and all untouched fields in an open card while preserving unfinished edits", async () => {
    let cards = [{ ...item }];
    let notes = [{ id: "n1", item_id: item.id, body: "Original", created_at: "", author: "user" as const }];
    let notify!: () => void;
    const { fixture, app } = await setup({
      items: async () => cards,
      notes: async () => notes,
      watchItems: (_id, changed, connected) => { notify = changed; connected(true); return () => {}; },
    });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.draft.description = "My unfinished description";
    panel.noteBody = "My unfinished note";
    cards = [{ ...item, title: "Changed title", description: "Saved description", status: "testing", type: "bug", priority: "high", next_actor: "user", next_action: "Test it", acceptance_criteria: [{ text: "Verify", completed: true }] } as Item];
    notes = [{ ...notes[0], body: "Edited externally" }, { ...notes[0], id: "n2", body: "Added externally" }];
    notify();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(panel.draft).toMatchObject({ title: "Changed title", description: "My unfinished description", status: "testing", type: "bug", priority: "high", next_actor: "user", next_action: "Test it", acceptance_criteria: [{ text: "Verify", completed: true }] });
    await vi.waitFor(() => expect(panel.notes()).toEqual(notes));
    expect(panel.noteBody).toBe("My unfinished note");
    notes = [notes[1]];
    notify();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(panel.notes()).toEqual(notes));
    cards = [];
    notify();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(app.store.items()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain("This story was removed");
    expect(panel.draft.description).toBe("My unfinished description");
  });
  it("shows externally created and edited stories on focus while preserving an open draft", async () => {
    let persisted = [item];
    const { fixture, app, user } = await setup({ items: async () => persisted });
    app.openItem(item);
    await fixture.whenStable();
    const editor = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    editor.draft.description = "Unsaved local draft";
    persisted = [{ ...item, title: "Updated through Codex", status: "testing" }, { ...item, id: "i2", title: "Created through Codex" }];
    window.dispatchEvent(new Event("focus"));
    await fixture.whenStable();
    expect(app.store.items()).toEqual(persisted);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("Created through Codex");
    expect(fixture.nativeElement.textContent).toContain("Updated through Codex");
    expect(editor.draft.description).toBe("Unsaved local draft");
    user.set(null as never);
    await fixture.whenStable();
    window.dispatchEvent(new Event("focus"));
    await fixture.whenStable();
    expect(app.store.items()).toEqual([]);
  });
  it("opens titles as text, saves title edits and confirms dismissal with unsaved title changes", async () => {
    const { fixture, app } = await setup({ saveItem: async (_project, draft) => ({ ...item, ...draft }) });
    app.openItem(item);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector("#item-title")).toBeNull();
    expect(fixture.nativeElement.querySelector(".item-title-text").textContent).toBe("Idea");
    fixture.nativeElement.querySelector('[aria-label="Edit title"]').click();
    await fixture.whenStable();
    const editor = fixture.nativeElement.querySelector("#item-title") as HTMLTextAreaElement;
    expect(editor).not.toBeNull();
    expect(document.activeElement).toBe(editor);
    editor.value = "Revised idea";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector("#item-title")).toBeNull();
    expect(fixture.nativeElement.querySelector(".item-title-text").textContent).toBe("Revised idea");
    expect(app.store.items()[0].title).toBe("Revised idea");
    expect(app.panel()).not.toBeNull();
    fixture.nativeElement.querySelector('[aria-label="Edit title"]').click();
    await fixture.whenStable();
    const reopened = fixture.nativeElement.querySelector("#item-title") as HTMLTextAreaElement;
    reopened.value = "Discard me";
    reopened.dispatchEvent(new Event("input", { bubbles: true }));
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.sheet-header [aria-label="Close story"]').click();
    await fixture.whenStable();
    expect(app.panel()).not.toBeNull();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    expect(panel.confirmation()?.action).toBe('close');
    expect(panel.draft.title).toBe('Discard me');
    panel.discardConfirmed();
    await fixture.whenStable();
    expect(app.panel()).toBeNull();
    expect(app.store.items()[0].title).toBe('Revised idea');
  });
  it("edits handoff and acceptance without mutating the loaded item or auto-completing it", async () => {
    const original: Item = { ...item, status: "testing", next_actor: "user", next_action: "Try it", acceptance_criteria: [{ text: "Mobile works", completed: false }] };
    let saved: unknown;
    const { fixture, app } = await setup({ items: async () => [original], saveItem: async (_project, draft) => { saved = draft; return { ...original, ...draft }; } });
    await app.store.load("u1");
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("Ready for Review");
    expect(fixture.nativeElement.textContent).toContain("Assigned to: Me");
    app.openItem(original);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    expect(fixture.nativeElement.querySelector('[name="nextActor"]')).not.toBeNull();
    panel.draft.acceptance_criteria![0].completed = true;
    panel.draft.next_actor = "codex";
    expect(original.acceptance_criteria![0].completed).toBe(false);
    await panel.saveFields(["next_actor", "acceptance_criteria"]);
    await fixture.whenStable();
    expect(saved).toMatchObject({ status: "testing", next_actor: "codex", next_action: "Try it", acceptance_criteria: [{ text: "Mobile works", completed: true }] });
  });
  it("saves explicit checklist states and prevents changes when persistence is blocked", async () => {
    const original: Item = { ...item, acceptance_criteria: [
      { text: 'First result', completed: false },
      { text: 'Other result', completed: true, checked_by: 'codex' },
    ] };
    const saved: ItemDraft[] = [];
    const { fixture, app } = await setup({ items: async () => [original], saveItem: async (_project, draft) => {
      saved.push(draft);
      return { ...original, ...draft };
    } });
    await app.store.load('u1');
    app.openItem(original);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const imagesPending = signal(true);
    const pending = vi.spyOn(panel, 'fieldImagesPending').mockImplementation(imagesPending);
    await panel.checkCriterion(0, true);
    expect(panel.draft.acceptance_criteria![0].completed).toBe(false);
    expect(saved).toHaveLength(0);
    fixture.detectChanges();
    const checkbox = () => fixture.nativeElement.querySelector('[aria-label="Accept: First result"]') as HTMLInputElement;
    expect(checkbox().disabled).toBe(true);
    imagesPending.set(false);
    await fixture.whenStable();
    expect(checkbox().disabled).toBe(false);
    checkbox().click();
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].acceptance_criteria).toEqual([
      { text: 'First result', completed: true, checked_by: 'user' }, original.acceptance_criteria![1],
    ]);
    await fixture.whenStable();
    expect(checkbox().checked).toBe(true);
    checkbox().click();
    await vi.waitFor(() => expect(saved).toHaveLength(2));
    expect(saved[1].acceptance_criteria).toEqual(original.acceptance_criteria);
    expect(original.acceptance_criteria![0].completed).toBe(false);
    pending.mockRestore();
  });
  it("collapses and expands the sidebar while keeping named project shortcuts", async () => {
    const { fixture } = await setup();
    const toggle = fixture.nativeElement.querySelector(".sidebar-toggle") as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    toggle.click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector(".app-shell").classList.contains("sidebar-collapsed")).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-label")).toBe("Expand sidebar");
    expect(fixture.nativeElement.querySelector(".project-nav button").getAttribute("aria-label")).toBe("DevPilot");
    expect(localStorage.getItem("devpilot-sidebar-collapsed")).toBe("true");
    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(localStorage.getItem("devpilot-sidebar-collapsed")).toBe("false");
  });
  it.each(['general', 'project'])('restores the collapsed sidebar after %s settings', async scope => {
    localStorage.setItem('devpilot-sidebar-collapsed', 'true');
    const { fixture, app } = await setup();
    const host: HTMLElement = fixture.nativeElement;
    const shell = host.querySelector<HTMLElement>('.app-shell')!;
    if (scope === 'project') app.openProjectSettings('p1');
    else app.openSettings();
    await fixture.whenStable();
    expect(shell.classList.contains('sidebar-collapsed')).toBe(false);
    expect(shell.hasAttribute('data-sidebar-motion')).toBe(false); // Reduced motion by default in this suite.
    expect(localStorage.getItem('devpilot-sidebar-collapsed')).toBe('true');
    host.querySelector<HTMLButtonElement>('#settings-back')!.click();
    await fixture.whenStable();
    expect(shell.classList.contains('sidebar-collapsed')).toBe(true);
    expect(shell.hasAttribute('data-sidebar-motion')).toBe(false);
    expect(localStorage.getItem('devpilot-sidebar-collapsed')).toBe('true');
  });
  it.each([false, true])("keeps the account menu open after account effects settle (collapsed: %s)", async collapsed => {
    const { fixture } = await setup();
    const toggle = fixture.nativeElement.querySelector(".sidebar-toggle") as HTMLButtonElement;
    if (collapsed) toggle.click();
    await fixture.whenStable();
    const trigger = fixture.nativeElement.querySelector("#account-trigger") as HTMLButtonElement;
    trigger.click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector(".app-shell").classList.contains("sidebar-collapsed")).toBe(collapsed);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.nativeElement.querySelector('.account-menu[inert]')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('#account-menu [role="menuitem"]')).toHaveLength(4);
    expect(fixture.nativeElement.querySelector("#account-menu")).not.toBeNull();
    expect(fixture.nativeElement.querySelector(".account-menu.staged-popup > #account-menu.popup-content")).not.toBeNull();
    fixture.nativeElement.querySelector('#account-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector("#account-menu")).toBeNull();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector("#account-trigger"));
  });
  it("restores the desktop sidebar preference without opening mobile navigation", async () => {
    localStorage.setItem("devpilot-sidebar-collapsed", "true");
    const { fixture, app } = await setup();
    expect(fixture.nativeElement.querySelector(".sidebar-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(app.mobileNav()).toBe(false);
    app.mobileNav.set(true);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector(".sidebar").classList.contains("open")).toBe(true);
  });
  it("renders a persisted non-default status when the list first opens", async () => {
    const { fixture, app } = await setup({
      items: async () => [{ ...item, status: "testing" }],
    });
    app.view.set("list");
    await fixture.whenStable();
    expect(
      (
        fixture.nativeElement.querySelector(
          ".status-select select",
        ) as HTMLSelectElement
      ).value,
    ).toBe("testing");
  });
  it("asks for a title before saving a whitespace-only new item", async () => {
    const saveItem = vi.fn();
    const { fixture, app } = await setup({ saveItem });
    app.openItem();
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel))
      .componentInstance as ItemPanel;
    panel.draft.title = "   ";
    panel.save();
    await fixture.whenStable();
    expect(panel.missingTitle()).toBe(true);
    expect(saveItem).not.toHaveBeenCalled();
  });
  it("keeps an open draft when the same user receives refreshed session metadata", async () => {
    const { fixture, user, app } = await setup();
    app.openItem();
    await fixture.whenStable();
    expect(app.panel()).not.toBeNull();
    user.set({ id: "u1", email: "updated@example.invalid" });
    await fixture.whenStable();
    expect(app.panel()).not.toBeNull();
  });
  it("restores the persisted status control after a rejected list change", async () => {
    const { fixture, app } = await setup({
      saveItem: async () => {
        throw new Error("Offline");
      },
    });
    app.view.set("list");
    await fixture.whenStable();
    const select = fixture.nativeElement.querySelector(
      ".status-select select",
    ) as HTMLSelectElement;
    select.value = "testing";
    select.dispatchEvent(new Event("change"));
    await fixture.whenStable();
    expect(app.store.items()[0].status).toBe("ideas");
    expect(select.value).toBe("ideas");
    expect(fixture.nativeElement.textContent).toContain("Offline");
  });
  it("shows the author beside each note, including unattributed older notes", async () => {
    const { fixture, app } = await setup({
      notes: async () => [
        { id: "n1", item_id: item.id, body: "Assistant note", author: "codex", created_at: "2026-11-11" },
        { id: "n2", item_id: item.id, body: "My note", author: "user", created_at: "2026-11-11" },
        { id: "n3", item_id: item.id, body: "Older note", created_at: "2026-11-11" },
      ],
    });
    app.openItem(item);
    await fixture.whenStable();
    const notes = [...fixture.nativeElement.querySelectorAll(".note") ] as HTMLElement[];
    expect(notes[0].textContent).toContain("Codex");
    expect(notes[1].textContent).toContain("Me");
    expect(notes[2].textContent).toContain("Unknown");
    for (const [index, note] of notes.entries()) {
      const labels = (await openNoteActions(note)).map(button => button.textContent?.trim());
      expect(labels).toContain('Copy note text');
      expect(labels.includes('Edit note')).toBe(index === 1);
      expect(labels.includes('Remove note')).toBe(index === 1);
      note.querySelector<HTMLButtonElement>('[aria-label="Note actions"]')!.click();
      await fixture.whenStable();
    }
  });
  it("keeps failed note edits, saves replacements and confirms removal", async () => {
    let note = { id: "n1", item_id: item.id, body: "Original", author: "user" as const, created_at: "2026-11-11" };
    let offline = true;
    const { fixture, app } = await setup({
      notes: async () => [note],
      editNote: async (_id, body) => {
        if (offline) throw new Error("Offline");
        return note = { ...note, body };
      },
      deleteNote: async () => { if (offline) throw new Error("Offline"); },
    });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.editNote(note);
    panel.editNoteBody = "Edited note";
    await panel.saveNote(note);
    await fixture.whenStable();
    expect(panel.editingNote()).toBe(note.id);
    expect(panel.editNoteBody).toBe("Edited note");
    expect(fixture.nativeElement.textContent).toContain("Offline");
    offline = false;
    await panel.saveNote(note);
    await fixture.whenStable();
    expect(panel.editingNote()).toBeNull();
    expect(fixture.nativeElement.querySelector(".note p").textContent).toBe("Edited note");
    vi.stubGlobal("confirm", () => { throw new Error("Browser confirmation must not be used"); });
    const openRemoval = async () => {
      const actions = await openNoteActions(fixture.nativeElement.querySelector('.note'));
      actions.find(button => button.textContent?.trim() === 'Remove note')!.click();
    };
    await openRemoval();
    await fixture.whenStable();
    expect(panel.notes().length).toBe(1);
    expect(fixture.nativeElement.querySelector(".note-confirmation")).not.toBeNull();
    (fixture.nativeElement.querySelector(".note-confirmation .text-button") as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector(".note-confirmation")).toBeNull();
    await openRemoval();
    await fixture.whenStable();
    offline = true;
    await panel.removeNote(note);
    expect(panel.notes().length).toBe(1);
    offline = false;
    await panel.removeNote(note);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector(".note")).toBeNull();
  });
  it("posts a note with Ctrl+Enter and leaves plain Enter alone", async () => {
    const { fixture, app } = await setup({
      addNote: async (item_id, body) => ({ id: "keyboard", item_id, body, author: "user", created_at: "2026-11-11" }),
    });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    const textarea = fixture.nativeElement.querySelector("#note-body") as HTMLTextAreaElement;
    textarea.value = "Keyboard note";
    textarea.dispatchEvent(new Event("input"));
    await fixture.whenStable();
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await fixture.whenStable();
    expect(panel.noteBody).toBe("Keyboard note");
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(panel.noteBody).toBe("");
    expect(panel.notes()[0].body).toBe("Keyboard note");
  });
  it("preserves a pending note draft when saving the item", async () => {
    const { fixture, app } = await setup({ saveItem: async () => item });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel))
      .componentInstance as ItemPanel;
    panel.noteBody = "Do not lose this note";
    panel.save();
    await fixture.whenStable();
    expect(app.panel()).not.toBeNull();
    expect(panel.noteBody).toBe("Do not lose this note");
  });
  it("autosaves fields without saving an unconfirmed description or closing the card", async () => {
    const { fixture, app } = await setup({ saveItem: async (_project, draft) => ({ ...item, ...draft }) });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    expect(fixture.nativeElement.querySelector(".description-actions")).toBeNull();
    expect(fixture.nativeElement.querySelector(".item-timestamp")).toBeNull();
    expect(fixture.nativeElement.querySelector(".acceptance-section").open).toBe(false);
    fixture.nativeElement.querySelector("#edit-item-description").click();
    await fixture.whenStable();
    const description = fixture.nativeElement.querySelector('[name="description"]') as HTMLTextAreaElement;
    description.value = "Unconfirmed description";
    description.dispatchEvent(new Event("input"));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector(".description-actions button.primary").textContent.trim()).toBe("Save");
    panel.draft.priority = "high";
    await panel.saveFields(["priority"]);
    await fixture.whenStable();
    expect(app.panel()).not.toBeNull();
    expect(app.store.items()[0]).toMatchObject({ priority: "high", description: "" });
    expect(panel.draft.description).toBe("Unconfirmed description");
    await panel.saveFields(["description"]);
    await fixture.whenStable();
    expect(app.store.items()[0].description).toBe("Unconfirmed description");
    expect(fixture.nativeElement.querySelector('[name="nextAction"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain("Save changes");
  });
  it("keeps ordinary notes informational and preserves the draft on failure", async () => {
    const saveItem = vi.fn();
    const { fixture, app } = await setup({ addNote: async () => { throw new Error("Offline"); }, saveItem });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.noteBody = "Information only";
    await panel.addNote();
    expect(panel.noteBody).toBe("Information only");
    expect(panel.notesError()).toBe("Offline");
    expect(saveItem).not.toHaveBeenCalled();
  });
  it("retains failed autosave edits and retries without posting a note", async () => {
    let attempts = 0;
    const addNote = vi.fn();
    const { fixture, app } = await setup({ addNote, saveItem: async (_project, draft) => {
      if (++attempts === 1) throw new Error("Save failed");
      return { ...item, ...draft };
    } });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.draft.priority = "high";
    await panel.saveFields(["priority"]);
    expect(panel.saveError()).toBe("Save failed");
    expect(panel.draft.priority).toBe("high");
    panel.retrySave();
    await fixture.whenStable();
    expect(panel.saveError()).toBe("");
    expect(app.store.items()[0].priority).toBe("high");
    expect(addNote).not.toHaveBeenCalled();
  });
  it.each([
    { shortcut: 'Brainstorm', stage: 'Brainstorm', cwd: 'C:/project', starts: false },
    { shortcut: 'Start Build', stage: 'Build', cwd: 'C:/project', starts: true },
    { shortcut: 'Start Build', stage: 'Build', cwd: '', starts: false },
  ])('opens $stage via $shortcut with configured folder "$cwd"', async ({ shortcut, stage, cwd, starts }) => {
    const run: CodexRun = { id: 'run1', mode: 'implementation', status: 'running', cwd, thread_id: 'thread1', summary: '', pending: [] };
    const start = vi.fn(async () => run);
    const client: CodexClient = {
      config: async () => ({ cwd }), configure: async () => ({ cwd }),
      state: async () => null, start, reply: async () => run, stop: async () => run,
    };
    const { fixture, app } = await setup({}, client);
    app.openItem(item);
    await fixture.whenStable();

    const shortcuts = Array.from(fixture.nativeElement.querySelectorAll('dp-story-work-entry button') as NodeListOf<HTMLButtonElement>);
    expect(shortcuts.map(button => button.textContent?.trim())).toEqual(['Brainstorm', 'Start Build']);
    shortcuts.find(button => button.textContent?.trim() === shortcut)!.click();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.story-workspace-nav [aria-current="page"]')?.textContent.trim()).toBe(stage);
    if (starts) {
      expect(start).toHaveBeenCalledExactlyOnceWith(item.id, '', 'implementation', undefined);
    } else {
      expect(start).not.toHaveBeenCalled();
    }
  });
  it("shows a completed clarification and sends approval text from the desktop card", async () => {
    const run: CodexRun = { id: 'run1', status: 'needs_input', cwd: 'C:/project', thread_id: 'thread1', summary: 'Approve moving ideas to Brainstorm?', pending: [] };
    const start = vi.fn(async () => ({ ...run, status: 'running' as const }));
    const client: CodexClient = {
      config: async () => ({ cwd: 'C:/project' }), configure: async () => ({ cwd: 'C:/project' }),
      state: async () => run, start, reply: async () => run, stop: async () => run,
    };
    const { fixture, app } = await setup({}, client);
    app.openItem(item);
    await fixture.whenStable();
    const nextAction = fixture.nativeElement.querySelector('dp-story-work-entry button') as HTMLButtonElement;
    expect(nextAction.textContent).toContain('Answer Codex');
    nextAction.click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.item-sheet-workspace')).not.toBeNull();
    const request = fixture.nativeElement.querySelector('.codex-followup');
    expect(request.textContent).toContain(run.summary);
    const reply = request.querySelector('textarea') as HTMLTextAreaElement;
    const send = request.querySelector('button.secondary') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    reply.value = 'Approved, use the Brainstorm lane.';
    reply.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    send.click();
    await fixture.whenStable();
    expect(start).toHaveBeenCalledWith(item.id, 'Approved, use the Brainstorm lane.', undefined, undefined);
    expect(fixture.nativeElement.querySelector('.codex-followup')).toBeNull();
    fixture.nativeElement.querySelector('.story-workspace-header button').click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.item-sheet-workspace')).toBeNull();
    expect(app.panel()?.item?.id).toBe(item.id);
  });
  it("approves a proposal without typing a reply", async () => {
    const run: CodexRun = { id: 'run1', status: 'needs_input', cwd: 'C:/project', thread_id: 'thread1', summary: 'Approve the proposed workflow?', pending: [], attention: { kind: 'proposal', options: [] } };
    const start = vi.fn(async () => ({ ...run, status: 'running' as const }));
    const client: CodexClient = {
      config: async () => ({ cwd: 'C:/project' }), configure: async () => ({ cwd: 'C:/project' }),
      state: async () => run, start, reply: async () => run, stop: async () => run,
    };
    const { fixture, app } = await setup({}, client);
    app.openItem(item);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('dp-story-work-entry button').click();
    await fixture.whenStable();
    const button = fixture.nativeElement.querySelector('.codex-approve-proposal') as HTMLButtonElement;
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    button.click();
    await fixture.whenStable();
    expect(start).toHaveBeenCalledWith(item.id, '', undefined, 'approve_proposal');
    expect(fixture.nativeElement.querySelector('.codex-followup')).toBeNull();
  });
  it("sends the message after an asynchronous image upload on the first request", async () => {
    const run: CodexRun = { id: 'run1', status: 'review', cwd: 'C:/project', thread_id: 'thread1', summary: '', pending: [] };
    const start = vi.fn(async () => ({ ...run, status: 'running' as const }));
    const client: CodexClient = {
      config: async () => ({ cwd: 'C:/project' }), configure: async () => ({ cwd: 'C:/project' }),
      state: async () => run, start, reply: async () => run, stop: async () => run,
    };
    const uploaded = { id: 'image1', name: 'example.png', url: '/api/images/example.png', mime_type: 'image/png', size: 5 };
    let finishUpload!: (images: typeof uploaded[]) => void;
    const uploadCardImages = vi.fn(() => new Promise<typeof uploaded[]>(resolve => { finishUpload = resolve; }));
    const { fixture, app } = await setup({ uploadCardImages }, client);
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.noteBody = 'Please inspect this';
    panel.noteImagePreviews.set([{ upload: { name: 'example.png', mime_type: 'image/png', data_base64: 'aGVsbG8=' }, url: 'data:image/png;base64,aGVsbG8=', size: 5 }]);
    fixture.detectChanges();
    const sending = panel.requestWork();
    // A real upload yields to rendering, propagating the temporary blocked input.
    fixture.detectChanges();
    expect(panel.codexPanel()?.blocked()).toBe(true);
    expect(panel.codexPanel()?.working()).toBe(true);
    await panel.requestWork();
    expect(uploadCardImages).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    finishUpload([uploaded]);
    await sending;
    expect(start).toHaveBeenCalledExactlyOnceWith(item.id, 'Please inspect this\n\n![example.png](/api/images/example.png)', undefined, undefined);
    expect(panel.noteBody).toBe('');
    expect(panel.noteImagePreviews()).toEqual([]);
  });
  it("uses the shared composer for work, retains failed requests, and keeps normal notes separate", async () => {
    const run: CodexRun = { id: "run1", status: "review", cwd: "C:/project", thread_id: "thread1", summary: "", pending: [] };
    let fail = true;
    const requests: string[] = [];
    const client: CodexClient = {
      config: async () => ({ cwd: "C:/project" }), configure: async () => ({ cwd: "C:/project" }),
      state: async () => run,
      start: async (id, body) => { expect(id).toBe(item.id); if (fail) throw new Error("Start failed"); requests.push(body ?? ""); return { ...run, status: "running" }; },
      reply: async () => run, stop: async () => run,
    };
    const { fixture, app } = await setup({ addNote: async (item_id, body) => ({ id: "info", item_id, body, author: "user", created_at: "" }) }, client);
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel)).componentInstance as ItemPanel;
    panel.noteBody = "Information only";
    await panel.addNote();
    expect(requests).toEqual([]);
    panel.noteBody = "Please continue";
    await fixture.whenStable();
    await panel.requestWork();
    expect(panel.noteBody).toBe("Please continue");
    expect(panel.codexPanel()?.error()).toBe("Start failed");
    fail = false;
    await panel.requestWork();
    expect(requests).toEqual(["Please continue"]);
    expect(panel.noteBody).toBe("");
    expect(panel.codexPanel()?.active()).toBe(true);
  });
  it("does not add a note while the initial notes request is pending", async () => {
    let resolve!: (notes: []) => void;
    let calls = 0;
    const { fixture, app } = await setup({
      notes: () => new Promise((r) => (resolve = r)),
      addNote: async () => {
        calls++;
        return { id: "n1", item_id: "i1", body: "Note", created_at: "" };
      },
    });
    app.openItem(item);
    await fixture.whenStable();
    const panel = fixture.debugElement.query(By.directive(ItemPanel))
      .componentInstance as ItemPanel;
    panel.noteBody = "Note";
    await panel.addNote();
    expect(calls).toBe(0);
    resolve([]);
    await fixture.whenStable();
  });
});
