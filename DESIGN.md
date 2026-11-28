---
name: pki-toolbox
description: A sealed workshop for PKI artefacts, on the youkyi identity 4: one action blue, Inter and IBM Plex Mono, no effect, nothing leaves the room.
source: youkyi-brand v3.0.0 (design system 4.1.3), vendored by scripts/sync-brand.mjs
colors:
  bg: '#F8F7F4'
  surface: '#FFFFFF'
  text: '#1A1816'
  text-muted: '#57534C'
  text-subtle: '#666259'
  border: '#E2DED6'
  border-control: '#857F76'
  border-strong: '#1A1816'
  action: '#2440D8'
  action-hover: '#1B33B8'
  action-tint: '#EEF1FD'
  on-action: '#FFFFFF'
  verified: '#1F7A4D'
  risk: '#9B0D23'
  warning: '#C2410C'
  code-bg: '#1A1816'
  night-bg: '#131211'
  night-surface: '#211E1B'
  night-text: '#F2F0EC'
  night-text-muted: '#B5AFA6'
  night-text-subtle: '#9A938A'
  night-border: 'rgb(255 255 255 / 0.11)'
  night-action: '#7F92FF'
  night-on-action: '#131211'
  night-verified: '#5BBF8A'
  night-risk: '#E8828F'
  night-warning: '#FB923C'
typography:
  headline:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: '30px'
    fontWeight: 600
    lineHeight: 1.15
  title:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: '17px'
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: '15px'
    fontWeight: 400
    lineHeight: 1.5
  ui:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: '14px'
    fontWeight: 500
    lineHeight: 1.5
  label:
    fontFamily: 'IBM Plex Mono, ui-monospace, monospace'
    fontSize: '11px'
    fontWeight: 500
    letterSpacing: '0.08em'
  data:
    fontFamily: 'IBM Plex Mono, ui-monospace, monospace'
    fontSize: '13px'
    fontWeight: 400
    lineHeight: 1.7
rounded:
  badge: '6px'
  menu-item: '9px'
  button: '12px'
  field: '14px'
  card: '16px'
  pill: '999px'
spacing:
  scale: '4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48 / 64px'
components:
  control-height: '40px (fine pointer), 44px (coarse pointer)'
  card-padding: '16px 20px'
  key-value-row: '8px block padding'
---

# Design System: pki-toolbox

## Source of truth

pki-toolbox wears the **youkyi identity 4**, defined in the `youkyi-brand`
repository (tag `v3.0.0`, design system `4.1.3`). This file does not restate the
charter. Read it there:

- `design-system/project/01-principes.md`: the ten rules and the do / don't table.
- `design-system/project/05-pour-les-agents.md`: the token names and the
  component families.
- `design-system/project/components/<Name>/README.md`: the markup and classes of
  each component.

`scripts/sync-brand.mjs <path-to-youkyi-brand>` copies into this repository the
tokens (`src/lib/styles/youkyi-tokens.css`), the design system blocks in use
(`src/lib/styles/youkyi-components.css`), the fonts and the youkyi logo. Both
stylesheets name the brand version in their header and are never edited by
hand. To use a new component, add its block to `BLOCKS` in the script first.
The script reads and checks every source before writing anything, runs from any
directory, and refuses a youkyi-brand checkout with local changes unless
`--allow-dirty` is given.

What follows is only what pki-toolbox adds, adjusts or decides on top of the
charter.

## Overview

**Creative North Star: "The Sealed Workshop"**

A workshop with the door closed. Tools sit where a working hand expects them,
the measurements are legible from across the bench, and what enters the room
does not leave it. That last part is not a metaphor: the product parses every
artefact in the page and declares `connect-src 'none'`, and nothing in the
interface looks like it phones anywhere either.

The identity gives the room its rules: one blue, kept for action and for what is
chosen; red for a risk or an error; green for what is verified; no shadow, no
blur, no gradient, no background image. A floating element stands off by an ink
hairline.

## Layer order

The cascade is ordered by layers, not by position in `src/app.css`:

1. `base`: every global rule (page ground, headings, control radii,
   placeholder, `:focus-visible`, text links, the pointer cursor). A component's
   own focus or outline (`.yk-field__input`, `.yk-menu__item`) and any utility
   (`tracking-tight` on a heading) replace them instead of stacking on them.
2. `components`: the vendored design system blocks, then the pki-toolbox
   overrides and additions, which come later in the same layer and win at equal
   specificity.
3. `utilities`: Tailwind, so a utility set on a `.yk-…` element keeps the last
   word.

Outside the layers sit only the token definitions (`:root`, `.dark`), the
`@font-face` rules and the reduced-motion rule.

The Tailwind ramps are remapped onto the charter's roles, so older utilities
still resolve to the identity: `slate` is the neutral ramp, `teal` the action
blue, `red` the risk, `emerald` the verified green. New code uses the role
utilities instead (`bg-page`, `bg-surface-1`, `text-ink`, `text-ink-2`,
`text-ink-3`, `border-line`, `text-action`, `text-risk`, `text-verified`,
`text-warning`) or the `.yk-…` component classes. No hexadecimal colour is
written in a component.

## Additions to the charter

Each addition exists because the charter does not cover the need yet. Each one
names the `youkyi-brand` issue that should make it unnecessary.

### Dark theme (youkyi-brand#11)

The charter is light only. pki-toolbox keeps its three-mode theme (Auto, Light,
Dark) and derives a dark theme under `html.dark` by redefining the same `--yk-…`
roles: ground `#131211`, surface `#211E1B`, text `#F2F0EC`, hairlines as a
translucent white veil that tracks the surface they border. The action blue
becomes the light blue of the Y on a dark ground (`#7F92FF`); a filled button
keeps an ink label. Red and green are lightened to stay AA, and the pale action
tint drops to 10% so a blue badge stays at 4.5:1 on the sunken plane of a
verdict band. Components follow without a `dark:` variant, because they only
read roles. The exceptions are images that cannot read a role: the footer logo
swaps between the brand's ink and white files, and the product mark takes a
hairline in dark, where its ink plate is the bar's own ground.

### Warning role (youkyi-brand#12)

The charter has no warning colour, and without one a warning falls into the red
and reads as an error. pki-toolbox adds an orange role, `--pkt-warning`
(`#C2410C` light, `#FB923C` dark, AA on both grounds), with variants modelled on
the risk variants: `.yk-badge--warning`, `.yk-alert--warning`,
`.yk-marker--warning`, `.yk-field--warning`.

- **Orange** says "look at this": not yet valid, no integrity MAC, a private key
  pasted where none is needed, a sign-time warning, part of a paste left unread.
- **Red** says "this is a real problem or an error": expired, overdue CRL,
  invalid dates, a chain that does not hold, a request that actually left the
  page, a decode failure.
- The two also differ in shape: a triangle for a warning, the octagon of the
  charter's `Callout` danger for an error.

### Two derived planes

`--pkt-surface-sunk` and `--pkt-surface-recess` are mixed from the roles
(`color-mix` of text into surface, 4% and 8%), for an icon chip and a pressed
track. They follow the theme on their own and carry no hexadecimal value.

## Density

The charter is drawn for pages one reads; pki-toolbox is a tool one scans, with
long result cards and dense values. The density is set once, in `app.css`, by
choosing other steps on the charter's own scales:

- type one step down: page title 30px (26px under 640px), section 22px, card
  title 17px, lead 16px, body 15px, controls 14px;
- controls at 40px under a fine pointer, 32px and 26px for the small sizes; under
  a coarse pointer they return to the charter's 44px, 36px and 28px (rule 8);
- cards padded 16px by 20px; key/value rows padded 8px instead of 12px on two
  columns, and stacked under 640px with the key held close to its value;
- body text back to 16px under a coarse pointer, below which iOS Safari zooms
  into a touched field;
- no ink hairline opening or closing a key/value block or a report table: under a
  section title it doubled the hairline that already separates sections. The
  light hairlines between rows stay.

The content column is `max-w-6xl` (1152px), wider than the charter's 1100px,
because certificate values are long and a wrapped DN reads worse than a wide
row.

## Product mark

The tool's mark follows the construction of the youkyi favicon: the charter's
rounded ink plate (`#131211`, radius 52 on 240), and in place of the Y a
shield-check glyph in the light blue of the Y on dark (`#7F92FF`). The glyph is
the charter's own Lucide icons, `securite.svg` with the check of `verifie.svg`,
not a hand-drawn path. It is `static/favicon.svg`, the mark in the bar, and the
project avatar. The youkyi logo in the footer is the file the brand ships
(`static/brand/logo-encre.svg`, `logo-blanc.svg`), never redrawn.

## Components in use

| Need                    | Component                                                               |
| ----------------------- | ----------------------------------------------------------------------- |
| Action                  | `Button` (`.yk-btn`, one `--primary` per screen)                        |
| Text field, list, check | `Input`, `Select`, `Checkbox` (`.yk-field…`, `.yk-check…`)              |
| PEM input               | `Textarea` inside the field frame, with the `FileUpload` dragover state |
| Certificate details     | `KeyValue` (`.yk-meta.yk-kv`, mono values, one copy button per row)     |
| State                   | `Badge` (`.yk-badge`, tones info, verified, risk, warning)              |
| Message                 | `Alert` (`.yk-alert`, same tones)                                       |
| PEM or DER output       | `CodeBlock` (`.yk-codeblock`)                                           |
| Revoked entries         | `Table` (`.yk-table`, scrolling in its card)                            |
| Tool tiles, form blocks | `Card` (`.yk-card`)                                                     |
| Bar and menus           | `Nav` (`.yk-nav…`) and `Menu` (`.yk-menu…`)                             |
| Footer, skip link       | `Footer` (`.yk-site-footer…`), `SkipLink` (`.yk-skip`)                  |
| Shortcuts               | `Kbd` (`.yk-kbd`)                                                       |
| Key pair or CSR         | `Tabs` (`.yk-tabs…`)                                                    |

Decisions taken against a closer reading of the charter:

- **Tabs, not a segmented control**, for "New key pair / Sign a CSR": the choice
  swaps the whole form below, which is a change of panel, and the `tablist` /
  `tab` roles stay.
- **CodeBlock, not Terminal**, for a PEM: the `Terminal` sheet forbids pasting a
  file into it, and a PEM is a file.
- **Data badges keep their case.** A SAN, a key usage or an algorithm is a value,
  not a state: Badge in `data` mode sets it in mono at its own case, neutral,
  because uppercasing a DNS name changes what the reader copies down.
- **The ASN.1 tree is monochrome**, like the charter's CodeBlock: SEQUENCE and
  SET in ink at 500, universal leaves in muted ink, context tags lighter still.
  The blue stays for action.
- **The icon chip** (`.yk-chip`) has no charter equivalent and stays: a neutral
  rounded square behind a tool glyph.
- **The PEM box lights up for the text area only.** The field frame also holds
  the proof strip and the key veil; focusing **Verify** or **Clear it** keeps the
  frame in its state (neutral, error or warning) and shows the button's own
  outline. A field in warning, like one in error, turns blue while focused.

## Product behaviour

These rules belong to the product, not to the identity, and survive any visual
change.

- **Proof strip.** The top row of every input box carries the lock glyph, the
  claim "Decoded in this page. Nothing you paste leaves it." and a **Verify**
  disclosure. The panel it opens reads back the page's own `connect-src`
  directive, counts the requests able to carry data out since the reader pasted,
  and runs a live attempt the browser refuses in front of them. The claim is
  never stated without the means to check it.
- **Private key veil.** Whatever the tool, a private key in the box is covered by
  an opaque veil that names it, states that it has not left the page, and offers
  **Clear it** or **Show it anyway**. Where no key is needed the field takes the
  warning role; where a key is asked for (the signing page's CA field) the veil
  stays without the warning: a discretion, not an alarm.
- **Doorway.** The home page carries the same input at half height, as an entry
  point: it recognises what was pasted and hands it to the tool that reads it,
  with every property of the shared box.
- **Shortcuts.** `/` puts the caret in the input from anywhere, reopening the
  folded editor first; `Ctrl/⌘ + Enter` decodes. Both are stated under the box.
- **Folded state.** Once decoded, the editor becomes a one-line recap naming what
  was read and its size, with **Edit input** and **Clear**. Where several fields
  form one input (the CA certificate and its key), they fold on the same flag. A
  recap never derives anything from a private key.
- **Theme control.** Three modes in a menu, **Auto**, **Light**, **Dark**; the
  control states the mode, never the colour it resolves to. `auto` follows
  `prefers-color-scheme` and is applied before first paint by an inline script
  in `app.html`, so a dark reader gets no white flash.
- **Colour is never alone.** Every state carries its word (badge label, alert
  title) and, for warning versus error, its shape.

## Guards

- No element may render content wider than its box at 390px:
  `e2e/responsive.spec.ts` fails the pipeline for it. The same spec decodes a CRL
  with a 20-octet serial and checks that no column hides another: under 640px
  the report table scrolls with its first column instead of pinning it. A charter component that
  enlarges its hit area with a pseudo-element overflowing sideways (an icon
  button in `--sm`) trips it; use the full-size control instead.
- No font, script or image from a third-party origin: every asset is served from
  this origin, which the CSP enforces.
- A rule that sets `display` belongs in a layer, never after the layers: an
  unlayered rule outranks `lg:hidden` and friends by source order alone.
