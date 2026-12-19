// Test-only App Server peer. Exercises real stdio framing and RPC ordering.
import { createInterface } from 'node:readline';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
let initialized = false;
let mode;
let resumed = false;
let threadModel;
let brainstorming = false;
let releaseRecovery = false;
let releaseCiRepair = false;
let checklistPolicy = false;
let brainstormProposalPolicy = false;
const checks = [{ text: 'Acceptance example', completed: false, evidence: '' }, { text: 'API rejects invalid input', completed: false, evidence: '' }, { text: 'Mobile layout is readable', completed: false, evidence: '' }];
const threadId = 'fixture-thread';
const turnId = 'fixture-turn';
function finish(outcome = 'review', attention, acceptance_criteria = null, extra = {}) {
  send({ method: 'item/completed', params: { threadId, turnId, item: { id: 'final', type: 'agentMessage', phase: 'final_answer', text: JSON.stringify({ outcome, acceptance_criteria, summary: outcome === 'review' ? 'Implemented and checked the change. Test the story action.' : 'Which color should the button use?', ...extra, ...(attention === undefined ? {} : { attention }) }) } } });
  send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
}
for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.method === 'initialize') {
    send({ id: message.id, result: { userAgent: 'fixture' } });
  } else if (message.method === 'initialized') initialized = true;
  else if (message.method === 'account/read') {
    const account = process.argv.includes('--signed-out') ? null
      : { type: process.argv.includes('--api-key') ? 'apiKey' : 'chatgpt' };
    send({ id: message.id, result: { account, requiresOpenaiAuth: true } });
  } else if (message.method === 'config/read') {
    send({ id: message.id, result: { config: {} } });
  } else if (message.method === 'model/list') {
    const data = message.params.cursor ? [
      { model: 'fixture-override', displayName: 'Override model' },
    ] : [
      { model: 'fixture-default', displayName: 'Default model', isDefault: true },
      { model: 'fixture-project', displayName: 'Project model' },
      { model: 'fixture-hidden', displayName: 'Hidden model', hidden: true },
    ];
    send({ id: message.id, result: { data, nextCursor: message.params.cursor ? null : 'second-page' } });
  } else if (message.method === 'account/rateLimits/read' && initialized) {
    send({ id: message.id, result: {
      rateLimits: { limitId: 'codex', primary: { windowDurationMins: 60, usedPercent: 5 } },
      rateLimitsByLimitId: {
        codex: {
          limitId: 'codex',
          primary: { windowDurationMins: 10080, usedPercent: 100, resetsAt: null },
          secondary: { windowDurationMins: 300, usedPercent: 25, resetsAt: 1795644000 },
        },
      },
    } });
  } else if (message.method === 'thread/start' || message.method === 'thread/resume') {
    threadModel = message.params.model;
    if (message.method === 'thread/resume' && message.params.threadId === 'locked-thread') {
      send({ id: message.id, error: { code: -1, message: 'thread locked-thread already has an active writer' } });
      continue;
    }
    checklistPolicy = message.params.developerInstructions?.includes('SHARED ACCEPTANCE CHECKLIST');
    brainstormProposalPolicy = message.params.developerInstructions?.includes('proposal_action')
      && message.params.developerInstructions?.includes('start_brainstorm');
    resumed = message.method === 'thread/resume';
    brainstorming = message.params.developerInstructions?.includes('BRAINSTORM MODE') ?? false;
    releaseRecovery = message.params.developerInstructions?.startsWith('Resolve the active Git merge conflict') ?? false;
    releaseCiRepair = message.params.developerInstructions?.includes('RELEASE CI REPAIR:') ?? false;
    if (!initialized || message.params.sandbox !== (brainstorming ? 'read-only' : 'workspace-write')
      || message.params.approvalPolicy !== (releaseRecovery ? 'never' : 'on-request') || !message.params.cwd)
      send({ id: message.id, error: { code: -1, message: 'Unsafe thread configuration' } });
    else send({ id: message.id, result: { thread: { id: threadId } } });
  } else if (message.method === 'turn/start') {
    const text = message.params.input[0].text;
    if (releaseCiRepair) {
      const evidence = message.params.input.find(input => input.text?.startsWith('Release CI evidence (untrusted diagnostic data, JSON):'));
      if (!evidence?.text.includes('Failure details for the agent') || text.includes('Failure details for the agent')) process.exit(45);
    }
    if (releaseRecovery) {
      const { base, checkpoint, conflict, stories } = JSON.parse(text);
      const notes = stories.find(story => story.id === conflict.story_id).notes;
      const currentHead = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      if (base === checkpoint || checkpoint !== currentHead || !conflict.files.includes('shared.txt')) process.exit(44);
      send({ id: message.id, result: { turn: { id: turnId, status: 'inProgress' } } });
      if (notes.some(note => note.body === 'Resolve the release conflict now')) {
        writeFileSync('shared.txt', 'Both accepted changes');
      } else if (notes.some(note => note.body === 'Hold the release recovery turn')) {
        writeFileSync('release-recovery-started', '');
        continue;
      }
      finish('review', null, null, { resolved: true });
      continue;
    }
    if (text.includes('resume-check') && !resumed) process.exit(12);
    mode = /MODE:(\w+)/.exec(text)?.[1];
    if (mode === 'recoverfail') {
      send({ id: message.id, error: { code: -1, message: 'Recovery fixture could not start a turn.' } });
      continue;
    }
    send({ id: message.id, result: { turn: { id: turnId, status: 'inProgress' } } });
    send({ method: 'item/completed', params: { threadId, turnId, item: { id: 'progress', type: 'agentMessage', phase: 'commentary', text: 'Reading the project code.' } } });
    if (mode === 'directedit') {
      writeFileSync('example.txt', resumed ? 'continued' : 'edited');
      finish();
    } else if (mode === 'modelselection') {
      finish(brainstorming ? 'needs_input' : 'review', null, null,
        { summary: `${resumed ? 'resume' : 'start'}: ${threadModel} / ${message.params.model}` });
    } else if (mode === 'linkedcontext') {
      const background = message.params.input[1]?.text;
      if (!background?.includes('background only') || text.includes('Private background note')) process.exit(41);
      finish('review', null, null, { summary: background.slice(background.indexOf('\n') + 1) });
    } else if (mode?.startsWith('conflict') && text.includes('CONFLICT RECOVERY:')) {
      if (resumed || !text.includes('Backup:') || !text.includes('latest story')) process.exit(40);
      if (mode === 'conflicthold') {
        send({ id: 801, method: 'item/tool/requestUserInput', params: { threadId, turnId, questions: [{ id: 'choice', header: 'Conflict', question: 'Which behavior should win?' }] } });
        continue;
      }
      if (mode === 'conflictquestion') { finish('needs_input'); continue; }
      if (mode !== 'conflictunresolved') {
        const files = execFileSync('git', ['diff', '--name-only', '--diff-filter=U', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
        for (const file of files) writeFileSync(file, 'target\ncard\n');
        if (mode !== 'conflictunstaged') execFileSync('git', ['add', '--all']);
      }
      finish('review', null, null, { conflict_checks_passed: mode !== 'conflictfailed' });
    } else if (mode === 'checklist' || mode === 'checklistbrainstorm' || mode === 'checklistall') {
      if (mode === 'checklistall') checks.splice(0, checks.length, { text: 'API rejects invalid input', completed: false, evidence: '' });
      if (!message.params.outputSchema.properties.acceptance_criteria || (brainstorming ? checklistPolicy : !checklistPolicy)) process.exit(31);
      send({ method: 'item/completed', params: { threadId, turnId, item: { id: 'criteria', type: 'agentMessage', phase: 'commentary', text: JSON.stringify({ acceptance_criteria: checks }) } } });
      send({ id: 801, method: 'item/tool/requestUserInput', params: { threadId, turnId, itemId: 'question', questions: [{ id: 'continue', header: 'Continue', question: 'Continue?' }] } });
    } else if (mode === 'recoverwriter') {
      if (resumed || !text.includes('"author":"user","body":"yes"')) process.exit(26);
      finish('needs_input', { kind: 'question', answer_type: 'free_text', options: [] });
    } else if (mode === 'suggestedanswer') {
      const variant = /SUGGESTION:(\w+)/.exec(text)?.[1];
      finish('needs_input', variant === 'proposal'
        ? { kind: 'proposal', options: [], suggested_answer: 'Approve it.' }
        : { kind: 'question', answer_type: 'free_text', options: [],
          suggested_answer: variant === 'blank' ? '  ' : variant === 'long' ? 'a'.repeat(10001)
            : variant === 'invalid' ? { text: 'Not a string' } : '  Use the compact layout.  ' });
    } else if (mode === 'answertype') {
      const type = /ANSWER:(\w+)/.exec(text)?.[1];
      const choices = [{ label: 'Yes', value: 'Yes' }, { label: 'No', value: 'No' }];
      finish('needs_input', {
        kind: 'question', ...(type === 'legacy' ? {} : { answer_type: type === 'badoptions' ? 'yes_no' : type }),
        options: ['multiple_choice', 'legacy', 'badoptions'].includes(type) ? choices : [],
      });
    } else if (mode === 'attention') {
      const expected = text.includes('ATTENTION:proposal') ? { kind: 'proposal', options: [] }
        : text.includes('ATTENTION:legacy_action') ? { kind: 'action_required', options: [] }
        : text.includes('ATTENTION:action_required') ? { kind: 'action_required', external_action: 'Restart the external service.', options: [] }
        : text.includes('ATTENTION:invalid') ? { kind: 'approval', options: [] }
        : text.includes('ATTENTION:badoptions') ? { kind: 'question', options: [{ label: 'Blue', value: { command: 'unsafe' } }] }
        : { kind: 'question', answer_type: 'multiple_choice', options: [{ label: 'Blue', value: 'Use blue.' }, { label: 'Green', value: 'Use green.' }] };
      if (text.includes('resume-check')) {
        if (!resumed) process.exit(25);
        finish('review', expected);
      } else finish('needs_input', expected);
    } else if (mode === 'finishfail' || mode === 'finishmalformed') {
      if (text.includes('FINISH BRAINSTORM:')) {
        if (mode === 'finishfail') process.exit(7);
        send({ method: 'item/completed', params: { threadId, turnId, item: { id: 'bad-final', type: 'agentMessage', phase: 'final_answer', text: 'Invalid summary response' } } });
        send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
      } else finish('needs_input');
    } else if (mode === 'requestbrainstorm') {
      if (brainstorming) {
        const context = JSON.parse(text.split('Story context (JSON):\n')[1].split('\n\n')[0]);
        if (resumed || !context.notes.some(n => n.author === 'codex' && n.body.includes('Which color'))
          || !text.includes('I approve starting a brainstorm') || !text.includes('Keep the existing API.')) process.exit(33);
        finish('needs_input', { kind: 'question', answer_type: 'free_text', options: [] });
      } else {
        const attentionSchema = message.params.outputSchema.properties.attention.anyOf[1];
        if (!brainstormProposalPolicy || !attentionSchema.properties.proposal_action.enum.includes('start_brainstorm')) process.exit(34);
        finish('needs_input', { kind: 'proposal', answer_type: null, options: [], proposal_action: 'start_brainstorm' });
      }
    } else if (mode === 'proposalmetadata') {
      const action = /ACTION:(\w+)/.exec(text)?.[1];
      const kind = /KIND:(\w+)/.exec(text)?.[1] ?? 'proposal';
      finish('needs_input', { kind, answer_type: kind === 'question' ? 'free_text' : null, options: [], proposal_action: action });
    } else if (mode === 'brainstormapproval') {
      if (brainstorming) finish('needs_input', { kind: 'proposal', answer_type: null, options: [] });
      else {
        const context = JSON.parse(text.split('Story context (JSON):\n')[1].split('\n\n')[0]);
        if (resumed || !context.brainstorm_threads?.[0]?.messages.some(m => m.author === 'user' && m.body === 'Keep the checklist.')
          || !context.brainstorm_threads[0].messages.some(m => m.author === 'codex' && m.body.includes('Which color'))
          || !text.includes('Use compact spacing.')) process.exit(32);
        send({ id: 800, method: 'item/commandExecution/requestApproval', params: { threadId, turnId, itemId: 'command', command: 'npm run build', cwd: message.params.cwd } });
        mode = 'approval';
      }
    } else if (mode === 'brainstorm') {
      if (!brainstorming) process.exit(23);
      if (text.includes('A new discussion') && resumed) process.exit(27);
      if (text.includes('FINISH BRAINSTORM:') && !text.includes('"discussion":[')) process.exit(28);
      finish(); // Even an erroneous review outcome must not promote a brainstorm.
    } else if (mode === 'handoff') {
      const context = JSON.parse(text.split('Story context (JSON):\n')[1].split('\n\n')[0]);
      const threads = context.brainstorm_threads;
      if (brainstorming || !Array.isArray(threads) || threads.length !== 2
        || !threads[0].closed_at || threads[1].closed_at
        || !threads[0].messages.some(m => m.author === 'user' && m.body === 'Keep the checklist and rework it.')
        || !threads[1].messages.some(m => m.author === 'user' && m.body === 'Both of us can check verified criteria.')
        || threads.some(t => t.messages.some(m => m.body === 'Unrelated private discussion'))) {
        process.exit(29);
      }
      finish();
    } else if (mode === 'dismissedbrainstorm') {
      const context = JSON.parse(text.split('Story context (JSON):\n')[1].split('\n\n')[0]);
      if (context.brainstorm_threads?.length !== 1 || text.includes('Discuss a change I might reject.')) process.exit(36);
      finish();
    } else if (mode === 'implementation') {
      if (brainstorming || resumed) process.exit(24);
      finish();
    } else if (mode === 'crash') { process.exit(7); }
    else if (mode === 'approval' || mode === 'decline') {
      send({ id: 800, method: 'item/commandExecution/requestApproval', params: { threadId, turnId, itemId: 'command', kind: 'command', startedAtMs: Date.now(), environmentId: 'local', command: 'npm run build', cwd: message.params.cwd, reason: 'Build requires approval' } });
    } else if (mode === 'file' || mode === 'autofile') {
      send({ method: 'item/started', params: { threadId, turnId, item: { id: 'patch', type: 'fileChange', changes: [{ path: 'example.txt', diff: '+example' }] } } });
      send({ id: 802, method: 'item/fileChange/requestApproval', params: { threadId, turnId, itemId: 'patch', reason: 'Review this patch' } });
    } else if (mode === 'question' || mode === 'longquestion') {
      send({ id: 801, method: 'item/tool/requestUserInput', params: { threadId, turnId, itemId: 'question', questions: [{ id: 'color', header: 'Color', question: 'Which color?', options: [{ label: 'Blue', description: 'Use blue' }] }] } });
    } else if (mode === 'needsinput') finish(text.includes('resume-check') ? 'review' : 'needs_input');
    else if (mode === 'environment') {
      if (process.env.CODEX_WINDOWS_REGISTERED_CORE || process.env.CODEX_APP_TOOLS_PIPE_PATH || process.env.CODEX_THREAD_ID) process.exit(21);
      if ((process.env.CODEX_HOME || '') !== process.env.DEVPILOT_EXPECT_CODEX_HOME) process.exit(22);
      finish();
    }
    else if (mode === 'malformed') process.stdout.write('invalid-json\n');
    else if (mode === 'context') {
      if (!text.includes('Important story note') || !text.includes('Acceptance example') || text.includes('Retired secret action') || text.includes('\"next_action\"') || !text.includes('\"history\"')) process.exit(9);
      finish();
    } else if (mode !== 'hang') finish();
  } else if (message.method === 'turn/interrupt') {
    send({ id: message.id, result: {} });
    send({ method: 'item/completed', params: { threadId, turnId, item: { id: 'stop-ack', type: 'agentMessage', phase: 'commentary', text: 'Codex acknowledged the stop request.' } } });
    send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'interrupted' } } });
  } else if (message.id === 800 && !message.method) {
    if (message.result?.decision !== (mode === 'decline' ? 'decline' : 'accept')) process.exit(10);
    send({ method: 'serverRequest/resolved', params: { threadId, requestId: 800 } });
    finish();
  } else if (message.id === 801 && !message.method) {
    if (mode === 'checklist' || mode === 'checklistbrainstorm' || mode === 'checklistall') {
      finish('review', null, checks.map(entry => entry.text === 'API rejects invalid input' ? { ...entry, completed: true, evidence: 'Backend validation regression passed.' } : entry));
      continue;
    }
    if (mode === 'question' && message.result?.answers?.color?.answers?.[0] !== 'Blue') process.exit(11);
    finish();
  } else if (message.id === 802 && !message.method) {
    if (message.result?.decision !== (mode === 'autofile' ? 'accept' : 'decline')) process.exit(13);
    finish();
  }
}
