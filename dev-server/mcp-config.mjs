import { spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'smol-toml';
import { fail } from './workspace.mjs';

export const serverName = id => 'devpilot_' + id.replaceAll('-', '_');
export function mcpConfiguration(id, url, token) {
  return `[mcp_servers.${serverName(id)}]\nurl = ${JSON.stringify(url)}\nhttp_headers = { Authorization = ${JSON.stringify('Bearer ' + token)} }\ndefault_tools_approval_mode = "prompt"\n`;
}

function decode(source) {
  try {
    return parse(source.replace(/^\uFEFF/, ''), { integersAsBigInt: true, maxDepth: 100 });
  } catch {
    // Parser diagnostics may include lines containing private tokens.
    fail(409, 'Invalid TOML. Check your personal config.toml before continuing.');
  }
}

function conflict() {
  fail(409, 'A conflicting MCP entry was found. Check your personal config.toml before continuing.');
}

const fingerprint = source => createHash('sha256').update(source).digest('hex');

function separator(source, newline) {
  if (!source.trim() || /\n[ \t]*\r?\n$/.test(source)) return '';
  if (/\n[ \t]*$/.test(source)) return newline;
  return newline + newline;
}

function edit(source, { id, url, token, tokenHash, otherIds, originalHash }) {
  const name = serverName(id);
  const removing = !token;
  if (removing && !source.includes(name)) return source;
  const before = decode(source);
  const servers = before.mcp_servers ?? {};
  if (typeof servers !== 'object' || Array.isArray(servers)) conflict();
  const entry = Object.hasOwn(servers, name) ? servers[name] : null;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  if (!removing) {
    if (otherIds.some(other => Object.hasOwn(servers, serverName(other)))) {
      if (!entry && !source.includes(name) && !source.includes(token)) return { projectConfigured: true };
      fail(409, 'This project is already configured in Codex. The existing connection is unchanged. Choose Back to discard this unused connection. To change access, use the existing connection in Project Settings.');
    }
    const config = mcpConfiguration(id, url, token);
    const expected = decode(config).mcp_servers[name];
    if (entry !== null) {
      if (!isDeepStrictEqual(entry, expected)) conflict();
      return source;
    }
    if (source.includes(token)) conflict();
    const prefix = separator(source, newline);
    const next = source + prefix + config.replaceAll('\n', newline);
    before.mcp_servers ??= Object.create(null);
    before.mcp_servers[name] = expected;
    if (!isDeepStrictEqual(decode(next), before)) conflict();
    return next;
  }

  if (entry === null) return source;
  const credential = /^Bearer (dp_[a-f0-9]{64})$/.exec(entry?.http_headers?.Authorization)?.[1];
  if (!credential || createHash('sha256').update(credential).digest('hex') !== tokenHash) conflict();
  // Only remove an exact generated section. Never rewrite a customized table.
  const section = mcpConfiguration(id, url, credential).replaceAll('\n', newline);
  const at = source.indexOf(section);
  if (at < 0 || (at && !['\n', '\uFEFF'].includes(source[at - 1]))) conflict();
  let prior = source.slice(0, at);
  const suffix = source.slice(at + section.length);
  // Only strip a separator we can attribute to this install. An edited prefix,
  // legacy entry or manual paste keeps its whitespace.
  if (originalHash) {
    for (const added of [newline, newline + newline]) {
      if (!prior.endsWith(added)) continue;
      const original = prior.slice(0, -added.length);
      if (fingerprint(original) === originalHash && separator(original, newline) === added) {
        prior = original;
        if (suffix && !prior.endsWith('\n') && !/^\r?\n/.test(suffix)) prior += newline;
        break;
      }
    }
  }
  const next = prior + suffix;
  const after = decode(next);
  delete servers[name];
  if (!Object.keys(servers).length && !after.mcp_servers) delete before.mcp_servers;
  if (!isDeepStrictEqual(after, before) || next.includes(credential)) conflict();
  return next;
}

function readConfig(file) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4 * 1024 * 1024)
    fail(409, 'Use manual setup for a linked, nonregular or oversized config.toml.');
  const bytes = readFileSync(file);
  if (!bytes.equals(Buffer.from(bytes.toString('utf8')))) fail(409, 'The configuration must be UTF-8.');
  return bytes.toString('utf8');
}

// An open editor can share DELETE yet still block MoveFileEx (Node rename).
// File.Replace uses Windows ReplaceFile, which respects sharing and ACLs.
// Revalidate after PowerShell startup. No TOML or credentials cross the command line.
const replaceSharedFile = `
  $ErrorActionPreference = 'Stop'
  $folder = $env:DP_MCP_DIR
  $target = [IO.Path]::Combine($folder, 'config.toml')
  $source = [IO.Path]::Combine($folder, $env:DP_MCP_STAGE)
  function Test-ContentHash($path, $expected) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
      $digest = $sha.ComputeHash([IO.File]::ReadAllBytes($path))
      return ([Convert]::ToBase64String($digest) -ceq $expected)
    } finally { $sha.Dispose() }
  }
  try {
    foreach ($path in @($folder, $source, $target)) {
      if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) { exit 10 }
    }
    if (!(Test-ContentHash $source $env:DP_MCP_NEW) -or !(Test-ContentHash $target $env:DP_MCP_OLD)) { exit 10 }
    [IO.File]::Replace($source, $target, [NullString]::Value)
  } catch {
    $code = $_.Exception.GetBaseException().HResult -band 65535
    if ($code -eq 32 -or $code -eq 33) { exit 11 }
    if ($code -eq 5) { exit 12 }
    exit 13
  }
`;

function replaceWindows(folder, temp, original, next) {
  const hash = value => createHash('sha256').update(value).digest('base64');
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', replaceSharedFile], {
    windowsHide: true, stdio: 'ignore', timeout: 5000,
    env: { ...process.env, DP_MCP_DIR: folder, DP_MCP_STAGE: basename(temp),
      DP_MCP_OLD: hash(original), DP_MCP_NEW: hash(next) },
  });
  if (result.status === 0) return;
  if (result.status === 10) fail(409, 'Codex settings changed during setup. Retry after saving your edits.');
  if (result.status === 11) fail(409, 'Another app has locked config.toml. Close its editor tab and retry.');
  if (result.status === 12) fail(409, 'Windows denied replacement of config.toml. Close its editor tab and check whether it is read-only before retrying.');
  fail(409, 'Windows could not replace config.toml. Check the file before retrying or using manual setup.');
}

function reportFailure(stage, error) {
  if (error.status === 409) throw error;
  // Never send paths, parser output, tokens, or arbitrary exception messages to the UI.
  const code = ['EACCES','EPERM','EBUSY','EEXIST','ENOSPC','EROFS','ENOENT','EIO','EMFILE','ENOTDIR']
    .includes(error.code) ? error.code : null;
  const reason = code ? ' (' + code + ')' : '';
  let advice = 'Use manual setup if this continues.';
  if (code === 'EEXIST' && stage === 'create the setup lock')
    advice = 'Another setup may be running. Wait for it to finish and retry. If the lock persists, use manual setup.';
  else if (code === 'EBUSY' || (stage === 'replace config.toml' && ['EPERM', 'EACCES'].includes(code)))
    advice = 'Close editors holding config.toml open and retry. If it persists, check whether the file is read-only or use manual setup.';
  else if (['EACCES', 'EPERM', 'EROFS'].includes(code))
    advice = 'Access was denied. Check your account’s access to the personal .codex folder or use manual setup.';
  else if (code === 'ENOSPC') advice = 'Free some disk space and retry.';
  fail(409, 'Could not ' + stage + reason + '. ' + advice);
}

// Only desktop startup supplies this capability. Tests supply a disposable home.
export function personalMcpInstaller(home = homedir(), replace = renameSync) {
  const folder = join(home, '.codex');
  const file = join(folder, 'config.toml');
  return change => {
    const lock = join(folder, '.devpilot-config.lock');
    const temp = join(folder, '.devpilot-' + randomUUID() + '.tmp');
    let stage = 'access the personal .codex folder';
    let locked = false, staged = false;
    try {
      if (!lstatSync(folder, { throwIfNoEntry: false })) {
        if (!change.token) return change.inspectDraft ? true : undefined;
        mkdirSync(folder, { mode: 0o700 });
      }
      if (!lstatSync(folder).isDirectory()) fail(409, 'Use manual setup for a linked Codex folder.');
      stage = 'create the setup lock';
      const lockFd = openSync(lock, 'wx', 0o600);
      locked = true;
      closeSync(lockFd);
      stage = 'read config.toml';
      const original = readConfig(file);
      stage = 'validate the MCP configuration';
      let next = original ?? '';
      if (change.inspectDraft) {
        // Never discard a manual installation, including a renamed server.
        decode(next);
        if (next.includes(serverName(change.id))) return false;
        return !(next.match(/dp_[a-f0-9]{64}/g) ?? []).some(token => fingerprint(token) === change.tokenHash);
      }
      if (change.removals) {
        const pending = change.pending;
        pending.clear();
        for (const entry of change.removals) {
          if (!next.includes(serverName(entry.id))) continue;
          pending.add(entry.header);
          try {
            const updated = edit(next, entry);
            if (updated === next) pending.delete(entry.header);
            next = updated;
          } catch {
            // Customized or ambiguous sections stay intact, even when others match.
            change.unmatched.add(entry.header);
          }
        }
      } else next = edit(next, change);
      if (next?.projectConfigured) return next;
      if (next === (original ?? '')) return;
      stage = 'create a temporary file in .codex';
      const receipt = change.token ? fingerprint(original ?? '') : undefined;
      const fd = openSync(temp, 'wx', 0o600);
      staged = true;
      try {
        stage = 'write the temporary configuration';
        writeFileSync(fd, next, 'utf8');
        stage = 'flush the temporary configuration to disk';
        fsyncSync(fd);
      } finally { closeSync(fd); }
      // Keep retries short inside the synchronous credential transaction. Never
      // fall back to truncating the original or overwrite edits made while waiting.
      for (const delay of [0, 25, 50, 100]) {
        if (delay) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
        try {
          stage = 'recheck config.toml';
          if (!lstatSync(folder).isDirectory() || readConfig(file) !== original)
            fail(409, 'Codex settings changed during setup. Retry after saving your edits.');
          stage = 'replace config.toml';
          replace(temp, file);
          staged = false;
          return receipt;
        } catch (error) {
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
          if (delay !== 100) continue;
          if (process.platform !== 'win32' || stage !== 'replace config.toml' ||
              replace !== renameSync || original === null) throw error;
          replaceWindows(folder, temp, original, next);
          staged = false;
          return receipt;
        }
      }
    } catch (error) {
      reportFailure(stage, error);
    } finally {
      if (staged) { try { unlinkSync(temp); } catch {} }
      if (locked) { try { unlinkSync(lock); } catch {} }
    }
  };
}
