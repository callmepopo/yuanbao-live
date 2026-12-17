import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RoomError } from './room-manager.js';

export const MAX_FEEDBACK_CONTENT_LENGTH = 200;
export const MAX_FEEDBACK_CONTACT_LENGTH = 50;
export const MAX_STORED_FEEDBACK_ITEMS = 2000;

function stripControlChars(value) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

export function normalizeFeedbackContent(raw) {
  const cleaned = stripControlChars(raw)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const length = Array.from(cleaned).length;

  if (length === 0) {
    throw new RoomError('请先填写您的建议内容', 'INVALID_FEEDBACK', 400);
  }
  if (length > MAX_FEEDBACK_CONTENT_LENGTH) {
    throw new RoomError(
      `建议内容最多 ${MAX_FEEDBACK_CONTENT_LENGTH} 字`,
      'FEEDBACK_TOO_LONG',
      400,
    );
  }

  return cleaned;
}

export function normalizeFeedbackContact(raw) {
  const cleaned = stripControlChars(raw).replace(/\s+/g, ' ').trim();
  const length = Array.from(cleaned).length;

  if (length > MAX_FEEDBACK_CONTACT_LENGTH) {
    throw new RoomError(
      `联系方式最多 ${MAX_FEEDBACK_CONTACT_LENGTH} 字`,
      'CONTACT_TOO_LONG',
      400,
    );
  }

  return cleaned;
}

function normalizeContactText(text) {
  return text
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[０-９Ａ-Ｚａ-ｚ＠．＋－＿]/g, (character) => character.normalize('NFKC'));
}

// Suggestions are never shown publicly, but numbers and accounts typed into the
// free text are still hidden before storage: only the optional contact field is
// kept as written, for maintainers who want to reply.
export function maskFeedbackContent(content, contact = '') {
  const supplied = normalizeContactText(contact).trim();
  let text = normalizeContactText(content);
  if (supplied.length >= 2) {
    text = text.replaceAll(supplied, '【联系方式已隐藏】');
  }
  return text
    .replace(/[\w.%+-]+\s*@\s*[\w-]+(?:\s*\.\s*[\w-]+)+/g, '【邮箱已隐藏】')
    .replace(/(?:微信号?|VX|WeChat|WX|QQ号?)\s*[:：是为]?\s*[a-z0-9_-]{4,}/gi, '【账号已隐藏】')
    .replace(/\+?\d(?:[\s()（）.·-]*\d){6,}[xX]?/g, '【号码已隐藏】');
}

export class FeedbackStore {
  constructor({
    filePath,
    maxItems = MAX_STORED_FEEDBACK_ITEMS,
    now = () => Date.now(),
  }) {
    this.filePath = filePath;
    this.maxItems = maxItems;
    this.now = now;
    this.entries = [];
    this.loadExisting();
  }

  loadExisting() {
    if (!this.filePath || !fs.existsSync(this.filePath)) {
      this.entries = [];
      return;
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const loaded = [];
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed.content === 'string' && parsed.content.trim()) {
            loaded.push({
              id: String(parsed.id || crypto.randomUUID()),
              content: parsed.content,
              contact: typeof parsed.contact === 'string' ? parsed.contact : '',
              createdAt: Number(parsed.createdAt) || Date.now(),
            });
          }
        } catch {
          // Skip malformed lines without breaking startup
        }
      }
      this.entries = loaded.slice(-this.maxItems);
    } catch {
      this.entries = [];
    }
  }

  add({ content, contact = '' }) {
    const cleanContent = normalizeFeedbackContent(content);
    const cleanContact = normalizeFeedbackContact(contact);
    const entry = {
      id: crypto.randomUUID(),
      content: maskFeedbackContent(cleanContent, cleanContact),
      contact: cleanContact,
      createdAt: this.now(),
    };

    if (this.filePath) {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      if (this.entries.length >= this.maxItems) {
        const nextEntries = [...this.entries.slice(-(this.maxItems - 1)), entry];
        const serialized = `${nextEntries.map((item) => JSON.stringify(item)).join('\n')}\n`;
        fs.writeFileSync(this.filePath, serialized, 'utf8');
        this.entries = nextEntries;
        return { id: entry.id, createdAt: entry.createdAt };
      }
      fs.appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8');
    }

    this.entries.push(entry);
    if (this.entries.length > this.maxItems) {
      this.entries = this.entries.slice(-this.maxItems);
    }
    return { id: entry.id, createdAt: entry.createdAt };
  }
}
