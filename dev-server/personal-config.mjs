import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { win32 } from 'node:path';
import { fail } from './workspace.mjs';

// Use the default Windows shell verb. Pass the fixed filename as data, never
// as PowerShell source. Only ERROR_NO_ASSOCIATION permits the Notepad fallback.
const noAssociation = 1155;
const openAssociated = `
  $ErrorActionPreference = 'Stop'
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $env:DEVPILOT_PERSONAL_CONFIG
  $info.UseShellExecute = $true
  $info.ErrorDialog = $false
  try {
    [void][System.Diagnostics.Process]::Start($info)
  } catch {
    $cause = $_.Exception.GetBaseException()
    if ($cause -is [System.ComponentModel.Win32Exception] -and $cause.NativeErrorCode -eq ${noAssociation}) {
      exit ${noAssociation}
    }
    exit 1
  }
`;

async function launch(executable, file) {
  const child = spawn(executable, [file], { shell: false, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();
}

// Only server-owned dependencies are injectable. Never use request data as a
// filename, editor, argument or command, and never read or write the settings.
export async function openPersonalConfig({
  platform = process.platform, home = homedir(), env = process.env,
  inspect = lstat, run = promisify(execFile), open = launch,
} = {}) {
  if (platform !== 'win32') fail(400, 'Open the configuration manually on this system.');
  const folder = win32.join(home, '.codex');
  const file = win32.join(folder, 'config.toml');
  try {
    const directory = await inspect(folder);
    const config = await inspect(file);
    if (!directory.isDirectory() || !config.isFile() || directory.isSymbolicLink() || config.isSymbolicLink())
      fail(400, 'Open your personal Codex configuration manually.');
  } catch {
    fail(400, 'Could not locate a regular personal config.toml. Open or create it manually.');
  }
  const system = win32.join(env.SystemRoot, 'System32');
  try {
    await run(win32.join(system, 'WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', openAssociated],
      { windowsHide: true, env: { ...env, DEVPILOT_PERSONAL_CONFIG: file } });
    return;
  } catch (error) {
    if (error.code === noAssociation) {
      try {
        await open(win32.join(system, 'notepad.exe'), file);
        return;
      } catch { /* The manual instructions remain available. */ }
    }
    fail(503, 'Could not open your personal config.toml. Open it manually.');
  }
}
