# Anchor bookings app — build spec

Dec 11, 2026 · @Sarthak

## What we're building

A booking register for an event anchor, replacing the Numbers file she keeps now. You own and run it; she uses it.

It is a phone-first web app. Everything she enters is saved on her phone the instant she taps save, and pushed up to your Google Sheet whenever there is a connection. She travels to gigs with patchy signal, so the app has to work with no internet at all.

Three rules set the whole shape:

- **The phone holds the data.** The app opens, reads and accepts new events offline. No connection required to use it.
- **The Sheet is the record.** Every change reaches it as soon as there is signal. This is the part that matters most — the phone is a working copy, the Sheet is the permanent one.
- **No Google Calendar.** The calendar is a month view inside the app, drawn from the same local data.

|  | You (owner) | Your friend (the anchor) |
| --- | --- | --- |
| Google account | Owns the Sheet and the sync endpoint | None needed at all |
| Getting in | App URL plus the owner passcode | App URL plus her own passcode |
| Day to day | Oversight, fixes, the odd correction | Enters and edits every event |
| Custom event number | Yes | No |
| Delete an event | Yes | No |

What gets entered, and nothing beyond it:

| # | Field | Note |
| --- | --- | --- |
| 1 | Date | One event can run several days |
| 2 | Event name |  |
| 3 | Event by | The event company, or blank for a direct booking |
| 4 | Contact | Pick a saved contact, or add one inline |
| 5 | Client | A separate contact, for when a company brings you the job |
| 6 | Advance paid |  |
| 7 | Travel charges |  |
| 8 | Total amount | Everything included |
| 9 | Location | Free text, with a Maps search and an optional pin |

The Event ID is generated, never typed: `2026/100`, `2026/101`, and on. The owner can override it.

A multi-day event is one event with one ID and one set of money, covering several days — a three-day brand launch, or a haldi and a sangeet for the same client. Each day carries its own date, time and optional name.

Out of scope, deliberately:

- Google Calendar, in any form
- Enquiries, holds, pipelines, lead status. Every row is a real booking
- Invoices, receipts, payment gateways
- Clients booking themselves
- WhatsApp, SMS or email automation
- More than two people, or any role beyond owner and user

## How it fits together

&#91;embedded content: architecture · phone, endpoint, sheet\]

A saved event lands in the phone's own storage first, so the app never waits on the network. A background push sends it to the Sheet when there is signal, and queues it when there is not. The Sheet is the record; the phone is the working copy.

## Hosting and access

Two pieces in two places, both free.

| Piece | Where it lives | What it is |
| --- | --- | --- |
| The app | GitHub Pages | Static HTML, CSS and JS. Installs to her home screen as a real app |
| The sync endpoint | Apps Script, your account | A `doPost` that writes rows to the Sheet |
| The data | Her phone, then your Drive | `localStorage` first, the Spreadsheet as the record |

Create these once, by hand:

| Thing | How |
| --- | --- |
| GitHub repo with Pages enabled | Serves the app over HTTPS, which a service worker requires |
| Apps Script project | Standalone, named `anchor-bookings-api` |
| Spreadsheet | Created by `setupProject()`, named `Anchor Bookings DB` |

No calendar to create, and no Google account for her.

### Access

She never signs into Google at all. The app is a public URL — anyone can load the empty shell — and a passcode both admits a person and establishes which of the two they are.

Two passcodes, held in Script Properties as `OWNER_PASSCODE` and `USER_PASSCODE`. Entered once per device, cached in `localStorage`, and sent with every request to the endpoint.

Deploy the Apps Script web app as:

- **Execute as:** Me
- **Who has access:** Anyone

"Anyone", not "Anyone with a Google account". The app posts without a Google identity, so anything stricter blocks it outright.

That leaves the endpoint open to the internet with the passcode as its only gate. Say so plainly in the README, and take the three precautions that actually matter:

- Use long random passcodes. Generate them; do not invent them.
- The endpoint accepts only well-formed operations against this one Spreadsheet. There is nothing else behind it to reach.
- Anyone holding a passcode can read and write the whole register. That is the real security boundary, and it is the right size for a two-person booking book — but it is a shared secret, not authentication, and it should never grow into a login system.

Her phone also holds an unencrypted copy of the register in `localStorage`. If the phone is lost and unlocked, the app opens. That is the same category of risk as an unlocked Notes app: worth knowing, not worth building around.

### Script Properties

| Key | Purpose |
| --- | --- |
| `SHEET_ID` | The Spreadsheet |
| `OWNER_PASSCODE` | Admits you, with the owner-only controls |
| `USER_PASSCODE` | Admits her |
| `APP_TIMEZONE` | `Asia/Kolkata`, used for all date formatting |

### The two URLs

The GitHub Pages URL is what she opens and installs. The Apps Script `/exec` URL is baked into the app's JavaScript as the sync target.

Changing the Apps Script deployment changes that URL, so always update the existing deployment rather than creating a new one. Create a new one and the app keeps working perfectly on her phone while silently syncing nothing — the worst possible failure mode, because the Sheet quietly stops being the record.

## Data model

Three tabs. Row 1 is a frozen header row on each.

An event is one row in **Events** plus one or more rows in **Event Days**. That split is what makes a three-day launch, or a haldi and a sangeet, one booking with one ID and one total rather than three separate entries.

Two rules keep the sheet usable as a sheet:

1. Code resolves columns by reading the header row into a name-to-index map on every read and write. Never hardcode a column index or letter — columns will get reordered by hand, and that must not break the app.
2. `event_id` and `day_id` are the only identities. Nothing may depend on row position.

### Events

| Column | Type | Notes |
| --- | --- | --- |
| `event_id` | text | `2026/100`, generated. See below |
| `event_name` | text |  |
| `organizer` | text | The event company. Blank for a direct booking |
| `organizer_contact_id` | text | Points at Contacts |
| `client_name` | text | The end client |
| `client_contact_id` | text | Points at Contacts |
| `location` | text | As typed — "Lyf hotel", "Puri" |
| `map_link` | url | Optional, for an exact pin |
| `first_date` | date | Earliest day, computed on save |
| `last_date` | date | Latest day, computed on save |
| `day_count` | number | Computed on save |
| `advance_paid` | number | Optional |
| `travel_charges` | number | Optional |
| `total_amount` | number | Everything included. Optional |
| `balance_due` | number | Total minus advance, computed |
| `payment_status` | dropdown | Received / Pending |
| `notes` | text |  |
| `created_at` | timestamp |  |
| `created_by` | text | owner or user |
| `updated_at` | timestamp |  |
| `updated_by` | text | owner or user |

### Event Days

| Column | Type | Notes |
| --- | --- | --- |
| `day_id` | text | 8-char UUID slice |
| `event_id` | text | Points at Events |
| `day_number` | number | 1, 2, 3 |
| `day_name` | text | "Haldi", "Sangeet", "Day 2". Blank falls back to the event name |
| `date` | date | A real Date value |
| `all_day` | boolean | TRUE when no time was given |
| `start_time` | text | `"19:00"` as a string. Blank when `all_day` |
| `end_time` | text | Optional |
| `location` | text | Blank inherits the event's location |

### Contacts

| Column | Type | Notes |
| --- | --- | --- |
| `contact_id` | text | 8-char UUID slice |
| `name` | text |  |
| `phone` | text | Plain-text format, never number |
| `email` | text |  |
| `company` | text |  |
| `notes` | text |  |

### The Event ID

Format is `YYYY/NNN`, with `NNN` starting at 100 each year.

Generated by default: read every `event_id` in Events, keep the ones whose prefix is the current year, take the highest `NNN` and add one. No rows for this year means start at 100, so the first event of 2027 is `2027/100`.

**The owner can override it.** The form shows the generated ID with an edit control, visible only when the passcode resolved to owner. A typed ID must match `YYYY/NNN` exactly and must not already exist — reject a duplicate with a clear message rather than renumbering anything behind the scenes.

Two consequences of max-plus-one, worth knowing before using the override:

- **Filling a gap is safe.** The current sheet runs 2026/100 to 2026/176 across 74 events, so three numbers are already missing. Typing `2026/150` into one of those gaps does not move the counter.
- **Jumping ahead moves it for good.** Type `2026/500` and the next generated ID is `2026/501`. Undoing that means editing the sheet by hand.

Never renumber an existing event.

Generate the ID inside the same lock as the row write. Generated outside it, two quick saves produce the same ID.

### Three decisions worth not relitigating

**Times are strings, and "all day" is a real case.** Sheets stores a time-only cell as a fraction of a day against an epoch date, which drifts by timezone. `"19:00"` as text, combined with `date` only when building the calendar event, avoids the whole class of bug. The existing sheet already contains one row whose time reads "All day" and two that are blank, so the `all_day` flag is not speculative.

**Money fields are all optional.** Across the current 74 rows, `Total payment` is empty in every single one, `Travel Expense` holds `0` in 71 and is empty in 3, and `Advance Amount` is filled in 21. Blank must stay distinguishable from zero — write empty, not `0`, when nothing was entered.

**`balance_due` is a computed number, not a formula.** Code writes rows with `setValue``s()`, which would wipe a formula every save. The cost: editing `total_amount` by hand in the sheet leaves `balance_due` stale until that event is saved again in the app. Note it in the README rather than engineering around it.

## Importing the existing sheet

Do this in Phase 2, before entering anything new, so the ID counter carries on from the right place.

Export the Numbers file's first sheet, `Current Events`, as CSV — only that sheet, the second one is out of scope.

Apps Script cannot read a file from the repo, so the CSV does not travel with the code. Paste its contents into a temporary tab named `_import` in the Spreadsheet, run `migrate_run()` from the editor, then delete the tab. That keeps the whole thing inside the existing scopes — reading it from Drive instead would mean adding a Drive scope for a job done once.

Make `migrate_run()` refuse to run twice: if the Events tab already holds rows, stop and say so rather than doubling every event.

| Numbers column | Goes to |
| --- | --- |
| Event ID | `Events.event_id`, unchanged |
| Dates of event | One `Event Days` row, `date` |
| Time of event | `start_time`, or `all_day` TRUE |
| Event Name | `Events.event_name` |
| Event Location | `Events.location` |
| Event Organizer/Company Name | `Events.organizer` or `client_name`, see below |
| Advance Amount | `Events.advance_paid` |
| Travel Expense | `Events.travel_charges` |
| Total payment | `Events.total_amount` |
| Received Payment/Date expected | `Events.payment_status` |

Four things the real data will throw at the importer:

- **Payment status is spelled three ways.** `Received` appears 12 times, `received` 35, one of those with a trailing space, and 27 rows are blank. Trim and lowercase before mapping: anything equal to `received` becomes Received, blank becomes Pending.
- **Time is mixed.** 71 rows hold a real time, one holds the text "All day", two are empty. Handle all three.
- **Organizer mixes companies with direct bookings.** 15 rows begin with "Direct", in four casings — `Direct`, `Direct Client`, `Direct client`, `direct client` — alongside forms like `Direct Sweta Goenka`. Match case-insensitively: strip the leading "Direct", then strip a leading "Client" if that is all that remains. Whatever is left is the `client_name`; if nothing is left, leave both name fields blank. `organizer` stays blank for all 15.
- **Travel is zero, not missing.** 71 rows hold `0` and 3 are blank, while `Total payment` is blank in all 74. Import zeros as zeros and blanks as blanks — they mean different things, and collapsing them loses the distinction permanently.

Give every imported event exactly one Event Day row, `day_number` 1.

## Repo and setup

Two projects in one repo: the app, which is plain static files served by GitHub Pages, and the endpoint, which `clasp` pushes to Apps Script — see the [clasp docs](https://developers.google.com/apps-script/guides/clasp).

```
anchor-bookings/
├── app/                      # served by GitHub Pages
│   ├── index.html
│   ├── styles.css
│   ├── app.js                # controller, router, views
│   ├── store.js              # localStorage, the sync queue
│   ├── calendar.js           # month grid
│   ├── form.js               # event form, days repeater, contacts
│   ├── sw.js                 # service worker
│   ├── manifest.webmanifest
│   └── icons/
├── api/                      # pushed to Apps Script by clasp
│   ├── .clasp.json           # "rootDir": "."
│   ├── appsscript.json
│   ├── Code.gs               # doPost, routing
│   ├── Setup.gs              # setupProject()
│   ├── Migrate.gs            # one-time CSV import
│   ├── Sheets.gs
│   ├── Events.gs
│   ├── Contacts.gs
│   └── Util.gs
├── README.md
└── SPEC.md
```

### The app is plain files

No build step, no bundler, no framework. Plain ES modules the browser loads directly, and GitHub Pages serves `app/` as it stands. A toolchain here would add setup, breakage and nothing else at this size.

### What makes it installable

Two files. `manifest.webmanifest` with a name, `"display": "standalone"`, and icons at 192px and 512px. And `sw.js`, a service worker that caches the app shell on install and serves it cache-first — that is what lets the app open with no connection.

Keep the service worker to the shell. It should not try to be clever about data: data lives in `localStorage` and the sync queue handles it.

**Bump a `CACHE_VERSION` constant in `sw.js` on every deploy.** Forget, and her phone serves the old app forever while you wonder why your fix did nothing. This is the single most common PWA bug and it will happen at least once.

### The endpoint

`clasp` pushes only `api/`, with `.clasp.json` inside it and `"rootDir": "."`.

Two things block the very first push:

1. Turn on the Apps Script API for the account at `script.google.com/home/usersettings`. Without it, `clasp push` fails with a permissions error that does not explain itself.
2. `appsscript.json` must sit inside `rootDir`.

clasp is on v3 (3.4.1 as of August 2026). Several subcommands were renamed between v2 and v3 and most tutorials still show v2 syntax, so run `clasp --help` once and use what it reports. `login`, `clone`, `push` and `pull` are stable across both.

```json
{
  "timeZone": "Asia/Kolkata",
  "runtimeVersion": "V8",
  "exceptionLogging": "STACKDRIVER",
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "ANYONE_ANONYMOUS"
  },
  "oauthScopes": [
    "https://www.googleapis.com/auth/spreadsheets"
  ]
}
```

One scope, because there is no calendar any more. Declare it explicitly — left out, Apps Script infers a broader set from the code.

All `.gs` files share a single global namespace. No `import`, no `require`, no modules. Two functions with the same name in different files silently shadow each other, so prefix every function with its module: `events_save`, `sheets_headerMap`, `util_requireAccess`.

### Dev loop

`clasp push` updates the code, but the `/exec` URL keeps serving the last deployment.

When a version is worth keeping, **update the existing deployment rather than creating a new one**. A new deployment mints a new `/exec` URL, and since that URL is baked into the app's JavaScript, the app carries on working offline while silently syncing nothing. `clasp deployments` lists them; `clasp redeploy <deploymentId> <version> <description>` updates one in place. Confirm the exact subcommand with `clasp --help`.

There is exactly one long-lived deployment in this project. Write its ID in the README and treat it as a fact about the project.

## The sync endpoint

One `doPost`. The app sends a JSON envelope, the endpoint applies it to the Sheet and returns the current state.

### The CORS trap, read this first

A browser POST to Apps Script from another origin triggers a CORS preflight that Apps Script cannot answer. Avoid the preflight rather than fighting it:

- Send `Content-Type: text/plain;charset=utf-8` with the JSON as the body string
- Parse it server-side with `JSON.parse(e.postData.contents)`
- Set no custom headers, and do not use `application/json`

Get this wrong and you get a CORS error that reads like a server fault and is not one. It is the first thing that will break, so test a round trip in Phase 1 before building anything on top of it.

### The envelope

```json
{
  "passcode": "...",
  "op": "push",
  "events": [],
  "days": [],
  "contacts": [],
  "deleted": { "events": ["2026/177"] }
}
```

| op | What it does |
| --- | --- |
| `ping` | Validates a passcode, returns the role. Used by the entry screen |
| `pull` | Returns every event, day and contact. First install, and on demand |
| `push` | Upserts what it is given, applies deletions, returns the server's view |

### Upsert rules

- Match on `event_id`, `day_id`, `contact_id`. Found means update, not found means insert.
- For an event, replace its Event Days rows wholesale rather than diffing them.
- Last write wins. No merge logic, no conflict resolution, no version vectors.
- Apply deletions only for the names in `deleted`, and only for the owner.

### Temporary IDs

This is the one real consequence of working offline. Event IDs are `2026/NNN` and depend on the highest number already used, which a phone with no signal cannot know.

So an event created offline gets a temporary local id, `tmp-a1b2c3d4`. On sync the endpoint assigns the real `2026/NNN`, returns the mapping, and the app swaps it in. A temporary id must never reach the Sheet, and must never be shown as if it were an event number — display those events as "not yet numbered" until they sync.

### Server side, in order

1. Parse the body. Reject a bad passcode before anything else happens.
2. Take a script lock.
3. For each event: settle the `event_id`. A real one supplied means update. A `tmp-` one means generate. A custom one means require owner, check format and uniqueness.
4. Compute `first_date`, `last_date`, `day_count` and `balance_due`.
5. Write the rows, replacing each event's days wholesale.
6. Release the lock and return the full current state plus any `tmp-` to real-ID mapping.

### Access guard

Every op validates the passcode against `OWNER_PASSCODE` and `USER_PASSCODE` first, and resolves a role from it. `created_by` is that role, set on insert and never touched again; `updated_by` is overwritten each time.

Two things are owner-only: deleting anything, and supplying a custom `event_id`. Enforce both on the server. Hiding the delete button and the ID field in the user view is presentation — the endpoint is a public URL and can be posted to directly.

## UI

Mobile first, and not as a courtesy — she checks dates standing in a hotel lobby, often on a bad connection. Single column, bottom navigation, large tap targets. Desktop is the same layout with a max width.

| View | Contents |
| --- | --- |
| Events (default) | Upcoming first, then past. Each row: dates, event name, organizer or client, location, total |
| Calendar | Month grid, one pill per event day. This is the calendar — there is no other |
| Contacts | Searchable list. Tapping one shows their events |
| Add | The event form |

### The event form

One screen, no wizard, fields in the order given in scope.

**Days.** Starts with one day row: date, optional name, time or an all-day toggle, optional location. "Add another day" appends a row. For a haldi and a sangeet you fill two rows and name them; for a three-day launch you fill three and leave the names blank.

**Contacts.** A single text input that autocompletes against the local contact list. Typing something new offers "Add as new contact", which reveals phone and email inline. Never a separate screen for it.

**Location.** A text field plus a Maps button that opens `https://www.google.com/maps/search/?api=1&query=` with the location encoded onto the end, in a new tab. A second field takes a pasted map link for an exact pin. No API key, no billing.

**Owner-only.** The custom Event ID field and the Delete button render only when the passcode resolved to owner. The server enforces both regardless.

### Offline is the normal case

The app never blocks on the network. Save writes to `localStorage` and returns immediately, every time, connection or not.

One small persistent indicator in the header carries the whole sync story:

| Shown | When |
| --- | --- |
| All saved | Queue empty, last push succeeded |
| 3 pending | Queue has items — offline, or retrying |
| Sync failed | Last attempt errored. Tap to retry |

Push automatically on three triggers: app open, after each save, and when the browser fires its `online` event. Retry with a simple backoff. Never a modal, never a blocking spinner — she should be able to enter five events with no signal and have them all land later without having thought about it once.

Events that have not synced yet show "not yet numbered" where the Event ID would be, because their real `2026/NNN` is assigned by the endpoint.

### Latency stopped being a problem

Worth stating, because it reverses the earlier design. Reads and writes are local and instant. The network is a background concern that the indicator reports on. Do not put a spinner on save — there is nothing to wait for.

### Styling

Plain CSS, no framework. System font stack, and a rupee helper so amounts read as `₹25,000` rather than `25000`.

## Gotchas

The ones that cost hours. Worth reading before writing code rather than after.

### The app

**Bump `CACHE_VERSION` in `sw.js` on every deploy.** Said twice on purpose. A stale service worker serves the old app indefinitely, with nothing on screen to suggest it, and you will debug a fix that already shipped.

**A service worker needs HTTPS.** GitHub Pages gives you that. Opening `index.html` from the filesystem will not register one, so test on the real URL from the start.

**`localStorage` is synchronous and capped around 5MB.** Ample here — 74 events a year is a few KB. Do not reach for IndexedDB.

**Wrap every `localStorage` call in try/catch.** It throws in private browsing on some platforms, and an exception mid-save loses the event she just typed.

**Write the whole store, not fragments.** Read the JSON blob, change it, write it back in one go. Partial writes spread across several keys can tear if the app is closed mid-save.

**Ask for persistent storage.** Call `navigator.storage.persist()` once on first run and log what it returns. Android can evict `localStorage` under storage pressure, and because it is the primary store here that is real data loss, not a cache miss. An installed PWA is normally granted persistence, but ask explicitly rather than assuming — and treat it as one more reason the sync queue should flush promptly rather than sitting on a week of unsynced events.

**Both phones are Android** — a Pixel 10 and a Galaxy S26. Install from Chrome, which builds a WebAPK so the app registers as a real app entry rather than a shortcut. No iOS path needs supporting, so the README has one set of install instructions, not two.

### The endpoint

**The CORS rule is not optional.** `Content-Type: text/plain;charset=utf-8`, no custom headers, parse `e.postData.contents`. Apps Script cannot set CORS response headers, so there is no fixing a preflight after the fact — the only route is never triggering one.

**Return JSON properly:** `ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON)`. A bare string or an `HtmlOutput` gives the app something it cannot parse.

**Six-minute execution limit per call.** A `pull` of a few hundred events is fine. An import that writes row by row is not.

**`LockService.getScriptLock().tryLock(20000)`**, always released in a `finally`.

**`console.log` and `console.error`**, not the legacy `Logger.log`.

### The sheet

- One `getValues()` per tab, then work in memory. Per-cell `getValue()` is roughly a hundred times slower.
- One `setValues()` per row write.
- Empty cells come back as `''`, not `null` or `undefined`.
- Set the `phone` column to plain-text format with `setNumberFormat('@')` in `setupProject()`, or Sheets strips leading zeros and mangles `+91` numbers.
- Resolve columns by reading the header row into a name-to-index map. Never hardcode an index or a letter.

### Dates and times

- Set `"timeZone": "Asia/Kolkata"` in `appsscript.json`. Everything follows from it.
- Format with `Utilities.formatDate(date, tz, 'yyyy-MM-dd')`. Never `toLocaleString` or manual slicing.
- Date cells read back as JS `Date` objects. Convert to ISO strings before returning them to the app.
- Times are `"19:00"` strings everywhere — in the app, in transit, and in the sheet. Never Date objects, never time-formatted cells.

### No triggers

No `onEdit`, no `onChange`, no time-driven triggers anywhere in this project. The app pushes; nothing pulls on a schedule. A trigger would make a second writer, and last-write-wins assumes there is only one.

## Build phases

Six phases, each one checked before the next begins. The order is deliberate: the two things most likely to derail this project — CORS and offline caching — get proven early and in isolation.

1. **Scaffold and one round trip.** The repo, `app/` serving a hello-world page from GitHub Pages, `api/` pushed with clasp, and a `ping` the page calls successfully. Nothing else at all. Check: the page loads over HTTPS and displays the role that `ping` returned. If CORS is going to bite, it bites here — which is exactly why this is phase one and not phase four.
2. **Setup and schema.** `setupProject()` creates the Spreadsheet with its Events, Event Days and Contacts tabs, writes headers, freezes row 1, sets the phone column to plain text and writes the Script Properties. Check: run it once from the editor and open the sheet.
3. **Import.** `Migrate.gs` reads the `_import` tab and fills Events and Event Days, applying every mapping rule above. Check: 74 events, first `2026/100`, last `2026/176`, and the next generated ID is `2026/177`.
4. **The app, online only.** `store.js`, the events list, the form with its days repeater, contacts, location. Push and pull against the endpoint. No service worker yet. Check: create a three-day event on your phone and see one Events row and three Event Days rows appear in the sheet.
5. **Offline.** The service worker, the sync queue, temporary IDs, the header indicator. Check: airplane mode on, open the app from the home screen, add two events, airplane mode off, watch them sync and collect real IDs.
6. **Month view and polish.** The grid, empty states, readable errors, the manifest and icons, install to home screen. Write the README with the deployment ID in it. Check: the acceptance list below, on a real phone.

## Acceptance tests

Run these by hand before calling it done. Most target something the real data or this stack will specifically throw at you.

**Offline — the whole point**

- [ ] With airplane mode on, the app opens from the home-screen icon
- [ ] With airplane mode on, an event can be created and shows up in the list
- [ ] The header shows a pending count while offline
- [ ] Turning the network back on syncs without being asked
- [ ] An event created offline reads "not yet numbered" until it syncs
- [ ] After syncing it has a real `2026/NNN`, and no `tmp-` id ever reaches the Sheet
- [ ] Five events created offline all land, none lost
- [ ] Deploying a new app version with a bumped `CACHE_VERSION` actually updates the phone

**Import**

- [ ] `setupProject()` run twice does not duplicate tabs
- [ ] All 74 rows import; first is `2026/100`, last is `2026/176`
- [ ] The one row whose time reads "All day" imports with `all_day` TRUE
- [ ] `Received`, `received` and ` Received  ` all import as Received; the 27 blanks as Pending
- [ ] `Direct Sweta Goenka` imports with `client_name` "Sweta Goenka" and `organizer` blank
- [ ] Travel imports as `0` where the sheet holds `0`, and blank where it is blank
- [ ] The next event created after the import is `2026/177`
- [ ] An event dated in 2027 gets `2027/100`

**Multi-day**

- [ ] A three-day launch saves as one Events row and three Event Days rows, one ID, one total
- [ ] A haldi and a sangeet under one event keep their own names and dates
- [ ] Removing a day removes its Event Days row on the next sync

**Endpoint**

- [ ] A POST with a wrong passcode is rejected
- [ ] A custom ID sent from the user role is rejected by the endpoint, not merely hidden in the UI
- [ ] A delete sent from the user role is refused by the endpoint
- [ ] A duplicate custom ID is rejected with a clear message
- [ ] A custom ID of `2026/150`, filling a gap, does not move the counter
- [ ] A custom ID of `2026/500` makes the next generated ID `2026/501`

**Everything else**

- [ ] The Maps button opens a search for whatever is typed in location
- [ ] A phone number starting with `0` or `+91` survives a round trip unchanged
- [ ] `balance_due` equals `total_amount` minus `advance_paid`
- [ ] Reordering a column in the Events tab does not break sync
- [ ] The app renders at phone width with no horizontal scrolling
- [ ] The owner passcode and the user passcode produce different `created_by` values

## Kickoff prompt

Export this doc as Markdown and save it in the repo root as `SPEC.md`, then start Claude Code in that folder and paste the following.

```
I'm building a booking register for a friend who works as an event anchor (MC).
It replaces a Numbers spreadsheet she keeps now.

Read SPEC.md in this repo. It's the full build spec. Follow it closely, and where it
states a decision or a trade-off, treat it as settled rather than re-deciding it.

Stack: a plain static PWA on GitHub Pages, with localStorage as the primary store,
syncing to a Google Sheet through an Apps Script doPost endpoint. No framework, no
build step. clasp pushes the api/ folder only.

The single most important property: the app must work with no internet. She travels
to gigs with bad signal. Saves go to localStorage and return instantly; the network
is a background concern. The Google Sheet is the permanent record and must receive
everything once there's a connection.

Two people use it with different powers. I own the Google account; my friend only
enters events. Roles come from one of two passcodes, and every owner-only rule must
be enforced at the endpoint, not just hidden in the UI.

Four things that are easy to get wrong because they're unusual:
- POST to Apps Script must use Content-Type text/plain or CORS preflight kills it.
- Bump CACHE_VERSION in sw.js on every deploy or the phone serves a stale app.
- One event can span several days. One event ID, one total, many day rows.
- Events created offline get a tmp- id; the endpoint assigns the real 2026/NNN.

There is no Google Calendar in this project. Don't add one.

Work phase by phase in the order SPEC.md gives. After each phase: stop, tell me
exactly what to run or check by hand, and wait for me to confirm before starting the
next one. Do not write all six phases at once.

Before you write any code, read the "Gotchas" section twice. Check your code against
that list before every deploy.

clasp is on v3. Run `clasp --help` and use the subcommand names it reports rather than
v2 syntax.

I'll give you the exported CSV of the existing 74 events when you reach Phase 3.

Start with Phase 1. Ask me about anything the spec leaves genuinely ambiguous, but
don't re-open things it already decides.
```

Two things to have ready before Phase 1, neither of which Claude Code can do for you: a GitHub repo with Pages enabled, and the Apps Script API turned on for your account at `script.google.com/home/usersettings`. `clasp push` fails without the second one, with an error that does not explain itself.
