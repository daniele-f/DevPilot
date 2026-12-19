export const globalSettingsSections = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'notifications', label: 'Notifications' },
] as const;

export const projectSettingsSections = [
  { id: 'general', label: 'General' },
  { id: 'repository', label: 'Repository' },
  { id: 'github', label: 'GitHub repository' },
  { id: 'ai', label: 'AI connections' },
  { id: 'tool-permissions', label: 'Tool permissions' },
] as const;

export type GlobalSettingsSection = typeof globalSettingsSections[number]['id'];
export type ProjectSettingsSection = typeof projectSettingsSections[number]['id'];
export type SettingsSection = GlobalSettingsSection | ProjectSettingsSection;

export function isProjectSettingsSection(section: SettingsSection): section is ProjectSettingsSection {
  return projectSettingsSections.some(entry => entry.id === section);
}

/** Device-local navigation only. Draft values and confirmation dialogs are never saved. */
export interface PanelState {
  version: 1;
  projectId: string | null;
  settingsProjectId?: string | null;
  storyId: string | null;
  settingsSection: SettingsSection | null;
  connectionProjectId: string | null;
  activityOpen: boolean;
  shortcutsOpen: boolean;
  view: 'board' | 'list';
  archived: boolean;
  historyView?: 'history';
  historyBranchesOpen?: boolean;
}

function identifier(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.length > 0);
}

export function readPanelState(userId: string): PanelState | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(`devpilot-panels:${encodeURIComponent(userId)}`) ?? 'null');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
    const state = saved as Record<string, unknown>;
    const savedSection = state['settingsSection'];
    const section = savedSection === null ? null
      : [...globalSettingsSections, ...projectSettingsSections].find(entry => entry.id === savedSection)?.id;
    // Snapshots saved before view restoration default to the normal Board view.
    const view = state['view'] === undefined ? 'board' : state['view'];
    const archived = state['archived'] === undefined ? false : state['archived'];
    const historyOpen = state['historyOpen'];
    const savedView = state['historyView'];
    const historyView = savedView === 'history2n' || savedView === 'history2' ? 'history' : savedView ?? (historyOpen ? 'history' : undefined);
    if (state['version'] !== 1 || !identifier(state['projectId']) || !identifier(state['storyId'])
      || (state['settingsProjectId'] !== undefined && !identifier(state['settingsProjectId']))
      || !identifier(state['connectionProjectId']) || typeof state['activityOpen'] !== 'boolean'
      || typeof state['shortcutsOpen'] !== 'boolean'
      || (view !== 'board' && view !== 'list') || typeof archived !== 'boolean'
      || (historyOpen !== undefined && typeof historyOpen !== 'boolean')
      || (historyView !== undefined && historyView !== 'history')
      || section === undefined) return null;
    return {
      version: 1, projectId: state['projectId'], storyId: state['storyId'], settingsSection: section,
      connectionProjectId: state['connectionProjectId'], activityOpen: state['activityOpen'], shortcutsOpen: state['shortcutsOpen'],
      view, archived,
      ...(historyView ? { historyView } : {}),
      ...(state['historyBranchesOpen'] === true ? { historyBranchesOpen: true } : {}),
      ...(state['settingsProjectId'] !== undefined ? { settingsProjectId: state['settingsProjectId'] as string | null } : {}),
    };
  } catch { return null; }
}

export function writePanelState(userId: string, state: PanelState): void {
  try { localStorage.setItem(`devpilot-panels:${encodeURIComponent(userId)}`, JSON.stringify(state)); }
  catch { /* Storage may be disabled or full; navigation must still work. */ }
}
