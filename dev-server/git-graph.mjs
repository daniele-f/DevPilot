import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fail } from './workspace.mjs';

const exec = promisify(execFile);
const commitLimit = 100;
const heads = 'refs/heads/';

export async function readGitGraph(folder, projectId, cards, params = new URLSearchParams()) {
  const offsetParam = params.get('offset');
  const snapshot = params.get('snapshot');
  const offset = Number(offsetParam ?? 0);
  if (offsetParam !== null || snapshot !== null) {
    if (!/^\d+$/.test(offsetParam ?? '') || !Number.isSafeInteger(offset) || offset < commitLimit
      || offset % commitLimit !== 0 || offset > 2_147_483_647 - commitLimit || !/^[0-9a-f]{64}$/.test(snapshot ?? '')) {
      fail(400, 'Invalid Git history page.');
    }
  }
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
      if (name !== base && name.startsWith('devpilot/') && !name.startsWith(prefix) && !cardByBranch.has(name)) continue;
      const card = cardByBranch.get(name);
      if (!labelsByHash.has(hash)) labelsByHash.set(hash, []);
      labelsByHash.get(hash).push({
        name, cardNumber: card?.cardNumber ?? null, title: card?.title ?? null, base: name === base,
      });
    }
    if (!branch) {
      const head = (await git('rev-parse', '--verify', 'HEAD')).trim();
      if (!labelsByHash.has(head)) labelsByHash.set(head, []);
      labelsByHash.get(head).unshift({ name: 'Detached HEAD', cardNumber: null, title: null, base: false });
    }
    const branches = refs.filter(ref => labelsByHash.get(ref.hash)?.some(label => label.name === ref.name))
      .map(ref => ({ ...ref, kind: 'branch' }));
    const tags = (await git('for-each-ref', '--format=%(refname:lstrip=2) %(objecttype) %(objectname) %(*objecttype) %(*objectname)', 'refs/tags'))
      .split('\n').filter(Boolean).flatMap(line => {
        const [name, type, object, targetType, target] = line.trim().split(' ');
        const hash = type === 'commit' ? object : targetType === 'commit' ? target : null;
        return hash ? [{ name, hash, kind: 'tag' }] : [];
      });
    const references = [...branches, ...tags];
    for (const tag of tags) {
      if (!labelsByHash.has(tag.hash)) labelsByHash.set(tag.hash, []);
      labelsByHash.get(tag.hash).push({ name: tag.name, kind: 'tag', cardNumber: null, title: null, base: false });
    }
    const ref = params.get('ref');
    const author = params.get('author') || '';
    const since = params.get('since') || '';
    const path = params.get('path') || '';
    const selected = references.find(entry => entry.kind + '/' + entry.name === ref);
    if (ref && !selected) fail(400, 'The selected reference is unavailable.');
    if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) fail(400, 'Invalid history date.');
    const tips = selected ? [selected.hash] : [...new Set([...labelsByHash.keys(), ...tags.map(tag => tag.hash)])];
    const detail = params.get('commit');
    if (detail) {
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(detail)) fail(400, 'Invalid commit.');
      if (params.has('file')) {
        const file = params.get('file');
        if (!file || file.includes('\0')) fail(400, 'Invalid file path.');
        const patch = await git('--literal-pathspecs', 'diff-tree', '--root', '--diff-merges=first-parent',
          '--no-renames', '--no-commit-id', '--no-ext-diff', '--no-textconv', '--no-color', '-r',
          params.get('context') === 'full' ? '-U10000000' : '-U3', detail, '--', file);
        return { patch };
      }
      const changes = await git('diff-tree', '--root', '--diff-merges=first-parent', '--no-renames', '--no-commit-id',
        '--name-status', '-r', '-z', detail, '--');
      const fields = changes.split('\0');
      const files = [];
      for (let i = 0; i + 1 < fields.length; i += 2) files.push({ status: fields[i], path: fields[i + 1] });
      return { files };
    }
    const currentSnapshot = createHash('sha256').update(JSON.stringify([tips, ref, author, since, path])).digest('hex');
    if (snapshot && snapshot !== currentSnapshot) fail(409, 'Git history changed. Use Refresh to load it again.');
    if (!tips.length) return { state: 'empty' };

    const output = await git('--literal-pathspecs', 'log', '--topo-order', '--no-show-signature', '--no-notes', '--no-color', '-z',
      '--format=%H%x1f%h%x1f%P%x1f%cI%x1f%an%x1f%s%x1f%b', '--skip=' + offset, '-n', String(commitLimit + 1), ...(author ? ['--fixed-strings', '--author=' + author] : []), ...(since ? ['--since=' + since + 'T00:00:00'] : []),
      ...tips, '--', ...(path ? [path] : []));
    const records = output.split('\0').filter(Boolean);
    const commits = records.slice(0, commitLimit).map(record => {
      const [hash, shortHash, parents, committedAt, author, subject, ...body] = record.split('\x1f');
      return {
        hash, shortHash, committedAt, parents: parents ? parents.split(' ') : [], subject, author, body: body.join('\x1f').trimEnd(),
        labels: labelsByHash.get(hash) ?? [],
      };
    });
    const hasMore = records.length > commitLimit;
    if (commits.length) {
      const pathsByHash = new Map(commits.map(commit => [commit.hash, []]));
      const changes = await git('show', '--no-walk=unsorted', '--no-show-signature', '--no-notes', '--no-color',
        '--format=%x00%H', '--root', '--diff-merges=first-parent', '--no-renames', '--name-status', '-z',
        ...pathsByHash.keys(), '--');
      // Empty tokens introduce commit hashes. Each other pair is a status and a literal path.
      const fields = changes.split('\0');
      let paths;
      for (let i = 0; i + 1 < fields.length; i += 2) {
        if (fields[i] === '') paths = pathsByHash.get(fields[i + 1]);
        else paths.push(fields[i + 1]);
      }
      for (const commit of commits) commit.changedPaths = pathsByHash.get(commit.hash);
    }
    return { state: 'ready', commits, references, currentBranch: branch, hasMore, nextPage: hasMore ? { offset: offset + commitLimit, snapshot: currentSnapshot } : null };
  } catch (error) {
    if (error.status === 409 || error.status === 400) throw error;
    fail(500, 'Git could not read the project history.');
  }
}
