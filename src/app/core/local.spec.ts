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
  it("restores the original local session after a network failure and an unavailable API", async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }))
        .mockResolvedValueOnce(Response.json({ id: "local-dev", email: "dev" }));
      const auth = new LocalAuth(new LocalApi(request));
      await vi.advanceTimersByTimeAsync(0);
      expect(auth.ready()).toBe(false);
      await vi.advanceTimersByTimeAsync(250);
      expect(auth.ready()).toBe(false);
      expect(request).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(500);
      expect(auth.ready()).toBe(true);
      expect(auth.user()?.id).toBe("local-dev");
      expect(request).toHaveBeenCalledTimes(3);
      for (const [url, options] of request.mock.calls) {
        expect(url).toBe("/api/auth/session");
        expect(options).toMatchObject({ method: "GET", credentials: "same-origin" });
        expect(options?.body).toBeUndefined();
      }
    } finally { vi.useRealTimers(); }
  });
  it("stops restoring when the server confirms the session is absent", async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }))
        .mockResolvedValueOnce(Response.json(null));
      const auth = new LocalAuth(new LocalApi(request));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(auth.ready()).toBe(true);
      expect(auth.user()).toBeNull();
      expect(request).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it("finishes restoration when the retry window expires", async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn<typeof fetch>(
        async () => new Response("Unavailable", { status: 503 }),
      );
      const auth = new LocalAuth(new LocalApi(request));
      await vi.advanceTimersByTimeAsync(23_749);
      expect(auth.ready()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(auth.ready()).toBe(true);
      expect(auth.user()).toBeNull();
      expect(request).toHaveBeenCalledTimes(8);
    } finally { vi.useRealTimers(); }
  });
  it("does not restore a pending session after explicit sign-out", async () => {
    let resolveSnapshot!: (response: Response) => void;
    const snapshot = new Promise<Response>(resolve => { resolveSnapshot = resolve; });
    const api = new LocalApi(async input =>
      String(input).endsWith("/session") ? snapshot : Response.json(null));
    const auth = new LocalAuth(api);
    await auth.signOut();
    resolveSnapshot(Response.json({ id: "local-dev", email: "dev" }));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(auth.ready()).toBe(true);
    expect(auth.user()).toBeNull();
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
