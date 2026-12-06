# PROJECT: KG CINEMAS – STOCK MANAGEMENT SYSTEM

## 1. ROLE AND EXPECTATIONS

Act as a senior full-stack developer and software architect.

Build a production-ready, responsive web application for KG Cinemas to manage daily stock counting across four operational sections.

Do not create just a UI prototype. Implement the complete application, including:
- Frontend
- Backend
- Database
- Authentication
- Role-based access control
- Stock-counting workflows
- Admin product management
- Excel export
- Data validation
- Audit history

Before coding, inspect the existing project repository, understand its current structure, and reuse existing conventions where appropriate. Do not unnecessarily overwrite existing working functionality.

Work incrementally and test each module before moving to the next.

---

# 2. TECHNOLOGY STACK

Use the following stack:

Frontend:
- Next.js (App Router)
- TypeScript
- Tailwind CSS
- shadcn/ui
- Lucide icons

Backend:
- Next.js Server Actions or API routes
- Node.js runtime

Database:
- Neon PostgreSQL

ORM:
- Drizzle ORM

Authentication:
- Secure server-side authentication
- Password hashing using Argon2 or bcrypt
- Secure HTTP-only session cookies
- Server-side role and section authorization

Excel:
- ExcelJS

Deployment:
- Vercel
- Neon PostgreSQL

Use reusable components, clean architecture, strict TypeScript types and modular code.

---

# 3. APPLICATION OVERVIEW

The application has two primary modules:

A. ADMIN MODULE
B. STAFF MODULE

There are four staff sections:

1. Gold
2. Lobby
3. Kitchen
4. Lounge

There must be ONE COMMON LOGIN PAGE for all accounts.

Do not create separate login pages for individual sections.

## Login credentials structure

Admin:
- Username: admin
- Password: Configured securely through environment variables or initial admin setup.

Staff:
- Username: gold
- Username: lobby
- Username: kitchen
- Username: lounge

Each section has its own shared password.

Staff members working in the same section use the same username and password.

Do not create individual employee accounts.

The system must identify the account and automatically redirect the user to the corresponding dashboard after successful authentication.

## Automatic redirection

- admin → /admin
- gold → /staff/gold
- lobby → /staff/lobby
- kitchen → /staff/kitchen
- lounge → /staff/lounge

The server must determine the account's role and section from authenticated credentials. Do not implement frontend-only authentication or hardcoded password comparisons.

---

# 4. LOGIN PAGE

Create a professional, minimal cinema-themed login interface.

Requirements:

- KG Cinemas branding.
- Application title: Stock Management System.
- Username field.
- Password field.
- Show/hide password.
- Login button.
- Loading state.
- Invalid credentials error.
- Responsive mobile and desktop design.

After successful authentication, automatically redirect to the relevant section.

Do not display a section selector or role selector. The username determines the destination.

Users must not be able to access another section by modifying the URL.

---

# 5. STAFF MODULE

Create four isolated section dashboards:

- Gold Dashboard
- Lobby Dashboard
- Kitchen Dashboard
- Lounge Dashboard

All four dashboards share the same functionality, but each displays only its assigned section's products and stock records.

## Staff dashboard

Display:

- Section name.
- Current date.
- Logged-in account/section.
- Opening stock status.
- Closing stock status.
- Stock-counting progress.
- Logout button.

## Staff name identification

Since staff accounts are shared, individual staff names must be collected when submitting stock counts.

Provide:

- Opening counted by: Staff name.
- Closing counted by: Staff name.

Staff names should be entered manually.

Do not create individual staff login accounts.

Store the staff name with the corresponding count submission, including its submission timestamp.

---

# 6. OPENING STOCK COUNT

At the beginning of the business day, staff must enter the opening balance for every active product assigned to their section.

Display products in the exact order configured by Admin.

Example:

| Product | Opening Balance |
|---|---:|
| Coca-Cola 250ml | 100 |
| Water Bottle | 50 |
| Popcorn Regular | 40 |
| Nachos | 25 |

Requirements:

- Show all active products assigned to the section.
- Provide numeric quantity inputs.
- Allow zero as a valid quantity.
- Do not allow negative quantities.
- Show product units.
- Display the staff name input.
- Provide a Submit Opening Stock button.
- Save submission date and timestamp.

Once submitted, opening stock should become read-only for staff.

Prevent duplicate opening submissions for the same section and business date.

Only Admin can correct a submitted count, and all corrections must be logged.

---

# 7. CLOSING STOCK COUNT

At the end of the business day, staff must count the remaining products.

Display the same products in the same order as the opening count.

Example:

| Product | Opening | Closing | Sale / Stock Reduction |
|---|---:|---:|---:|
| Coca-Cola 250ml | 100 | 75 | 25 |
| Water Bottle | 50 | 35 | 15 |
| Popcorn Regular | 40 | 20 | 20 |
| Nachos | 25 | 10 | 15 |

## Automatic calculation

For every product:

Sale / Stock Reduction = Opening Balance - Closing Balance

Calculate automatically whenever the closing quantity changes.

Example:

Opening = 100

Closing = 75

Sale / Stock Reduction = 25

Requirements:

- Opening quantity should be automatically populated from the saved opening entry.
- Staff should only enter closing quantities.
- Display calculated stock reduction immediately.
- Validate that closing stock does not exceed opening stock unless an authorized stock adjustment has been recorded.
- Do not allow negative quantities.
- Require a closing staff name.
- Provide a Submit Closing Stock button.

Once submitted, the closing count must be locked for staff.

IMPORTANT:

The displayed calculation is a stock reduction, not necessarily verified POS sales. Future support for stock transfers, wastage and adjustments should be possible without rebuilding the application.

---

# 8. ADMIN MODULE

Admin has complete access to the application.

Create an admin dashboard with the following navigation:

1. Dashboard
2. Product Management
3. Section Management
4. Stock Reports
5. Staff Activity
6. Audit Logs
7. Account Settings

## Admin dashboard

Display four section cards:

- Gold
- Lobby
- Kitchen
- Lounge

Each card should show:

- Opening stock submission status.
- Closing stock submission status.
- Number of products.
- Opening count completion.
- Closing count completion.
- Staff names who submitted the counts.

Use clear visual statuses:

- Pending
- Opening Completed
- Closing Completed
- Fully Completed

Provide a date filter.

Admin should be able to inspect any previous business date.

---

# 9. PRODUCT MANAGEMENT

This is a major requirement.

Admin must have complete control over the products displayed in each staff section.

## Section selection

Admin can select:

- Gold
- Lobby
- Kitchen
- Lounge

Each section has its own product list.

## Add products

Admin can add products using:

- Product name
- Unit of measurement
- Section assignment
- Display order
- Active/inactive status

Supported units should include:

- Pieces
- Bottles
- Packets
- Plates
- Kilograms
- Litres
- Other configurable units

## Product assignment

Admin should be able to:

- Add products to Gold.
- Add products to Lobby.
- Add products to Kitchen.
- Add products to Lounge.
- Assign the same product to multiple sections.
- Remove a product from a section without deleting its historical records.
- Activate or deactivate products.

## Reorder products

Product display order must be controlled by Admin.

Implement drag-and-drop sorting.

Also provide up/down controls as an accessible alternative.

Example:

Initial order:

1. Coca-Cola
2. Water Bottle
3. Popcorn
4. Nachos

Admin rearranges:

1. Popcorn
2. Coca-Cola
3. Nachos
4. Water Bottle

After saving, the new order must immediately reflect in the corresponding staff dashboard.

Ordering must be independent for every section.

Do not allow staff to add, delete or rearrange products.

IMPORTANT:

Use a separate section_products relationship table with a display_order field.

Do not rely on alphabetical ordering.

Historical stock records must remain intact if a product is deactivated.

---

# 10. DATE-WISE STOCK REPORTS

Admin must be able to view stock-count records by date.

Provide:

- Date picker.
- Section filter.
- Opening submission status.
- Closing submission status.
- Product-wise closing quantities.
- Opening and closing staff names.
- Submission timestamps.

Admin should be able to inspect the stock counts for all four sections for a selected date.

Allow filtering by:

- Single date.
- Date range.
- Individual section.
- All sections.

Use the Indian date format DD-MM-YYYY in the user interface.

Store dates consistently in the database, using the Asia/Kolkata business timezone when determining the business date.

---

# 11. EXCEL EXPORT

Excel export is a core requirement.

Admin must be able to download date-wise stock reports.

Provide:

- Download selected date.
- Download date range.
- Download all sections.
- Download individual section.

## Excel format

For a selected date, generate one Excel workbook.

Create separate worksheets:

1. Gold
2. Lobby
3. Kitchen
4. Lounge

Each worksheet should contain:

| S.No | Product Name | Closing Balance | Unit |
|---|---|---:|---|
| 1 | Coca-Cola 250ml | 75 | Bottle |
| 2 | Water Bottle | 35 | Bottle |
| 3 | Popcorn Regular | 20 | Packet |
| 4 | Nachos | 10 | Plate |

Requirements:

- Export closing balance only as the stock quantity.
- Do not include opening balance.
- Do not include calculated sale/stock reduction.
- Preserve the Admin-defined product order.
- Include the section name.
- Include the selected business date.
- Include column headers.
- Apply professional Excel formatting.
- Set appropriate column widths.
- Use readable fonts.
- Freeze the header row.
- Handle sections with no submitted closing count clearly.

The Excel export should be generated on the server using ExcelJS.

For date-range exports, include the business date in each row or provide separate worksheets per date and section, using a sensible workbook structure.

---

# 12. DATABASE DESIGN

Design a normalized PostgreSQL schema.

Recommended tables:

## users

- id
- username
- password_hash
- role
- section_id (nullable for Admin)
- is_active
- created_at
- updated_at

## sections

- id
- name
- slug
- is_active
- created_at

Prepopulate four sections:

Gold, Lobby, Kitchen, Lounge.

## products

- id
- product_name
- unit
- is_active
- created_at
- updated_at

## section_products

- id
- section_id
- product_id
- display_order
- is_active
- created_at

Ensure a product cannot be assigned twice to the same section.

## stock_entries

- id
- section_id
- business_date
- status
- opening_staff_name
- closing_staff_name
- opening_submitted_at
- closing_submitted_at
- created_at
- updated_at

The status should represent:

- PENDING
- OPENING_COMPLETED
- COMPLETED

Enforce one daily stock entry per section and business date.

## stock_entry_items

- id
- stock_entry_id
- product_id
- opening_quantity
- closing_quantity
- created_at
- updated_at

Use suitable numeric types for quantities so configurable measurement units can support fractional amounts when necessary.

## audit_logs

- id
- user_id
- action
- entity_type
- entity_id
- old_value
- new_value
- created_at

Record important actions, including:

- Product creation.
- Product assignment.
- Product deactivation.
- Product reordering.
- Opening stock corrections.
- Closing stock corrections.
- Account changes.

Use foreign keys and appropriate database constraints.

Preserve historical records even if a product or section is deactivated.

---

# 13. AUTHORIZATION AND SECURITY

Implement strict server-side authorization.

Admin:
- Full access to all sections.
- Manage products.
- Manage section assignments.
- Rearrange products.
- View all stock records.
- Export Excel.
- Correct submitted records.
- Manage shared account credentials.
- Inspect audit logs.

Staff:
- Access only their assigned section.
- View their section's active products.
- Submit opening stock.
- Submit closing stock.
- View their section's own stock-count information.

Staff must not:
- View another section.
- Add products.
- Modify product ordering.
- Delete products.
- Download Excel.
- Modify submitted stock records.
- Access Admin APIs.

Additional requirements:

- Hash all passwords.
- Use secure session cookies.
- Implement login rate limiting.
- Validate all inputs server-side.
- Protect against unauthorized API requests.
- Prevent session fixation.
- Implement logout and session expiration.
- Do not expose password hashes or secrets to the browser.

Because section accounts are shared, the staff name entered during a count is an accountability record, not independently verified identity.

---

# 14. UI/UX REQUIREMENTS

Design a professional internal operations application.

Visual direction:

- Clean, modern interface.
- Cinema-inspired branding.
- Dark charcoal and neutral backgrounds where appropriate.
- Clear typography.
- Minimal unnecessary animations.
- Consistent spacing.
- Large touch-friendly number inputs.
- Mobile-first staff interface.
- Desktop-friendly Admin dashboard.

Staff interface must be extremely simple.

A staff member should be able to:

1. Log in.
2. Enter their name.
3. Enter opening quantities.
4. Submit.
5. Later enter closing quantities.
6. Review automatic stock reduction.
7. Submit closing count.

Avoid unnecessary navigation and complicated workflows.

Admin interface should prioritize data visibility and efficient management.

Use confirmation dialogs for important actions.

Display clear success and error messages.

---

# 15. BUSINESS RULES AND EDGE CASES

Implement the following:

1. Only one opening and one closing submission per section per business date.
2. Closing count requires a completed opening count.
3. Closing quantity must not exceed opening quantity unless an authorized adjustment is recorded.
4. Zero is a valid stock quantity.
5. Negative quantities are prohibited.
6. Missing opening or closing counts must be clearly identified.
7. Product additions must not change historical records.
8. Product ordering must be section-specific.
9. Product deactivation must preserve historical stock data.
10. Staff must not modify completed submissions.
11. Admin corrections must generate audit records.
12. Concurrent submissions must not create duplicate daily entries.
13. Use database transactions for stock submissions.
14. Prevent unauthorized access through direct URL navigation.
15. Handle dates consistently using the cinema's local business timezone.

Do not silently overwrite existing stock counts.

If a stock count is already submitted, show its status and require authorized correction.

---

# 16. FUTURE-READY ARCHITECTURE

Do not implement these features in Phase 1 unless necessary, but keep the architecture extensible for:

- Stock transfers between sections.
- Wastage and damaged-stock records.
- Stock adjustments.
- VISTA POS integration.
- Automated sales reconciliation.
- Inventory movement reports.
- Low-stock notifications.
- Staff performance reports.

Keep stock counting independent of any future POS integration.

---

# 17. IMPLEMENTATION PHASES

Execute the project in the following order.

## Phase 1 – Project foundation
- Inspect repository.
- Set up Next.js.
- Configure TypeScript.
- Configure Tailwind and shadcn/ui.
- Connect Neon PostgreSQL.
- Configure Drizzle ORM.
- Create database migrations.
- Seed four sections and initial accounts.

## Phase 2 – Authentication
- Build common login page.
- Implement shared section accounts.
- Implement Admin account.
- Implement secure authentication.
- Implement automatic redirection.
- Implement role-based middleware and server authorization.

## Phase 3 – Admin product management
- Build Admin dashboard.
- Build section selector.
- Implement product creation.
- Implement section assignments.
- Implement activation/deactivation.
- Implement drag-and-drop ordering.
- Persist display order.

## Phase 4 – Staff stock counting
- Build four section dashboards using reusable components.
- Implement staff-name identification.
- Implement opening stock.
- Implement closing stock.
- Implement automatic stock reduction.
- Implement submission validation.
- Implement locking after submission.

## Phase 5 – Admin reports
- Build date-wise reports.
- Build section-wise reports.
- Show opening and closing status.
- Show staff names and timestamps.
- Implement Admin corrections with audit logs.

## Phase 6 – Excel export
- Integrate ExcelJS.
- Generate section-wise worksheets.
- Export closing balances only.
- Implement date and date-range downloads.
- Verify product ordering in exports.

## Phase 7 – Testing and security
- Test all five account types.
- Test access restrictions.
- Test opening and closing calculations.
- Test product management.
- Test product reordering.
- Test duplicate submission prevention.
- Test historical data preservation.
- Test Excel exports.
- Test mobile responsiveness.
- Test database transaction handling.

## Phase 8 – Deployment
- Configure production environment variables.
- Apply database migrations.
- Create initial Admin account securely.
- Configure Vercel.
- Connect Neon production database.
- Test production authentication.
- Test production Excel downloads.
- Provide deployment documentation.

---

# 18. ACCEPTANCE CRITERIA

The application is considered complete only when all of these work:

[ ] One common login page.

[ ] Admin automatically redirects to Admin dashboard.

[ ] Gold automatically redirects to Gold dashboard.

[ ] Lobby automatically redirects to Lobby dashboard.

[ ] Kitchen automatically redirects to Kitchen dashboard.

[ ] Lounge automatically redirects to Lounge dashboard.

[ ] Four shared section accounts work independently.

[ ] Staff names are recorded for opening and closing counts.

[ ] Admin can add products.

[ ] Admin can assign products to individual sections.

[ ] Admin can deactivate products.

[ ] Admin can rearrange product display order.

[ ] Staff sees only their section's products.

[ ] Opening stock can be submitted.

[ ] Closing stock can be submitted.

[ ] Sale/stock reduction calculates automatically as Opening minus Closing.

[ ] Staff cannot modify completed counts.

[ ] Admin can inspect historical stock counts.

[ ] Admin can download date-wise Excel reports.

[ ] Excel contains closing balance only.

[ ] Excel worksheets are separated by section.

[ ] Unauthorized users cannot access other modules.

[ ] Audit history works.

[ ] Application works on mobile, tablet and desktop.

[ ] Production deployment is successful.

---

# 19. FINAL EXECUTION INSTRUCTIONS

Start by inspecting the existing repository.

Then:

1. Create a concise implementation plan.
2. Identify existing code that can be reused.
3. Design the database schema.
4. Implement the application phase by phase.
5. Run database migrations.
6. Test all critical workflows.
7. Fix errors before proceeding.
8. Verify the acceptance criteria.
9. Document setup, environment variables, database migration and deployment procedures.

Do not stop after creating the login page or dashboard UI.

Do not use mock data as a substitute for actual database functionality.

Do not leave buttons or navigation elements non-functional.

Do not claim a feature is complete unless it has been implemented and tested.

If a requirement is ambiguous, document the assumption and proceed with the safest reasonable implementation.

**FINAL GOAL: Deliver a fully functional KG Cinemas Stock Management System that staff can use for daily opening and closing stock counts, while Admin controls products, sections, reporting and Excel downloads.**