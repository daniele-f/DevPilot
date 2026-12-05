# Move cards into collapsed lanes

1. Extend the board regression to verify that the same drop list stays registered when its lane collapses and that releasing outside it does not change the card’s status.
2. Put each drop list on its permanent lane, retain the expanded card placeholder, and show a destination outline while dragging over a collapsed lane. Send accepted drops through the existing status update.
3. Run the production build, static checks, and local backend suite. Leave frontend interaction and the frontend suite to the user.

## Landing animation follow-up

1. Cover an on-target release and releases outside the lane or into expanded lanes in a focused frontend regression.
2. Before CDK settles the drag preview, set its landing point to the collapsed header and shrink it using a shared transform transition. Skip the transition for reduced motion and leave drop persistence unchanged.
3. Run the production build, TypeScript checks, and focused backend checks. Leave visual, pointer, and reduced-motion acceptance to the user.

## Expanded lane landing

1. Extend the landing regression to cover expanded destinations, same-lane releases, and reduced motion.
2. Share the existing transform transition and let CDK settle a full-size preview onto the expanded lane's placeholder. Keep the placeholder before the Add Story control, where the incoming card will appear.
3. Run the production build, static checks, and focused backend tests. Leave visual acceptance to the user.

## Moves while a story is open

1. Cover expanded and collapsed landing geometry in a focused regression.
2. Observe the open story's persisted status on the board. Animate between the real positions and briefly reveal the background if the open editor covers the move. Remove the in-panel cue.
3. Keep the story open and skip animation under reduced motion. Run the production build, static checks, and focused backend tests.

## Moves out of a collapsed lane

1. Cover the tiny-to-full-size path in the board motion regression.
2. Keep the source lane's collapsed state with its saved position and reuse the collapsed header geometry at either end of the animation.
3. Run the production build, TypeScript checks, and focused backend tests.

## Moves between collapsed lanes

1. Cover the full-size pause and viewport edge placement in the board motion regression.
2. Stage the card at full size beside the actual destination header, then reuse the existing shrink. Give the board enough time to stay visible through the pause and landing.
3. Run the production build, TypeScript checks, and focused backend tests.
