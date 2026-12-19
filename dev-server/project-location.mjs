import { execFile } from 'node:child_process';
import { mkdir, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fail, text } from './workspace.mjs';

let picking = false;
export async function pickProjectFolder() {
  if (process.platform !== 'win32') fail(400, 'Enter the absolute folder path instead.');
  if (picking) fail(409, 'A folder picker is already open.');
  picking = true;
  try {
    const { stdout } = await promisify(execFile)(
      join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', `
        $ErrorActionPreference = 'Stop'
        Add-Type -AssemblyName System.Windows.Forms
        [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
        # Windows PowerShell uses the legacy .NET Framework folder tree.
        # Request the shell's common file dialog in folder-selection mode.
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class ProjectFolderPicker {
    [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
    private class FileOpenDialog {}

    // COM methods must follow the native IFileDialog vtable through GetResult.
    [ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog {
        [PreserveSig] int Show(IntPtr owner);
        void SetFileTypes();
        void SetFileTypeIndex();
        void GetFileTypeIndex();
        void Advise();
        void Unadvise();
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder();
        void SetFolder();
        void GetFolder();
        void GetCurrentSelection();
        void SetFileName();
        void GetFileName();
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel();
        void SetFileNameLabel();
        void GetResult(out IShellItem item);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem {
        void BindToHandler();
        void GetParent();
        void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    }

    public static string Pick(IntPtr owner) {
        const uint PickFolders = 0x20, ForceFileSystem = 0x40, PathMustExist = 0x800;
        const uint FileSystemPath = 0x80058000;
        const int Cancelled = unchecked((int)0x800704C7);
        var dialog = (IFileOpenDialog)new FileOpenDialog();
        IShellItem item = null;
        try {
            uint options;
            dialog.GetOptions(out options);
            dialog.SetOptions(options | PickFolders | ForceFileSystem | PathMustExist);
            dialog.SetTitle("Choose a project folder");
            int result = dialog.Show(owner);
            if (result == Cancelled) return null;
            Marshal.ThrowExceptionForHR(result);
            dialog.GetResult(out item);
            string path;
            item.GetDisplayName(FileSystemPath, out path);
            return path;
        } finally {
            if (item != null) Marshal.ReleaseComObject(item);
            Marshal.ReleaseComObject(dialog);
        }
    }
}
'@
        $owner = New-Object System.Windows.Forms.Form
        $owner.TopMost = $true
        try {
          $path = [ProjectFolderPicker]::Pick($owner.Handle)
          if ($path) { [Console]::Write($path) }
        } finally { $owner.Dispose() }
      `], { windowsHide: true });
    return stdout || null;
  } catch {
    fail(500, 'Could not open the folder picker. Enter the absolute path instead.');
  } finally { picking = false; }
}

export async function createLocatedProject(workspace, codex, userId, value) {
  const name = text(value.name, 80);
  const { mode, path } = value.location ?? {};
  if (!['existing', 'new'].includes(mode)) fail(400, 'Choose how to set up the project folder.');
  const parent = await codex.folder(path);
  const create = mode === 'new';
  if (create && (/[<>:"/\\|?*\x00-\x1f]|\.$/.test(name) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)))
    fail(400, 'Use a project name valid for a single folder.');
  const cwd = create ? join(parent, name) : parent;
  await codex.releaseFinished();
  if (create) {
    try { await mkdir(cwd); }
    catch (error) {
      if (error.code === 'EEXIST') fail(409, 'That name already exists. Use the existing folder or choose another name.');
      fail(400, 'Cannot create the project folder. Check the name and parent folder permissions.');
    }
  }
  try {
    if (codex.locked(null, cwd)) fail(409, 'Stop the active Codex run before using this folder.');
    return workspace.createProject(userId, name, cwd);
  } catch (error) {
    // Never delete an existing folder or anything written into the new one.
    if (create) await rmdir(cwd).catch(() => {});
    throw error;
  }
}

export async function navigateSetup(workspace, codex, userId, id, action, checkSession) {
  const { db } = workspace;
  const current = workspace.project(id, userId);
  const direction = action?.direction ?? 'next';
  if (!['next', 'back', 'save', 'repository'].includes(direction)) fail(400, 'Unknown setup action.');
  if (direction === 'repository') {
    if (current.onboarding !== 'repository' || !current.repository_mode) fail(409, 'Choose a repository mode first.');
    db.prepare('update project_repositories set choosing=0 where project_id=?').run(id);
  } else if (direction === 'next') {
    if (current.onboarding === 'repository') fail(409, 'Choose a repository mode first.');
    // Retries must never revive a completed project or skip the details form.
    db.prepare("update project_onboarding set step='connect' where project_id=? and step='codex' and editing_details=0 and legacy=0").run(id);
  } else if (direction === 'back') {
    if (!['connect', 'codex', 'repository'].includes(action.from) || current.onboarding !== action.from)
      fail(409, 'Setup changed. Reopen this project to continue.');
    if (action.from === 'codex') {
      db.prepare('insert into project_repositories(project_id,choosing) values(?,1) on conflict(project_id) do update set choosing=1').run(id);
      return workspace.project(id, userId);
    }
    const result = db.prepare(`update project_onboarding set step='codex', editing_details=?
      where project_id=? and step=? and legacy=0 and editing_details=0`).run(action.from === 'repository' ? 1 : 0, id, action.from === 'repository' ? 'codex' : 'connect');
    if (!result.changes) fail(409, 'Setup changed. Reopen this project to continue.');
  } else {
    if (current.onboarding !== 'details') fail(409, 'This project is no longer being set up.');
    const name = text(action.name, 80);
    const cwd = await codex.folder(action.path);
    await codex.releaseFinished();
    checkSession();
    if (codex.locked(id, cwd)) fail(409, 'Stop the active Codex run before using this folder.');
    db.exec('BEGIN IMMEDIATE');
    try {
      const latest = workspace.project(id, userId);
      if (latest.onboarding !== 'details' || latest.name !== action.previousName || latest.setup_folder !== action.previousFolder)
        fail(409, 'Project details changed. Reopen the project before saving.');
      db.prepare('update projects set name=? where id=? and owner_id=?').run(name, id, userId);
      db.prepare('insert into codex_projects(project_id,cwd) values (?,?) on conflict(project_id) do update set cwd=excluded.cwd').run(id, cwd);
      db.prepare('insert into project_repositories(project_id,choosing) values(?,1) on conflict(project_id) do update set choosing=1').run(id);
      db.prepare('update project_onboarding set editing_details=0 where project_id=?').run(id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return workspace.project(id, userId);
}
