# 65th Anniversary — Employee Training Package

| Deliverable | Location |
|---|---|
| Editable presentation (16 slides) | `SLIC_General_65th_Anniversary_Employee_Guide.pptx` |
| Email-friendly PDF (exported from the PPTX by PowerPoint) | `SLIC_General_65th_Anniversary_Employee_Guide.pdf` (also served at `/guides/65th-anniversary/…pdf`) |
| Online guide (public, no sign-in) | `/employee-guide`: `frontend/src/guide/GuideApp.jsx`, `css/employee-guide.css` |
| Guide images (WebP) | `frontend/public/guides/65th-anniversary/` |
| Full-resolution screenshots (PNG) | `screenshots/` (`*-desktop.png` at 1440×900 or 1920×1080, `*-mobile.png` at 390×844 @2x with mobile emulation) |
| Email draft | `SLIC_General_65th_Anniversary_Email_Announcement.md` |
| QR code (**draft only**) | `DRAFT_qr-65th-anniversary-upload.png`. Encodes `https://galleries.slicgeneral.com/employee/upload?event=ann`; scan-tested. Not placed in the deck or the guide. |

## Where the screenshots come from

All screenshots are from the current React and .NET application. They were captured with headless Chrome on a **scratch copy** of the data and images, using a mock Employee Details service.

- **Demo identities (fictitious):** EPF 24581 "Dilani Jayasinghe" and EPF 24582, both in Digana branch.
- **Photographs:** the existing 65th Anniversary gallery photographs.
- **Real data:** nothing was written to the real data or images.
- **Password field:** shows masked placeholder characters only.
- **Development-only notice:** the "Development Mode" notice on the sign-in page is hidden in the captures. Production does not show it.

## Before distribution, confirm

1. **Production URLs.** `galleries.slicgeneral.com/employee`, `/employee-guide` and `/employee/upload?event=ann` are assumed.
   - Slides 3, 5, 8 and 16 carry an amber "DRAFT · confirm link" tag. Delete those shapes once the URLs are confirmed.
   - Slide 3 has a dashed placeholder named `QR_PLACEHOLDER` for the official QR code.
2. **Branch-shared allowance. The live event is NOT configured this way yet.**
   - The live `ann` event has empty participation settings. That means **20 photographs per employee**, not per branch.
   - The training (and the scratch copy used for the screenshots) assumes **20 per branch, shared**: audience "branches", limit unit "branch", maximum 20.
   - An administrator must set this in the event's Participation settings, or the training must change.
3. **Closing date.** The current event settings say 31 Jan 2027, 23:59. Confirm this.
4. **Support contact.** The materials say "contact your HR or ICT team", which is the wording the sign-in page already uses. Add a specific contact if one is approved.
5. **Guidelines.** Slide 12 uses the checklist from the brief. Replace it if official submission guidelines exist.
6. **QR code.** Once the URL is confirmed, regenerate or approve the QR code. Then:
   - Place it on slide 3.
   - Set `QR` in `GuideApp.jsx`.
   - Re-export the PDF and copy it to `frontend/public/guides/65th-anniversary/`.
