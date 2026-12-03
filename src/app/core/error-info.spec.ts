import { describe, expect, it } from 'vitest';
import { errorInfo, errorText, requestFailure, safeErrorText } from './error-info';

describe('actionable errors', () => {
  it('distinguishes missing routes from missing records', () => {
    expect(requestFailure('/items/i/codex/permissions', 'GET', 404, 'Route not found.')).toContain('Restart DevPilot');
    expect(requestFailure('/items/i', 'GET', 404, 'Item not found.')).not.toContain('Restart DevPilot');
  });
  it('keeps diagnostics separate from the explanation', () => {
    const info = errorInfo(requestFailure('/items/i/notes?token=private', 'POST', 500, 'Database failure'));
    expect(info.summary).toContain('story notes');
    expect(info.summary).toContain('does not mean your input was wrong');
    expect(info.details).toContain('POST /api/items/i/notes');
    expect(info.details).not.toContain('private');
  });
  it('gives recovery for network, authentication and unexpected responses', () => {
    expect(requestFailure('/items', 'POST', 0, 'Failed to fetch')).toContain('check whether it was saved');
    expect(requestFailure('/auth/session', 'GET', 401, 'Unauthorized')).toContain('sign in again');
    expect(requestFailure('/items', 'GET', 200, 'Invalid JSON')).toContain('unexpected response');
  });
  it('keeps diagnostics for other sign-in failures', () => {
    const network = errorInfo(requestFailure('/auth/login', 'POST', 0, 'Failed to fetch'));
    expect(network.summary).toContain('Check your connection');
    expect(network.details).toContain('POST /api/auth/login');

    const unexpected = errorInfo(requestFailure('/auth/login', 'POST', 401, 'The server response was not valid JSON.'));
    expect(unexpected.details).toContain('The server response was not valid JSON.');
  });
  it('explains the exact preparation blocker instead of suggesting refresh', () => {
    const info = errorInfo(requestFailure('/items/i/codex/prepare', 'POST', 409, 'The target folder has uncommitted work. Commit or stash it before preparing or merging.'));
    expect(info.summary).toContain('Couldn’t prepare this story for testing.');
    expect(info.summary).toContain('Commit or stash those changes in Git');
    expect(info.summary).not.toContain('Refresh the latest state');
  });
  it('redacts common credentials and keeps unknown causes honest', () => {
    expect(safeErrorText('token=private Bearer abc sk-proj-secret https://u:p@example.com/a?key=private')).not.toMatch(/private|abc|sk-proj|u:p/);
    expect(errorInfo('Unrecognized failure').recovery).toContain('exact cause is unknown');
    expect(errorText(null)).toBe('An unexpected error occurred.');
  });
  it('redacts entire authentication and cookie header values', () => {
    const redacted = safeErrorText('Authorization: Basic encoded-secret\nCookie: session=private; refresh=hidden\nStatus: 403');
    expect(redacted).not.toMatch(/encoded-secret|private|hidden/);
    expect(redacted).toContain('Status: 403');
  });
  it('does not suggest stopping a run that has already ended', () => {
    expect(requestFailure('/items/i/codex/stop', 'POST', 409, 'There is no active Codex run to stop.')).toContain('This request has ended or changed');
    expect(requestFailure('/items/i/codex/stop', 'POST', 409, 'There is no active Codex run to stop.')).not.toContain('Wait for the active');
  });
});
