# Shared loading animation

Import BrandLoader from src/app/ui/brand-loader and render a contextual accessible label:

<dp-brand-loader label="Loading project" />

The selected animation is 01 Icon start. Its arrow starts at the branding angle (-10 degrees), with its tip on the guide's starting point inside the box. The arrow retains perspective, tip-pivot flips and rear occlusion. The box swings from -25 to +25 degrees over 7000 ms around horizontal, without a base rotation. Crossing defaults to 500 ms, outer ends to 700 ms, total ending to 500 ms. Shrinking and the red/blue travel guide are enabled. The arrow does not rock independently.

Each instance plays independently, respects reduced motion and cleans up on removal. The optional iconStart input defaults to true. Loading animations contains only this preview, with collapsible Arrow and Box controls for regional timing, box swing, shrinking, guide visibility and ending duration. Linked inputs retain the last valid whole-number setting on invalid edits. Preview settings remain local and reset on leaving the page. Configure an instance with a complete BrandLoaderSettings object using [settings], starting from a copy of BRAND_LOADER_PRESET.

togglePlayback() pauses/resumes or restarts an ended animation. endAnimation() returns a promise and emits settled when both elements stop. The box settles at 350 degrees (-10 degrees) over the full selected duration. The arrow finishes only its remaining orbit in the first 75%, then settles during the final 25%. Reduced motion settles immediately. For graceful removal, keep the instance mounted while ending and remove it when (settled) fires.

The arrow tip follows the guide's exact path through both turns and perspective scaling. Blue marks the rear 25%-75% arc; red marks the front. Docking hides it and Restart restores it when enabled.

Sign-in and Prepare for testing use this selected shared loader while pending. Preparation includes automatic preview startup until the working lock releases. Errors and card changes clear the indicator. These request-bound indicators unmount immediately on completion, avoiding delays to navigation or re-enabling controls.
