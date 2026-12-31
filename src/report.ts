/**
 * Where a learner's report about a question goes: Netlify Forms, posted from the page.
 *
 * Netlify finds a form by reading the built HTML, so `index.html` holds a hidden copy of
 * this one with the same name and fields. The site has to have form detection turned on,
 * and without it a post is dropped. It was turned on at release, with `REPORTS_ON`.
 * DESIGN.md has the decision.
 */

/** True since the site takes the form. Set it false and no build shows a flag. */
export const REPORTS_ON = true;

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

/** How long a report may take to go, in ms, before the learner is told it didn't. */
const TAKES = 15_000;

/**
 * A sender that posts each report to the page's own folder, or to `to`, and says whether it went.
 * From the app the site's answer can't be read, so there it says only that the site was reached.
 */
export function netlifyReports(post: (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'type'>>, build: string, to = './'): (question: string | null, text: string) => Promise<boolean> {
  return async (question, text) => {
    try {
      const answer = await post(to, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: reportBody({ question: question ?? '', text, build }), signal: AbortSignal.timeout(TAKES) });
      return answer.ok || answer.type === 'opaque';
    } catch {
      return false;
    }
  };
}
