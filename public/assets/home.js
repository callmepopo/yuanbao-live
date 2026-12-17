import { initFeedbackModal } from './feedback-modal.js';

const openRulesButton = document.querySelector('#openRulesButton');
const closeRulesButton = document.querySelector('#closeRulesButton');
const rulesOverlay = document.querySelector('#rulesOverlay');
const openFeedbackButton = document.querySelector('#openFeedbackButton');

let feedbackModal = null;

function syncModalBodyClass() {
  const anyOpen =
    (rulesOverlay && !rulesOverlay.classList.contains('hidden')) ||
    Boolean(feedbackModal?.isOpen());
  document.body.classList.toggle('modal-open', Boolean(anyOpen));
}

function openRulesModal() {
  if (!rulesOverlay) {
    return;
  }
  rulesOverlay.classList.remove('hidden');
  openRulesButton?.setAttribute('aria-expanded', 'true');
  syncModalBodyClass();
  closeRulesButton?.focus();
}

function closeRulesModal() {
  if (!rulesOverlay || rulesOverlay.classList.contains('hidden')) {
    return;
  }
  rulesOverlay.classList.add('hidden');
  openRulesButton?.setAttribute('aria-expanded', 'false');
  syncModalBodyClass();
  openRulesButton?.focus();
}

feedbackModal = initFeedbackModal({
  triggerButton: openFeedbackButton,
  onStateChange: syncModalBodyClass,
});

openRulesButton?.addEventListener('click', openRulesModal);
closeRulesButton?.addEventListener('click', closeRulesModal);
rulesOverlay?.addEventListener('click', (event) => {
  if (event.target === rulesOverlay) {
    closeRulesModal();
  }
});

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') {
    return;
  }
  if (feedbackModal?.isOpen()) {
    feedbackModal.close();
  } else if (rulesOverlay && !rulesOverlay.classList.contains('hidden')) {
    closeRulesModal();
  }
});

if (window.location.hash === '#rules') {
  openRulesModal();
} else if (window.location.hash === '#feedback') {
  feedbackModal.open();
}
