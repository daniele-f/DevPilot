import { InjectionToken } from "@angular/core";
export interface AiConnection {
  id: string;
  project_id: string;
  name: string;
  permission: "read" | "edit";
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  oauth_consent?: 'read' | 'edit' | null;
}
export interface CreatedConnection extends AiConnection {
  configuration: string;
  token?: string;
  discardKey?: string;
}
export interface ConnectionsClient {
  openPersonalConfig?(): Promise<void>;
  serverUrl(): Promise<string>;
  list(projectId: string): Promise<AiConnection[]>;
  create(
    projectId: string,
    name: string,
    permission: "read" | "edit",
    wizard?: boolean,
    settingsSetup?: boolean,
  ): Promise<CreatedConnection>;
  installMcp?(projectId: string, id: string, discardKey: string, token: string): Promise<{ installed: boolean }>;
  abandonSetup?(projectId: string, id: string, discardKey: string): Promise<{ discarded: boolean }>;
  discardUnused?(projectId: string, id: string, discardKey: string): Promise<{ discarded: boolean }>;
  changeAccess?(projectId: string, id: string, expected: AiConnection['permission'], permission: AiConnection['permission']): Promise<AiConnection>;
  revoke(projectId: string, id: string): Promise<void>;
}
export const AI_CONNECTIONS = new InjectionToken<ConnectionsClient>(
  "Project AI connections",
);
