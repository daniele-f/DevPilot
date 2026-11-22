import { text } from './workspace.mjs';

export const checklistSchema = { anyOf: [{ type: 'null' }, {
  type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['text', 'completed', 'evidence'],
    properties: { text: { type: 'string' }, completed: { type: 'boolean' }, evidence: { type: 'string' } },
  },
}] };

export const checklistInstructions = `
SHARED ACCEPTANCE CHECKLIST: Once scope is clear, before implementation, send a commentary message containing only JSON: {"acceptance_criteria":[{"text":"Observable result to verify","completed":false,"evidence":""}]}. The integration saves it on the card. Use the same acceptance_criteria field in your final structured response to update verification results; use null if no update is needed. Include the full revised checklist, preserving relevant existing items and their checked state. Revise or remove outdated criteria when scope changes; reset a check when its meaning changes. Criteria describe observable outcomes and guide user testing, not coding tasks. Only newly check results you actually verified through permitted backend tests, builds or static checks, with brief specific evidence in each checked entry. Frontend interaction and visual criteria must remain unchecked for user testing unless already checked by the user. Include brief verification evidence and pending user checks in the handoff summary. Never infer acceptance from a passing command or a complete checklist. Final acceptance and Done remain the user's decision. Do not update the card via MCP.`;

export function checklistUpdate(value, current) {
  if (!Array.isArray(value) || value.length > 50) throw new Error('Use up to 50 acceptance criteria.');
  const seen = new Set(), evidence = [];
  const criteria = value.map((entry, index) => {
    const label = text(entry?.text, 500);
    if (seen.has(label) || typeof entry.completed !== 'boolean' || typeof entry.evidence !== 'string' || entry.evidence.length > 2000)
      throw new Error('Invalid acceptance criterion or duplicate text.');
    seen.add(label);
    const proof = entry.evidence.trim();
    const previous = current.find(old => old.text === label)
      ?? (current[index] && !value.some(candidate => candidate?.text?.trim() === current[index].text) ? current[index] : undefined);
    const alreadyChecked = previous?.completed;
    if (entry.completed && !alreadyChecked && !proof) throw new Error('Newly checked criteria need verification evidence.');
    if (entry.completed && proof) evidence.push(`- ${label}: ${proof}`.replace(/\r?\n/g, '\n  '));
    const checked_by = entry.completed ? (alreadyChecked ? previous.checked_by : 'codex') : undefined;
    return { text: label, completed: entry.completed, ...(checked_by ? { checked_by } : {}) };
  });
  return { criteria, evidence: evidence.join('\n\n') };
}
