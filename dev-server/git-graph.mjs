import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fail } from './workspace.mjs';

const exec = promisify(execFile);
const commitLimit = 100;
const heads = 'refs/heads/';

export async function readGitGraph(folder, projectId, cards) {
  if (!folder) return { state: 'missing' };
  let root;
  try {
    root = await realpath(folder);
    if (!(await stat(root)).isDirectory()) return { state: 'invalid' };
  } catch (error) {
    return { state: ['ENOENT', 'ENOTDIR'].includes(error.code) ? 'missing' : 'invalid' };
  }
  const git = async (...args) => (await exec('git', ['-c', 'core.longpaths=true', ...args], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 4_000_000,
  })).stdout;

  let top;
  try {
    top = (await git('rev-parse', '--show-toplevel')).trimEnd();
  } catch (error) {
    if (error.code === 128) return { state: 'invalid' };
    fail(500, 'Git could not read the project checkout.');
  }
  if (await realpath(top) !== root) return { state: 'invalid' };

  try {
    const prefix = `devpilot/${projectId}/`;
    let branch = null;
    try {
      branch = (await git('symbolic-ref', '--quiet', 'HEAD')).trim().slice(heads.length);
    } catch (error) {
      if (error.code !== 1) throw error;
    }
    const refs = (await git('for-each-ref', '--format=%(objectname) %(refname:lstrip=2)', 'refs/heads'))
      .trim().split('\n').filter(Boolean).map(line => {
        const [hash, name] = line.trimEnd().split(' ');
        return { hash, name };
      });
    const savedBases = new Set(cards.map(card => card.baseBranch).filter(Boolean));
    const base = (!branch || branch.startsWith(prefix)) && savedBases.size === 1 ? [...savedBases][0] : branch;
    const cardByBranch = new Map(cards.map(card => [card.branch || prefix + card.id, card]));
    const labelsByHash = new Map();
    for (const { hash, name } of refs) {
      if (name !== base && !name.startsWith(prefix) && !cardByBranch.has(name)) continue;
      const card = cardByBranch.get(name);
      if (!labelsByHash.has(hash)) labelsByHash.set(hash, []);
      labelsByHash.get(hash).push({
        name, cardNumber: card?.cardNumber ?? null, title: card?.title ?? null, base: name === base,
      });
    }
    if (!branch && !refs.some(ref => ref.name === base)) {
      const head = (await git('rev-parse', '--verify', 'HEAD')).trim();
      if (!labelsByHash.has(head)) labelsByHash.set(head, []);
      labelsByHash.get(head).unshift({ name: 'Detached HEAD', cardNumber: null, title: null, base: false });
    }
    if (!labelsByHash.size) return { state: 'empty' };

    const output = await git('log', '--topo-order', '--no-show-signature', '--no-notes', '--no-color', '-z',
      '--format=%H%x1f%h%x1f%P%x1f%s', '-n', String(commitLimit + 1), ...labelsByHash.keys(), '--');
    const records = output.split('\0').filter(Boolean);
    const commits = records.slice(0, commitLimit).map(record => {
      const [hash, shortHash, parents, ...subject] = record.split('\x1f');
      return {
        hash, shortHash, parents: parents ? parents.split(' ') : [], subject: subject.join('\x1f'),
        labels: labelsByHash.get(hash) ?? [],
      };
    });
    return { state: 'ready', commits, hasMore: records.length > commitLimit };
  } catch {
    fail(500, 'Git could not read the project history.');
  }
}
