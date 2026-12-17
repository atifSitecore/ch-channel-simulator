# Design notes

Written with the `frontend-design` and `ui-ux-pro-max` skills (see `.claude/skills/`).

## Brief

- **Subject:** a proofing board for channel-ready creatives, inside a DAM.
- **Audience:** marketing operations and campaign managers, plus a demo audience watching a screen share.
- **Primary job:** show that one approved asset plus approved copy becomes every channel format, and whether each one may go out on a given day.

## Direction: "press check"

The vocabulary comes from print proofing, not from SaaS dashboards. Creatives sit straight on a light-table surface with trim marks and a spec line underneath, the way a proof is checked before it goes to press. They do not sit in shadowed cards. The chrome around them stays quiet so the creatives carry the colour.

The one memorable element is the **air-date timeline** in the toolbar. It has lanes for the campaign window, the offer window and the image rights, plus a playhead you drag. Every creative on the board reacts to it: scheduled, live or withdrawn.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--ccs-ink` | `#1C1F24` | text, selected states |
| `--ccs-graphite` | `#5B6270` | secondary text |
| `--ccs-rule` | `#D5D9DF` | dividers, inputs |
| `--ccs-table` | `#E6E8EB` | light-table surface behind creatives |
| `--ccs-paper` | `#FFFFFF` | rails, drawer |
| `--ccs-brand` | from config | playhead, primary button, selected thumbnail ring (sparingly) |
| status | live `#127A48`, scheduled `#9A5800`, blocked `#B4232A`, withdrawn `#4A4F57` | always paired with an icon and words, never colour alone |

Type: the host's font, so the component feels native in Content Hub, with tabular numerals for dimensions and dates. Sentence case everywhere and no all-caps labels.

## Layout

```
┌ Campaign ▾ │ air-date timeline ═══════▲══════════ │ Present │ Refresh ┐
├ Source 300px ─┬ Board ─────────────────────────────┬ Delivery 360px ───┤
│ Image grid    │ Meta: post · post · story          │ Record / Events   │
│ Copy list     │ Display: MPU · leaderboard · mobile│ payload viewer    │
│ Offer select  │ Push · App · Web · Retail          │                   │
└───────────────┴────────────────────────────────────┴───────────────────┘
```

Present mode hides both rails and enlarges the board for screen sharing.

## Quality floor (UI UX Pro Max checklist)

- Contrast of 4.5:1 or better for text. Visible focus rings. Every control reachable by keyboard.
- Status uses an icon and text, not colour alone.
- Hit targets of at least 32px in this dense desktop tool. Actions have text labels, not icon-only buttons.
- `prefers-reduced-motion` respected. The only motion is a brief outline pulse on cards whose state changed.
- Loading, empty and error states say what happened and what to do next.
- Arabic copy renders right to left inside the creative. The UI chrome stays in the host language.
