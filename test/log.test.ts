import { describe, expect, it } from 'vitest';
import { errText, redact } from '../src/util/log';

describe('logs without personal data', () => {
  it('removes emails and account IDs, keeps the rest', () => {
    const s = redact('User 557058:00000000-0000-4000-8000-000000000001 (someone@example.com) and 000000000000000000000abc failed on matter 01JMATTERTEST0000000000000');
    expect(s).toBe('User [account] ([email]) and [account] failed on matter 01JMATTERTEST0000000000000');
  });
  it('leaves hashes alone and keeps error lines short', () => {
    const hash = 'a'.repeat(64);
    expect(redact(`seal ${hash}`)).toBe(`seal ${hash}`);
    expect(errText(new Error('x'.repeat(1000)))).toHaveLength(300);
    expect(errText({ status: 403, who: 'someone@example.com' })).toBe('{"status":403,"who":"[email]"}');
  });
});
