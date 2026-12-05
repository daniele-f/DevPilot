# My Profile Implementation Plan

> **For agentic workers:** Implement the approved scope in the current DevPilot worktree. Leave browser testing to the user.

**Goal**  
Enable View profile and show the signed-in identity as read-only text. Display names, avatars, and password changes are separate work.

**Architecture**  
Keep profile navigation inside the signed-in Angular shell. Reuse the current account payload and render the same profile component in the workspace and showcase.

## Tasks

1. Add the profile component with a page heading, a labeled sign-in value, and a return action using shared styles.
2. Wire the account-menu action, page title, focus, and return navigation. Clear profile state on account changes or navigation to another workspace view.
3. Add a showcase example and run static checks and builds. Leave hosted and local interaction checks to the user.

## Review revision

1. Reuse the Settings sidebar, mobile layout, and transition state for My profile. Keep the two views' content separate and share workspace scroll and focus restoration.
2. Share the Settings content spacing and section styles with the profile details component and its showcase example.
3. Update the profile interaction spec for the shared sidebar. Compile and build without running frontend suites, then hand off the visual comparison.

## Display-name follow-up

1. Cover saving, clearing, and account separation in the profile spec. Leave sign-in identity read-only.
2. Save the display name as a browser-local preference keyed by sign-in mode and account ID. Use it for the account menu label without changing credentials or the avatar.
3. Add a labeled name editor using the shared Settings panel and form styles. Use the same editor with sample data in the showcase.
4. Compile and build. Leave interaction checks to the user.

## Display-name editing revision

1. Use the same current name in the account menu and the profile's default text view. Open a prefilled editor only after Edit.
2. Reject blank and whitespace-only entries, preserve the current name on invalid input or Cancel, and return focus to Edit when leaving the editor.
3. Update the profile spec and compile the final Angular build without running frontend suites.

## Password-change follow-up

1. Cover authenticated local password replacement and preview isolation with backend tests.
2. Verify the current password using hosted authentication or the local account hash before changing it. Keep hosted recovery separate.
3. Add a shared, accessible profile form and show a main-workspace link in local previews, where authentication is read-only.
4. Run backend checks, static checks, and builds. Leave browser verification to the user.
