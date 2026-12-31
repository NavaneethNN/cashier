# KG Cinemas Operations Management

Daily opening and closing stock counts for the four KG Cinemas sections
(**Gold, Lobby, Kitchen, Lounge**), with an admin area for products, reports,
Excel exports and audit history. A fifth section, the **Box Office**, counts no
stock: its staff only declare cash & card.

- **Roles are made in the app.** A super admin creates roles in **Admin → Roles** and
  sets, for each office page, _No access_, _Read only_ or _Edit_, plus the floor work the
  role does (see [Accounts and roles](#accounts-and-roles)). The app starts with Super
  admin, Duty officer, TL, CRE and Store.
- **Staff** (TLs and CREs) each sign in with their own 4-digit Staff ID
  and a 4-digit PIN they choose themselves, on a large keypad, and count the sections they are
  allocated to that day. The **closing** count alone completes the day; an
  **opening** count is optional and can be made first when needed. When both
  are counted, sale / stock reduction is calculated automatically. Staff can edit their submitted counts until the
  admin closes that day's stock.
- **Two counting modes.** _Manual_ (the default) is a spreadsheet-style list;
  _Automatic_ shows one product at a time full-screen (Previous / Skip / Next,
  then a review list that highlights skipped items). A mode a staff member
  picks is remembered on their phone. Staff can set the order products pop
  up in (saved per section, for every device; resettable to the admin order).
  Quantities can be typed as sums, e.g. `10+2` → 12 or `10-2` → 8. On phones a
  built-in keypad replaces the system keyboard so buttons are never covered.
  Counts are saved as a draft on the device, so switching modes or reloading
  loses nothing.
- **Practice counting.** A _Practice counting_ button at the bottom of My
  duties opens its own page with every active section. Practice works like the
  real count but stays on the phone and is never sent to the admin; the page
  reminds staff that the real count is _Closing count_ on My duties.
- **Counting together.** Several staff can sign in to the same section on
  different phones and count at once. Every count is saved to the server as
  it is entered and appears on the other devices within a few seconds (each
  device polls a single lightweight endpoint while the page is visible). In
  Automatic mode the product someone is counting is marked as taken, and
  Next / Skip move past products others have counted or are counting. Each
  product records who counted it; anyone can submit once everything is
  counted, and the other devices move on automatically. Edits made on another
  phone while you edit are merged in, keeping your own changes.
- **Duty Roster: all allocation is done here.** The admin, as duty officer,
  sets everyone's duty in **Admin → Duty Roster**: a section (**Lobby**,
  **Lounge**, **Gold**, **Box Office** or **Kitchen**) and a shift (the shifts set up in
  **Admin → Shifts**), or **Week off**, which clears the person's section for
  that day (their home page says _Week off today_). Rows always show the Staff
  ID, so two people with the same name cannot be mixed up. Days can be set from
  yesterday up to two months ahead.
  - **One section at a time.** Nobody, TLs included, can be in two sections on
    the same day: picking a section replaces the old one, and the server refuses
    two (copies keep one section per person too).
  - **Box Office: cash declaration only.** People put in the Box Office are on
    duty like everyone else (so they declare cash & card at the end of their
    shift, change cash included), but they count no stock: their home page shows
    _Box Office · No stock counting_ instead of a count card, `/staff/box-office`
    has no counting page, and the server refuses counts, receipts and live
    counting for it. The Box Office has no products, is not on the dashboard,
    Products, Stock Closing, staff counts, Activity, practice counting or the
    stock Excel export.
  - **What a section does** is set in **Admin → Sections**: _Counts stock_ and _Declares
    cash_. A person does a task only if both their role and the section they are in that
    day allow it. The Box Office starts with no stock counting, the Kitchen with no cash.
    Someone in a section with no cash is still asked to declare if Vista shows them
    billing that day (until the business day ends). Test mode lifts the cash rule.
  - **Kitchen staff are permanent.** Putting someone in the Kitchen makes the
    Kitchen their section every day: on any day with nothing else set they show
    as Kitchen (marked with a pin) and can count it. Moving them on one day only
    changes that day; _Stop_ (on the One day view) ends the permanent Kitchen.
    Week off still wins.
  - **One day** view: opens on today. One row per person, one tap for the
    section and one for the shift; each tap saves at once. **Who's where** sits beside the list (on
    a phone, its own tab): sections against shifts with every name in its cell,
    plus who is not set and who is on week off. Filter chips, a search by name
    or Staff ID, a progress bar (_X of N set_), day arrows with _Today_ /
    _Tomorrow_, and **Copy previous day** (fills everyone not yet set from their
    last working day; a week off is never copied).
  - **Plan dates** view: a clear table of people (grouped by section, TLs
    first) against days, for this week, next week, the next 7 or 14 days or any
    custom From–To range (up to 31 days). Each cell shows the section in its
    colour and the shift, _Week off_ in red, and **?** where something is
    missing; a _Working_ row counts each day. A cell sets that person for
    **this day**, **every same weekday shown** or **all the days shown**.
    Tools for the range: **Copy previous day**, **Repeat the week before**,
    **Copy a day to all these days** (each either only filling people with
    nothing set or replacing everything), and **Clear**.
  - **Download PDF** prints the range shown as an A4 landscape duty roster
    (7 days per page block, section colours, week offs, shift times, daily
    counts), ready to share or put on the notice board.
  - From **14 Dec 2026** the roster alone decides who counts which section: a
    person counts the section they are in that day, unless on week off. Days
    before that keep the old rule (the duty sheets and the every-day Kitchen
    list), so their history is unchanged.
- **Shifts (Admin → Shifts).** The admin sets up the shifts the roster
  offers: name, a short tag for duty sheets, start and end time (an end at or
  before the start is the next day), a colour and what the shift **works as**:
  _Morning_ (the morning closing only, so staff on it see just the Morning
  tab; morning duty slots), _Evening_ (evening closing, and may open the
  morning one; evening slots) or _Mid_ (the morning closing only, as Mid
  staff leave before the evening closing; any slot; a Mid-type TL fills every
  slot). Each shift also sets when staff on it
  stop being able to enter things:
  - **Cash declaration closes** a chosen time after the shift ends (default
    2 h; or at the end of the business day). It opens when the shift starts. A
    late shift can still declare after the 6 AM cut-over while its window is
    open. In **Admin → Cash & Card** the admin sees each person's window and
    can **Reopen** it for 30 min – 4 h for someone who missed it.
  - **Stock entry closes** (counts, receipts, rejections) a chosen time after
    the shift ends, or never. The admin can still correct counts.
    Shifts start as Morning 9 AM – 6 PM, Mid 12 PM – 9 PM and Evening
    5 PM – 3 AM. A shift on any roster day can only be archived (it stays on
    those days; the database refuses deleting it); an unused one can be deleted.
    Changes apply to every day the shift is on, today included, and are audited.
- **Evening closing waits for the Morning closings.** Staff can start a day's Evening
  closing (the closing count, the optional Evening opening count, their edits and shared
  counting) only once every section's Morning closing is submitted: Gold, Lobby, Lounge and
  Kitchen (the active stock sections with products; the Box Office is left out). Submitted
  is enough; the Stock Closing lock is not needed. Until then the Evening tab and the home
  page say which sections are still pending, with a link to that section's Morning closing
  for anyone who counts it (an Evening shift may fill a missing one), and open on their own
  within seconds of the last one. Receipt & Rejection, the Morning closing and cash stay
  open. The server refuses every Evening save meanwhile (`apps/cashier/src/lib/evening-gate.ts`,
  `apps/cashier/src/lib/data/evening-gate.ts`). In **Admin → Settings → Stock → Evening closing** (only
  there) the admin or a duty officer sees what it waits for and can **Open evening closing now** for today (for a day a
  section is not counted); **Undo** locks it again until an Evening count is started. Both
  are audited. Same rule in Operation 1 and 2; in test mode it uses the test counts and its
  own early openings (`evening_closing_opened` / `evening_closing_opened_test` in
  `app_settings`).
- **Daily duty sheets, one per team (hidden since 14 Dec 2026).** The
  screen is no longer in the menu and `/allocation` opens the Duty Roster;
  the code and saved sheets are kept for later. What follows describes it. A TL only opens their own team's sheet
  (a common TL gets Lobby / Gold tabs; the admin sees both). As soon as the
  admin puts a TL in a team for tomorrow, their home page shows a
  _Duty allocation · Tomorrow_ card next to today's, so tomorrow's sheet can be
  done a day ahead:
  - **Lobby sheet** — the Lobby show/slot table, the **Lounge**, and the
    _BMS & Viben_ and _Swiggy / Zomato_ counters;
  - **Gold sheet** — the Gold show/slot table and the **Box Office** (a duty
    place only: no stock counting). No Lounge, no counters.

  The Kitchen was not on the sheets: it had its own every-day list (now the Duty Roster).
  On the board, drag a name onto a place (or tap a name, then tap places; or
  tap a place and tick names). Every name shows its shift. It saves
  automatically, and **PDF** produces the team's sheet in the familiar layout
  (title, date, who is on which shift, `LOUNGE: …` / `BOX OFFICE: …`, the
  colour-coded show/slot table, extra duties). Being in a section's list, or
  anywhere in its show/slot table, is what lets a person count that section
  today.

- **The show table** has five shows, and each slot lists the shifts that work
  it: Morning sees the Morning and Noon shows and the Special show beginning
  and interval (three intervals); Mid sees the Noon and Special shows and the
  Evening show interval; Evening sees the Special show finishing, and the
  Evening and Night shows (two intervals). _Edit layout_ can rename slots,
  change their shifts and how many people each role needs.
- **Availability, areas, then auto allocation.** Each day the TL opens
  _Availability & auto allocate_ on their team's sheet and:
  1. marks every team member **Available** or **Not available** (nothing is
     assumed; allocation stays locked until everyone is marked; _Save
     availability_ keeps the marks without allocating);
  2. chooses each available member's area: the team's table, the Lounge /
     Box Office, or — for a common TL — _Other team_.
     _Suggest by the rules_ pre-fills this: the Lounge gets two people who
     were not there yesterday (with two TLs: one TL, swapping daily, plus
     someone who was in the Lobby yesterday), chosen so no show is left short
     of people on its shifts; the Box Office keeps yesterday's
     people; everyone else works the table;
  3. presses **Allocate**. The chosen areas are used as given; the table is
     filled by the rules:
  - only people on a shift that works a slot are put in it (a person without
    a shift blocks allocation until the admin sets one);
  - as on the hand-made sheets, each person has **one job for the day**:
    _POS_ — Pass at every show (Beginning and Interval) and the two counters;
    _B&F_ — Beginning & Finishing at every Beginning, Backup at Intervals;
    _the rest_ — Backup at Beginnings, Pass at Intervals. TLs never do Pass;
  - B&F and Pass take each group's size (B&F never short while anyone on the
    shift is free — if too few are on shift for it, the rule check says so);
    everyone else on the shift is Backup, so nobody on shift is left out of a
    show;
  - nobody gets the same role in the same slot as yesterday, so the jobs
    rotate daily (when the shifts leave no other way, as few repeats as
    possible);
  - a common TL is never put in a slot they already hold on the other sheet;
  - Lobby only: "BMS & Viben" and "Swiggy / Zomato" go to the two POS
    CREs, neither holding the same counter as yesterday;
  - among valid sheets it favours whoever has gone longest without a counter
    (last 14 days). The result is the same every
    time for the same choices: nothing is random.

  **Who fills which slots (by the TL's shift on the Duty Roster):** a
  _Morning_ shift TL fills the slots up to the _Special Show – Interval_; an
  _Evening_ shift TL fills them from the _Special Show – Finishing_; a _Mid_
  shift TL and the admin fill every slot and are the only ones who can change
  the layout. Slots outside a TL's shift are shown locked, auto allocation
  keeps them as they are (and keeps counters already given out), and the
  server refuses any change to them.

  The TL can then drag names as usual; a **rule check** above the board lists
  any rule a change breaks (wrong shift, sizes, TL on Pass, Lounge, counters,
  repeats, double booking with the other sheet) or confirms all rules are
  met, including anyone whose availability is not marked or who is available
  but not placed.

- **Physical opening and Physical variance.** The store person (or the admin, in
  **Admin → Physical Opening**) enters each section's physical opening (Gold, Lobby,
  Lounge, Kitchen) for a date and shift: one figure per Stock Closing product the
  section holds (sums allowed, blank = not counted). Until it is saved, the form and the
  sheet use the closing count it follows (carried forward); a saved opening can be
  changed until a closing sheet that uses it is locked (`physical_openings`, one row per
  date + section + shift; edits audited). Every sheet has **Physical opening** and
  **Physical variance** after the Vista variance: Physical variance = Physical closing −
  (Physical opening + Received − Sales − Wastage), coloured like the Vista variance, and
  blank (never a fake shortage) without a physical opening, a physical closing or the
  sheet's Vista report. Lobby + Lounge adds both sections' openings, and is blank while
  either has none. The Overall adds the locations; the download has them as columns N and
  O (Return to Store and Remarks move to P and Q).
- **Stock operation (Admin → Settings).** _Operation 1, shift-wise_ (default): one
  stock all day; the Morning closing carries forward as the Evening opening (and the
  Evening closing as the next Morning's), and the Evening Prev. shift difference is the
  Morning's. _Operation 2, day-wise_: each Stock Closing product is marked **common** to
  both shifts or **separate** per shift, in **Shift products** on the Physical opening page
  (the store person, the admin or a duty officer; one list for every section; nothing
  marked = every product separate). A common product moves as in Operation 1: its Morning
  closing carries forward as the Evening opening, its Prev. shift difference follows the
  shift before (Evening ← this Morning), and the Full day takes its Morning opening and
  Evening closing. A separate product has its own stock in each shift: its Morning closing
  carries forward to the next day's Morning only and its Evening closing to the next day's
  Evening, its Prev. shift difference is the same period the day before, and the Full day
  adds both shifts' openings and both shifts' closings. Each product's figures come from its
  own source: an Evening opening card can show the separate products already carried while
  the common ones wait for this Morning's closing (blank, never a fake shortage; the card
  warns that saving now keeps them as left). While both kinds are in use, each product on the
  opening cards is tagged _Common_ or _Separate per shift_, and Prev. shift difference names
  both previous sheets. The Full day waits for both counts while any product is separate. A
  switch of the operation, and a change of the list, applies from that business date on;
  earlier days keep what they had, and locked sheets never change (`apps/cashier/src/lib/operation-mode.ts`,
  `stock_operation_mode` and `stock_shift_products` in `app_settings`, audited; a change
  made while a sheet is being locked stops the lock).
- **Stock closing.** In **Admin → Stock Closing** the admin picks a date, a period
  (morning, evening, full day; no clock times are shown) and a sheet (Gold, Lobby +
  Lounge, Kitchen, Overall). Each sheet shows its staff counts, an upload button for its
  Vista Cost of Sales report (after an upload it shows the period Vista printed and
  warns, while still saving it, when no product has any sales or when products'
  opening is not the previous shift's Vista closing of the same sheet: both mean the
  report's From / Until times miss the shift; the evening report should start when the
  morning one ended) and one table of the sheet's products under their **categories**
  (see Product categories below; Gold and Lobby + Lounge: the products of their paper
  sheet plus any categorised product ticked for their sections; Kitchen: the 17 of the
  Kitchen paper sheet, including the 5 Kitchen-only products PARATHA, PIZZA BASE,
  SANDWICH SLICE BREAD, NEW BUN SPL and NACHOSPACK, plus any ticked for the Kitchen;
  Overall: every active categorised product), with every
  column of the closing sheet (Opening, Transfers, Adjustments, Receipt, Complimentary,
  Wastage, Rejection, Total, Sales, Vista closing, Physical closing, Prev. shift
  difference, Variance, Return to store, Remarks). Transfers is Vista's Received (the report's Receipt + Transfers +
  Adjustments, so older uploads show it too; Vista's Receipt column is always 0 in the
  reports, so it has no column of its own). Receipt and Rejection are the staff's,
  marked where they differ from Vista's figures. Physical closing is filled from the
  staff closing counts. A product off a sheet's list still shows there if it has a
  figure. Each row is coloured by its
  variance: red for a shortage, white when it balances, green for an excess, with
  summary tiles that filter the table. The table works like a spreadsheet: click
  (or tap) a cell to select it; arrow keys, Enter, Tab, Home / End, Page Up / Down
  and Ctrl / ⌘ + arrow move; typing a number or a sum (`1+1`, `=10+2.5`), F2 or a
  second click edits any figure column and the note in Remarks; Total (Opening +
  Transfers) and Variance (Physical − Vista closing) are formulas, and Vista closing
  moves with Opening, Transfers, Adjustments, Sales and Wastage unless a value is
  typed in it. **Prev. shift difference:** a shift's Vista opening is the previous
  shift's Vista closing (Morning and Full day follow yesterday's Evening; Evening
  follows today's Morning), so a shortage or excess there shows again in this
  shift's variance. The column shows the previous shift's difference of the same
  sheet (its raw Physical − Vista closing: shortage −, excess +, from that sheet as
  it is now; a note says when it is not locked yet). A locked sheet keeps its own figures, but its Prev.
  shift difference still follows the previous shift as it is now: when a past shift's
  physical closing is entered or corrected later (a shift nobody counted, typed in the
  Physical closing column by someone with Edit on Stock Closing), the next shift shows
  the new difference, its variance moves with it when its checkbox was on, and the row
  notes what the difference was when the sheet was locked. Raw, not that shift's final
  variance: it is the whole gap Vista does not know about, so it keeps carrying
  until Vista is corrected. One checkbox in its header, off by default, takes it
  off every variance of the sheet: Variance = Physical − Vista closing − Prev.
  shift difference, so each shift shows only what changed during it (5 short, then
  3 more: the second shift carries −5 and shows −3, the third carries −8 and shows
  0 if nothing else is missing; a miscount shows as the opposite figure next shift
  and then stops carrying). Unticked, the plain variance is shown. The choice is
  audited, kept when the sheet is locked, and the Overall takes off only the
  differences of the sheets that have it ticked. The Overall sheet's own box ticks
  or unticks every open location sheet at once (half ticked when only some are). The download always has the column
  (L, before Variance); ticked, Variance is K − J − L, else K − J.
  Every figure is exact to 3 decimals, and the dependent cells change
  as soon as a value is entered, before it is saved. Enter saves and moves down, Esc
  cancels. **Full screen** opens the
  table over the whole window (with search and a filter); Esc or **Exit** leaves it.
  Changes are kept apart in `closing_sheets`, so the staff's own counts and entries
  are never rewritten; a changed value shows a blue dot with the original figure under
  it, the Receipt & Rejection check uses the changed figures, and each change is
  audited and can be reset to the original figure. Then
  **Download sheet** and **Lock closing**. Locking keeps the sheet exactly as shown,
  stops further changes and Vista re-uploads, and closes the sections' staff
  counts. It can be unlocked. The lock is for the staff who count: people with Edit on Stock
  Closing can still correct a count at any time, and are told that the locked sheet keeps its
  figures until it is unlocked and locked again. Reopening a count for staff needs the sheet
  unlocked first. The Overall tab adds every location (all the Vista
  reports and the Gold, Lobby, Lounge and Kitchen counts) and is read-only; its
  Vista columns fill in once the Gold and Lobby reports are in.
  **Kitchen:** its own Vista report is optional. The Kitchen's products (ticked for
  the Kitchen and not for Lobby or Lounge) are taken from the Lobby report onto the
  Kitchen sheet, added to the Kitchen report when there is one (the Lobby report may
  hold their opening, for example); the Lobby sheet leaves them out (_On the Kitchen
  sheet_), so each Vista figure is on exactly one sheet and the Overall adds it once.
  Locking the Kitchen needs the Lobby report; a locked sheet keeps that split (a
  locked Lobby sheet keeps what it showed, a locked Kitchen sheet what it took), and
  the Lobby report cannot be replaced while a locked Kitchen sheet uses it.
  The **Staff counts** tab (which replaced the old Stock Reports page; its links
  redirect there) lists every section's closing count for the period's shift(s),
  Kitchen included, with who submitted it, its Receipt & Rejection, the counts as
  Excel (one day or several) and a **View** link to the count page
  (`/admin/closing/counts/<id>`): every product as counted, corrections, close /
  reopen for staff, and its history. Each sheet's section chips open the same page.
  **Live updates:** Stock Closing (everyone with access, every tab, full screen
  included) keeps itself up to date while it is on screen: a staff closing count
  submitted or edited, their Receipt & Rejection, an admin correction, a Vista upload,
  a physical opening, another person's change on a sheet, a lock or unlock (here or on
  the previous shift's sheet) and the operation settings show within a few seconds,
  without reloading. Figures that came in from outside the sheet (staff counts,
  Receipt & Rejection, physical openings) light up briefly; the person's own changes do
  not. _Live · updated 12:15 pm_ by the operation line says it is on. It never interrupts
  anything: while a cell is being typed in, a confirmation (Lock, Unlock) is open or a
  save is under way, the update waits and shows as soon as that is done. What is
  selected, filtered, scrolled and opened stays. Only submitted counts show: what staff
  are typing but have not submitted does not. Without a connection it says
  _Offline_ and catches up when back; after 10 minutes unused it checks less often, and
  after 30 it pauses (_Updates paused_) until the page is used again; a tab in the
  background does not check at all. The count page updates the same way; while a
  correction is open it is never changed under the admin: if the count changes
  meanwhile, it says so and the correction cannot be saved until it is reopened on the
  new figures. (The page asks `/api/admin/closing/live` every 3 seconds for a
  fingerprint of everything it shows, `apps/cashier/src/lib/data/live-version.ts`, and refreshes
  only when it changes; `packages/ui/src/hooks/use-live-version.ts`.)
- **Cash & card declaration.** At the end of the shift everyone on duty (a
  roster shift that is not a week off; staff on week off cannot declare — the
  server refuses it — and are not listed for the admin) opens **Cash & card** from `/staff` and
  enters their notes (₹500, 200, 100, 50, 20, 10 — `₹500 × 3 = ₹1,500`, updated
  as they type), the coins amount and one card total (slips can be added with
  `+`, e.g. `1200+350`). Cash, card and grand totals stay on screen; on phones
  the built-in keypad is used and the field being typed is always kept between
  the totals and the keypad. A draft stays on the phone until **Submit**
  (confirmed with the totals). After submitting, staff cannot change it.
  In **Admin → Cash & Card** the admin picks a date and types each person's
  **Vista cash and card** figures straight into their row (saved automatically
  ~0.7 s after typing stops, with a _Saved_ mark; allowed before the person
  submits). Differences and a plain sentence update live, e.g.
  _₹30 short in cash, ₹30 excess in card. Overall: no shortage._ (any
  difference counts: no tolerance). People who have not submitted are flagged.
  - **Vista shift summary upload:** **Upload Vista shift summary** reads Vista's
    _Cashier Shift Summary_ (.xls/.xlsx) for the chosen date (the report must
    start on that date and cover one day; Vista's day runs 6 AM–6 AM). Each
    Vista user is matched to the staff member whose **Staff ID is their Vista
    user number**. Vista cash = _Cash_; Vista card = _Credit Card_ +
    _PAYTMEDCWL_. Voucher, aggregator and online users (Swiggy/Zomato,
    BookMyShow, Viben, web) are left out. Every user's rows are checked
    against their total and every payment type against the report's Total
    section, to the paisa; a file that does not add up is refused. A preview
    lists each Vista user with the matched staff member, cash, card (with the
    Credit Card + Paytm split), the result against their declaration and what
    will happen. **Fill** then saves the figures in one go, under the same rules
    as typing them: never for a locked record (a different Vista figure is only
    reported), not while a request waits for the staff member, not on week off,
    and not for negative amounts (enter those by hand). People on duty who are
    not in the report are listed. Locking stays a separate step. Each filled
    person and the upload itself are in the audit log. The file is not stored.
  - **Correcting a mistake:** only the admin can correct the notes, coins or
    card. The staff member gets an approval request — _An edit in cash
    denomination has been done. After the edits you have ₹X shortage. Do you
    approve this?_ — with what changed, the Vista figures and the result, and
    a single **Approve** button (_By clicking Approve you agree that this is the
    total you submitted today_). Nothing changes until they approve.
  - **Locking** depends on **Admin → Settings → Staff OK before locking**
    (on by default; the cash page says which is in force):
    - _On:_ **Lock** (or **Lock all ready**) sends the final figures and the
      Vista figures to the staff member, who checks them and presses **OK**;
      only then is the record locked. The admin can withdraw a request before
      it is answered.
    - _Off:_ **Lock** locks straight away (after a confirmation), as long as no
      correction is waiting for the staff member's approval; a lock request
      sent while the setting was on can be locked with **Lock now**. The staff
      member is told: their home card and Cash & card page show _The admin
      locked your cash_ with the result until they press **OK**, and the
      admin sees whether they have seen it.
    - Corrections always need the staff member's approval. If the setting
      changes while the cash page is open, Lock is refused and the page
      refreshes, so a lock never does something other than what it said.
    - Locked records can never change — not by the admin, a script or a bug:
      database triggers refuse it.
  - Staff see the Vista figures only inside a request and, once locked, in
    their history (every past day, read-only with a lock icon). They never see
    anyone else's records. A day summary (declared, Vista, net result) and an
    Excel export (reconciliation + notes and coins) are on the admin page.
  - **Change cash.** Turned on and off in **Admin → Settings → Cash & card →
    Change cash** (`change_cash` in `app_settings`, audited); **off by default**.
    While it is off nobody hands over change cash: the Change cash field is not
    on the cash form, a submission with change cash is refused, and a rejected
    one can only be put back in the giver's own cash. Handovers already under way
    when it is turned off can still be answered, returned and accepted.
    While it is on, a Morning or Mid shift person closing their cash can enter
    **Change cash** (an amount) and choose who it goes to: any active staff
    member of any section who declares cash that day (not someone rostered only in
    a section without cash, such as the Kitchen). People on an **Evening shift** in that day's Duty
    Roster are listed first, then everyone else. It is part of their cash:
    notes + coins + change cash + vouchers is compared with Vista. Then:
    1. The evening person gets a request (home card and Cash & card page) and
       **Accepts** — agreeing: _I have received ₹X change cash from Name (ID). I
       will return it when I close my cash at the end of my shift._ — or
       **Rejects** it (with an optional reason).
    2. Rejected: the giver hands it to another evening person, or (before their
       cash is locked or a request is waiting) **puts it back in their cash**,
       counting it by note: it is added to their notes and coins and their cash
       total stays the same.
    3. Accepted: the evening person does not count it in their own cash. After
       submitting their cash they press **Cash closed** and enter the returned
       change, which must equal what they accepted.
    4. The admin sees the day's change cash above the staff rows in **Cash &
       Card** and **Accepts** it, or **Sends it back** with a note (the evening
       person fixes it and presses Cash closed again).
    5. Accepted by the admin: the giver is told (_handed over and closed_) and
       the status stays in their history.
       The giver's record locks on its own schedule; each step is audited, and the
       Excel export shows the change cash and who it went to.
  - **Cash history.** Staff open **Full history** on their Cash & card page
    (`/staff/cash/history`): Today, Yesterday, This month (the default), Last
    month, or any From–To dates (up to 93 days; one day = the same date twice).
    It shows the shortage (and on how many days), the excess, balanced days and
    the overall result, with cash and card apart, then each day. Only **locked**
    days are added up, and Vista figures show only for locked days. The Cash &
    card page shows _This month so far_ and the last five days.
    **Admin → Cash & Card → History** (`/admin/cash/history`) has the same
    ranges for everyone: one row per person (declared and locked days,
    shortage, excess, overall, days not locked or never declared; biggest
    shortage first, with totals), or one person's days with declared, Vista,
    differences and status (results of days not locked yet show _so far_).
    **Download Excel** gives a People sheet and a Days sheet for the same filter.
  - **Own cash of people not on the roster** (duty officers, and any role with
    _Declares own cash_ but not _On the Duty Roster_). They declare their
    cash in **Admin → My Cash** the same way staff do (notes, coins, card), with
    no stock counting. They are not on the roster, so the window is open all
    business day (and closes when it ends at 6 AM); they never give or take
    change cash. Nobody reconciles, corrects, locks or reopens their own cash:
    someone else with Edit on Cash & Card does (their row on the cash page says
    _Your own cash_ and is read-only for them), and a Vista upload leaves
    the uploader's own line for someone else. The dashboard shows their
    cash status for the day, and My Cash has their history.
  - **Vouchers.** Anyone closing their cash can add **vouchers** taken instead
    of cash. **Admin → Settings → Cash & card → Voucher photo** decides how
    (`voucher_photo` in `app_settings`, audited; **off by default**):
    - _Off_: each voucher's amount and **what it is for** (a short
      description, up to 120 characters). No photo.
    - _On_: each voucher's amount and a **live photo** taken in the app's own
      camera screen (there is no file picker or gallery upload; the browser
      asks to allow the camera the first time). A description is optional.
      Vouchers already made keep what they have when the setting changes. The
      amounts are part of their cash total. Then:
    1. The duty officer or admin sees the day's vouchers in **Cash & Card**
       with their description or photo, and **Verifies** each or **Rejects**
       it with a reason. Nobody checks their own voucher.
    2. Rejected (only while the record is Submitted): the amount is taken off
       the staff member's cash total. They can **send it again** (a voucher
       with a photo gets a new photo, one without gets a corrected
       description), which puts it back in their cash and waits to be checked again.
    3. A record can't be locked (or included in _Lock all ready_) while one of
       its vouchers is waiting to be checked.
       Photos are stored in the database (JPEG, at most 1 MB, served only to the
       duty officer, the admin and the person who took it). Photos never put on a
       voucher are deleted after 3 days. Each check is audited, and the Excel
       export has a Vouchers column.
- **Test mode** (Admin → Test Mode) lets everyone try the app without touching
  real records. While it is on, every active staff member can sign in and count
  any section they choose (Gold, Lobby, Lounge…), declare cash and card, and
  record receipts, whatever their roster, shift windows or week off. The
  screens and workflow are exactly those of live mode; an orange bar on every
  page says test mode is on. Everything entered goes to a separate set of
  tables (the `test` database schema), so test counts, cash, movements, Vista
  uploads and their audit log never mix with real days. The admin sees the
  test data while test mode is on (the audit page has a _Test mode log_
  switch); turning it off brings back the real data and rules. **Delete all
  test data** empties the test tables. Turning it on or off and clearing are
  recorded in the real audit log.
- **Nothing typed is lost.** Everything entered but not yet submitted or
  saved stays on the device through a reload, the Back button or closing the
  browser: staff cash and card, stock counts in both modes (Automatic reopens
  on the same product), receipts and rejections, staff edits of submitted
  counts, and in the admin area the Vista figures (saved to the server on
  return), cash corrections and stock corrections, with any open editor
  reopened. Unfinished sums such as `10+` are kept as typed. Cancel or a
  successful save clears the draft; a correction made on an older version of a
  record is dropped instead of overwriting newer figures. Drafts older than
  three days are forgotten (`apps/cashier/src/lib/drafts.ts`).
- **Product categories.** Admin → Products → **Categories**, or **Admin → Categories** for a role
  without Products (both follow the _Stock Closing_ permission): add, rename, reorder and delete (only when
  empty) categories, and put each product in one category or none (the New product dialog
  can set it too). A product with a category is a **Stock Closing product**: it is on the
  sheets, the Excel downloads (column A groups), Physical opening, Shift products and the
  Vista report matching. Without a category it is not on the Stock Closing Sheet (All
  products shows "No category"; the Categories tab counts and lists them). Every sheet lists
  the categories in their order, each with its products in their order; changes apply to
  open sheets at once. A locked sheet keeps the products and categories it listed (a sheet
  locked before categories keeps the paper sheet's list), and a product it holds that later
  loses its category stays on it. Every change is audited (`product_categories`,
  `products.category_id` / `category_order`; `apps/cashier/src/lib/catalog.ts`). Migration 0028 created
  Bakery Items, MRP Items, Packing Items and HD from the paper sheets, with KOREAN CHEESE
  BUN under Bakery Items and MAAZA and PULPY ORANGE under MRP Items.
- **Each section counts its own products.** In Admin → Products → All
  products, every product has a checkbox per section; staff of a section see
  only its ticked products (Lobby and Kitchen can count different sets). Tick
  or untick any number, or use a column's tick-all box for the listed active
  products, then Save: one transaction, audited per section (the products shown
  and the products hidden). Unsaved
  ticks stay on the device. A newly shown product goes to the end of the
  section's display order. Once a shift's opening is submitted, its closing
  keeps the opening's products; a count not yet submitted asks staff to reload.
  A section's tab sets its display order and can still add or
  remove products one at a time.
- **Settings** has a tab per subject (_Stock_, _Cash & card_, _QR ordering_, _Your account_; `?tab=` opens one).
  Switches save at once; the QR ordering options save together, and unsaved ones stay on the device.
- **Admin** manages staff (add many at once, edit, reset PINs, disable), products and their per-section display order, reviews
  each day's staff counts in Stock Closing, closes each day's stock (locking it for staff), corrects
  counts (fully audited) and downloads Excel reports. There is exactly one
  admin account; the admin does not count stock.

### QR ordering

Guests scan the QR code of their screen and order from their phone, without signing in. It is off until
**Admin → Settings → QR ordering** turns it on.

- **The guest pages** follow the layout guests know from food-delivery apps, in a dark theme for a dark hall: KG's
  gold on a warm near-black, photos dimmed a little, gold filled only for what is in the order and for Pay.
  Top to bottom: the screen and _Veg mode_; a sticky search (its hint changes word by word a few times, then rests)
  with _Pick_ beside it; banners, one per category; _What are you craving?_, a row of category circles that jump
  to their part of the menu; chips to sort (by price) and filter (veg, non-veg, under a round price); a rail of
  _Quick picks_ (the first item of each category); then the whole menu by category, each part folding away, with
  ADD on every item (sold-out items go last). A _Menu_ button jumps between categories. Items without a photo
  show their category's gold-line art on the cards and banners (`CategoryArt` in
  `apps/order/src/components/category-icon.tsx`), so photos added in Admin → QR menu take their place by themselves.
- **An item's sheet** opens from its name or photo: the big photo, the whole description and ADD; an item in
  sizes ("Customisable") has a line with ADD for each size. The phone's Back button closes the sheet, the
  search or the cart first (`use-back-close.ts`).
- **Finding something on the menu:** the search covers the screen, forgives slips ("piza"), knows other words
  ("pepsi", "chips"), and offers words to tap, read from the item names, and the list of categories. _Pick for
  me_ suggests something to eat, to drink and sweet, by chance from what can be ordered now; each can be changed
  or left out before adding them together. The kind (eat, drink, sweet) follows from the category's name
  (`apps/order/src/lib/menu.ts`).
- **The cart and checkout** is one page (a window on wider screens): the items with − and +, _Add more items_,
  a note, _To my seat_ or _I'll collect_, the seat (picked in a sheet: the row, then the seat; it opens by itself
  when nothing is chosen yet), the guest's name and mobile, the bill, and Pay at the bottom, whose button says
  what is still missing. The seat, film and note picked are kept in that browser tab until the order is placed;
  the next order asks for the seat again. Adding an item fills its button with gold and sends its photo to the
  cart bar, which rolls over to the new amount (about half a second, no sound); one more of the same only rolls
  the numbers. Motion plays once; phones set to less motion get none. Colours, type and motion are in
  `apps/order/src/app/styles/` (theme, surfaces, motion, sheets, offer) and `apps/order/src/lib/motion.ts`.
- **Where the guest app's code is** (`apps/order/src`): `app/q/[token]/guest-order.tsx` puts the page together;
  the cart, the upsell suggestion and a payment made before the page closed are hooks beside it
  (`use-guest-cart.ts`, `use-upsell-offer.ts`, `use-paid-return.ts`). `menu-home.tsx` holds the menu's filters and
  sheets, with each part in `menu/`; `checkout/` holds the cart page, with paying itself in `checkout/pay-online.ts`.
  Calculations with no screen are in `lib/`: `menu-layout.ts` (filters, sort, quick picks, the budget chip),
  `cart-lines.ts`, `guest-storage.ts` (what the phone keeps) and `reach.ts` (retries on a weak signal).
- **The order tracker** shows the status in words, a bar with a part per step, the order number in gold, the
  steps and the order summary. Nothing on it moves during the film. In the browser the order was made in, it also
  leads to _All orders_ and back to the menu.
- **Order history** (`/q/<code>/orders`, the _Orders_ button at the top of the menu, with how many there are): every order made
  in that browser in the last 4 hours, on any screen, newest first, with its number, status, place, items, amount paid
  and any cash to collect. Tapping one opens its tracker. While an order is on its way the list updates by itself every
  10 seconds. It can still be opened while ordering is paused or closed.
  - There is no sign-in, so the browser remembers the orders, in localStorage: it survives closing the tab and scanning again, and
    unlike a cookie isn't sent with every request. It keeps each order's id and secret and how it was when last seen,
    which is what shows without a connection. No name or phone number is in the list.
  - The server (`/api/orders`) answers only for an order's own secret, and only for its first 4 hours. After that the order is
    also removed from the phone. The time is `HISTORY_HOURS` in `packages/qr/src/guest-history.ts`; the phone's side is
    `apps/order/src/lib/order-history.ts`.
  - Another phone or browser, or a private window once closed, has its own list. The tracker's link keeps working as before.
- **When guests can order:** at any time, by default. No shows are listed or typed in. _Use show times_
  brings back the show list in Admin → Screens, the ordering windows around each show and _At the interval_
  delivery. Staff can **Pause ordering** on every screen, with a message guests read; orders already placed stay.
- **Which section gets an order** (Admin → Screens): each screen has a main section, and row ranges can go to
  another one (Screen 3: rows D to P to the Lobby). That is the _serving section_. An order collected at the
  counter goes to the main section.
- **Which section makes an item** (Admin → QR menu → _Made in_, all items on one page, or in each item's form): _Every section_, or the ones picked. An item
  goes to the serving section if that makes it, else to the screen's main section, else to the first section that
  does (`packages/qr/src/routing.ts`). The routing is fixed when the order is placed.
- **An order with items from several sections** follows the workflow picked in Settings: _one delivery, once
  every section is done_ (the serving section brings it all; see _Items made elsewhere_), _one status for the whole order_, or _each section delivers its
  own part_. Orders already placed keep theirs.
- **Order status** is _New → Preparing → Delivered_ (or _Cancelled_), as in the Srimurugan app: **Accept**, then **Delivered**.
  Only two cases have a step between: items made elsewhere (below), and an order the guest
  collects, which is called with **Ready to collect**.
- **Payment** is online only, through Razorpay (UPI or card), before the order is placed. There is no cash payment: turning
  online payment off, or removing the Razorpay keys, stops guests ordering. Staff bill QR orders in Vista by hand; QR sales
  don't change stock or anyone's cash declaration.
- **No order without its payment.** The guest only sends what and how many; the server prices it from the menu, refuses it when
  the total isn't the one the guest saw, and opens a Razorpay order for exactly that amount. An order is made only when Razorpay
  itself, asked by the server, says the payment is collected, for that Razorpay order, in full, in rupees, with nothing sent back. The browser's
  signed result and the webhook only say which payment to look at. The database refuses an order without such a
  payment (migration 0041, `qr_orders_paid_only`), and one payment can't pay for two checkouts.
  - **Test keys take no real money**, so while `rzp_test_` keys are saved anyone can order without paying (Admin → Payments warns about it). This is
    for trying things out. Once live keys are saved, test payments make no orders any more, and test keys can't be saved over live ones: remove
    those first, which also closes ordering.
  - The payment window closes after 15 minutes. A checkout paid more than 30 minutes after it was opened gets no order: cash back.
  - A guest who taps Pay again after a payment their phone didn't hear of gets that order instead of paying twice. If they changed the
    order and paid the new one, and the earlier payment arrives after all, its money goes back in cash instead of making a second order.
  - Limits per 15 minutes, against floods: checkouts per phone (6) and per network and screen (80), and paid orders per screen (two per seat).
    Checkouts nobody pays for don't close a screen, and hold items of a daily limit once per phone, for 15 minutes.
  - Forged or wrong payment news makes nothing and shows in Audit Logs as _Fake or wrong QR payment refused_ (at most 20 an hour).
- **Money back** is always cash, given by the staff. The app never sends a refund to Razorpay. Cancelling a paid order (or only
  one section's part, when each delivers its own) warns how much to give back and tells the guest to collect it. The amount
  stays under _Cash to give back_ in Admin → Orders, Admin → Payments and on the dashboard until the office records it as given.
- **Items made elsewhere** (_one delivery_). A Ground Floor guest orders popcorn and pizza: the Ground Floor has the whole order,
  with _Sent to Lobby_ on the pizza, then _Lobby is preparing_, then _Ready: pick up at Lobby_. The Lobby gets a card
  _From Ground Floor_ with only the pizza, and taps **Ready**. The Ground Floor is alerted, fetches it, taps **Order ready**, then
  **Delivered**. Three options in Settings: _Who takes each section's orders_ (Kitchen through Lobby: kitchen items go to
  the Lobby's screen, and people rostered in the Kitchen work from it; _No deliveries_, for the Box Office: the section serves no
  seats, makes no items and gets no orders or alerts, and can't be picked in Screens or the QR menu), _Confirm the pick-up_ (off: **Delivered** straight away)
  and _Hide the guest from the other section_ (its card, ticket and alert leave out the guest, seat and payment). The first applies
  to new orders.
- **Orders** (`/staff/orders`) shows open orders in two columns, _New orders_ and _Preparing_ (tabs on a phone), with one big
  button per card. Floor staff see and change only the orders of the section they are rostered in today, and none when they
  aren't rostered; office roles pick a section or _All sections_, and the device remembers it for 14 hours.
  New orders ring until accepted, the page title flashes, and the waiting time turns amber after 5 minutes and red after 10. With a USB printer connected, accepting also prints the ticket.
- **Live updates:** the guest's tracker and the staff screens (staff Orders, Admin → Orders, QR sales) show a change
  within about a second. Each change to an order, a cash refund, an Interval Mode or timer run (or its KOTs) or the QR setting fires a database trigger
  (`pg_notify` on `kg_live`, migration 0044); each server instance keeps one `LISTEN` connection
  (`packages/db/src/live.ts`) and passes the nudge to the open screens over Server-Sent Events
  (`/api/live/stream` for a guest's order, `/api/qr/live/stream` for staff; `packages/qr/src/live-stream.ts`).
  The screen then checks its stamp (`/api/live`, `/api/qr/live`) and reloads only if it changed. If the stream
  drops, the screens go back to checking every few seconds until it is back; while it is up they still check every
  30 seconds as a safety net.
- **Interval Mode and timer mode** (`/staff/orders`, the _Interval Mode_ button; rules in `packages/qr/src/batches.ts`). For the
  rush at the counter, staff of a section group its new orders instead of handling them one by one. While it is on, the section's
  new orders don't ring, flash the title, show the banner on other screens, send phone alerts or print their own tickets; they
  collect in a group shown above the two columns, in the order they arrived. _Interval Mode_ is one group: it ends when someone
  turns it off, or by itself 20 minutes after it started, even if no screen is open (the end time is stored, nothing has to run).
  _Timer mode_ closes a group every 3, 5, 10 or 15 minutes until it is turned off, or at 6 AM. When a group closes it rings once,
  and **Print KOTs and accept** prints two KOTs on the section's ticket printer and accepts the group's orders (their own tickets
  count as printed): the _staff KOT_, every order in arrival order with its seat (Collect, or _For Ground Floor_ for items made for
  another section), and the _group KOT_ for the kitchen, every item the section makes added up across the orders
  ("4 x Paneer sandwich", drinks and popcorn too, with guests' notes under the item). A screen with _print by itself_ on prints
  them by itself, on one screen only. An order belongs to the group running when it arrived (the database's clock); one placed at
  or after the close goes to the next group, or after the last one, the normal flow. An order arriving late into a printed group
  rings it again and prints on its own KOTs. Cancelled items are left off. The mode is per section and for anyone with _Edit_ on
  Orders in that section. Kept in `qr_batch_runs` and `qr_batch_prints` (test mode has its own).
- **Admin → Orders** lists a day's orders with status filters, search and each order's log (who did what, when).
  Orders left open from an earlier day are flagged there with their date; nothing is cancelled by itself.
- **Who does what** follows the role's _Orders_ permission (Admin → Roles), for any role: _Read only_ views orders, _Edit_
  also accepts, delivers, prints tickets and pauses ordering. _Can cancel orders_
  is a separate switch. Roles on the Duty Roster find Orders under My duties and stay floor roles;
  office roles have Admin → Orders, with past days. The money totals need the separate _QR sales_ permission.
  _Which section's orders?_ on the role ties it to one or more sections (a _Lobby orders_ role): its people get only those orders
  and alerts, whatever the Duty Roster says, and none on their week off. Kept in `roles.permissions` as `qr_order_sections`.
- **One person's own permissions** (Admin → Staff → Permissions, super admins only): any page level, order sections and work
  switch can be raised or lowered for one person. Only the differences are stored (`users.access_changes`), so the rest keeps
  following the role. Being on the Duty Roster always comes from the role. `cleanAccess` applies them everywhere; SQL that needs
  them uses `lib/data/staff-filter.ts`.
- **More than one job**: floor staff whose role has several jobs (Orders, counting, cash, an office page like Stock Closing) get
  tabs at the bottom of every screen, one per job, and _Office work_ on My duties. A role with one job has no tabs.
  While they are on another screen, a new order (or one ready to pick up) shows as a banner with the sound until it is opened,
  closed or accepted by someone else; the Orders tab counts what waits. Office roles keep their menu and get no banner.
- **Tickets**, one per section, print in the browser's print window or straight to a USB thermal printer (58 or 80 mm,
  ESC/POS over WebUSB: Chrome or Edge). Printers, and _print by itself_, are set per device under _Printers_;
  an order prints by itself on one device only.
- **Menu:** photos (made smaller on the device, kept in the database), sizes with their own price and stock use, search, veg /
  non-veg filter, category buttons, daily limits. Guests pick their row and seat; seats not in use can't be picked.
- **Payment checks:** payments whose page closed before the order was made are looked up at Razorpay for 3 days, while a staff
  screen is open and every 15 minutes on a schedule (`/api/cron/qr-payments`). One found within 15 minutes of paying gets its
  order; one found later, or a second payment for the same order, becomes cash to give back. Razorpay's webhook is optional:
  with its secret saved in Admin → Payments, such orders arrive within seconds. Admin → Payments lists what is unfinished.
- **Speed:** Razorpay's payment window loads while the guest fills in the form, connections to Razorpay stay open between guests,
  and the ordering app runs next to the database (`apps/order/vercel.json`: `cle1`, for Neon's `us-east-2`; change both together).
- **Test orders:** while test mode is on, guests see that ordering is closed. Admin → Screens gives signed-in staff a link to
  place test orders, kept with the test data. Test data can't be deleted while a real (live key) payment in it is still owed.

## Tech stack

Next.js 16 (App Router, Cache Components / Partial Prerendering) · TypeScript ·
Tailwind CSS 4 · shadcn/ui (Base UI) · Lucide · Drizzle ORM · Neon PostgreSQL ·
ExcelJS · pdf-lib · bcrypt · jose · dnd-kit · zod.

## Accounts and roles

One login page (`/login`). Staff sign in on a keypad (or keyboard) in two steps,
one on screen at a time: the Staff ID, whose 4th digit goes straight to the PIN,
then the PIN, whose 4th digit signs in. The ID is checked while the PIN is being
typed; an unknown one goes back to the first step and says so. No name is shown
before sign-in. **Back** (or Backspace on an empty PIN) returns to the ID.
**Administrator sign-in**, below the keypad, takes username and password.

### Roles and permissions

Roles are rows in the `roles` table, managed in **Admin → Roles** by super admins only.
Each person has one role. A role holds:

- **Pages**, each _No access_, _Read only_ or _Edit_: Duty Roster, Shifts, Staff, Products,
  Sections, Stock Closing, Physical Opening, Cash & Card, Orders, QR menu, Screens, Test Mode, Settings; Staff
  Activity, QR sales and Audit Logs have only _No access_ and _Read only_. Audit Logs shows only entries of pages the person
  can open; role changes and Razorpay settings only to super admins. The cash switches in Settings also need Edit on Cash & Card. Read only shows the page
  and its Excel / PDF downloads; it never uploads or changes anything.
- **Can lock and unlock** (Stock Closing, needs Edit): locking sheets, closing and
  reopening staff counts. Edit on Cash & Card includes locking cash.
- **Can cancel orders** (Orders, needs Edit): cancels QR orders. The guest gets cash back.
- **Work**: _On the Duty Roster_, _Counts stock_ and _Team leader_ (both need the roster),
  _Declares own cash_. Someone whose role doesn't declare still does for a day on which Vista shows them billing.

| Starting role | Can                                                                                  | Lands on |
| ------------- | ------------------------------------------------------------------------------------ | -------- |
| Super admin   | Everything, and the only one that manages roles. Fixed: cannot be changed or deleted | `/admin` |
| Duty officer  | Edit on every page, locking included; declares own cash in My Cash                   | `/admin` |
| TL            | On the roster, team leader, counts stock, declares cash                              | `/staff` |
| CRE           | On the roster, counts stock, declares cash                                           | `/staff` |
| Store         | Edit on Stock Closing (no lock / unlock) and Physical Opening                        | `/admin` |

All but Super admin can be edited, renamed, copied, or deleted once nobody has them. A
change applies to everyone with the role on their next tap, with no new sign-in. A role
can mix floor work and pages: those people land on `/staff` and get an **Office** button.
A role that opens nothing lands on `/no-access`.

The `admin` account signs in with a username and password and is always a super admin, so
there is always one; a super admin can give the role to other people too (they sign in
with Staff ID + PIN).

**Who manages whom.** With Edit on Staff, a person adds and changes staff, except their own
account and anyone whose role can itself edit staff or open more than they can themselves (QR orders included),
and cannot give such a role. A super
admin manages everyone but themselves.

**PINs.** People whose role opens an office page, declares cash or has Edit on Orders get their first PIN from an admin (**Set PIN**);
others choose their own at first sign-in, and **Reset all PINs** covers only these.

In code: `apps/cashier/src/lib/permissions.ts` (pure rules: `can(access, area, level)`, `canLockStock`,
`canManageRole`…), `requirePermission` / `assertPermission` and friends in
`apps/cashier/src/lib/auth/dal.ts` for pages and actions, and `PermitProvider` / `usePermit`
(`apps/cashier/src/components/permit.tsx`) to hide controls. Staff lists use `isStaffAccount()`, cash
lists `isCashAccount()`. `users.role` is the old column: only `ADMIN` (the username and
password account) still means anything.

`/staff` shows the person's section and shift for today from the Duty Roster,
with each section's status and team-mates. `/staff/<section>` only opens for
people on that section on today's roster, except on their week off; the check is
repeated on every page, action and live update.
The admin adds staff in **Admin → Staff → Add staff**: any number at once (one
row per person: name, Vista ID and role; pasting a list of names makes a
row for each, and a line copied from Vista such as `GOKUL S (6022)` fills the Vista ID too; Enter goes to the next
row, unsaved rows stay on the device). The **Vista ID** is the person's Vista user ID and becomes their Staff ID, so
they sign in to both apps with the same number (the cash Vista upload matches people by it too). Left blank, the
person gets an automatic Staff ID: the lowest free one from 8001 to 8999, a block Vista doesn't give out, so it
never takes a future Vista user ID. **Edit** can change a Staff ID later (for example once someone gets a Vista
ID); they keep their PIN and sign in with the new number. No PIN is made. People whose PIN is not set by an admin (see _PINs_ above) choose
their own PIN the first time they sign in, in three steps: Staff ID, the PIN they want
(any 4 digits; the Staff ID is shown so they can check it), then the same PIN again.
Until then the Staff page shows _PIN not set_, so ask new staff
to sign in soon: anyone who knows a Staff ID that has no PIN yet could choose it
first (every request counts towards the sign-in throttle, with a separate, larger
limit per connection so many people choosing their PIN on the shop's Wi-Fi don't
lock sign-in for others, and the PIN is saved only if the account still has none). **Reset PIN** (one person) and **Reset all PINs**
clear PINs and sign those people out; they choose a new one the same way. Staff
can change their PIN from `/staff`. Every step is audited.

## Local setup

Requirements: Node.js 20.9+ (22 recommended) and a Neon project.

```bash
npm install
cp .env.example .env.local      # fill in the values (see below)
npm run db:migrate              # create tables
npm run db:seed                 # 4 sections, the Box Office + the admin account (SEED_ADMIN_PASSWORD)
npm run dev                     # cashier: http://localhost:3000, customer ordering: http://localhost:3001
```

Tip: use a separate Neon **branch** for development (`neon branches create --name dev`)
so production data is never touched.

`npm run dev:cashier` or `npm run dev:order` starts only one of them. The env files stay at the
repository root and serve both apps.

### Environment variables

| Name                      | Required                   | Purpose                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | yes                        | Pooled Neon connection string (app runtime)                                                                                                                                                                                                                                                                                                                                                    |
| `DATABASE_URL_UNPOOLED`   | for migrations             | Direct Neon connection string                                                                                                                                                                                                                                                                                                                                                                  |
| `AUTH_SECRET`             | yes                        | ≥ 32 chars, signs session cookies (`openssl rand -base64 32`)                                                                                                                                                                                                                                                                                                                                  |
| `BUSINESS_DAY_START_HOUR` | no                         | Business day cut-over hour in IST (default `6`, matching Vista's 6 AM – 6 AM reports)                                                                                                                                                                                                                                                                                                          |
| `GUEST_APP_URL`           | cashier app, in production | The customer ordering site's address, e.g. `https://order.example.com`. Screen QR codes and the Razorpay webhook address are made from it; in development it defaults to port 3001                                                                                                                                                                                                             |
| `QR_SECRET_KEY`           | recommended                | 32 random bytes, base64 (`openssl rand -base64 32`), the same in both apps. Encrypts the Razorpay keys. Without it they are encrypted with `AUTH_SECRET`, which the ordering app then needs too. A computer that uses the live site's database needs the live site's value too: without it guests can't order there, and entering the Razorpay keys again from it would lock the live site out |
| `CRON_SECRET`             | cashier app, in production | At least 16 random characters (`openssl rand -hex 32`). Vercel sends it with the scheduled payment check, which refuses to run without it                                                                                                                                                                                                                                                      |
| `RAZORPAY_API_URL`        | never online               | A stand-in for Razorpay in local tests. Only an address on the same computer (`http://127.0.0.1:…`) counts; anything else is ignored                                                                                                                                                                                                                                                           |
| `PUSH_CONTACT`            | no                         | An email address or `https://` address the phone companies can reach about order alerts (by default the app's own address)                                                                                                                                                                                                                                                                     |
| `SEED_ADMIN_PASSWORD`     | seed only                  | Initial admin password (min 8 chars)                                                                                                                                                                                                                                                                                                                                                           |

### Scripts

| Script                                 | What it does                                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev` / `build`                | Both apps (Turborepo); add `-- --filter=@kg/order` for one                                |
| `npm run lint` / `typecheck`           | ESLint / TypeScript, in every workspace                                                   |
| `npm test`                             | Unit tests (business date, quantity and cash maths, allocation, Vista and closing sheets) |
| `npm run db:generate`                  | Generate a migration after editing `packages/db/src/schema.ts`                            |
| `npm run db:migrate`                   | Apply pending migrations in `packages/db/drizzle/`                                        |
| `npm run db:seed`                      | Idempotent: creates sections and the admin, never overwrites the admin password           |
| `npm run db:seed -- --reset-passwords` | Re-applies `SEED_ADMIN_PASSWORD` and signs the admin out                                  |
| `npm run db:studio`                    | Drizzle Studio                                                                            |

## Deployment (Vercel + Neon)

1. Push this repository to GitHub and import it in Vercel **twice**, one project per app (framework:
   Next.js). Set each project's _Root Directory_: `apps/cashier` for staff and office, `apps/order`
   for customers. Give each its own domain.
   - Cashier project: also set `GUEST_APP_URL` to the ordering project's address, `QR_SECRET_KEY`, and `CRON_SECRET`
     for the payment check in `apps/cashier/vercel.json` (every 15 minutes, in production).
   - Ordering project: only `DATABASE_URL` and `QR_SECRET_KEY` (and `BUSINESS_DAY_START_HOUR` if the
     cashier app sets it). It is public, so leave `AUTH_SECRET` out.
2. In the cashier project → Settings → Environment Variables, set `DATABASE_URL`,
   `DATABASE_URL_UNPOOLED` and `AUTH_SECRET` for Production (and Preview, with
   a Neon preview branch if you like). The Neon ⇄ Vercel integration can fill
   the database variables automatically.
3. Pick the Vercel function region closest to the Neon region (e.g. `iad1`
   for `aws-us-east-2`): every request talks to the database, so this keeps
   pages fast.
4. Apply migrations and seed once, from your machine, against production:
   ```bash
   DATABASE_URL=... DATABASE_URL_UNPOOLED=... npm run db:migrate
   DATABASE_URL=... SEED_ADMIN_PASSWORD=... npm run db:seed
   ```
   Then sign in as admin, add staff in **Admin → Staff** and do the first
   duty allocation.
5. Deploy. Check `/api/health` returns `{"status":"ok"}`, sign in as admin and
   as a staff member, and download an Excel report and an allocation PDF.

Future schema changes: edit `packages/db/src/schema.ts` → `npm run db:generate` →
commit the new file in `packages/db/drizzle/` → run `npm run db:migrate` before (or as
part of) the deploy.

## Architecture

```
apps/cashier/src/           staff and office app (sign-in)
  proxy.ts                 optimistic routing from the signed cookie (no DB)
  lib/auth/                token (jose), DB sessions, DAL (getSession/requirePermission/…),
                           bcrypt, Postgres-backed login rate limiting
  lib/permissions.ts       roles: page levels, work switches, who manages whom (pure)
  lib/data/                read queries (sections are cached with `use cache`)
  lib/excel.ts             ExcelJS workbook builder
  lib/roster.ts            Duty Roster rules: roster-only date, section order and colours, who-is-where table, one-section rule, permanent Kitchen, date ranges (pure)
  lib/roster-pdf.ts        Duty Roster PDF for a date range (pdf-lib)
  lib/allocation.ts        duty sheet document: teams, standard show table, zones, validation
  lib/auto-allocation.ts   rule-based auto allocation and the rule check (pure, client-safe)
  lib/shifts.ts            shift types (Morning / Mid / Evening), shift hours and close times (pure)
  lib/cash-window.ts       when someone can declare cash (pure)
  lib/allocation-pdf.ts    pdf-lib duty sheet
  lib/qr/                  kitchen tickets, USB printer, this device's printers and section
  actions/                 server actions (auth, stock, admin-stock, products, settings,
                           staff, roster, allocation)
  app/login                Staff ID + PIN keypad, admin sign-in
  app/staff                staff home: shift, today's sections and duties
  app/staff/[section]      one reusable counting page for all four counting sections (not the Box Office)
  app/staff/cash           cash & card declaration, approval / lock requests, history
  app/allocation           hidden duty sheet board (the route redirects to the Duty Roster)
  app/admin/*              dashboard, duty roster, staff, roles, products, sections, stock closing (+ staff counts), cash & card, activity, audit, settings
  app/api/admin/export     Excel download (Read on Stock Closing)
  app/api/admin/roster/pdf Duty Roster PDF for ?from&to (Read on Duty Roster, up to 31 days)
  app/api/admin/cash/export a day's cash & card reconciliation as Excel (Read on Cash & Card)
  app/api/allocation/pdf   a team's duty sheet PDF (Duty Roster access and the team's TLs)
apps/cashier/scripts/       seeds
apps/order/src/             customer ordering app (public, no sign-in)
  app/q/[token]             a screen's menu, cart and checkout
  app/q/[token]/orders      the orders made in this browser in the last 4 hours
  app/q/order/[id]          the guest's order tracker (needs the key in its link)
  app/api/live              has this guest's order changed?
  app/api/orders            the orders in a guest's history, as they are now (needs each one's key)
  app/api/razorpay          Razorpay webhook (signed, then looked up at Razorpay; optional)
  app/api/photo/[id]        a menu item's photo
  actions/order.ts          place an order, start and confirm an online payment, find a paid one again
packages/db/                Drizzle schema (single source of truth), Neon client, SQL migrations
packages/core/              money (integer paise), quantities (thousandths), IST business dates,
                            server action wrapper, audit log, test mode
packages/qr/                QR ordering: cart, prices, seats, section routing, show windows, orders, Razorpay and
                            payment checks, photos, reports, alerts
packages/ui/                shared components, theme (globals.css), live-update hooks
packages/config/            env loading, security headers, base tsconfig
*/tests/                    unit tests, next to the code they test
```

### Database

`roles` (page levels and work switches), `users` (`role_id`; `password_hash` empty for staff who have not chosen a PIN yet; the admin
always has one), `sections`, `products`, `section_products` (per-section
`display_order`, unique per section/product), `stock_entries` (unique per
section + business date), `stock_entry_items`, `audit_logs`, `count_drafts`
(live counting), `staff_day_teams` (each person's section per business date on the Duty Roster, one per person (enforced by the app); `section_staff` holds the permanent Kitchen staff; from 14 Dec 2026 this alone gives counting access), `work_shifts`
(the configured shifts), `staff_shifts` (each person's shift id or `WEEK_OFF`
per business date; a trigger refuses unknown shifts and deleting a shift in
use), `cash_reopenings` (admin let someone declare late), `duty_allocations` (one JSON
document per business date and team; the hidden duty sheets) and `section_assignments` (who could count
which section, rebuilt from each team's sheet; used only for days before 14 Dec 2026), `section_staff` (the old every-day
Kitchen list, no longer edited; still read for days before 14 Dec 2026 and as the _Usually Kitchen_ hint),
plus `sessions`, `login_attempts` and `app_settings` (key/value settings such as
test mode and `cash_lock_approval`, staff OK before locking). A partial unique index allows only one
admin; staff usernames must be 4 digits.

Cash & card: `cash_declarations` (one per person per business date; status
Submitted → Edit pending → Submitted → Lock pending → Locked, a `version`
bumped on every change), `cash_declaration_denominations` (note counts; the
coins line is denomination 1 with the amount in paise), `cash_reconciliations`
(the admin's Vista figures per person and date, plus the differences written
when locked), `cash_requests` (each edit and lock request with a snapshot of
exactly what the staff member was shown) and `cash_lock_notices` (records the
admin locked without the staff member's OK, and when they saw the notice) and
`cash_handovers` (change cash from a Morning / Mid person to an Evening person and its
steps; a declaration's `change_out_paise` is the change cash inside its cash total). **Money is integer paise (`bigint`)**,
never floats; totals and differences are computed on the server. Triggers
(migration 0013) refuse any change or deletion of a locked declaration, its
lines, its requests and its reconciliation, allow `LOCKED` only from a pending
lock with a locked reconciliation, and freeze the figures while a lock waits
for the staff member's OK (error code `KGL01`). A lock without the staff
member's OK takes the same path within one transaction (Submitted → Lock
pending → result locked → Locked), so the triggers are unchanged.

Stock closing: `closing_sheets` (one per business date, period and sheet: `gold`,
`lobby-lounge` or `kitchen`, as for `vista_uploads`) holds
the admin's changes as JSON (quantity or blank, keyed by product for Physical
closing and by `receipt:` / `rejection:` + product for the staff Receipt and
Rejection), whether the previous shift's difference is taken off (`carry_shortage`),
and,
once locked, who locked it and a snapshot of the rows as they were shown (the
Kitchen's also lists the products it took from the Lobby report).

QR ordering: `qr_screens` (seat rows, `blocked_seats`, `serve_section_id`, `row_sections`), `qr_categories`,
`qr_menu_items` with `qr_menu_item_sizes`, `qr_menu_item_sections` (where it is made) and `qr_menu_photos`;
`qr_orders` (`show_id` only with show times; `workflow` and `serve_section_id` as they were at checkout),
`qr_order_items` (`part_no`), `qr_order_parts` (one per section making part of the order, with its own status and
ticket print), `qr_order_events`, `qr_online_payments` and `qr_refunds`
(cash to give back, and who gave it). `qr_extra_payments` is no longer used.

Test mode: the `test` schema holds a copy of every data table (stock entries
and items, drafts, movements, Vista uploads, closing sheets, cash tables and `audit_logs`)
without the locked-record triggers. Code reaches the active set through
`dataTables()` (`packages/core/src/test-mode.ts`), never the real tables directly.

- Counted items **snapshot** the product name, unit and display order at
  opening, so renaming, reordering, removing or deactivating products never
  changes historical counts or exports.
- Quantities are `numeric(12,3)` (fractional kg / litres). Check constraints
  enforce `opening ≥ 0`, `closing ≥ 0` and `closing ≤ opening + adjustment`.
  `opening_quantity` is empty when the day's opening was not counted.
- `stock_entry_items.adjustment_quantity` is the hook for authorised stock
  movements (deliveries, wastage); the schema leaves room for transfers, POS
  reconciliation and low-stock alerts without changing stock counting.

### Security

- Passwords and PINs hashed with bcrypt (cost 12); constant-time path for
  unknown users. Staff may choose any 4-digit PIN (the owner's choice); the
  sign-in throttle limits guessing.
- HTTP-only, `SameSite=Lax`, `Secure` (in production) session cookie holding a
  signed reference to a server-side session row. A fresh session id is issued
  on every login (prevents fixation); sessions expire after 12 hours; logout,
  password/PIN resets and disabling staff revoke sessions immediately. The role is
  read from the database on every request, so a change needs no new sign-in.
- Every page, server action and route handler re-checks the session and permission
  on the server (the proxy is only a fast pre-filter).
- Login throttling in Postgres: 5 failures per IP+username, 20 per username or
  30 per IP in 15 minutes lock that bucket for 15 minutes (PINs are short, so
  one device cannot try many Staff IDs either). Checking a Staff ID before the
  PIN shows only the first name and counts towards its own limit of 100
  lookups per IP in 15 minutes, so names can't be collected by trying every ID.
- All inputs validated server-side with zod; security headers set in
  each app's `next.config.ts` (`packages/config/src/security-headers.ts`); password hashes never leave the server.

### Performance

- Reads use Neon's HTTP driver (one round trip per query, no connection
  pool to keep warm). Independent queries run in parallel.
- Writes that need atomicity run as a single **atomic batch** (one round trip,
  one transaction). Duplicate submissions are rejected by database
  constraints rather than read-then-write checks. Only admin corrections use
  an interactive transaction with row locks.
- Pages are Partially Prerendered: the static shell is served instantly and
  only the per-user data streams in.

## Business rules and assumptions

- **Business date** is Asia/Kolkata with a 06:00 cut-over (configurable), the
  same 6 AM – 6 AM day as Vista's reports, so a closing count or cash
  declaration after the last show (e.g. 01:30 or 05:30) belongs to the same day.
  Staff can only count the current business date.
- **Opening is optional.** The count page opens on the closing count; _Count
  opening stock first_ switches to the opening count (and _Skip opening_ back).
  A closing submitted without an opening completes the day; the opening can
  then no longer be counted by staff (an admin correction can add it).
- **Sale / stock reduction** = opening + adjustment − closing, shown only when
  the opening was counted ("—" otherwise). It is a stock reduction, not
  verified POS sales.
- When an opening was counted, closing cannot exceed it unless an admin
  records a positive adjustment (e.g. stock received) on that day's count.
- The products counted on a day are those active in the section when the
  first count (opening, or closing without one) is submitted. Products added
  later appear from the next day.
- **Editing and closing.** Statuses run Pending → (Opening Completed, if
  counted) → Closing Completed → Fully Completed. Until the admin closes a
  count, staff can edit today's opening (if counted) and closing, once
  submitted; each edit records
  the editor's name and before/after values in the audit log. The admin can
  close a section once its closing count is submitted, or close every finished
  section for a date at once from the dashboard. Closed counts are locked for
  staff; the admin can reopen them. Edits from two devices are guarded by a
  version check, so a stale edit is rejected rather than overwriting.
- **Admin corrections** can change opening, adjustment and closing values and
  staff names, add or clear the optional opening; any product may be left blank (not counted),
  and can complete a missing closing count. A reason is required
  and before/after values are written to the audit log. If two people edit the
  same count, the later save is rejected instead of silently overwriting; the
  correction says so as soon as the count changes (see Live updates under Stock closing).
- Counts record the signed-in person's name. Older counts from the shared
  section accounts keep the names that were typed then.
- **Allocation and shifts** can be edited from yesterday up to two weeks
  ahead. Sheet saves are version-checked: if two people edit the same team's
  day, the later one is told and shown the latest version instead of
  overwriting. Only the admin and the team's own TLs can save or download a
  team's sheet. Audit logs record one
  "Duty allocation" entry per person per day every 10 minutes (the board
  autosaves on each change).
- Excel exports contain **closing balances only**. A single date gives one
  sheet per section; a date range (max 93 days) gives one sheet per section
  with the business date on every row. Sections or days without a closing
  count are clearly marked.
- Deactivating a section stops all counting in it; its history stays in
  reports. Disabling a staff member signs them out; their past counts keep
  their name.
