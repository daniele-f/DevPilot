# Move cards into collapsed lanes

1. Extend the board regression to verify that the same drop list stays registered when its lane collapses and that releasing outside it does not change the card’s status.
2. Put each drop list on its permanent lane, retain the expanded card placeholder, and show a destination outline while dragging over a collapsed lane. Send accepted drops through the existing status update.
3. Run the production build, static checks, and local backend suite. Leave frontend interaction and the frontend suite to the user.

## Landing animation follow-up

1. Cover an on-target release and releases outside the lane or into expanded lanes in a focused frontend regression.
2. Before CDK settles the drag preview, set its landing point to the collapsed header and shrink it using a shared transform transition. Skip the transition for reduced motion and leave drop persistence unchanged.
3. Run the production build, TypeScript checks, and focused backend checks. Leave visual, pointer, and reduced-motion acceptance to the user.
