# SLIC General Galleries — business UAT checklist

**How to use:** sign in on the UAT site with the test account given to you (password `Test@2026`). When a one-time code is
asked for, the code is shown on the screen in a box marked "Development" — no real e-mail or SMS is sent. For each line,
write **Pass** or **Fail**, add remarks, and if it failed, the issue number you raised.

UAT site: ____________________ Tester: ____________________ Date: ____________

Test accounts: **000101** System Administrator · **000103** Manager + Reviewer · **000102** Reviewer (also an employee) ·
**000201** Employee only.

## A. Marketing and HR administrators (account 000101 or 000103)

| # | Test scenario | Expected result | Pass / Fail | Tester remarks | Issue ref. |
|---|---|---|---|---|---|
| A1 | Admin → Events → Create Event; fill name, dates, description; Continue through the 3 steps; Create | Event is created as a draft; a QR code window opens | | | |
| A2 | Event → Appearance: choose a theme or colours, change the small heading; Save changes | Preview changes immediately; after publishing, the public event page shows the new look | | | |
| A3 | Event → Settings: set the submission opening and closing date / time; Save | Status shows Upcoming / Open / Closed correctly; closing before opening is refused | | | |
| A4 | Settings → Participants: choose regions / branches / departments | Only eligible employees see the event in the Employee portal | | | |
| A5 | Settings → Upload limits: e.g. 5 per employee or per branch | Employees cannot submit more than the limit; the portal shows the remaining allowance | | | |
| A6 | Settings → Approval team: add reviewers, choose "all reviewers" | Each assigned reviewer must approve before a photo is approved | | | |
| A7 | Overview → Download QR Code (PNG and SVG, with and without caption); Copy link | Files download; scanning the QR opens the event's upload page | | | |
| A8 | Upload Media: choose the event, choose a branch (and department), add photos | No employee has to be chosen; photos appear as Pending, recorded as an administrative upload | | | |
| A9 | Upload Media: Auto Enhance All; open a photo, change sliders, Before / After, Save Changes | Red "Enhanced" badge appears; the photo keeps its full size | | | |
| A10 | Approvals → Event Approvals → Review photos: approve one, reject one with a reason | Approved photo appears in the gallery after publishing; rejected photo shows the reason in the employee's My Entries | | | |
| A11 | Event menu → Publish; then Unpublish | Event appears on / disappears from the public website | | | |
| A12 | Event menu → Archive; then Restore from archive | Archived: gone from the website and QR shows "no longer available"; Restore: back as unpublished, nothing lost | | | |
| A13 | Website Content → Home Page: add / reorder slides, choose photos, upload a promotional image, Publish changes | The home page slider shows the changes | | | |

## B. Competition administrators (account 000101)

| # | Test scenario | Expected result | Pass / Fail | Tester remarks | Issue ref. |
|---|---|---|---|---|---|
| B1 | Create an Open Competition with the wizard | Created as a draft with its own submission link and QR code | | | |
| B2 | Create an Internal Competition with the wizard | Appears under Internal Competitions | | | |
| B3 | Settings → Upload categories: add categories (e.g. age groups) | Participants choose a category when entering | | | |
| B4 | Set a limit per category (e.g. 1 entry) | A second entry in the same category is refused | | | |
| B5 | Settings → Approval: set 2 approval levels | An entry needs both levels before it is approved | | | |
| B6 | Settings → Judging: 2 selection rounds + a scoring round with criteria | The Judging tab shows the rounds in order | | | |
| B7 | Assign different judges to each round | Only assigned judges can vote in that round | | | |
| B8 | Entries: approve the submitted entries | Approved entries become eligible for judging | | | |
| B9 | Judging: close each round when judges are done | Only advanced entries reach the next round; scores and averages are shown | | | |
| B10 | Final Winners: give awards, ranks, order, featured; Confirm final results | Results are confirmed; winners can't be changed unless reopened (with a reason) | | | |
| B11 | Publish results; check the public competition page; Hide results | Winners appear and disappear on the website; judges' scores and remarks are never shown publicly | | | |

## C. Reviewers and judges (accounts 000102, 000103)

| # | Test scenario | Expected result | Pass / Fail | Tester remarks | Issue ref. |
|---|---|---|---|---|---|
| C1 | Sign in to the Admin portal | Only the pages the role allows are shown | | | |
| C2 | Open an assigned approval queue; review photos full screen (keyboard: A approve, R reject) | Decisions save and the queue moves on | | | |
| C3 | Reject with a reason / remark | The reason is kept in the review history | | | |
| C4 | Judging round: Shortlist / Not shortlisted for each entry | Votes are saved; the same vote twice is refused | | | |
| C5 | Scoring round: enter marks, Save draft, then Submit score | Draft is not counted; submitted score counts in the average | | | |
| C6 | Finish all assigned entries | "Completed" count for the judge increases | | | |
| C7 | Try a round you are not assigned to; try Settings / Publish | View only; restricted actions are not available | | | |

## D. Employees (account 000201 or 000102)

| # | Test scenario | Expected result | Pass / Fail | Tester remarks | Issue ref. |
|---|---|---|---|---|---|
| D1 | Open the Employee portal and sign in (password, or "Sign in with OTP") | Dashboard with your name and branch | | | |
| D2 | Events: browse Active / Upcoming / Completed | Only events open to you are listed | | | |
| D3 | Scan or open an event QR link while signed out | Sign-in page shows the event; after sign-in you land on its upload page | | | |
| D4 | Upload Photos: add several photos | Photos are prepared and automatically enhanced (red badge) | | | |
| D5 | Tap a photo: adjust it in the editor; Save Changes | Changes kept; Before / After works | | | |
| D6 | Add captions; Submit | "Thank you" screen with a reference number | | | |
| D7 | My Submissions | Photos show Pending, later Approved / Rejected (with reason) | | | |
| D8 | Competition Entry: enter an internal competition in a category | Entry submitted; category allowance shown | | | |
| D9 | Try to submit more than your allowance | Submission is blocked with a clear message | | | |
| D10 | On a phone: bottom menu, Upload button, profile | Everything fits the screen and works | | | |

## E. Public participants (no account)

| # | Test scenario | Expected result | Pass / Fail | Tester remarks | Issue ref. |
|---|---|---|---|---|---|
| E1 | Open an open-competition link or QR code | Competition page with the entry form | | | |
| E2 | Enter the participant's details (child's name, age, guardian, mobile) | Category for the age is shown; missing details are highlighted | | | |
| E3 | Answer the security question; Send verification code | Code screen opens | | | |
| E4 | Enter the code shown in the "Development code" box | "Verified", then the upload step | | | |
| E5 | Choose the category; add the photo / artwork | Photo shown; editor available where the competition allows it | | | |
| E6 | Tick the consent boxes; Submit Entry | Confirmation with a reference number | | | |
| E7 | "Enter another participant" with the same mobile number (another child) | No new code needed; the second child can enter in their own category | | | |
| E8 | Try to enter the same child again in the same category | Refused (limit reached) | | | |

## F. Public website visitors

| # | Test scenario | Expected result | Pass / Fail | Tester remarks | Issue ref. |
|---|---|---|---|---|---|
| F1 | Home page | Collage slider moves through events / competitions | | | |
| F2 | Events: filters, search, open an event | Event gallery with its own look | | | |
| F3 | Gallery | Photos load as you scroll | | | |
| F4 | Branch Explorer: map and region list | Selecting a region / branch shows its photos | | | |
| F5 | Region and branch filters | Only matching photos are shown | | | |
| F6 | Open Competitions / Internal Competitions | Competitions are listed with their slides | | | |
| F7 | A competition with published results | Winners gallery with awards | | | |
| F8 | On a phone: menu, search, filters | Works without sideways scrolling | | | |
| F9 | Click a photo | Full-screen viewer; next / previous; close | | | |
| F10 | Pending or rejected photos | Never visible on the website | | | |
