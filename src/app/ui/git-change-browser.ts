import { NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, Component, computed, DestroyRef, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { gitChangeTree, type GitFileChange } from '../core/git-graph';
import { HistoryMatchText } from './history-match-text';
import { DiffMinimap } from './diff-minimap';
import { alignDiffLines, diffFoldKey, inlineEditsByLine, parseFileDiff, readDiffFolds, readFullFilePreference, readSideBySidePreference, saveDiffFolds, saveFullFilePreference, saveSideBySidePreference } from '../core/git-file-diff';
import { Icon } from './icon';

let nextDiffTitle = 0;

@Component({
  selector: 'dp-git-change-browser',
  imports: [NgTemplateOutlet, HistoryMatchText, DiffMinimap, Icon],
  templateUrl: './git-change-browser.html',
  styleUrl: './git-change-browser.css',
})
export class GitChangeBrowser {
  protected readonly fileStatusSymbols: Readonly<Partial<Record<string, string>>> = { A: '+', D: '-', M: '~' };
  protected readonly fileStatusNames: Readonly<Partial<Record<string, string>>> = {
    A: 'Added', C: 'Copied', D: 'Deleted', M: 'Modified', R: 'Renamed',
    T: 'File type changed', U: 'Unmerged', X: 'Unknown status', B: 'Broken pairing',
  };
  readonly files = input.required<GitFileChange[]>();
  readonly projectName = input('Repository');
  readonly matchWords = input<readonly string[]>([]);
  readonly disabled = input(false);
  readonly sourceKey = input.required<string>();
  readonly beforeLabel = input('');
  readonly afterLabel = input('');
  readonly readDiff = input.required<(source: string, path: string, signal: AbortSignal, full: boolean) => Promise<{ patch: string }>>();
  protected readonly titleId = 'file-diff-title-' + (++nextDiffTitle);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly diffFile = signal('');
  protected readonly fullFile = signal(readFullFilePreference());
  private readonly compactPatch = signal<string | null>(null);
  private readonly fullPatch = signal<string | null>(null);
  protected readonly diffPatch = computed(() => (this.fullFile() ? this.fullPatch() : this.compactPatch()) ?? '');
  protected readonly diffSections = computed(() => parseFileDiff(this.diffPatch()));
  protected readonly sideBySide = signal(readSideBySidePreference());
  protected setSideBySide(split: boolean): void {
    this.sideBySide.set(split);
    saveSideBySidePreference(split);
  }
  protected readonly splitSections = computed(() => this.diffSections().map(section => alignDiffLines(section.lines)));
  protected readonly unifiedEdits = computed(() => this.splitSections().map(inlineEditsByLine));
  protected readonly changeSections = computed(() => this.diffSections().flatMap((section, index) =>
    section.lines.filter(line => line.changeStart !== undefined).map(() => index)));
  protected readonly activeChange = signal(-1);
  private readonly diffScroll = viewChild<ElementRef<HTMLElement>>('diffScroll');

  protected jumpToChange(step: -1 | 1, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const next = this.activeChange() + step;
    const section = this.changeSections()[next];
    if (section === undefined) return;
    if (this.collapsedSections().has(section)) this.toggleSection(section);
    this.activeChange.set(next);
  }
  protected readonly collapsedSections = signal(new Set<number>());
  private readonly foldKey = computed(() => diffFoldKey(this.sourceKey(), this.diffFile(), this.fullFile()));

  protected toggleSection(index: number): void {
    const collapsed = new Set(this.collapsedSections());
    if (collapsed.has(index)) collapsed.delete(index);
    else collapsed.add(index);
    this.collapsedSections.set(collapsed);
    saveDiffFolds(this.foldKey(), collapsed);
  }

  protected toggleFileContext(): void {
    this.activeChange.set(-1);
    this.diffRequest?.abort();
    this.diffLoading.set(false);
    this.fullFile.update(full => !full);
    saveFullFilePreference(this.fullFile());
    this.collapsedSections.set(readDiffFolds(this.foldKey()));
    this.diffStatus.set('');
    if ((this.fullFile() ? this.fullPatch() : this.compactPatch()) === null) void this.loadFileDiff();
    else if (this.changeSections().length) this.activeChange.set(0);
  }
  protected readonly diffStatus = signal('');
  protected readonly diffLoading = signal(false);
  private diffRequest?: AbortController;

  protected async openFileDiff(path: string, dialog: HTMLDialogElement): Promise<void> {
    if (this.disabled()) return;
    this.clearFileDiff();
    this.diffFile.set(path);
    this.collapsedSections.set(readDiffFolds(this.foldKey()));
    dialog.showModal();
    await this.loadFileDiff();
  }

  private async loadFileDiff(): Promise<void> {
    const source = this.sourceKey();
    const full = this.fullFile();
    const request = this.diffRequest = new AbortController();
    this.diffStatus.set('');
    this.diffLoading.set(true);
    try {
      const { patch } = await this.readDiff()(source, this.diffFile(), request.signal, full);
      if (request.signal.aborted) return;
      if (typeof patch !== 'string') throw new Error('File diff unavailable.');
      (full ? this.fullPatch : this.compactPatch).set(patch);
      if (this.changeSections().length) this.activeChange.set(0);
      this.diffStatus.set(patch ? '' : 'No changes for this file.');
    } catch {
      if (!request.signal.aborted) this.diffStatus.set('Could not load the file diff.');
    } finally {
      if (!request.signal.aborted) this.diffLoading.set(false);
    }
  }

  protected clearFileDiff(): void {
    this.diffLoading.set(false);
    this.activeChange.set(-1);
    this.diffRequest?.abort();
    this.diffRequest = undefined;
    this.compactPatch.set(null);
    this.fullPatch.set(null);
    this.collapsedSections.set(new Set());
  }
  protected readonly changedTree = computed(() => gitChangeTree(this.files(), this.projectName()));
  protected readonly diffPaths = computed(() => {
    const paths: string[] = [];
    const visit = (folder: ReturnType<typeof gitChangeTree>) => {
      for (const child of folder.folders.values()) visit(child);
      for (const file of folder.files) paths.push(file.path);
    };
    visit(this.changedTree());
    return paths;
  });
  protected readonly diffFileIndex = computed(() => this.diffPaths().indexOf(this.diffFile()));

  protected navigateDiffFile(event: Event, step: -1 | 1, dialog: HTMLDialogElement): void {
    if (event.defaultPrevented || !dialog.open) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.diffPaths()[this.diffFileIndex() + step]) return;
    // Keep keyboard focus in the dialog while the old file's content is replaced.
    dialog.focus({ preventScroll: true });
    this.moveDiffFile(step);
  }

  protected moveDiffFile(step: -1 | 1): void {
    const index = this.diffFileIndex();
    const path = this.diffPaths()[index + step];
    if (index < 0 || !path) return;
    this.clearFileDiff();
    this.diffFile.set(path);
    this.collapsedSections.set(readDiffFolds(this.foldKey()));
    void this.loadFileDiff();
  }
  protected fileTreeLabel(name: string, path: string): string {
    return this.matchWords().some(word => word.includes('/') && path.toLowerCase().includes(word)) ? path : name;
  }

  constructor() {
    afterRenderEffect(() => {
      const pane = this.diffScroll()?.nativeElement;
      this.sideBySide();
      const index = this.activeChange();
      if (!pane || index < 0) return;
      const row = pane.querySelector<HTMLElement>(`[data-change-start="${index}"]`);
      if (row) pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3;
    });
    this.destroyRef.onDestroy(() => this.diffRequest?.abort());
  }
}
