import { afterEach, describe, expect, it } from "vitest";
import { TestBed } from "@angular/core/testing";
import { provideZonelessChangeDetection } from "@angular/core";
import { InteractivityChecker } from "@angular/cdk/a11y";
import { ConnectionsPanel } from "./connections-panel";
import {
  AI_CONNECTIONS,
  ConnectionsClient,
  CreatedConnection,
} from "../core/connections";
afterEach(() => TestBed.resetTestingModule());
describe("project connection setup", () => {
  it("offers OAuth URL setup without issuing credentials and can revoke grants", async () => {
    const connection: CreatedConnection = {
      id: "c1",
      project_id: "p1",
      name: "Codex",
      permission: "edit",
      created_at: "",
      last_used_at: "2026-01-02T03:04:05Z",
      revoked_at: null,
      configuration: "private configuration",
    };
    let revoked = false;
    let issued = 0;
    const pending = { ...connection, id: "c2", name: "Pending setup", last_used_at: null };
    const removed = { ...connection, id: "c3", name: "Revoked grant", revoked_at: "2026-02-01T00:00:00Z" };
    const client: ConnectionsClient = {
      serverUrl: async () => "http://127.0.0.1:4202/mcp",
      list: async () => (revoked ? [pending, removed] : [connection, pending, removed]),
      create: async () => {
        issued++;
        return connection;
      },
      revoke: async (projectId, id) => {
        expect([projectId, id]).toEqual(["p1", "c1"]);
        revoked = true;
      },
    };
    await TestBed.configureTestingModule({
      imports: [ConnectionsPanel],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AI_CONNECTIONS, useValue: client },
        {
          provide: InteractivityChecker,
          useValue: { isFocusable: () => true, isTabbable: () => true },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ConnectionsPanel);
    fixture.componentRef.setInput("project", {
      id: "p1",
      name: "DevPilot",
      owner_id: "u1",
      created_at: "",
    });
    fixture.detectChanges();
    await fixture.componentInstance.load();
    await fixture.whenStable();
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.querySelectorAll(".connection-row")).toHaveLength(1);
    expect(panel.querySelector(".connection-row")?.textContent).toContain("Last request");
    expect(panel.textContent).not.toContain("Pending setup");
    expect(panel.textContent).not.toContain("Revoked grant");
    expect(panel.querySelector("#codex-server-url")).toBeNull();
    panel.querySelector<HTMLButtonElement>(".add-connection")!.click();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector("#codex-server-url").value,
    ).toBe("http://127.0.0.1:4202/mcp");
    expect(fixture.nativeElement.textContent).toContain("Authenticate");
    expect(fixture.nativeElement.textContent).not.toContain("config.toml");
    expect(fixture.nativeElement.textContent).not.toContain("Create connection");
    expect(issued).toBe(0);
    panel.querySelector<HTMLButtonElement>(".revoke-button")!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(revoked).toBe(true);
    expect(panel.querySelectorAll(".connection-row")).toHaveLength(0);
    expect(issued).toBe(0);
  });
});
