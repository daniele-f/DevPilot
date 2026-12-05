export const DETAILS_SEPARATOR = '\n\nTechnical details:\n';
const INCORRECT_SIGN_IN_CREDENTIALS = 'Incorrect username or password.';

export function safeErrorText(value: string): string {
  return value
    .replace(/((?:authorization|proxy-authorization|set-cookie|cookie)\s*:\s*)[^\r\n]+/gi, '$1[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[\w-]+/g, '[redacted]')
    .replace(/((?:password|token|secret|authorization|cookie|api[_-]?key)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[redacted]')
    .replace(/https?:\/\/[^\s]+/gi, url => url.replace(/\/\/[^/@\s]+:[^/@\s]+@/, '//[redacted]@').split(/[?#]/)[0]);
}

export function errorText(error: unknown): string {
  const text = typeof error === 'string' ? error : error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  return safeErrorText(text.trim() || 'An unexpected error occurred.');
}

export function requestFailure(path: string, method: string, status: number, reason: string): string {
  const cleanPath = path.split(/[?#]/)[0];
  if (cleanPath === '/auth/login' && method === 'POST' && status === 401 && reason === INCORRECT_SIGN_IN_CREDENTIALS) {
    return INCORRECT_SIGN_IN_CREDENTIALS;
  }
  if (cleanPath === '/auth/password' && method === 'PATCH' && status === 403 && reason === 'The current password is incorrect.') {
    return reason;
  }
  const action = /\/codex\/permissions$/.test(cleanPath) ? 'tool-permission settings'
    : /\/codex\/reply$/.test(cleanPath) ? 'your reply to Codex'
    : /\/codex/.test(cleanPath) ? 'Codex work'
    : /\/brainstorms/.test(cleanPath) ? 'the discussion'
    : /\/notes/.test(cleanPath) ? 'story notes'
    : /\/activity/.test(cleanPath) ? 'story activity'
    : /\/connections/.test(cleanPath) ? 'AI connections'
    : /\/auth\/login$/.test(cleanPath) ? 'sign-in'
    : /\/auth\/password$/.test(cleanPath) ? 'the password change'
    : /\/auth/.test(cleanPath) ? 'your session'
    : /\/items/.test(cleanPath) ? 'stories'
    : /\/projects/.test(cleanPath) ? 'projects' : 'the requested action';
  const codexAction = cleanPath.match(/\/codex\/(prepare|merge|reply|start-preview|stop-preview|stop)$/)?.[1];
  const actionTitles: Record<string, string> = {
    prepare: 'Couldn’t prepare this story for testing.', merge: 'Couldn’t merge this story’s changes.',
    reply: 'Couldn’t send your reply to Codex.', 'start-preview': 'Couldn’t start this story’s preview.',
    'stop-preview': 'Couldn’t stop this story’s preview.', stop: 'Couldn’t stop Codex work.',
  };
  const title = codexAction ? actionTitles[codexAction]
    : /\/git-stashes\/.+\/apply$/.test(cleanPath) ? 'Couldn’t apply the stash.'
    : /\/git-stashes$/.test(cleanPath) && method === 'POST' ? 'Couldn’t create the stash.'
    : /\/git-stashes/.test(cleanPath) ? (cleanPath.endsWith('/git-stashes') ? 'Couldn’t load stashes.' : 'Couldn’t inspect the stash.')
    : `Couldn’t ${method === 'GET' ? 'load' : method === 'DELETE' ? 'remove' : 'complete'} ${action}.`;
  let explanation: string;
  let recovery: string;
  if (status === 0) {
    explanation = 'DevPilot could not reach the server. The exact cause is unknown.';
    recovery = 'Check your connection and that DevPilot is running, then try again. If you were saving a change, check whether it was saved before retrying.';
  } else if (status === 404 && /route not found/i.test(reason)) {
    explanation = 'The running server does not recognize this feature’s request. It may need an update or restart; this is not an input error.';
    recovery = 'Restart DevPilot from its launcher, then reload this page. If it continues, copy the technical details and report the problem.';
  } else if (status === 401) {
    explanation = /\/auth\/login$/.test(cleanPath) ? 'The username or password was not accepted.' : 'Your session is missing or has expired.';
    recovery = /\/auth\/login$/.test(cleanPath) ? 'Check your username and password, then sign in again.' : 'Keep a copy of any unfinished text, then sign in again and retry.';
  } else if (status === 403) {
    explanation = 'The server refused access to this action.';
    recovery = 'Check that you are using the correct account and have permission for this project. Ask its owner for access if needed.';
  } else if (status === 404) {
    explanation = 'The requested item could not be found or is no longer available to this account.';
    recovery = 'Refresh the project and check that the story or project still exists and that you have access.';
  } else if (status === 409) {
    explanation = safeErrorText(reason) || 'This action conflicts with the current state.';
    recovery = conflictRecovery(reason);
  } else if (status === 429) {
    explanation = 'The server is receiving too many requests.';
    recovery = 'Wait a little before trying again. If it continues, copy the technical details and report the problem.';
  } else if (status >= 500) {
    explanation = 'The server could not complete the request. This does not mean your input was wrong.';
    recovery = 'Try again shortly. If you were saving, check whether the change was saved first. If it continues, copy the technical details and report the problem.';
  } else if (status === 400 || status === 422) {
    explanation = safeErrorText(reason) || 'The server could not accept the supplied information.';
    recovery = 'Check the information mentioned above, correct it and try again.';
  } else {
    explanation = 'The server returned an unexpected response. The exact cause is unknown.';
    recovery = 'Reload the page and try again. Keep a copy of unfinished text. If it continues, copy the technical details and report the problem.';
  }
  return `${title}\n${explanation}${recovery ? '\n\nWhat to do: ' + recovery : ''}${DETAILS_SEPARATOR}${safeErrorText(`${method} /api${cleanPath}\nStatus: ${status || 'No response'}\nMessage: ${reason}`)}`;
}

function conflictRecovery(reason: string): string {
  if (/uncommitted changes.+commit or stash/i.test(reason)) return 'Use Stash blocking changes if offered, or commit or stash your changes in Git. Then follow the story’s review steps.';
  if (/stash (was kept|is no longer)/i.test(reason) || /no (tracked|stashable) changes/i.test(reason)) return '';
  if (/target folder has uncommitted work/i.test(reason)) return 'The main project folder has changes that haven’t been committed. Commit or stash those changes in Git, then retry the merge. Prepare for testing can still use the latest committed version of main. Your story input is not the problem; DevPilot is protecting existing work.';
  if (/tested source or target changed/i.test(reason)) return 'Choose Prepare for testing again, test the new result, then approve that version.';
  if (/no longer waiting|not waiting|no active|no open brainstorm/i.test(reason)) return 'Open the story’s current state. This request has ended or changed, so use the actions currently offered there.';
  if (/active.*run|already working|stop.*run/i.test(reason)) return 'Wait for the active Codex run to finish, or stop it from the story, then retry this action.';
  if (/turn off project auto-approval/i.test(reason)) return 'Open Project Settings → Tool permissions and turn off project auto-approval, then change this card’s setting.';
  if (/restore|resolve|prepare|select|start|test|approve/i.test(reason)) return `Follow the instruction above before retrying. If you need help, copy the technical details. Keep a copy of unfinished edits.`;
  return 'Refresh the latest state and resolve the reported conflict before retrying. Keep a copy of unfinished edits.';
}

export function errorInfo(value: string, context = ''): { summary: string; recovery: string; details: string } {
  if (value === INCORRECT_SIGN_IN_CREDENTIALS) return { summary: value, recovery: '', details: '' };
  const [summary, ...details] = safeErrorText(value).split(DETAILS_SEPARATOR);
  if (details.length) return { summary, recovery: '', details: details.join(DETAILS_SEPARATOR) };
  let recovery = 'The exact cause is unknown. Try again; if this keeps happening, copy the technical details and report what you were doing.';
  if (/target folder has uncommitted work/i.test(summary)) recovery = conflictRecovery(summary);
  else if (/route not found/i.test(summary)) recovery = 'The running server does not recognize this request. Restart DevPilot, then reload the page. This is not an input error.';
  else if (/failed to fetch|network|offline|connection refused/i.test(summary)) recovery = 'Check your connection and that DevPilot is running, then try again. Check whether a pending save succeeded before repeating it.';
  else if (/active writer/i.test(summary)) recovery = 'Another conversation is using this Codex session. Use Recover Codex session on the story to start a fresh conversation.';
  else if (/sign in|session.*expired/i.test(summary)) recovery = 'Keep a copy of unfinished text, then sign in again and retry.';
  else if (/permission|access denied|forbidden/i.test(summary)) recovery = 'Check that your account has access and that the project folder allows this action. Copy the details if you need help.';
  else if (/required|must |too long|at least|choose |enter |invalid|incorrect/i.test(summary)) recovery = 'Check the information mentioned above, correct it and try again.';
  else if (/reload|restart|try again|copy |please |use |check |open the story/i.test(summary)) recovery = '';
  return { summary: context ? `${context}\n${summary}` : summary, recovery, details: summary || 'No additional information was provided.' };
}
