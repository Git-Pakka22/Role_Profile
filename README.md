# Pakka Role Profile — Node.js

A Node/Express port of the CodeIgniter 4 portal in `../role_profile`. Same database,
same screens, same rules; nothing about the data model changed.

## Running it

```
npm install
npm start          # http://localhost:3000
npm run dev        # same, restarting on file changes
```

Settings live in `.env`:

| Key | Meaning |
| --- | --- |
| `PORT` | Port to listen on (3000) |
| `DB_*` | MySQL connection — the portal's own database `rp_db`, the only one it reads or writes |
| `ADMIN_CODES` | Employee codes that act as PSP Approver — required, there is no built-in default |
| `EXCLUDED_SANGHS` | Sanghs left out as subjects — `SS,SS1` belong to LDP |
| `SESSION_SECRET` | Change this before anything but local use |

Sessions are files under `writable/sessions/`.

## Layout

```
server.js               middleware stack and route mounting
src/config/             .env into one object
src/lib/db.js           mysql2 pool: query / first / run / transaction
src/lib/render.js       res.page(view, data) — renders a view inside the layout
src/lib/scope.js        the SS/SS1 exclusion, as one SQL fragment
src/models/             one file per table group; all SQL lives here
src/middleware/         auth, CSRF, and the locals every page needs
src/routes/             one file per section, mirroring the CI controllers
src/views/              EJS; partials/layout.ejs wraps every page
public/css/app.css      the whole stylesheet, brand colours only
```

EJS has no template inheritance, so `res.page()` renders the page first and passes it
to the layout as `body`. That is the only structural difference from the PHP views.

## Roles

| Sees | Member list | My Members | Create RP | Assign | Assess |
| --- | --- | --- | --- | --- | --- |
| PSP Approver (`ADMIN_CODES`) | yes | — | — | yes | corrections only |
| RP Creator (has members) | — | yes | yes | — | yes, once per year |
| Member | — | — | — | — | own, read-only |

Landing pages follow the same rule as the PHP app: admin to `/assign/sangh`, anyone
with members to `/my-members`, everyone else to `/role-profiles`. Nobody but the admin
is ever sent to `/`.

## Tests

```
npm test           # read-only: every route for every role, plus content vs the database
npm run test:writes
```

`npm test` only reads. `npm run test:writes` first clones the schema into
`yashpakk_rp_sandbox` and runs entirely against that copy — it never writes to the live
database. Drop the sandbox when you are done:

```sql
DROP DATABASE yashpakk_rp_sandbox;
```

`tests/smoke.js` swaps `express-session` for an in-memory stub so pages can be fetched
as any member without a password. That stub is test-only; the app itself has no such
bypass.

## Financial years

The current year is worked out from the calendar (April–March), so it rolls over on
1 April with nobody editing anything. If `tbl_financial_year` has no row for it, the
app adds one, filling `month1`–`month12` in the master's own `26-Apr` … `27-Mar` format
so the row is indistinguishable from a hand-entered one.

It also moves `status = '1'` onto the new year. That flag is how the LP and PSP portals
decide which year is current, so all three roll over together on 1 April with nobody
editing the table. Two consequences worth knowing:

* LP and PSP will show the new year from the moment someone opens this portal on or
  after 1 April.
* If the flag is moved onto some other year by hand, this portal pulls it back to the
  calendar year on the next page load. To park LP/PSP on an older year deliberately,
  this behaviour has to come out of `ensureCurrentFlag()`.

Assessments may be written for the current year and the one before it; everything older
is read-only for everyone. An RP Creator gets one assessment per member per year and it
is final once saved. The PSP Approver may correct an existing one, within the same two-
year window.

## PDF downloads

Two documents, both laid out like the master role-profile spreadsheet — mission, key
outcomes, then SN / Attribute / Technical Skills / Weightage / Sub-Weightage with the
attribute cells spanning their skills, and a total row.

| Where | Link | Contents |
| --- | --- | --- |
| Role profile page, once approved | `/role-profiles/:id/pdf` | The profile as approved |
| Assessment page and the assessment list | `/role-profiles/:id/assess/:code/pdf?fy=YYYY-YYYY` | The same, plus Rating, Score and Training Gap columns, the score and percentage, and a list of the gaps noted |

Built with PDFKit (`src/lib/pdf.js`) — A4 landscape, brand colours throughout, Pakka
logo on the header band of every page. Nothing is fetched at render time.

Access follows the pages themselves: the role profile PDF needs `canView` and an
approved status; the assessment PDF is for the RP Creator, the RP Approver, the PSP
Approver and the member it is about. A year with no assessment has nothing to download
and redirects back with a message.

The logo lives at `public/img/pakka-logo.png` (copied from the PSP portal). Replace that
file to change it — it is read from disk, not over HTTP.

## Who a role profile applies to

Only the members the **admin assigns** — the PSP Approver for a PSP profile, the LDP Admin
for an LDP one. Nothing is applied automatically: holding the profile's designation does not
put anyone on it, and approval alone applies it to nobody. Once a profile is approved the
admin opens its **Members** tab and ticks who it is for; the sangh's members are listed with
those holding the designation first, and anyone already on another profile is flagged.
Assigned members are notified, and so are their RP Creator, RP Approver and Pracharak (the
creator assesses them). Removing someone takes the profile off them. Authors cannot assign
or remove. Someone who has left is neither shown nor assessed. A re-approved profile keeps
its members, who are told about the new version.

Profiles used to apply themselves to everyone holding the designation.
`node scripts/migrate_manual_assignment.js` previews which members that rule covered, and
`--apply` turns them into ordinary assignments so nobody loses their profile or the
assessments written against it. Run it once when deploying this change; it is safe to rerun.

## Admins can write role profiles too

Besides the people who lead members, the **PSP Approver** can create (and import, and clone)
role profiles for any PSP sangh, and the **LDP Admin** for Sanghrakshak Sangh and Seva Sangh.
Neither has an RP Approver of their own, so what they submit goes straight to final
approval — which is theirs — and they approve it themselves; the Create form says so.

## Who gives final approval

The first stage is the creator's own RP Approver (from their `tbl_employee` row). One
exception: a member of an LDP sangh (Sanghrakshak / Seva Sangh) who writes a **PSP**
profile skips it — their RP Approver is on the LDP side — so the profile goes straight to the
PSP Approver, for new profiles and updates alike. Their LDP profiles still go to that RP
Approver first.

Every profile is approved in two stages: the creator's RP Approver, then a final approver.
The final approver depends on the programme:

| Programme | Sanghs | Final approver | Codes |
| --- | --- | --- | --- |
| PSP | every sangh except SS/SS1/CT | PSP Approver | `ADMIN_CODES` |
| LDP | Sanghrakshak Sangh, Seva Sangh, Core Teams (`EXCLUDED_SANGHS`) | LDP Admin | `LDP_ADMIN_CODES` |

Both stages store `status = pending_admin`; the profile's `program` decides whose desk it is
on, and screens read "Awaiting PSP Approver" or "Awaiting LDP Admin" accordingly. The PSP
Approver sees and acts on PSP profiles, the LDP Admin on LDP ones; notifications, the
pending count and the approval timeline follow the same split. `LDP_ADMIN_CODES` defaults to
`ADMIN_CODES`, so until it is set the same person holds both roles. Assessments, member
assignment and the yearly review are unchanged and still belong to the PSP Approver. The
rules live in `finalApprover()` in `src/models/roleProfile.js`.

## Editing before approval

A submitted role profile can still be changed while it waits, one level at a time:

| Waiting on | Who may edit |
| --- | --- |
| RP Approver | the author, and the RP Approver |
| Final approver — PSP Approver, or LDP Admin for LDP (the RP Approver has approved) | the final approver only |
| Final approver (no separate RP Approver — the creator is their own) | the author, and the final approver |

An edit keeps the profile where it is — nothing is approved, rejected or sent back — and the
person editing then approves or rejects as usual. Everyone else involved so far gets a
notification, and History records who edited at which stage. Only the content can change at
this point — mission, key outcomes, skills and their weightage, attributes and their
individual weightage, and (for LDP) each skill's assessment mechanism. The sangh and
designation are fixed for everyone, the author included, and the server ignores them if a
form sends something else. Whatever stands at the PSP Approver's approval is what gets
frozen as the new version. Only the author submits; an approver who edits does not.

The rules live in `canEdit()` in `src/models/roleProfile.js`; pending edits are saved by
`updatePending()` in `src/routes/roleProfiles.js`.

## Designations

The Create form's designation list holds every designation the chosen sangh has ever had —
held by current members or only by former ones — plus designations created in the portal for
that sangh. It shows names only, no member counts. "+ New designation" under the list adds a
role nobody has held there yet to the sangh picked in the form (any sangh the person leads);
it goes into the portal's own `rp_designations` table and the shared `designations` master is
not touched. A name that already exists in the sangh, in any capitalisation, is reused rather
than duplicated. A designation typed into a form that the sangh has never had is refused.
While a profile is waiting for approval its designation is fixed, so the option is not shown
on that form.

The **Designations** page (`/designations`, in the sidebar) does the same outside the Create
form, and lists each sangh's designations: how many active members hold it, whether only
former members ever did, who added it in the portal, and whether it already has a role
profile. RP Creators and RP Approvers can add to the sanghs they lead — but an LDP sangh
(SS/SS1) belongs only to its **RP Creators**: being an RP Approver for members there does
not give it, on this page, on the Create form, or on My Members (an SS/SS1 member is
listed only for their RP Creator). Beyond that, the
**PSP Approver** can add to any **PSP** sangh and the **LDP Admin** to the **LDP** sanghs —
Sanghrakshak Sangh, Seva Sangh and Core Teams (`EXCLUDED_SANGHS`, SS/SS1/CT) belong to LDP, never PSP.
(`LDP_ADMIN_CODES` defaults to `ADMIN_CODES`, so one person holding both roles sees both.)
Members with nobody to lead do not see it.

Every sangh dropdown groups sanghs under "PSP sanghs" and "LDP — Sanghrakshak, Seva Sangh & Core Teams",
and role profiles carry a PSP or LDP tag next to their sangh in the list and on their page. Whatever
is added appears in that sangh's designation dropdown when creating a role profile.

Anything in an LDP sangh (`EXCLUDED_SANGHS`, i.e. SS/SS1/CT) counts as an LDP profile, so a new
designation created there needs the LDP number of key outcomes.

Run `npm run migrate:designations` (`node scripts/migrate_designations.js`) once to create
`rp_designations`; it is safe to run again. `npm run check:db` reports it if missing.

## Member data from the master database

`tbl_employee` and `tbl_leaders` are maintained in another system. `scripts/sync_masters.js`
copies them into this portal's database, matching people on `emp_code`:

- every column both tables share is copied — status, sangh, designation, `leader_id`,
  `reportto`, password and the rest — **except** the role assignments the portal writes
  itself (`rp_approver_*`, `rp_creator_*`, `pracharak_*`), which are never overwritten;
- new people are added; nobody is deleted (a leaver's status changes instead);
- `tbl_leaders` is replaced by the source's copy when they differ;
- nothing is written if the source is unreachable or returns far fewer rows than the portal has.

Set `SOURCE_DB_*` in `.env` (a read-only MySQL user is enough), then:

```
npm run sync:masters               # dry run: shows what would change
npm run sync:masters -- --apply    # applies it
```

and schedule the `--apply` run, e.g. every 10 minutes with cron.

## Zoho Recruit

`src/routes/api.js` is a small read-only API that Zoho Recruit's MRF Form calls to ask
whether a designation already has a role profile:

```
GET /api/role-profile?sangh=DVS&designation=Web%20Development%20Head
```

It answers `found` with a link straight to the profile, or `not_found` with a link to the
create form with the sangh and designation already chosen. It never returns assessment
data — scores belong to the member, not to a recruitment record.

Two settings switch it on, and it stays shut (503) until they are set:

```
API_TOKEN=<a long random string>
PUBLIC_URL=https://<the address Zoho can reach the portal on>
```

The token is checked in constant time and accepted as `X-API-Token` or `Bearer`.

`docs/zoho-recruit-mrf.md` has the fields to add on the MRF Form module, the Deluge
function to attach to its workflow rule, and what each answer means.

## Filling a profile in from Excel

The Create form accepts an `.xlsx` in the Pakka layout — designation, `Mission:`,
`Key Outcomes:`, then a `SN | Attribute | Technical Skills | Weightage | Sub-Weightage`
table with the attribute and its weight spanning that attribute's skills, ending in a
`Total` row. `src/lib/importer.js` reads it with ExcelJS.

Every sheet in the workbook is parsed and the tidiest result wins — fewest warnings, then
the most complete — because these files usually carry an older draft on another tab. The
summary names the sheet it used and offers to read a different one.

Uploading **saves nothing**. The parsed content comes back as a filled-in form, with any
problems listed (too many attributes or skills for the format, weights that do not add up),
for the creator to pick the designation and submit in the usual way.

The upload is multipart, which the body parser does not read, so `mw.csrf` lets multipart
requests through and the import route calls `mw.verifyToken(req)` itself once multer has
parsed the body.

## One profile per designation, and cloning

A designation can carry only **one** role profile in a sangh. Designations that already
have one still appear in the Create form's dropdown, greyed out, labelled with the status
and author — so it is clear the role is covered rather than missing. The same rule is
enforced in `validateSubmission()`, so a stale page cannot slip a second one through.

A **rejected** profile does not hold the designation; it was turned down, so the
designation is free again. Draft, in-approval and approved ones all hold it.

**Clone** starts a new profile from an existing one. It can be reached three ways: the
Clone button on the list, the one on a profile's own page, or the "start from an existing
role profile" picker at the top of the Create form. All three land on
`/role-profiles/:id/clone`, which copies mission,
key outcomes, attributes, skills and weights, leaves the designation blank, and saves
through the normal create path. The source is untouched — this is for
roles that are close in shape but need their own weights or a few different skills.

## Dashboard, View and Details

* **Dashboard** (`/dashboard`) is the landing page for the admin and leaders: role profiles by
  stage, designation coverage by sangh, approvals waiting, this year's assessments, recently
  updated profiles and activity. Members land on Role Profiles. Numbers come from
  `src/models/dashboard.js`, built on the report so the two always agree.
* **View** (`/role-profiles/{id}/view`) shows the role profile as a sheet laid out like the
  PDF — mission, key outcomes, then SN / Skill / Attributes / Weightage / Sub-Weightage — in any
  stage, printable. **Details** (`/role-profiles/{id}`) is the full page with members,
  versions, history and approvals.
* The PSP Approver sees every PSP profile and the LDP Admin every LDP one, **in any stage,
  drafts included**; editing a draft stays with its author.
* The report lists **every sangh** in reach and shows **designation coverage**: how many of
  each sangh's designations (held by an active member, or added in the portal) have a role
  profile, with the list of those that do not.
* Chart colours come from the brand palette in a fixed stage order — Draft, Rejected, Awaiting
  RP Approver, Awaiting final approval, Approved — so maroon and olive never sit side by side
  (colour-blind safe); every chart also shows its numbers as text.

## User manual

`public/manual/` holds the user manual — one page with an **English / हिंदी** toggle and
screenshots of the portal, for the admin, leaders and members. It is served at `/manual/` to
signed-in users only (the screenshots show real members) and linked as **User Manual** in
everyone's sidebar. Edit `public/manual/index.html`; images are in `public/manual/img/`.

## Reports

**Reports → Role Profile Report** (`/reports/role-profiles`) counts role profiles by stage:
Draft, Awaiting RP Approver, Awaiting final approval, Approved, Rejected, plus "Update
awaiting approval" (approved profiles with an update in approval or sent back). It shows
stage cards, a sangh × stage table, a PSP / LDP split, and the full list with Excel / CSV
export. Every number links to the matching filtered view.

Filters: financial year created, created from / to, sangh, programme, stage, created by,
RP Approver, designation search, members assigned or not, updated (v2+) or first version,
and assessed this year or not. The PSP Approver reports on every PSP profile and the LDP
Admin on every LDP one, drafts included; RP Creators and RP Approvers on the profiles they
can already see. The logic is in `src/models/report.js`.

## Updating an approved role profile

The creator can update an approved profile **at any time in the financial year** — the
**Update RP** button on the profile and in the list. The update goes through the same
approval as before and, once approved, becomes the next version (v2, v3 …).

Until then the **version in force keeps applying**: members stay assigned and see it, the
Members tab stays, and assessments run against that version. The page shows the proposed
update with a banner linking to the version in force. If the update is rejected, the version
in force simply carries on, the designation stays taken, and editing again is still an
update — it never turns back into a draft. A profile is "live" from its first approval on
(`isLive()` in `src/models/roleProfile.js`).

When an update is approved mid-year, the rest of that year runs on the new version;
assessments already written keep the version they were made against. Every version stays
viewable, with its own PDF, under the **Versions** tab.

## Versions and the yearly review

A role profile is edited in place, but **every approval freezes an immutable copy** in
`rp_profile_versions` (with its own outcomes and skill rows). An assessment records which
copy it was written against, and its ratings point at that copy's rows — so reopening a
two-year-old assessment shows the wording that was in force then, not today's.

Each financial year the profile is reviewed:

* **No change** — one click records the year against the version already in force.
* **Update** — the author edits the approved profile, which sends it back through
  approval. The old version stays in force meanwhile, and approval cuts a new version
  that the year then points at.

Assessments for a year cannot be written until that year has been reviewed, so a score is
always tied to a settled version. A correction by the PSP Approver stays on the version
the assessment was originally written against.

`rp_profile_reviews` holds one row per (profile, financial year): which version applies,
whether the review left it unchanged or updated, who recorded it and when. The Versions
tab on a role profile lists every version with the years it covers, how many assessments
were made against it, and a read-only view plus PDF of each.

Run `node scripts/migrate_versions.js` once against a database that predates this — it
adds the tables, adds nullable columns, and backfills version 1 for every already-approved
profile, linking existing assessments to it. It is safe to run again.

## PDFs

Approved role profiles, frozen versions and completed assessments all download as PDFs
laid out like the master spreadsheet: mission, key outcomes, then SN / Attribute /
Technical Skills / Weightage / Sub-Weightage with the attribute cells spanning their
skills and a total row. An assessment PDF adds Rating, Score and Training Gap columns and
names the version it was scored against. Built with PDFKit in `src/lib/pdf.js`; the Pakka
logo is `public/img/pakka-logo.png`.

## Languages (English / हिंदी)

The **EN | हिंदी** switch in the top bar (and on the sign-in page) sets the `rp_lang` cookie for
a year; the user manual reads and writes the same cookie, so both stay in the same language.

- Interface text is written in English in the code and passed through `t()` in views, `req.t()`
  in routes and `tr()` in page scripts. `src/locales/hi.js` holds the Hindi, keyed by that English.
  `{name}`-style placeholders let the Hindi put values where Hindi word order wants them.
- After adding or changing text, run `node scripts/i18n_check.js` — it lists anything without
  Hindi. Text built at run time is reported while browsing in Hindi with `I18N_REPORT=1`.
- Role profile content (mission, key outcomes, technical skills, attributes, assessment
  mechanism) has its own Hindi in `rp_translations`, one row per distinct English text, so
  every version and assessment with the same wording shares it. With `ANTHROPIC_API_KEY` set,
  `src/lib/translate.js` drafts Hindi for new or changed lines after each save (Claude,
  `claude-opus-5-5`, in the background). The author, RP Approver and final approver check and
  correct it on the profile's **Hindi** page; a correction is never overwritten by a new draft.
  Correcting Hindi needs no approval and makes no new version — the English is the record.
  Setup: `node scripts/migrate_translations.js`, then `node scripts/translate_profiles.js`
  (counts only) and `node scripts/translate_profiles.js --apply` for existing profiles.
- Stays as entered, in either language: designation and sangh names, notes, stored history
  notes and notifications, the PDFs (the PDF library cannot join Devanagari correctly), and
  the Recruit API.
