import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REPORTS_ON, REPORT_FORM, netlifyReports, reportBody } from '../src/report';

describe('the report about a question', () => {
  it('is posted URL-encoded with the form name Netlify Forms looks for, and at most 500 characters of text', () => {
    const body = new URLSearchParams(reportBody({ question: 'v1:spellChord:C:5', text: `Keys & "notes"${'x'.repeat(600)}`, build: 'abc1234' }));
    expect(body.get('form-name')).toBe(REPORT_FORM);
    expect(body.get('question')).toBe('v1:spellChord:C:5');
    expect(body.get('text')).toHaveLength(500);
    expect(body.get('text')?.startsWith('Keys & "notes"')).toBe(true);
    expect(body.get('build')).toBe('abc1234');
  });

  it('matches the hidden copy of the form in index.html, field for field', () => {
    const html = readFileSync('index.html', 'utf8');
    const form = /<form name="([^"]+)" data-netlify="true" hidden>([\s\S]*?)<\/form>/.exec(html);
    expect(form?.[1]).toBe(REPORT_FORM);
    const names = [...(form?.[2] ?? '').matchAll(/name="([^"]+)"/g)].map((match) => match[1]).sort();
    expect(names).toEqual([...new URLSearchParams(reportBody({ question: '', text: '', build: '' })).keys()].sort());
  });

  it('posts to the folder the page is in, and says when the post failed', async () => {
    const posts: [string, RequestInit][] = [];
    const send = netlifyReports((url, init) => {
      posts.push([url, init]);
      return Promise.reject(new Error('offline'));
    }, 'local');
    expect(await send(null, 'Odd')).toBe(false);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.[0]).toBe('./');
    expect(posts[0]?.[1].method).toBe('POST');
    expect(new URLSearchParams(String(posts[0]?.[1].body)).get('question')).toBe('');
  });

  it('went when the site took it, or in the app when the site was reached, and not when the site refused it', async () => {
    const answers = (answer: { ok: boolean; type: ResponseType }) => netlifyReports(() => Promise.resolve(answer), 'local')('v1:x', 'Odd');
    expect(await answers({ ok: true, type: 'basic' })).toBe(true);
    // What the app's own post gets back can't be read.
    expect(await answers({ ok: false, type: 'opaque' })).toBe(true);
    expect(await answers({ ok: false, type: 'basic' })).toBe(false);
  });

  it('is on now that the site takes the form, which DESIGN.md records, and every screen gets it through the one switch', () => {
    expect(REPORTS_ON).toBe(true);
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toContain('...(REPORTS_ON ? { report } : {})');
  });
});
