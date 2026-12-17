import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  FeedbackStore,
  MAX_FEEDBACK_CONTACT_LENGTH,
  MAX_FEEDBACK_CONTENT_LENGTH,
  formatFeedbackDate,
  maskContact,
  maskFeedbackContent,
} from '../src/feedback-store.js';

test('maskContact masks phone, email, handles, and empty contacts safely', () => {
  assert.equal(maskContact(''), '匿名热心用户');
  assert.equal(maskContact('   '), '匿名热心用户');
  assert.equal(maskContact('138' + '00000000'), '138****0000');
  assert.equal(maskContact(['138', '0000', '0000'].join('-')), '138****0000');
  assert.equal(maskContact(['demo', 'example.invalid'].join('@')), 'de***@example.invalid');
  assert.equal(maskContact('a@example.invalid'), 'a***@example.invalid');
  assert.equal(maskContact('王'), '王***');
  assert.equal(maskContact('李四'), '李*');
  assert.equal(maskContact('wx1234'), 'w***4');
  assert.equal(maskContact('wechat_demo88'), 'we****88');
});

test('FeedbackStore enforces length limits, persists to disk, and never leaks raw contact publicly', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuanbao-feedback-'));
  const filePath = path.join(tempDir, 'feedback.jsonl');

  try {
    let clock = Date.parse('2026-12-17T07:15:00Z');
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

    const first = store.add({
      content: '切福果很好玩，希望能加个排行榜播报！',
      contact: '138' + '00000000',
    });
    assert.equal(first.author, '138****0000');
    assert.equal(first.date, '2026-12-17');
    assert.equal('contact' in first, false);

    clock += 60_000;
    const second = store.add({
      content: '音乐很喜庆',
      contact: '',
    });
    assert.equal(second.author, '匿名热心用户');

    // Reload from disk to verify persistence across restarts
    const reloaded = new FeedbackStore({ filePath });
    const list = reloaded.listPublic(10);
    assert.equal(list.total, 2);
    assert.equal(list.items.length, 2);
    assert.equal(list.items[0].content, '音乐很喜庆');
    assert.equal(list.items[0].author, '匿名热心用户');
    assert.equal(list.items[1].content, '切福果很好玩，希望能加个排行榜播报！');
    assert.equal(list.items[1].author, '138****0000');
    assert.equal(
      JSON.stringify(list).includes('138' + '00000000'),
      false,
      'public list must never contain unmasked contact',
    );
    assert.equal(formatFeedbackDate(Date.parse('2026-12-17T16:30:00Z')), '2026-12-18');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('public feedback masks common contact formats in new and existing messages', () => {
  const store = new FeedbackStore({ filePath: null });
  const content = '联系 demo@example.invalid，手机 １３８-００００-００００，微信号：tester_123，备用 guest_456';
  const contact = 'guest_456';
  const submitted = store.add({ content, contact });
  store.entries.push({ id: 'legacy', content, contact, createdAt: Date.now() });
  for (const entry of [submitted, ...store.listPublic().items]) {
    assert.doesNotMatch(entry.content, /demo@|１３８|138|tester_123|guest_456/);
    assert.match(entry.content, /邮箱已隐藏/);
    assert.match(entry.content, /号码已隐藏/);
    assert.match(entry.content, /账号已隐藏/);
    assert.ok(!('contact' in entry));
  }
  assert.equal(maskFeedbackContent('建议每轮 30 秒，50 人同场'), '建议每轮 30 秒，50 人同场');
});
