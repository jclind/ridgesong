/**
 * Where a learner's report about a question goes: Netlify Forms, posted from the page.
 *
 * Netlify finds a form by reading the built HTML, so `index.html` holds a hidden copy of
 * this one with the same name and fields. The site has to have form detection turned on,
 * and until it does a post is dropped. So the flag on the answer sheet is off in a
 * production build until `REPORTS_ON` is set, in the same pull request as the setting.
 * DESIGN.md has the decision.
 */

/** True once the site takes the form. While false, a production build shows no flag. */
export const REPORTS_ON = false;

/** The form's name and fields, as the hidden copy in `index.html` has them. */
export const REPORT_FORM = 'question-report';

export interface ReportFields {
  /** The question's ID, or empty for a sample question. */
  readonly question: string;
  /** What the learner wrote. */
  readonly text: string;
  /** The short commit the page was built from. */
  readonly build: string;
}

/** The body Netlify Forms takes: URL-encoded, with the form's name in it. */
export function reportBody(fields: ReportFields): string {
  return new URLSearchParams({ 'form-name': REPORT_FORM, question: fields.question, text: fields.text.slice(0, 500), build: fields.build }).toString();
}

/**
 * A sender that posts each report to the page's own folder and forgets it. A report that
 * fails to send is lost: the learner was thanked either way, and nothing waits on it.
 */
export function netlifyReports(post: (url: string, init: RequestInit) => Promise<unknown>, build: string): (question: string | null, text: string) => void {
  return (question, text) => {
    void post('./', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: reportBody({ question: question ?? '', text, build }) }).catch(() => {});
  };
}
