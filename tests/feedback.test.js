import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  FeedbackStore,
  MAX_FEEDBACK_CONTACT_LENGTH,
  MAX_FEEDBACK_CONTENT_LENGTH,
  maskFeedbackContent,
} from '../src/feedback-store.js';

test('FeedbackStore enforces length limits, persists to disk and answers without echoing the suggestion', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuanbao-feedback-'));
  const filePath = path.join(tempDir, 'feedback.jsonl');

  try {
    const clock = Date.parse('2026-12-17T07:15:00Z');
    const store = new FeedbackStore({ filePath, now: () => clock });

    assert.throws(() => store.add({ content: '   ' }), /请先填写/);
    assert.throws(
      () => store.add({ content: '好'.repeat(MAX_FEEDBACK_CONTENT_LENGTH + 1) }),
      /最多 200 字/,
    );
    assert.throws(
      () =>
        store.add({
          content: '很好玩',
          contact: 'a'.repeat(MAX_FEEDBACK_CONTACT_LENGTH + 1),
        }),
      /最多 50 字/,
    );

    const phone = '138' + '00000000';
    const result = store.add({ content: '切福果很好玩', contact: phone });
    assert.deepEqual(Object.keys(result).sort(), ['createdAt', 'id']);
    store.add({ content: '音乐很喜庆' });

    // Maintainers read the file directly: the optional contact stays usable.
    const lines = fs.readFileSync(filePath, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(lines.length, 2);
    assert.equal(lines[0].content, '切福果很好玩');
    assert.equal(lines[0].contact, phone);
    assert.equal(lines[1].contact, '');

    const reloaded = new FeedbackStore({ filePath });
    assert.equal(reloaded.entries.length, 2);
    assert.equal('listPublic' in reloaded, false, 'suggestions have no public listing');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('numbers and accounts typed into the suggestion text are hidden before storage', () => {
  const store = new FeedbackStore({ filePath: null });
  const content = '联系 demo@example.invalid，手机 １３８-００００-００００，微信号：tester_123，备用 guest_456';
  store.add({ content, contact: 'guest_456' });
  const stored = store.entries.at(-1);
  assert.doesNotMatch(stored.content, /demo@|１３８|138|tester_123|guest_456/);
  assert.match(stored.content, /邮箱已隐藏/);
  assert.match(stored.content, /号码已隐藏/);
  assert.match(stored.content, /账号已隐藏/);
  assert.equal(maskFeedbackContent('建议每轮 30 秒，50 人同场'), '建议每轮 30 秒，50 人同场');
});
