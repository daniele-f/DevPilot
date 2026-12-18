import { Architect } from '@angular-devkit/architect';
import { WorkspaceNodeModulesArchitectHost } from '@angular-devkit/architect/node/index.js';
import { logging, schema, workspaces } from '@angular-devkit/core';
import { NodeJsSyncHost } from '@angular-devkit/core/node/index.js';
import { readFile } from 'node:fs/promises';

const root = process.cwd();
const host = workspaces.createWorkspaceHost(new NodeJsSyncHost());
const { workspace } = await workspaces.readWorkspace(root, host);
const registry = new schema.CoreSchemaRegistry();
registry.addPostTransform(schema.transforms.addUndefinedDefaults);
const architect = new Architect(new WorkspaceNodeModulesArchitectHost(workspace, root), registry);
const logger = new logging.Logger('desktop');
logger.subscribe(entry => console.error(entry.message));
const index = () => readFile('dist/desktop/browser/index.html', 'utf8');
const initial = await index();
let first = true;
const run = await architect.scheduleTarget(
  { project: 'devpilot', target: 'build', configuration: 'desktop' },
  { watch: true, deleteOutputPath: false, progress: false }, { logger },
);
// Architect emits success after the builder finishes writing the hashed files.
run.output.subscribe(async result => {
  if (!result.success) return;
  if (!first || initial !== await index()) process.send('reload');
  first = false;
});
