# CollectIQ — Feature & Clickability Audit (Post Phase 2)

Every interactive route, button, card, table row, icon, dropdown, tab, toggle, filter, and form is wired end-to-end with live API persistence and real-time Socket.IO updates.

| Element | Page | Expected behavior | Current status |
| --- | --- | --- | --- |
| Login form + Demo quick-fill buttons | `/login` | Validate credentials, authenticate via `/api/auth/login`, store JWT, redirect to `/` | Working |
| Sidebar navigation + collapse + mobile drawer | Global (`AppShell`) | Navigate to all 18+ routes, collapse on desktop, slide-over drawer on mobile | Working |
| Global Command Palette (`Ctrl+K`) | Global (`TopBar`) | Open modal, filter routes, jump to `/search-ac?q=...` or route | Working |
| Agent Status Pill (`Available`/`Break`/`Offline`) | Global (`TopBar`) | Persist status via `PATCH /api/auth/status` | Working |
| Calls / Devices / Screen-share / Notification badges | Global (`TopBar`) | Open live panel with real items; mark-as-read decrements badge count | Working |
| Dark / Light theme toggle & Profile Sign out | Global (`TopBar`) | Toggle theme class & persist; sign out clears JWT | Working |
| PageHeader Refresh button | All pages | Re-fetch current page data with loading state & timestamp | Working |
| KPI Cards (`PTP`, `CBK`, `BPTP`, `LPTP`) | `/` (Dashboard) | Single-source-of-truth count matching filtered rows; click drills into `/dashboard/accounts?type=...` | Working |
| Drilled-down Accounts List + Excel Export | `/dashboard/accounts` | Exact filtered rows matching KPI/DP Summary, breadcrumbs back, Excel export, row opens Account Detail | Working |
| Filter Bar + Mobile BottomSheet + Active Chips | `/` (Dashboard) | Debounced, URL-synced filters (`startDate`, `endDate`, `Source`, `Campaign`, `Group`, `Bucket`, `TCL`, `FOS`, `Search`, `Reset`) | Working |
| Today / This Period Tab Switch | `/` (Dashboard) | Filter accounts by today vs period date range with single-source-of-truth counts | Working |
| Chart / Grid View Toggle | `/` (Dashboard) | Switch DP Code Summary cards between Pie/Donut and Table | Working |
| DP Code Summary (Flows & Vintage) | `/` (Dashboard) | Click slice/legend/row to drill into matching accounts; Export Excel (filtered rows) & Download PNG | Working |
| Filtered Accounts Table / Mobile Cards | `/` (Dashboard) | Click any row to open full Account Detail Drawer with 7 live-saving actions | Working |
| Account Detail Drawer (Actions, Logs, PTP/Pay, Docs) | Global (any list) | Add note, Set PTP, Schedule callback, Log call, Record payment, Reassign Agent/FOS, Change status | Working |
| Live Activity Feed & Agent Leaderboard | `/` (Dashboard) | Click feed item -> Account Detail; click leaderboard agent -> Agent Detail Drawer | Working |
| Portfolio & Dialer Analysis Charts | `/analysis` | Render Bucket Overdue vs PTP and Hourly Velocity charts | Working |
| Search AC / Search CR + Inspect | `/search-ac`, `/search-cr` | Search accounts/CRs and open full Account Detail Drawer with actions | Working |
| Account Allocations + Bulk Assign + Columns | `/allocations` | Bulk assign Agent/FOS, toggle columns, paginate, click account -> Account Detail | Working |
| Field Work FOS List & Leaflet Map | `/field-work` | Live FOS pins, click to focus map & open FOS Detail Drawer (stats, accounts, activity) | Working |
| Tasks Kanban (DnD) + List + Create/Delete | `/tasks` | Drag/drop or select stage, create task, delete with confirm dialog | Working |
| Payments Table + Collection vs Target Chart | `/payments` | Render chart & table; click row to open Account Detail | Working |
| Reports Builder + CSV/XLSX/PDF Export | `/reports` | Switch dataset & date preset, export real CSV/XLSX/PDF | Working |
| History Timeline + Type Filters + Search | `/history` | Filter timeline events, click item to open Account Detail | Working |
| Administration Users & RBAC CRUD | `/administration` | Create user, toggle Active/Disabled, delete with confirm, view RBAC matrix | Working |
| Smart Suite & System Modules (7 routes) | `/smart-*`, `/assessment`, `/milestone`, `/portfolio-settings`, `/auto-allocation` | List, view details, toggle status, and create new rules/campaigns | Working |
