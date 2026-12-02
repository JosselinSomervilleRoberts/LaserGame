# Field console design

Direction: a local field desk for laser-tag scores and equipment checks.
Character: precise, tactical, restrained. Graphite surfaces, native sans-serif
controls and monospaced figures. Color belongs to teams and link state.
The signature is the three independent gun/front/back status strips.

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
The laptop serves the UI; firmware serves only a stable API. The homepage has
all nine supported player slots with separate gun/front/rear status strips.
Real and Demo are separate data sources; Demo never sends hardware commands.
Connection additions keep this direction: a compact Wi-Fi/USB selector, a
collapsed connection form once live, and explicit serial-reset acknowledgement.
Android packages the same UI and substitutes a per-network native transport;
it discovers the joined host automatically and leaves cellular routing untouched.
Fleet updates use aligned checkbox rows, guns/targets/both presets, one active
spinner, confirmed-success checks and clickable failure details. Quiet graphite
surfaces and the existing 18 px line icons keep attention on equipment status.
At the user's request, localized neon-style light is confined to those strips.
Team/color/rule settings use the same restrained dialog treatment. The Main
image-cache bar and per-device phases distinguish bytes received from a
verified flash/reboot result; a completed transfer alone is not success.

Applied with **unslop by Damir Sokolovsky (@heydamir)**, CC BY 4.0.
