# Employee Photograph Submission Guide — training materials

Generic and permanent: it is not tied to any one event or campaign, and contains no campaign dates, limits, links or QR codes.

| Item | Location |
|---|---|
| Web guide | `/employee-guide` (`frontend/src/guide/GuideApp.jsx`, `css/employee-guide.css`); anchors `#step-1` … `#step-12`, `#faq` |
| Editable deck | `SLIC_General_Employee_Photograph_Submission_Guide.pptx` |
| PDF (exported from the deck by PowerPoint) | `SLIC_General_Employee_Photograph_Submission_Guide.pdf`, also served at `/guides/employee/…pdf` (Download PDF Guide) |
| Guide images (WebP) | `frontend/public/guides/employee/` |
| Annotated screenshots (PNG) | `screenshots/` — `*-desktop.png` / `*-mobile.png`, one highlighted control with a numbered callout each |

## Where employees find it
- Employee dashboard: the **How to upload photos** help card (opens a new tab).
- Upload screen header: compact **How to upload photos** button (new tab).
- Photo editor: "How to enhance / crop photographs" links to `#step-8` / `#step-9` (new tab, desktop).
- Sign-in page and the mobile **More** sheet.

Opening the guide never navigates the upload tab, so selected photographs and edits are kept.

## Screenshots
Captured from a scratch copy of the data with fictitious demo employees (no real employee data), covering per-employee,
branch-shared and department-shared allowances, an internal competition with categories, the crop editor, the upload
confirmation and a completed allowance. To refresh: run the portal against scratch data, recapture, re-export the PDF from
the deck and copy it to `frontend/public/guides/employee/`.

The previous campaign-specific kit remains in `docs/training/65th-anniversary/` for reference; its web assets were retired.
