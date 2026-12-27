# Branch review: `integration/all-features`

Reviewed on 27 December 2026, including the changes that are not committed yet. The issues were then fixed the same day; section 1 shows where each one stands. Sections 2 to 5 describe the problems as they were found.

## 1. Where things stand

Of the 38 issues, 36 are fixed. The other two (L13 and L14) are harmless and wait for a decision. The fixes are on the `integration/all-features` branch. `main` and production have not been changed.

| No. | Status | What changed |
| --- | --- | --- |
| H1 | Fixed | 91 is removed only from a 12-digit number, and the box takes spaces and +91 |
| H2 | Fixed | Orders are paid online only, so an unpaid second order can't exist. A second payment for the same order is listed as cash to give back |
| H3 | Fixed | Guests see "Ordering is closed" in test mode. Signed-in staff get a link for test orders. Test data with a live payment that is still owed can't be deleted |
| H4 | Fixed | Alerts go only to active accounts in today's section, and stop on sign-out |
| H5 | Fixed | Payments are checked every 15 minutes on a schedule, for 3 days. Unfinished ones are listed on the Payments page |
| P1 | Fixed | Audit Logs show only entries of pages the person can open |
| P2 | Fixed | New *QR sales* permission |
| P3 | Fixed | Floor staff see and change only their own section's orders |
| P4 | Fixed | Phone number, payment ID and note are sent only to those who should see them |
| P5 | Fixed | The cash page and its history send the person home |
| P6 | Fixed | A rejected voucher can be corrected and resent after a role change |
| P7 | Fixed | A manager can't give Orders access they don't have |
| P8 | Fixed | The cash switches also need *Cash & Card: Edit* |
| M1 | Fixed | 6 orders per phone in 15 minutes, with much higher limits per network and screen. Only valid orders count |
| M2 | Fixed | Cancelling no longer sends a refund. The order and the cash owed are saved together |
| M3 | Fixed | Only the cancelled part is owed back |
| M4 | Fixed | Automatic capture is requested and the payment's status is checked |
| M5 | Fixed | As you answered in Q8: the lock is for counting staff. The office can correct a count at any time and is told the locked sheet keeps its figures |
| M6 | Fixed | Orders left open from earlier days are flagged for the office |
| M7 | Fixed | Pausing, options and printed tickets update other open screens |
| M8 | Fixed | Someone Vista shows billing can declare for that day |
| M9 | Fixed | The daily limit is checked in the same transaction as the order, and counts orders being paid |
| M10 | Fixed | Each change and its audit entry are saved together |
| M11 | Fixed | Cancelling no longer needs the Razorpay keys. Each payment keeps the key it was made with |
| L1 to L12 | Fixed | As suggested in section 5 |
| L13 | Your decision | Unused leftovers. Removing them deletes database columns, so it needs your OK. The list now also has the `qr_extra_payments` table and the old refund columns |
| L14 | Left as it is | Affects only the development computer |

**Found and fixed while checking:** a role with Settings and Audit Logs could see when online payment was turned on or off, which is for super admins. Audit entries for several products at once read "undefined".

## 2. High: fix before customers use it

### H1. Mobile numbers starting with 91 are refused

- **What happens:** the app removes "91" from the start of every number, thinking it is the country code. 9123456789 becomes 23456789, and the guest is told to enter a 10-digit number. Tested and confirmed. The box also holds only 14 characters, so "+91 91234 56789" loses its last digit.
- **Where:** [packages/qr/src/orders.ts](../packages/qr/src/orders.ts), `checkCheckout`; [guest-order.tsx:325](../apps/order/src/app/q/[token]/guest-order.tsx#L325)
- **Fix:** remove 91 only when 12 digits were typed, and let the box hold more characters.

### H2. One guest can end up with two orders

- **What happens:** a guest starts an online payment, UPI is slow, so they close it and choose *Pay later*. An unpaid order is created. If the UPI payment then goes through, a second, paid order is created. The food is made twice and staff ask the guest to pay for the first one.
- **Where:** [orders.ts:416](../packages/qr/src/orders.ts#L416) (`placeOrder`) and [orders.ts:478](../packages/qr/src/orders.ts#L478) (`fulfil`)
- **Fix:** connect the two. When the payment arrives, mark the existing order as paid instead of creating another.

### H3. Test mode also applies to real guests

- **What happens:** while test mode is on, real guests' orders and real online payments are saved with the test data. *Delete all test data* then deletes them, and the summary shown before deleting doesn't mention payments. If test mode is switched while a guest is paying, their order page can't find the order.
- **Where:** [test-mode.ts:38](../apps/cashier/src/actions/test-mode.ts#L38), [packages/core/src/test-mode.ts:40](../packages/core/src/test-mode.ts#L40), and the guest functions in [orders.ts](../packages/qr/src/orders.ts)
- **Fix:** depends on Q1. In any case, show payments in the summary and refuse to delete a live payment that isn't refunded.

### H4. Order alerts reach people who should not get them

- **What happens:** a disabled staff account keeps getting order alerts on its phone. Signing out doesn't stop alerts either, which matters on shared phones. Staff who are not on today's roster get the alerts of every section.
- **Where:** [alerts.ts:43](../packages/qr/src/alerts.ts#L43) (`notifyStaff`), [auth.ts:177](../apps/cashier/src/actions/auth.ts#L177) (`logout`)
- **Fix:** send only to active accounts, remove the phone's alerts on sign-out, and skip people who are not on today's roster.

### H5. A payment can be taken without an order

- **What happens:** if the guest's phone loses connection right after paying, the app looks for the payment later. It does so only while a staff member has an order screen or the Payments page open, and only for 2 hours. After that, without the webhook, the money is taken and nobody is told.
- **Where:** [payment-safety.ts:40](../packages/qr/src/payment-safety.ts#L40)
- **Fix:** run the check on a schedule, look back at least 24 hours, and list unresolved payments on the Payments page. Setting up the webhook lowers the risk a lot (see Q2 and Q3).

## 3. Permissions

### Result

| Checked | Result |
| --- | --- |
| Pages and downloads, 18 temporary roles (one per permission with Read only, two floor roles, one with nothing), 810 requests | Each opened or refused as the role says, except the cash page in P5. Closed pages contained no staff, product or screen names |
| 107 of the 112 server actions, called by a signed-in person with no permissions | 97 refused because of the role. 9 stopped earlier because the test sent no details; their checks were read in the code. 1 only reads section names, and its address is never sent to browsers |
| Uploads, called by roles with Read only | All refused |
| Menu, dashboard and links | Areas a role can't open are left out, or shown as plain text |
| Roles page, Razorpay keys, online payments | Super admin only |
| Vista figures | Staff see them only in a request sent to them or after locking |

The five actions not called are the two for test mode, because a mistake there could have deleted your test data, and the ones for signing in and out. Their checks were read in the code instead. Actions were not called with each Read only role; that was checked by reading the code.

### P1. Audit Logs show details from every area

- **What happens:** anyone with *Audit Logs* sees every entry, including cash amounts, stock figures and role changes, even if they can't open Cash & Card or Stock Closing.
- **Where:** [audit/page.tsx:49](../apps/cashier/src/app/admin/audit/page.tsx#L49)
- **Fix:** show an entry only if the person can open the area it belongs to (Q4).

### P2. QR sales money is visible without Cash & Card

- **What happens:** an office role with only *Orders: Read* sees QR sales totals, the money each person took at the counter, and the Excel file.
- **Where:** [qr-sales/page.tsx:36](../apps/cashier/src/app/admin/qr-sales/page.tsx#L36), [api/admin/qr-sales/route.ts](../apps/cashier/src/app/api/admin/qr-sales/route.ts)
- **Fix:** also ask for Cash & Card, or add a separate *QR sales* permission (Q5).

### P3. Guest details are open to everyone with Orders

- **What happens:** *Hide the guest from the other section* only changes the card. The person can pick another section or *All sections* and see the name, seat and payment. With Edit they can also change another section's orders.
- **Where:** [orders-board.tsx](../apps/cashier/src/components/qr/orders-board.tsx), [qr-orders.ts](../apps/cashier/src/actions/qr-orders.ts)
- **Fix:** depends on Q6.

### P4. The guest's phone number is sent to staff browsers without being shown

- **What happens:** the staff order screen receives the full order, including the phone number and Razorpay payment ID, although the staff card shows neither. The guest's note also goes to the other section, and guests may write their name or seat in it.
- **Where:** [orders-board.tsx](../apps/cashier/src/components/qr/orders-board.tsx), [order-view.ts:5](../apps/cashier/src/lib/qr/order-view.ts#L5)
- **Fix:** send only what the screen shows.

### P5. A role that doesn't declare cash can still open the cash page by its address

It shows "Your role does not declare cash" and only the person's own records, so nothing leaks. It should send them home like other closed pages. See also M8. Where: [staff/cash/page.tsx](../apps/cashier/src/app/staff/cash/page.tsx)

### P6. A rejected voucher can get stuck

If someone's role changes to one that doesn't declare cash, they can no longer correct and resend a rejected voucher. Where: [vouchers.ts:141](../apps/cashier/src/actions/vouchers.ts#L141)

### P7. A manager can give Orders access they don't have

Someone with *Staff: Edit* but no Orders can give a person a floor role that has Orders Edit. The rule deliberately ignores floor work, but Orders now includes payments and guest details. Where: `coversAccess` in [permissions.ts](../apps/cashier/src/lib/permissions.ts)

### P8. Settings: Edit can change the cash rules

Someone with *Settings: Edit* but no Cash & Card can turn off the staff confirmation before cash is locked. The cash switches should also need *Cash & Card: Edit*. Where: [cash.ts:751](../apps/cashier/src/actions/cash.ts#L751)

## 4. Medium

| No. | What happens | Fix | Where |
| --- | --- | --- | --- |
| M1 | Guests on the same Wi-Fi or mobile network can share one limit of 6 tries per screen in 15 minutes. Failed tries count too, so real guests can be blocked at the interval. | Count per phone (browser) with a much higher limit per network, and count only valid orders. | [orders.ts:162](../packages/qr/src/orders.ts#L162) |
| M2 | Cancelling a paid online order refunds first. If someone else changes the order in that second, the cancel fails: the guest is refunded but the order stays open, and the message doesn't say so. | Cancel first and then refund, or retry the cancel after the refund. | [qr-orders.ts:127](../apps/cashier/src/actions/qr-orders.ts#L127) |
| M3 | In the *separate orders* workflow, cancelling after one part was delivered cancels everything and refunds the full amount. | See Q7. | [qr-orders.ts:127](../apps/cashier/src/actions/qr-orders.ts#L127) |
| M4 | The app doesn't check that Razorpay actually collected (captured) the payment. This is safe with Razorpay's default, automatic capture. With manual capture, an order would count as paid and the money would later go back to the guest. | Ask for automatic capture on each order and check the payment's status. | [orders.ts:492](../packages/qr/src/orders.ts#L492), [razorpay.ts:51](../packages/qr/src/razorpay.ts#L51) |
| M5 | A closed count can be corrected with only *Stock Closing: Edit*, and a count can be corrected or reopened while its closing sheet is locked. The staff count then no longer matches the locked sheet. The README says locking closes the counts. | Refuse while the sheet is locked (Q8). | [admin-stock.ts:32](../apps/cashier/src/actions/admin-stock.ts#L32) and `reopenStockEntry` |
| M6 | Orders nobody finishes stay on the order screen forever. Above 200 orders the list is cut without a message. | Close or flag them at the end of the day (Q9). | [orders.ts:678](../packages/qr/src/orders.ts#L678) |
| M7 | Pausing orders, changed options and printed tickets don't appear on other open screens until an order changes. | Include them in the check for changes. | [orders.ts:692](../packages/qr/src/orders.ts#L692) |
| M8 | If Vista shows billing by someone whose role doesn't declare cash, the admin list shows them as not declared, but they can't declare. | See Q10. | [cash-screen.tsx:106](../apps/cashier/src/app/staff/cash/cash-screen.tsx#L106), [cash.ts:324](../apps/cashier/src/lib/data/cash.ts#L324) |
| M9 | Two guests can both buy the last item of a daily limit, and orders being paid online are not counted. | Check the limit inside the same transaction as the order. | [orders.ts:279](../packages/qr/src/orders.ts#L279) |
| M10 | Some changes and their audit entry are saved separately (sections, staff, PIN and password, products, closing figures, test mode, Vista upload, refunds). If the second save fails, the change has no audit entry. | Save both in one transaction. | [apps/cashier/src/actions/](../apps/cashier/src/actions/) |
| M11 | After the Razorpay keys are removed or replaced, older online orders can't be cancelled or refunded in the app. | Warn before removing keys while recent paid orders exist, or keep the old keys for refunds. | [qr-payments.ts](../apps/cashier/src/actions/qr-payments.ts) |

## 5. Low

| No. | Issue | Where |
| --- | --- | --- |
| L1 | The Audit Logs filter has 7 blank choices (roles, physical opening, QR items), and *settings* is named "Test mode". | [audit/page.tsx:21](../apps/cashier/src/app/admin/audit/page.tsx#L21) |
| L2 | Cash history for a person whose role no longer declares cash shows everyone instead. The Excel file does the same. | [cash/history/page.tsx:52](../apps/cashier/src/app/admin/cash/history/page.tsx#L52) |
| L3 | An impossible date such as 2026-02-31 gives a server error in the QR sales file and the settlement check. | [api/admin/qr-sales/route.ts:15](../apps/cashier/src/app/api/admin/qr-sales/route.ts#L15) |
| L4 | Deleting a show that has orders fails with a general error instead of explaining why. | [qr-setup.ts:505](../apps/cashier/src/actions/qr-setup.ts#L505) |
| L5 | A show can be added to a screen that is archived. | `saveQrShow` in [qr-setup.ts](../apps/cashier/src/actions/qr-setup.ts) |
| L6 | Refunds appear only in the QR sales Excel file, not on the page. | [qr-sales/page.tsx](../apps/cashier/src/app/admin/qr-sales/page.tsx) |
| L7 | *Stock products used* for past days changes when a menu item's product link is changed today. | [report.ts](../packages/qr/src/report.ts) |
| L8 | The Orders card on the staff home counts every section's orders, not the person's own. | [qr-staff-card.tsx](../apps/cashier/src/components/qr/qr-staff-card.tsx) |
| L9 | If *Confirm the pick-up* is switched off while a collection order is waiting for a pick-up, the guest is not told that it is ready. | [qr-orders.ts:63](../apps/cashier/src/actions/qr-orders.ts#L63) |
| L10 | The Payments page always uses 6 AM as the start of the day, even if `BUSINESS_DAY_START_HOUR` is set differently. | [orders.ts:555](../packages/qr/src/orders.ts#L555) |
| L11 | The sender address for phone alerts is not a real address. Apple may refuse it (not confirmed). | [alerts.ts:16](../packages/qr/src/alerts.ts#L16) |
| L12 | `CLAUDE.md` says the business day starts at 4 AM. The code and README say 6 AM. | [CLAUDE.md:52](../CLAUDE.md#L52) |
| L13 | Unused leftovers: three old role columns, the switched-off duty sheet board, and `plan.md`, which describes the first version with shared section logins. | [schema.ts:103](../packages/db/src/schema.ts#L103), [app/allocation/](../apps/cashier/src/app/allocation/) |
| L14 | One development tool (`esbuild`) has a known moderate warning. It affects only the development computer, not the live app. | `package-lock.json` |

## 6. Your answers

| No. | Question | Decided |
| --- | --- | --- |
| Q1 | Can guests order in test mode? | No. Only signed-in staff place test orders |
| Q2 | A payment is found late | The order is made within 15 minutes of paying. After that, cash is given back |
| Q3 | Webhook optional? | Yes, with a warning on the Payments page until it is set up |
| Q4 | Audit Logs limited to a person's areas? | Yes. Super admins see everything |
| Q5 | Who sees QR sales money? | Roles with the *QR sales* permission |
| Q6 | Floor staff limited to their own section? | Yes. The office sees every section |
| Q7 | Refunds | Cash only, never automatic. The app warns staff, tells the guest, and lists the amount until the office records it as given |
| Q8 | Correct counts after the sheet is locked? | Yes, for people with Edit access. The lock is only for the counting staff |
| Q9 | Unfinished orders at the end of the day | Flagged for the office, never cancelled automatically |
| Q10 | Billing in Vista without a cash role | They declare for that day only |
| Q11 | Cash for QR orders | Not accepted. Razorpay only |
| Q12 | QR sales and stock | Staff bill QR orders in Vista by hand, so QR sales don't change stock |
| Q13 | First PIN | An admin sets it for roles with an office page, cash or Orders Edit |

## 7. Still to do

### Before going live

1. **Update the production database** (migrations 0031 to 0038) before this code reaches `main`. Pushing to `main` deploys it. When last checked, production was at 0030.
2. **Vercel:** set the root folder of the current project to `apps/cashier`, and create a second project for `apps/order` with its own address.
3. **Vercel variables:** in the cashier project `GUEST_APP_URL` and a new `CRON_SECRET` (at least 16 random characters; without it the scheduled payment check doesn't run), the same `QR_SECRET_KEY` in both projects, and optionally `PUSH_CONTACT`.
4. **Set first PINs.** Because of Q13, people who declare cash can no longer choose their first PIN. In the development database 19 CREs and 2 Duty officers have none.
5. **Give the new permissions:** no existing role has any QR permission yet (Orders, QR sales, QR menu, Screens).
6. **Set up production:** staff, roles, products, screens, seats and the QR menu.
7. **Kitchen through the Lobby:** choose *Through Lobby* for the Kitchen in Admin → Settings → QR ordering. It is built but not switched on.
8. **Live Razorpay keys**, and the webhook if you want it.
9. **Delete the sample data** in the development database when you finish testing: 3 test screens, 4 categories and 13 menu items.

### Not built

- Changing the seat after an order is placed
- Error monitoring, so you hear about failures on the live site
- From the original plan: low-stock notifications, stock transfers between sections, and staff performance reports

### Not tested yet

- A real (live) Razorpay payment. The payment tests used a stand-in for Razorpay
- The scheduled payment check running on Vercel. Its address and password check were tested here
- Printing on a real USB ticket printer
- Order alerts on real Android phones and iPhones
- The Kitchen-through-Lobby flow with *Confirm the pick-up* or *Hide the guest* switched off
- Many guests ordering at the same time, as in an interval

## 8. How the fixes were checked

| Check | Result |
| --- | --- |
| Type check, lint and production build of both apps | Passed |
| Automatic tests | 371 run: 370 passed, 1 skipped (it needs a sample Vista file that isn't in the project) |
| Permissions: 20 temporary roles, 945 page and download requests | Each opened or refused as the role says. No closed page contained staff, product or screen names |
| Every action except test mode and sign-in/out, called by a person with no permissions | No change was possible |
| QR ordering in a browser: paying, late and double payments, sections, cancelling, cash given back | 32 checks passed |
| Staff, products, stock closing, cash and audit actions | Passed |
| Payments, Settings, Dashboard and Audit Logs at desktop size, the first two and Audit Logs also at phone size | No errors, nothing cut off |

All of this ran on the development database, and the temporary data was removed afterwards. There are still no automatic tests in the project for full order and payment flows, or for permissions page by page.
