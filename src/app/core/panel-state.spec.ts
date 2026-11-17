import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPanelState, writePanelState, PanelState } from './panel-state';

const state: PanelState = {
  version: 1, projectId: 'p1', storyId: 'i1', settingsSection: null,
  connectionProjectId: null, activityOpen: true, shortcutsOpen: false,
};

afterEach(() => {
  localStorage.removeItem('devpilot-panels:u1');
  localStorage.removeItem('devpilot-panels:u2');
  vi.restoreAllMocks();
});

describe('saved panel state', () => {
  it('round trips identifiers and flags separately for each account', () => {
    writePanelState('u1', state);
    expect(readPanelState('u1')).toEqual(state);
    expect(readPanelState('u2')).toBeNull();
    writePanelState('u2', { ...state, storyId: null, activityOpen: false });
    expect(readPanelState('u1')).toEqual(state);
    expect(readPanelState('u2')?.storyId).toBeNull();
  });

  it.each(['{broken', 'null', '[]', '{"version":2}', JSON.stringify({ ...state, activityOpen: 'false' }),
    JSON.stringify({ ...state, settingsSection: 'unknown' }), JSON.stringify({ ...state, storyId: {} })])
  ('ignores malformed or unsupported snapshots: %s', raw => {
    localStorage.setItem('devpilot-panels:u1', raw);
    expect(readPanelState('u1')).toBeNull();
  });

  it('does not fail when storage cannot be read or written', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(readPanelState('u1')).toBeNull();
    expect(() => writePanelState('u1', state)).not.toThrow();
  });
});
