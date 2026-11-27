# Search Clear Button Design

**Intent:** Make the existing live story search easier to reset without changing which stories match.

**Goals:** Show an accessible clear button while the query has text; clear the query immediately when activated; keep the button hidden for an empty query; preserve the shared workspace and showcase component definitions.

**Non-goals:** Change matching fields, add search syntax, change filtering timing, or redesign the toolbar layout.

**Approach:** Extend the existing `StorySearch` control in `src/app/ui/board-controls.ts` with a conditional button that emits an empty query and reuses the existing close icon. Add the smallest shared styles needed for the button in `src/styles.css`. This keeps behavior local to the shared control and avoids duplicating clear logic in the board.

**Accessibility:** Use a native button with `type="button"`, an explicit `aria-label`, and a title. It is rendered only when the query is non-empty, so an empty search has no redundant control.

**Verification:** Run the permitted production build and static checks. Frontend interaction and visual acceptance remain for user testing.
