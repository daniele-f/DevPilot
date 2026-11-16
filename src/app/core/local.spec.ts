import { describe, expect, it, vi } from "vitest";
import { LocalApi, LocalApiError, LocalAuth, LocalRepository } from "./local";
import { errorInfo } from './error-info';
describe("local SQLite client", () => {
  it('preserves HTTP status and gives actionable diagnostics for missing routes', async () => {
    const api = new LocalApi(async () => new Response(JSON.stringify({ message: 'Route not found.' }), { status: 404 }));
    try {
      await api.call('/items/i/codex/permissions');
      throw new Error('Expected request to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(LocalApiError);
      expect((error as LocalApiError).status).toBe(404);
      const info = errorInfo((error as Error).message);
      expect(info.summary).toContain('Restart DevPilot');
      expect(info.details).toContain('GET /api/items/i/codex/permissions');
    }
  });
  it('explains network failures without leaking a submitted password', async () => {
    const api = new LocalApi(async () => { throw new TypeError('Failed to fetch'); });
    await expect(api.call('/auth/login', 'POST', { password: 'private-value' })).rejects.toMatchObject({ status: 0, message: expect.stringContaining('Check your connection') });
    await expect(api.call('/auth/login', 'POST', { password: 'private-value' })).rejects.not.toMatchObject({ message: expect.stringContaining('private-value') });
  });
  it('handles non-JSON error responses without displaying their raw body', async () => {
    const api = new LocalApi(async () => new Response('<html>private server data</html>', { status: 502 }));
    await expect(api.call('/projects')).rejects.toMatchObject({ status: 502, message: expect.stringContaining('not valid JSON') });
    await expect(api.call('/projects')).rejects.not.toMatchObject({ message: expect.stringContaining('private server data') });
  });
  it("calls browser fetch without binding it to the API client", async () => {
    vi.stubGlobal("fetch", function (this: unknown) {
      if (this && this !== globalThis) throw new Error("Illegal invocation");
      return Promise.resolve(new Response("null"));
    });
    try {
      await expect(new LocalApi().call("/auth/session")).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("restores a server session and signs out through the local API", async () => {
    const calls: string[] = [];
    const api = new LocalApi(async (input, options) => {
      calls.push(String(input));
      expect(options?.credentials).toBe("same-origin");
      return new Response(
        JSON.stringify(
          String(input).endsWith("logout")
            ? null
            : { id: "local-dev", email: "dev" },
        ),
      );
    });
    const auth = new LocalAuth(api);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(auth.ready()).toBe(true);
    expect(auth.user()?.id).toBe("local-dev");
    await auth.signOut();
    expect(auth.user()).toBeNull();
    expect(calls).toEqual(["/api/auth/session", "/api/auth/logout"]);
  });
  it("sends the exact dev credentials to the local endpoint", async () => {
    let loginBody = "";
    const api = new LocalApi(async (input, options) => {
      if (String(input).endsWith("/login")) loginBody = String(options?.body);
      return new Response(
        JSON.stringify(
          String(input).endsWith("/session")
            ? null
            : { id: "local-dev", email: "dev" },
        ),
      );
    });
    const auth = new LocalAuth(api);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await auth.signIn("dev", "dev");
    expect(JSON.parse(loginBody)).toEqual({ username: "dev", password: "dev", remember: false });
    await auth.signIn("dev", "dev", true);
    expect(JSON.parse(loginBody)).toEqual({ username: "dev", password: "dev", remember: true });
    expect(auth.user()?.id).toBe("local-dev");
  });
  it("propagates database failures instead of presenting an unsaved project", async () => {
    const api = new LocalApi(
      async () =>
        new Response(JSON.stringify({ message: "Disk is full" }), {
          status: 500,
        }),
    );
    await expect(
      new LocalRepository(api).createProject("Unsaved", "local-dev"),
    ).rejects.toThrow("Disk is full");
  });
});
