import { LoadingDots } from './loading-dots';
import { NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, Component, computed, DestroyRef, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { gitChangeTree, type GitFileChange } from '../core/git-graph';
import { HistoryMatchText } from './history-match-text';
import { DiffMinimap } from './diff-minimap';
import { alignDiffLines, diffFoldKey, inlineEditsByLine, parseFileDiff, readDiffFolds, readDiffWrapPreference, readFullFilePreference, readSideBySidePreference, saveDiffFolds, saveDiffWrapPreference, saveFullFilePreference, saveSideBySidePreference } from '../core/git-file-diff';
import { Icon } from './icon';
import { ModalDialog } from './modal-dialog';

let nextDiffTitle = 0;

@Component({
  selector: 'dp-git-change-browser',
  imports: [LoadingDots, NgTemplateOutlet, HistoryMatchText, DiffMinimap, Icon, ModalDialog],
  templateUrl: './git-change-browser.html',
  styleUrl: './git-change-browser.css',
  host: { '[class.panel-variant]': 'variant() === "panel"' },
})
export class GitChangeBrowser {
  protected readonly fileStatusSymbols: Readonly<Partial<Record<string, string>>> = { A: '+', D: '-', M: '~' };
  protected readonly fileStatusNames: Readonly<Partial<Record<string, string>>> = {
    A: 'Added', C: 'Copied', D: 'Deleted', M: 'Modified', R: 'Renamed',
    T: 'File type changed', U: 'Unmerged', X: 'Unknown status', B: 'Broken pairing',
  };
  readonly files = input.required<GitFileChange[]>();
  readonly variant = input<'compact' | 'panel'>('compact');
  readonly projectName = input('Repository');
  readonly matchWords = input<readonly string[]>([]);
  readonly disabled = input(false);
  readonly supportsFullFile = input(true);
  readonly wrapByDefault = input<boolean>();
  readonly sourceKey = input.required<string>();
  readonly beforeLabel = input('');
  readonly afterLabel = input('');
  readonly readDiff = input.required<(source: string, path: string, signal: AbortSignal, full: boolean) => Promise<{ patch: string }>>();
  protected readonly titleId = 'file-diff-title-' + (++nextDiffTitle);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly diffFile = signal('');
  private readonly fullFilePreference = signal(readFullFilePreference());
  protected readonly fullFile = computed(() => this.supportsFullFile() && this.fullFilePreference());
  private readonly compactPatch = signal<string | null>(null);
  private readonly fullPatch = signal<string | null>(null);
  protected readonly diffPatch = computed(() => (this.fullFile() ? this.fullPatch() : this.compactPatch()) ?? '');
  protected readonly diffSections = computed(() => parseFileDiff(this.diffPatch()));
  protected readonly sideBySide = signal(readSideBySidePreference());
  private readonly wrapPreference = signal(readDiffWrapPreference());
  protected readonly wrapText = computed(() => this.wrapPreference() ?? this.wrapByDefault() ?? this.sideBySide());
  protected readonly linkedSplit = computed(() => this.sideBySide() && !this.wrapText() && !!this.diffSections().length);
  protected toggleWrapText(): void {
    const wrap = !this.wrapText();
    this.wrapPreference.set(wrap);
    saveDiffWrapPreference(wrap);
  }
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
  private readonly diffContentBody = viewChild<ElementRef<HTMLElement>>('diffContentBody');
  protected readonly diffScrollsVertically = signal(false);
  private readonly diffPanel = viewChild<ElementRef<HTMLDialogElement>>('diffPanel');

  protected jumpToChange(step: -1 | 1, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const next = this.activeChange() + step;
    const section = this.changeSections()[next];
    if (section === undefined) return;
    if (this.sectionCollapsed(section)) this.toggleSection(section);
    this.activeChange.set(next);
  }
  protected readonly collapsedSections = signal(new Set<number>());
  private readonly foldKey = computed(() => diffFoldKey(this.sourceKey(), this.diffFile()));

  protected sectionCollapsed(index: number): boolean {
    return !this.fullFile() && this.collapsedSections().has(index);
  }

  protected toggleSection(index: number): void {
    if (this.fullFile()) return;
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
    this.fullFilePreference.update(full => !full);
    saveFullFilePreference(this.fullFile());
    this.restoreDiffFolds();
    this.diffStatus.set('');
    if ((this.fullFile() ? this.fullPatch() : this.compactPatch()) === null) void this.loadFileDiff();
    else if (this.changeSections().length) this.activeChange.set(0);
  }
  protected readonly diffStatus = signal('');
  protected readonly diffLoading = signal(false);
  private diffRequest?: AbortController;

  protected openFileDiff(path: string): void {
    if (this.disabled() || (this.variant() === 'panel' && this.diffFile() === path && !this.diffStatus())) return;
    this.selectFile(path);
    this.diffPanel()?.nativeElement.showModal();
  }

  private selectFile(path: string): void {
    this.clearFileDiff();
    this.diffFile.set(path);
    if (!path) return;
    this.restoreDiffFolds();
    void this.loadFileDiff();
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

  private restoreDiffFolds(): void {
    this.collapsedSections.set(this.fullFile() ? new Set() : readDiffFolds(this.foldKey()));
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

  protected navigateDiffFile(event: Event, step: -1 | 1, dialog?: HTMLDialogElement): void {
    if (event.defaultPrevented || (dialog && !dialog.open)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.diffPaths()[this.diffFileIndex() + step]) return;
    // Keep keyboard focus in the dialog while the old file's content is replaced.
    dialog?.focus({ preventScroll: true });
    this.moveDiffFile(step);
  }

  protected allowSplitScroll(event: Event, pane: HTMLElement): void {
    if (this.linkedSplit() && event.target === pane && pane.scrollWidth > pane.clientWidth) {
      // Let the focused scroll region handle the arrow instead of navigating files.
      event.stopPropagation();
    }
  }

  protected moveDiffFile(step: -1 | 1): void {
    const index = this.diffFileIndex();
    const path = this.diffPaths()[index + step];
    if (index < 0 || !path) return;
    this.selectFile(path);
  }
  protected fileTreeLabel(name: string, path: string): string {
    return this.matchWords().some(word => word.includes('/') && path.toLowerCase().includes(word)) ? path : name;
  }

  constructor() {
    afterRenderEffect(onCleanup => {
      const pane = this.diffScroll()?.nativeElement;
      const content = this.diffContentBody()?.nativeElement;
      if (!pane || !content || !this.linkedSplit()) return;
      // Sections can change without changing the viewport's size.
      this.diffSections();
      this.collapsedSections();
      const lines = content.querySelectorAll<HTMLElement>('.split-code > code');
      let horizontalOffset: number | undefined;
      const syncOffset = () => {
        const offset = -pane.scrollLeft;
        if (offset === horizontalOffset) return;
        horizontalOffset = offset;
        content.style.setProperty('--split-scroll-offset', `${offset}px`);
      };
      const measure = () => {
        let overflow = 0;
        lines.forEach(line => {
          if (line.parentElement) {
            overflow = Math.max(overflow, line.getBoundingClientRect().width - line.parentElement.getBoundingClientRect().width);
          }
        });
        pane.style.setProperty('--split-scroll-range', `${Math.ceil(overflow)}px`);
        syncOffset();
      };
      measure();
      const resize = new ResizeObserver(measure);
      resize.observe(pane);
      resize.observe(content);
      pane.addEventListener('scroll', syncOffset, { passive: true });
      onCleanup(() => {
        resize.disconnect();
        pane.removeEventListener('scroll', syncOffset);
        pane.style.removeProperty('--split-scroll-range');
        content.style.removeProperty('--split-scroll-offset');
      });
    });
    afterRenderEffect(onCleanup => {
      const pane = this.diffScroll()?.nativeElement;
      const content = this.diffContentBody()?.nativeElement;
      if (!pane || !content) {
        this.diffScrollsVertically.set(false);
        return;
      }
      const measure = () => this.diffScrollsVertically.set(pane.clientHeight > 0 && pane.scrollHeight > pane.clientHeight);
      measure();
      // The pane can stay the same height while folding or wrapping changes its content height.
      const resize = new ResizeObserver(measure);
      resize.observe(pane);
      resize.observe(content);
      onCleanup(() => resize.disconnect());
    });
    effect(() => {
      if (this.variant() !== 'panel') return;
      const source = this.sourceKey();
      const paths = this.diffPaths();
      untracked(() => {
        const current = this.diffFile();
        if (source !== this.inlineSource || !paths.includes(current)) {
          this.inlineSource = source;
          this.selectFile(paths[0] ?? '');
        }
      });
    });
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
  private inlineSource?: string;
}
