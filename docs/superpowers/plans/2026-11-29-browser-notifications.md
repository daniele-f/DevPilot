# Configurable Browser Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Notify users about selected DevPilot attention states while the app is open in a background tab.

**Architecture:** Store global notification preferences in a root Angular service backed by localStorage. A notification coordinator observes the existing Codex overview signal, seeds its baseline on startup, emits only new transitions while the document is hidden, and coordinates duplicate suppression through BroadcastChannel/localStorage. Notification clicks dispatch a card-open callback that the root app resolves through its existing project/card navigation.

**Tech Stack:** Angular signals and standalone components, TypeScript, browser Notification API, BroadcastChannel, localStorage.

**Spec:** Approved browser-notification brainstorm for story #10000155.

## Global Constraints

- Notifications work only while DevPilot is open, including a background tab.
- Questions, approval requests, failed runs, and cards ready for review are independently configurable.
- All event toggles start enabled; the overall notification switch starts disabled until the user enables it.
- Permission is requested only when the overall switch is enabled.
- Frontend interaction, visual acceptance, and frontend test suites remain user-owned.

## Review Focus

- Permission API missing or denied: settings show an actionable unsupported/blocked state and do not throw.
- Initial/stale overview data: opening DevPilot does not emit notifications for existing states.
- Background/foreground transitions: foreground tabs do not notify; a hidden tab can notify after a later state transition.
- Multiple tabs: the same event is claimed once across tabs.
- Notification click: the app focuses and opens the referenced project card.

### Task 1: Preference and event selection primitives

**Files:**
- Create: `src/app/core/browser-notifications.ts`
- Test: `src/app/core/browser-notifications.spec.ts` (test-first coverage; frontend suite is not run by Codex)
- Modify: `src/app/core/settings-preferences.ts`

**Interfaces:**
- Produces `BrowserNotificationPreferences`, `BrowserNotificationKind`, `defaultBrowserNotificationPreferences`, and a `BrowserNotifications` injectable service with preference signals, permission state, `setEnabled`, `setKindEnabled`, and `observe`/`open-card` coordination.

- [ ] Write failing tests for default preferences, persistence, permission gating, event transition filtering, and startup baseline seeding.
- [ ] Run the focused test command only if project policy permits it; otherwise record the restriction and continue with static checks.
- [ ] Implement the service with safe browser API guards, localStorage fallback behavior, and explicit permission/unsupported/blocked state.
- [ ] Add focused cross-tab claim and notification-click callback tests where test environment APIs allow.
- [ ] Run permitted checks and keep the service independent of UI components.

### Task 2: Global Notifications settings section

**Files:**
- Modify: `src/app/ui/settings-page.ts`
- Modify: `src/app/app.html`
- Modify: `src/app/app.ts`

**Interfaces:**
- Consumes `BrowserNotifications` preference and permission signals.
- Produces a `notifications` `SettingsSection` and a settings section with overall and per-event controls.

- [ ] Add the failing template/component assertions for the new settings section and labels.
- [ ] Add the Notifications navigation entry and include it in scroll/section tracking.
- [ ] Render the overall switch, four event switches, and permission status copy; disable event controls when overall notifications are off.
- [ ] Request permission only from the overall enable interaction and revert/represent blocked permission without throwing.
- [ ] Run TypeScript/build/static checks allowed by the project.

### Task 3: App event observation and card navigation

**Files:**
- Modify: `src/app/app.ts`
- Modify: `src/app/core/codex-runs.ts` only if overview data needs a minimal event discriminator.

**Interfaces:**
- Consumes `codexRuns`, the browser-notification coordinator, `selectProject`, and `openItem`.
- Produces notification titles/bodies for questions, approvals, failures, and Ready for Review, with card metadata for click navigation.

- [ ] Add failing tests for each event mapping and hidden-tab gating.
- [ ] Observe overview changes after startup baseline; classify approval before generic questions and map failed/ready states to the selected kind.
- [ ] Register the click callback, select the target project if needed, refresh/open the target card, and close attention UI.
- [ ] Ensure cleanup unregisters listeners and timers when the root component is destroyed.
- [ ] Run permitted backend tests, production build, and static checks; leave browser/UI acceptance for the user.

### Task 4: Handoff verification

- [ ] Inspect the final diff for scope and shared-settings consistency.
- [ ] Run the permitted production build and backend test command(s), excluding frontend test suites.
- [ ] Hand off concise user steps for permission, event toggles, background-tab behavior, cross-tab duplication, and notification click navigation.
