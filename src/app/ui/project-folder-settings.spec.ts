import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { CODEX_RUNS } from '../core/codex-runs';
import { REPOSITORY } from '../core/repository';
import { CodexConnectionSetup } from './codex-connection-setup';

afterEach(() => TestBed.resetTestingModule());

it('saves only a changed folder and restores the saved path on cancel', async () => {
  const config = vi.fn(async () => ({ cwd: 'C:/Projects/One' }));
  const configure = vi.fn(async (_id: string, cwd: string) => ({ cwd }));
  const pickProjectFolder = vi.fn().mockResolvedValueOnce('c:/projects/one/').mockResolvedValue('C:/Projects/Two');
  TestBed.configureTestingModule({ providers: [
    { provide: CODEX_RUNS, useValue: { config, configure } },
    { provide: REPOSITORY, useValue: { pickProjectFolder } },
  ] });
  const fixture = TestBed.createComponent(CodexConnectionSetup);
  fixture.componentRef.setInput('project', { id: 'one' });
  fixture.componentRef.setInput('desktop', true);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  const save = host.querySelector<HTMLButtonElement>('.folder-actions .primary')!;
  const cancel = () => host.querySelector<HTMLButtonElement>('.folder-actions .secondary');
  expect(save.textContent?.trim()).toBe('Save changes');
  expect(save.disabled).toBe(true);
  expect(cancel()).toBeNull();
  await fixture.componentInstance.browse();
  fixture.detectChanges();
  expect(save.disabled).toBe(true);
  expect(cancel()).toBeNull();
  await fixture.componentInstance.browse();
  fixture.detectChanges();
  expect(save.disabled).toBe(false);
  expect(cancel()?.textContent).toBe('Cancel');
  cancel()!.click();
  fixture.detectChanges();
  expect(cancel()).toBeNull();
  expect(host.querySelector('.folder-path')?.textContent).toBe('C:/Projects/One');
  expect(configure).not.toHaveBeenCalled();
  await fixture.componentInstance.browse();
  const saving = fixture.componentInstance.save();
  fixture.detectChanges();
  expect(save.disabled).toBe(true);
  expect(cancel()).toBeNull();
  await saving;
  fixture.detectChanges();
  expect(configure).toHaveBeenCalledWith('one', 'C:/Projects/Two');
  expect(host.textContent).toContain('Project folder saved.');
  expect(save.disabled).toBe(true);
  expect(cancel()).toBeNull();
});
