import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ErrorNotice } from './error-notice';
import { requestFailure } from '../core/error-info';

afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('error notice', () => {
  it('shows only a short alert for rejected local sign-in credentials', async () => {
    await TestBed.configureTestingModule({ imports: [ErrorNotice] }).compileComponents();
    const fixture = TestBed.createComponent(ErrorNotice);
    fixture.componentRef.setInput('context', 'Sign-in or account action failed.');
    fixture.componentRef.setInput('error', requestFailure('/auth/login', 'POST', 401, 'Incorrect username or password.'));
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert.querySelector('.sr-only').textContent.trim()).toBe('Error.');
    expect(alert.querySelector('.error-explanation').textContent.trim()).toBe('Incorrect username or password.');
    expect(alert.querySelectorAll('p')).toHaveLength(1);
    expect(alert.querySelector('details')).toBeNull();
  });

  it('starts with diagnostics collapsed and copies the explanation and details', async () => {
    await TestBed.configureTestingModule({ imports: [ErrorNotice] }).compileComponents();
    const fixture = TestBed.createComponent(ErrorNotice);
    fixture.componentRef.setInput('error', requestFailure('/items/i/codex/prepare', 'POST', 409, 'The target folder has uncommitted work.'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('details').open).toBe(false);
    expect(fixture.nativeElement.querySelector('pre').textContent).toContain('POST /api/items/i/codex/prepare');
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await fixture.componentInstance.copy();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Commit or stash those changes in Git'));
    expect(fixture.componentInstance.copied()).toBe(true);
  });
  it('keeps details selectable if automatic copying fails', async () => {
    await TestBed.configureTestingModule({ imports: [ErrorNotice] }).compileComponents();
    const fixture = TestBed.createComponent(ErrorNotice);
    fixture.componentRef.setInput('error', 'An unexpected error occurred.');
    fixture.detectChanges();
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Unavailable')) } });
    await fixture.componentInstance.copy();
    fixture.detectChanges();
    expect(fixture.componentInstance.copyFailed()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('copy them manually');
    expect(fixture.nativeElement.querySelector('pre').getAttribute('tabindex')).toBe('0');
  });
});
