import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { CODEX_RUNS } from '../core/codex-runs';
import { RepositoryChoice } from './repository-choice';

afterEach(() => TestBed.resetTestingModule());

it.each([
  ['none', false, 'Set up Git', 'git', false],
  ['none', false, 'Continue without Git', 'direct', false],
  ['none', true, 'Set up Git', 'git', true],
  ['ready', true, 'Use existing repository', 'git', false],
  ['ready', true, 'Continue without Git', 'direct', false],
] as const)('handles %s with files=%s and %s', async (status, hasFiles, label, mode, initializeOnly) => {
  const cwd = 'C:/Projects/Example';
  const repository = vi.fn().mockResolvedValueOnce({ cwd, status, hasFiles })
    .mockResolvedValue({ cwd, status: initializeOnly ? 'empty' : 'ready', hasFiles, mode });
  TestBed.configureTestingModule({ providers: [{ provide: CODEX_RUNS, useValue: { repository } }] });
  const fixture = TestBed.createComponent(RepositoryChoice);
  fixture.componentRef.setInput('projectId', 'example');
  fixture.componentRef.setInput('wizard', true);
  const advance = vi.fn();
  fixture.componentInstance.chosen.subscribe(advance);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  expect(host.textContent).toContain(cwd);
  Array.from(host.querySelectorAll('button')).find(button => button.textContent.trim() === label)!.click();
  await fixture.whenStable();
  expect(repository).toHaveBeenLastCalledWith('example', { cwd, status, mode, initializeOnly });
  expect(advance).toHaveBeenCalledTimes(initializeOnly ? 0 : 1);
});

it.each([false, true])('shows only Git setup in direct folder settings (saved=%s)', async saved => {
  const repository = vi.fn().mockResolvedValue({ cwd: 'C:/Projects/Example', status: 'none', saved, mode: 'direct', hasFiles: false });
  TestBed.configureTestingModule({ providers: [{ provide: CODEX_RUNS, useValue: { repository } }] });
  const fixture = TestBed.createComponent(RepositoryChoice);
  fixture.componentRef.setInput('projectId', 'example');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  expect(host.textContent).toContain('Current mode: Working without Git');
  expect(host.textContent).not.toContain('C:/Projects/Example');
  expect(host.textContent?.match(/\(recommended\)/g)).toHaveLength(1);
  expect(Array.from(host.querySelectorAll('button'), button => button.textContent.trim())).toEqual(['Set up Git (recommended)']);
  expect(repository).toHaveBeenCalledTimes(1);
});
