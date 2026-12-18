import {
  AiConnection,
  ConnectionsClient,
  CreatedConnection,
} from "./connections";
import { LocalApi } from "./local";
export class LocalConnections implements ConnectionsClient {
  constructor(private readonly api: LocalApi) {}
  openPersonalConfig(): Promise<void> {
    return this.api.call('/connections/open-config', 'POST', {});
  }
  async serverUrl(): Promise<string> {
    const value = await this.api.call<{ url: string }>("/connections/server");
    return value.url;
  }
  list(projectId: string): Promise<AiConnection[]> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/connections`,
    );
  }
  create(
    projectId: string,
    name: string,
    permission: "read" | "edit",
    wizard = false,
    settingsSetup = false,
  ): Promise<CreatedConnection> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/connections`,
      "POST",
      { name, permission, ...(wizard ? { wizard } : settingsSetup ? { settingsSetup } : {}) },
    );
  }
  installMcp(projectId: string, id: string, discardKey: string, token: string): Promise<{ installed: boolean }> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/connections/${encodeURIComponent(id)}/install`,
      'POST', { discardKey, token },
    );
  }
  abandonSetup(projectId: string, id: string, discardKey: string): Promise<{ discarded: boolean }> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/connections/${encodeURIComponent(id)}/abandon`,
      'POST', { discardKey }, undefined, true,
    );
  }
  discardUnused(projectId: string, id: string, discardKey: string): Promise<{ discarded: boolean }> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/connections/${encodeURIComponent(id)}/discard-unused`,
      'POST', { discardKey },
    );
  }
  changeAccess(projectId: string, id: string, expected: AiConnection['permission'], permission: AiConnection['permission']): Promise<AiConnection> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/connections/${encodeURIComponent(id)}`,
      'PATCH', { expected, permission },
    );
  }
  revoke(projectId: string, id: string): Promise<void> {
    return this.api.call(
      `/projects/${encodeURIComponent(projectId)}/connections/${encodeURIComponent(id)}`,
      "DELETE",
    );
  }
}
