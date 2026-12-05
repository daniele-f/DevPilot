import type { Status } from './models';

export interface Milestone {
  id: string;
  name: string;
  goal: string;
  completed_at: string | null;
}

export interface PlanningStory {
  id: string;
  title: string;
  card_number: number;
  milestone: Pick<Milestone, 'id' | 'name'> | null;
  accepted_at: string | null;
  head: string | null;
}

export interface CurrentPlanningStory extends PlanningStory {
  status: Status;
  release_id: string | null;
  archived_at: string | null;
}

export interface ProjectRelease {
  id: string;
  number: number;
  version: string | null;
  branch: string;
  commit: string;
  notes: string;
  published_at: string;
  stories: PlanningStory[];
  ci?: ReleaseCi | null;
}

export interface ReleaseCi {
  status: 'waiting' | 'running' | 'passed' | 'failed' | 'missing' | 'unavailable';
  url?: string;
  detail?: string;
  jobs?: { id: number; name: string; url: string; steps: string[] }[];
  repair_item_id: string | null;
  repair_started: boolean;
}

export interface ReleasePreview {
  token: string;
  branch: string;
  version: string | null;
  requested_version?: string;
  stories: (PlanningStory & { ready: boolean; readiness: string })[];
  in_progress: number;
  ready: boolean;
  problem: string | null;
  blocker?: { story_id: string; message: string } | null;
  notes: string;
  commit?: string | null;
  candidate_ref?: string | null;
  ci_required?: boolean;
  ci?: (Pick<ReleaseCi, 'status' | 'url' | 'detail' | 'jobs'> & {
    story_failures?: { story_ids: string[]; unmatched: boolean };
  }) | null;
  reconciliation_path?: string | null;
  conflict: {
    story_id: string;
    problem: string;
    files: string[];
    review_ref?: string;
  } | null;
}

export interface ProjectPlanningState {
  milestones: Milestone[];
  stories: CurrentPlanningStory[];
  releases: ProjectRelease[];
  draft: ReleasePreview | null;
}

export interface ProjectPlanning {
  read(projectId: string): Promise<ProjectPlanningState>;
  milestones(projectId: string): Promise<Milestone[]>;
  saveMilestone(projectId: string, value: Pick<Milestone, 'name' | 'goal'> | { complete: true }, id?: string): Promise<Milestone>;
  link(projectId: string, storyId: string, milestoneId: string): Promise<void>;
  preview(projectId: string, version?: string): Promise<ReleasePreview>;
  cancel(projectId: string, token: string): Promise<void>;
  resolve(projectId: string, token: string, signal: AbortSignal): Promise<ReleasePreview>;
  cancelRecovery(projectId: string, token: string): Promise<void>;
  publish(projectId: string, token: string, notes: string): Promise<ProjectRelease>;
  runCandidateCi(projectId: string, token: string): Promise<ReleasePreview>;
  commit(projectId: string, releaseId: string): Promise<{ subject: string; summary: string }>;
  fixReleaseCi(projectId: string, releaseId: string): Promise<{ item_id: string }>;
  recheckReleaseCi(projectId: string, releaseId: string): Promise<{ ok: boolean }>;
}
