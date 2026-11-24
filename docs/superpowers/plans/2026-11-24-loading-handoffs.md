# Icon start loading handoffs

1. Keep the existing Icon start preset, project controls and showcase. Add a shared status component that keeps the same loader instance mounted from pending through its ending. Clear it on failure, context changes or reduced motion without changing the caller's busy state.
2. Mount authentication feedback outside the auth-to-workspace view switch. Keep project feedback next to the board and list skeletons.
3. Hook the card panel into preview, preparation, merge, conflict recovery and Codex startup states. Keep one indicator for preparation and its preview. End Codex startup when live status takes over.
4. Use the same status component for title suggestions, rewrites and initial activity details. Preserve existing details during refresh and surface results immediately.
5. Run the production build, production-separation and diff checks. Leave interaction and visual checks to the user.
