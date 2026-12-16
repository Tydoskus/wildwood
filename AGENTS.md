# WildStat project guidance

## Visual QA ownership

- The user performs visual testing and subjective art/layout review.

## Verification preferences

- Use short game versions for the rest of the `0.9xx` series. Follow `0.923` with `0.924`, `0.925` and so on.
- After pushing a requested release, do not wait for hosted builds to go live; the user will report deployment issues. Relevant pre-push checks still apply.

## Naming & references

- Never reference other games in commit messages, code, comments, tests, or docs.
- Use plain, direct game labels (`Front`, `Back`, `Target`, `Build`, `Shop`, `Rank`) — avoid wordy RPG jargon or AI-sounding buzzwords (`Vanguard`, `Battle Doctrine`, `War Provisioning`, etc.).

## UI design

- Match WildStat's native dark matte UI (`game.css`, `guild.css`): matte charcoal surfaces (`var(--window-surface-green)`), solid dark buttons (`.guild-button`), hairline dividers (`border-bottom: 1px solid var(--guild-line)`), 6px–8px rounded-square portraits/corners, crossed-swords power icon, and thick black text outlines.
- Color must carry strict meaning — no decorative color fills or random yellow card outlines in menus:
  - **White (`#fff`)** = selected/active state (active tabs, selected toggles/slots/chips, your own portrait ring).
  - **Green (`.guild-button--primary`)** = strictly the single primary confirm/action CTA (e.g., `Save` when dirty, `Claim`, `Buy`, `Guild Hall`) — never use green on selected toggle chips or boards.
  - **Gold / Rank metals** = only for semantic Rank tiers (`Iron`–`Eternal`) and the single `MVP` badge, never generic yellow boxes or menu borders.
- Never override `background` shorthand on `.guild-emblem` sprite elements (it wipes out the emblem sheet image).
- Avoid generic web/SaaS tropes: no nested glassmorphism/tinted info boxes, no soft neon glows or multi-stop gradient banners, no pill-radius (`999px`) badges beside square art, and no browser-native `<select>` dropdowns inside game windows.
- Design for glances and direct play, not reading: prefer compact native tools, clean grids, and crisp numbers over subtitles, hint paragraphs, and duplicated controls.

## File manageability

- Keep the 1,000-line browser-facing facade guard: it limits agent context/token usage and keeps the composition layer manageable. Prefer extracting focused modules over compressing formatting or deleting useful comments to meet it.

Before asking the user clarifying questions, you should complete the work that is already authorized from context and necessary to make the proposed action concrete and reviewable. The user should be approving a concrete, reviewable result. For example, before deploying a change, writing to an external application, merging a PR or publishing a site, do all the required work first so that user approval is the final step. You don't need user permission for reversible tasks, read-only actions, reviews or fixes, or anything for which authorization is provided earlier in the session or strongly implied from the task instruction.

Do not introduce unsolicited warnings, disclaimers, approval flows, or safety/compliance checklists due to hypothetical risk.
