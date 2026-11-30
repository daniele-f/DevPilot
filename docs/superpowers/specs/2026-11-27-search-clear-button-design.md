# Search Clear Button Design

**Intent:** Make the existing live story search easier to reset and easier to see/use in the toolbar without changing which stories match.

**Goals:** Show an accessible clear button while the query has text; clear the query immediately when activated; keep the button hidden for an empty query; render the X inside a wider bordered search field; remove the separate adjacent refresh button; preserve the shared workspace and showcase component definitions.

**Non-goals:** Change matching fields, add search syntax, change filtering timing, or redesign unrelated toolbar controls.

**Approach:** Keep the conditional clear action in the existing `StorySearch` control, reuse the existing close icon, and style the shared host as a wider bordered field so the X is visually contained. Remove only the separate refresh action from the workspace toolbar; search state and filtering remain unchanged.

**Accessibility:** Use a native button with `type="button"`, an explicit `aria-label`, and a title. It is rendered only when the query is non-empty, so an empty search has no redundant control.

**Verification:** Run the permitted production build and static checks. Frontend interaction and visual acceptance remain for user testing.
