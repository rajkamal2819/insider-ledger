import { describe, expect, it } from 'vitest';
import { errText, redact } from '../src/util/log';

describe('logs without personal data', () => {
  it('removes emails and account IDs, keeps the rest', () => {
    const s = redact('User 712020:5b3f1c2d-0a1b-4c5d-8e9f-0123456789ab (someone@example.com) and 5b10ac8d82e05b22cc7d4ef5 failed on matter 01M8HS8T3KSBTXJCHD67W9ANJP');
    expect(s).toBe('User [account] ([email]) and [account] failed on matter 01M8HS8T3KSBTXJCHD67W9ANJP');
  });
  it('leaves hashes alone and keeps error lines short', () => {
    const hash = 'a'.repeat(64);
    expect(redact(`seal ${hash}`)).toBe(`seal ${hash}`);
    expect(errText(new Error('x'.repeat(1000)))).toHaveLength(300);
    expect(errText({ status: 403, who: 'someone@example.com' })).toBe('{"status":403,"who":"[email]"}');
  });
});
