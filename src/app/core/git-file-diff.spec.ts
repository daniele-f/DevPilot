import { describe, expect, it } from 'vitest';
import { alignDiffLines, parseFileDiff } from './git-file-diff';

describe('whole-file diff sections', () => {
  it('preserves continuous context and change navigation in one whole-file hunk', () => {
    const patch = ['@@ -1,5 +1,6 @@', ' head', '-old', '+new', ' middle', ' context', '+inserted', ' tail'].join('\n');
    const sections = parseFileDiff(patch);

    expect(sections).toHaveLength(1);
    expect(sections[0].lines.filter(line => !line.kind).map(line => line.text))
      .toEqual(['head', 'middle', 'context', 'tail']);
    expect(sections.flatMap(section => alignDiffLines(section.lines)).flatMap(row => row.changeStart ?? [])).toEqual([0, 1]);
  });

  it('keeps a fully added file and its missing-newline marker in one change run', () => {
    const sections = parseFileDiff('@@ -0,0 +1 @@\n+only line\n\\ No newline at end of file\n');
    expect(sections).toHaveLength(1);
    expect(sections[0].range).toBe('-0,0 +1');
    expect(sections[0].lines.map(line => line.text)).toEqual(['only line', '\\ No newline at end of file']);
  });
});
