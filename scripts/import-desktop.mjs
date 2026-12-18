import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir, mkdtemp, copyFile, constants, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32' || !process.env.LOCALAPPDATA)
  throw new Error('Run this one-time import on Windows.');
const destination = join(process.env.LOCALAPPDATA, 'dev.unidea.devpilot', '.local');
await mkdir(destination, { recursive: true });
const staging = await mkdtemp(join(destination, 'import-'));
try {
  const snapshot = join(staging, 'snapshot.sqlite');
  const source = new DatabaseSync(resolve('.local/devpilot.sqlite'), { readOnly: true });
  try {
    await backup(source, snapshot);
  } finally {
    source.close();
  }
  const check = new DatabaseSync(snapshot, { readOnly: true });
  try {
    if (check.prepare('PRAGMA quick_check').get().quick_check !== 'ok')
      throw new Error('The SQLite snapshot failed verification.');
  } finally {
    check.close();
  }
  // Never replace an existing desktop workspace.
  await copyFile(snapshot, join(destination, 'devpilot.sqlite'), constants.COPYFILE_EXCL).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Desktop workspace already exists. Nothing was replaced.');
    throw error;
  });
  console.log('Copied the local DevPilot database to', destination);
} finally {
  await rm(staging, { recursive: true, force: true });
}
