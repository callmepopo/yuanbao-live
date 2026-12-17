const MAX_CONTENT_LENGTH = 200;
const MAX_CONTACT_LENGTH = 50;

function createFeedbackOverlayElement() {
  const overlay = document.createElement('div');
  overlay.id = 'feedbackOverlay';
  overlay.className = 'modal-overlay hidden';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'feedbackTitle');

  const sheet = document.createElement('div');
  sheet.className = 'feedback-sheet';

  const header = document.createElement('div');
  header.className = 'rules-modal-header';

  const titleWrap = document.createElement('div');
  const eyebrow = document.createElement('span');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = '意见建议';
  const title = document.createElement('h2');
  title.id = 'feedbackTitle';
  title.textContent = '帮助我们越做越好';
  titleWrap.append(eyebrow, title);

  const closeButton = document.createElement('button');
  closeButton.id = 'closeFeedbackButton';
  closeButton.className = 'icon-modal-close';
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', '关闭');
  closeButton.textContent = '×';

  header.append(titleWrap, closeButton);

  const body = document.createElement('div');
  body.className = 'feedback-modal-body';

  const form = document.createElement('form');
  form.id = 'feedbackForm';
  form.className = 'feedback-form';
  form.noValidate = true;

  // Content field
  const contentField = document.createElement('div');
  contentField.className = 'feedback-field';
  const contentLabelRow = document.createElement('div');
  contentLabelRow.className = 'feedback-label-row';
  const contentLabel = document.createElement('label');
  contentLabel.htmlFor = 'feedbackContent';
  contentLabel.textContent = '您的建议';
  const contentCount = document.createElement('span');
  contentCount.id = 'feedbackContentCount';
  contentCount.className = 'feedback-counter';
  contentCount.textContent = `0 / ${MAX_CONTENT_LENGTH}`;
  contentLabelRow.append(contentLabel, contentCount);

  const contentInput = document.createElement('textarea');
  contentInput.id = 'feedbackContent';
  contentInput.name = 'content';
  contentInput.rows = 3;
  contentInput.maxLength = MAX_CONTENT_LENGTH;
  contentInput.required = true;
  contentInput.placeholder = '写下您的想法或建议。请勿在这里填写姓名、电话、微信号等个人信息。';
  contentField.append(contentLabelRow, contentInput);

  // Contact field
  const contactField = document.createElement('div');
  contactField.className = 'feedback-field';
  const contactLabelRow = document.createElement('div');
  contactLabelRow.className = 'feedback-label-row';
  const contactLabel = document.createElement('label');
  contactLabel.htmlFor = 'feedbackContact';
  contactLabel.textContent = '联系方式（选填）';
  const contactCount = document.createElement('span');
  contactCount.id = 'feedbackContactCount';
  contactCount.className = 'feedback-counter';
  contactCount.textContent = `0 / ${MAX_CONTACT_LENGTH}`;
  contactLabelRow.append(contactLabel, contactCount);

  const contactInput = document.createElement('input');
  contactInput.id = 'feedbackContact';
  contactInput.name = 'contact';
  contactInput.type = 'text';
  contactInput.maxLength = MAX_CONTACT_LENGTH;
  contactInput.autocomplete = 'off';
  contactInput.placeholder = '需要回复时可留称呼、手机号或微信号';
  contactField.append(contactLabelRow, contactInput);

  const notice = document.createElement('div');
  notice.id = 'feedbackNotice';
  notice.className = 'feedback-notice hidden';
  notice.setAttribute('role', 'status');

  const submitRow = document.createElement('div');
  submitRow.className = 'feedback-submit-row';
  const hint = document.createElement('span');
  hint.className = 'feedback-privacy-hint';
  hint.textContent = '建议不会公开展示，仅维护人员可见；联系方式只用于回复您。';
  const submitButton = document.createElement('button');
  submitButton.id = 'submitFeedbackButton';
  submitButton.className = 'primary-btn feedback-submit-btn';
  submitButton.type = 'submit';
  submitButton.textContent = '提交建议';
  submitRow.append(hint, submitButton);

  form.append(contentField, contactField, notice, submitRow);

  body.append(form);
  sheet.append(header, body);
  overlay.append(sheet);
  document.body.append(overlay);

  return {
    overlay,
    closeButton,
    form,
    contentInput,
    contactInput,
    contentCount,
    contactCount,
    notice,
    submitButton,
  };
}

export function initFeedbackModal({ triggerButton, onStateChange } = {}) {
  const refs = createFeedbackOverlayElement();
  let isSubmitting = false;

  function isOpen() {
    return !refs.overlay.classList.contains('hidden');
  }

  function showNotice(message, type = 'info') {
    refs.notice.textContent = message;
    refs.notice.className = `feedback-notice ${type}`;
  }

  function clearNotice() {
    refs.notice.textContent = '';
    refs.notice.className = 'feedback-notice hidden';
  }

  function updateCounters() {
    const contentLen = Array.from(refs.contentInput.value).length;
    refs.contentCount.textContent = `${contentLen} / ${MAX_CONTENT_LENGTH}`;
    refs.contentCount.classList.toggle('limit', contentLen >= MAX_CONTENT_LENGTH);

    const contactLen = Array.from(refs.contactInput.value).length;
    refs.contactCount.textContent = `${contactLen} / ${MAX_CONTACT_LENGTH}`;
    refs.contactCount.classList.toggle('limit', contactLen >= MAX_CONTACT_LENGTH);
  }

  function open() {
    clearNotice();
    updateCounters();
    refs.overlay.classList.remove('hidden');
    triggerButton?.setAttribute('aria-expanded', 'true');
    onStateChange?.(true);
    refs.contentInput.focus();
  }

  function close() {
    if (!isOpen()) {
      return;
    }
    refs.overlay.classList.add('hidden');
    triggerButton?.setAttribute('aria-expanded', 'false');
    onStateChange?.(false);
    triggerButton?.focus();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const content = refs.contentInput.value.trim();
    const contact = refs.contactInput.value.trim();

    if (!content) {
      showNotice('请先填写您的建议内容', 'error');
      refs.contentInput.focus();
      return;
    }
    if (Array.from(content).length > MAX_CONTENT_LENGTH) {
      showNotice(`建议内容最多 ${MAX_CONTENT_LENGTH} 字`, 'error');
      refs.contentInput.focus();
      return;
    }
    if (Array.from(contact).length > MAX_CONTACT_LENGTH) {
      showNotice(`联系方式最多 ${MAX_CONTACT_LENGTH} 字`, 'error');
      refs.contactInput.focus();
      return;
    }

    isSubmitting = true;
    clearNotice();
    refs.submitButton.disabled = true;
    refs.submitButton.textContent = '提交中…';

    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, contact }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || '提交失败，请稍后重试');
      }

      refs.contentInput.value = '';
      refs.contactInput.value = '';
      updateCounters();
      showNotice('提交成功，感谢反馈', 'success');
    } catch (error) {
      showNotice(error.message || '提交失败，请稍后重试', 'error');
    } finally {
      isSubmitting = false;
      refs.submitButton.disabled = false;
      refs.submitButton.textContent = '提交建议';
    }
  }

  triggerButton?.addEventListener('click', open);
  refs.closeButton.addEventListener('click', close);
  refs.overlay.addEventListener('click', (event) => {
    if (event.target === refs.overlay) {
      close();
    }
  });
  refs.contentInput.addEventListener('input', updateCounters);
  refs.contactInput.addEventListener('input', updateCounters);
  refs.form.addEventListener('submit', handleSubmit);

  updateCounters();

  return { open, close, isOpen };
}
