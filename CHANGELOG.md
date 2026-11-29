# HealthLink changelog

## 1.1.4

- Run a browser smoke test against the production build with synthetic Citizen, Doctor, Lab Technician, and Admin accounts. Verify that a technician can finish a lab session and that the citizen can open the original PDF.
- Check that the deployed API can reach its migrated database before Vercel promotion and again on the live site.

## 1.1.3

- Bring allergies, conditions, and current medicines into view during consultations. Show the prescribing clinician, facility, and visit details on prescription records.
- Make doctor search and appointment booking easier on mobile. Show available dates up front and move focus to fields that need attention.
- Give citizens separate views for diagnostic recommendations, lab sessions, and reports. Help technicians review and finish staged PDFs and then open the finished session in history.
- Simplify portal navigation, improve sign-in and recovery guidance, and add searchable filters to the admin facility registry.
- Patch Next.js and its lint configuration to 16.4.6 and use Webpack for the production build.

## 1.1.2

- Move finished lab sessions to **Previously assigned diagnostic tests**, where technicians can reopen and manage published reports. Paginate finished and unfinished sessions independently.

## 1.1.1

- Show **Finish lab session** as soon as a technician uploads a draft PDF and when they reopen a session with a draft. Finishing publishes the report to the patient.

## 1.1.0

- New and existing doctors can set up their own Citizen profile from the Professional Portal using their existing account and NID. Setup is available while a professional application is under review.
- Resume active Citizen and Professional sessions from the home page. Signing out of one portal leaves the other portal's session active.
- Add password visibility controls to Citizen registration and Professional applications.
- Update `dnspython` to 2.9.2 to address CVE-2026-128089.

## 1.0.1

- Start a browser session when citizen or professional registration succeeds. Renew active sessions in the same browser profile and synchronize sign-out across tabs.
- Show pagination only when lists span multiple pages. Keep older records accessible in long histories and search results.
- Add private inboxes with unread counts for citizens, professionals, and admins. Deliver medicine and appointment reminders in-app and surface appointment, diagnostic, and professional verification updates.

## 1.0.0

- First release to carry a semantic version across the API and frontend.
- The release workflow verifies the running API version on the staged deployment and the production domain. Its summary records the version and exact Git commit.

The preceding production release is commit `d60c172`, with diagnostic lab sessions and PDF reports at database migration `0033_diagnostic_sessions`.
