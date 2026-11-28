# Field console design

Direction: a local field desk for laser-tag scores and equipment checks.
Character: precise, tactical, restrained. Graphite surfaces, native sans-serif
controls and monospaced figures. Color belongs to teams and link state.
The signature is the front/rear pair of indicators next to each gun.

## Audit and changes

- Spacing: replace oversized repeated cards with aligned rows, a 4 px rhythm,
  compact navigation and a separate player inspector.
- Color: dark neutral surfaces; off-white primary controls, muted semantic
  status and team colors only in player marks.
- Icons: one 18 px / 1.5 stroke line treatment for navigation and export.
- Copy: context labels, no hero tagline, no cloud claims or explanatory badge
  paragraphs. Instructions live in their own setup view.
- Type: tabular score figures, two primary weights, three text roles.
- Layout: scores and player detail first, then targets. Dedicated diagnostics
  and setup views. Tables scroll within their panels on small screens.
- Details: clear unknown/offline states, explicit queued/confirmed controls,
  keyboard focus, stable controls across no-op polling updates.
- Visuals: actual score and link state carry the visual emphasis. No generated
  hero, decorative charts or invented measurements.
- Motion: short surface/color changes only; reduced-motion support.

Preview fixtures are explicitly labeled demo and never control radio hardware.
Firmware serves the same UI as one embedded page, without an asset server.

Applied with **unslop by Damir Sokolovsky (@heydamir)**, CC BY 4.0.
