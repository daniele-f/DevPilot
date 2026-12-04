import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { CardWorktrees, git } from './card-worktrees.mjs';

export function matchesReviewedWorktree(card, { accepted_head, accepted_root, accepted_target_item_id }) {
  if (!card || !accepted_head || card.root !== accepted_root ||
    (card.target_item_id ?? '') !== (accepted_target_item_id ?? '')) return false;
  try {
    new CardWorktrees().validate(card);
    return git(card.path, 'rev-parse', 'HEAD') === accepted_head &&
      !existsSync(resolve(card.path, git(card.path, 'rev-parse', '--git-path', 'MERGE_HEAD'))) &&
      !git(card.path, '--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal');
  } catch {
    return false;
  }
}
