import { describe, expect, it } from "vitest";
import { STATUSES, storySearchMatcher, validateItem, validateName, visibleItems, type Item } from "./models";

describe("backlog rules", () => {
  it("labels the review lane and validates handoff and checklist fields", () => {
    expect(STATUSES.map(s => s.label)).toEqual(["Ideas", "Brainstorm", "To Do", "In Progress", "Ready for Review", "Done"]);
    const draft = { title: "Handoff", description: "", type: "feature", priority: "medium", status: "testing", next_actor: "user", next_action: "Try it", acceptance_criteria: [{ text: "Mobile works", completed: false }] } as const;
    expect(() => validateItem({ ...draft, acceptance_criteria: [{ text: "   ", completed: false }] })).toThrow();
    expect(() => validateItem({ ...draft, next_actor: "robot" as never, acceptance_criteria: [] })).toThrow();
    expect(validateItem({ ...draft, acceptance_criteria: [] }).next_actor).toBe("user");
  });
  it("normalizes titles and rejects blank or oversized titles", () => {
    expect(validateName("  Ship it  ", 200)).toBe("Ship it");
    expect(() => validateName("   ", 200)).toThrow("required");
    expect(() => validateName("x".repeat(201), 200)).toThrow("200");
  });
  it("validates all editable item fields", () => {
    expect(
      validateItem({
        title: " Idea ",
        description: "Details",
        type: "idea",
        priority: "medium",
        status: "ideas",
      }).title,
    ).toBe("Idea");
    expect(() =>
      validateItem({
        title: "Idea",
        description: "",
        type: "other" as never,
        priority: "medium",
        status: "ideas",
      }),
    ).toThrow();
    expect(() =>
      validateItem({
        title: "Idea",
        description: "x".repeat(20001),
        type: "idea",
        priority: "medium",
        status: "ideas",
      }),
    ).toThrow();
  });
  it("keeps archive separate and searches title and description", () => {
    const items = [
      {
        id: "1",
        title: "Login",
        description: "Email authentication",
        archived_at: null,
      },
      {
        id: "2",
        title: "Old idea",
        description: "",
        archived_at: "2026-01-01",
      },
    ] as never[];
    expect(visibleItems(items, false, "EMAIL").map((i) => i.id)).toEqual(["1"]);
    expect(visibleItems(items, true, "").map((i) => i.id)).toEqual(["2"]);
  });
  it("finds bare and copied story references by exact number, even after a rename", () => {
    const story: Item = {
      id: "target", card_number: 10000218, title: "Revised title",
      description: "Activity notes", archived_at: null, project_id: "project",
      created_at: "", updated_at: "", type: "task", priority: "medium", status: "todo",
    };
    const copied = "#10000218 - Adjust separators in Notes and activity";
    const other = { ...story, id: "other", card_number: 10000219, description: copied };
    const items = [other, story];
    expect(visibleItems(items, false, "  #10000218  ")).toEqual([story]);
    expect(visibleItems(items, false, "#1000021")).toEqual([]);
    expect(visibleItems(items, false, `  ${copied}  `)).toEqual([story]);
    expect(visibleItems(items, false, "#1000021 - Adjust separators")).toEqual([]);
    expect(visibleItems(items, false, "10000218")).toContain(story);
    const archived = { ...story, archived_at: "2026-01-01" };
    expect(visibleItems([archived, other], false, copied)).toEqual([]);
    expect(visibleItems([archived, other], true, copied)).toEqual([archived]);
    expect(visibleItems([archived, other], false, "#10000218")).toEqual([]);
    expect(visibleItems([archived, other], true, "#10000218")).toEqual([archived]);
  });
  it("matches stories in the caller's candidate list without applying board visibility rules", () => {
    const story = { card_number: 10000218, title: "Revised title", description: "Activity notes", archived_at: "2026-01-01" };
    expect([story].filter(storySearchMatcher("  ACTIVITY notes  "))).toEqual([story]);
    expect([story].filter(storySearchMatcher("#10000218 - Former title"))).toEqual([story]);
    expect([story].filter(storySearchMatcher("#1000021"))).toEqual([]);
  });
});
