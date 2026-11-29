export interface GitGraphLabel {
  name: string;
  base: boolean;
  cardNumber: number | null;
  title: string | null;
}

export interface GitGraphCommit {
  hash: string;
  shortHash: string;
  subject: string;
  parents: string[];
  labels: GitGraphLabel[];
}

export type GitGraphHistory =
  | { state: 'missing' | 'invalid' | 'empty' }
  | { state: 'ready'; commits: GitGraphCommit[]; hasMore: boolean };
