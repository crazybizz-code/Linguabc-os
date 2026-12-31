# Jamy on a phone

Everything below 1024px (Tailwind `lg`) is the phone and tablet layout. From 1024px nothing changes.

| Part | Where | Rule |
|---|---|---|
| Menu | `components/ui/tab-bar.tsx`, `mobileMenu()` in `lib/auth/nav.ts`, `lib/portal/nav.ts` | Four pages in the bar, everything else under More. More is made from the same list as the desktop menu, so a new page appears in both. Only shows; the database decides (docs/SECURITY.md) |
| Wide tables | `components/ui/card-table.tsx` | Use `<CardTable>` in place of `<table>`: cards on a phone, labelled from the table's own `<thead>` |
| Rows of tabs | `components/ui/scroll-tabs.tsx` | Slides sideways, the open tab always in sight |
| Forms | `lib/forms.ts` | `onReset={keepOnError(state)}` on every `useActionState` form: an error empties nothing (tested) |
| Fields | `globals.css` | 16px letters on touch screens; smaller ones make an iPhone zoom |
| Bottom of the page | `--tabbar` in `globals.css` | Anything sticky at the bottom uses `bottom-[calc(var(--tabbar)+…)]`; includes the iPhone's home bar |
| Keyboard | `globals.css`, `viewport` in `app/layout.tsx` | The bar hides while somebody types |
| Dates in client components | `i18n/dates.ts` | `localDate()`; Chrome has no Uzbek month names |

## Tests (local stack only, no paid AI)

After `tests/e2e/local-stack.sh up`, the app on :3100 and `assessment-qa.mjs` (docs/ASSESSMENT-E2E.md):

1. `tests/e2e/mobile/work.mjs`: homework, review, exam, chat with a keyboard, forms, all on a phone.
2. `tests/e2e/mobile/tests.mjs`: the four full tests set as homework, on seven widths. After `homework/batch*.mjs` and `speaking-qa.mjs`.
3. `psql <local db> -f tests/e2e/mobile/seed.sql`, once: a centre with 49 students and long names. Run it after the other walks: they expect a group with one student.
4. `tests/e2e/mobile/responsive.mjs`: every page of the six roles at 320, 360, 375, 390, 414, 430 and 768px, and every link of the menu by tapping. `QA_LOCALES=uz,ru,en`, `QA_ROLES`, `QA_PART=pages|menu|dialogs` (dialogs: every form that opens over a page, writes blocked).

`tests/ts/mobile-nav.test.mjs` runs with the unit tests.

## Known limits

- **The online mock can't start on an iPhone.** It needs full screen (0020), which Safari on an iPhone doesn't give to a page. The page says to use a computer. Full Reading and Listening tests set as homework do work there.
- Chromium is not Safari: real devices are checked at C9.
