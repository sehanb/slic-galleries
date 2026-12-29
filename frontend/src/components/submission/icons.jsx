import { P } from '../../admin/icons.js';

/** the outline icons the static portal and submission pages used (ADM.ic — same set as the admin) */
export const Ico = ({ n, s = 18 }) => <svg className="ai" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: P[n] || '' }} />;
