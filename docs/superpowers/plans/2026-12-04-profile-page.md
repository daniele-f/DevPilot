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
