// מעביר לדף את הלחיצה על "רענון הרשימה" בחלונית של התוסף
chrome.runtime.onMessage.addListener((m, from, reply) => {
  if (m !== 'refresh') return;
  document.dispatchEvent(new CustomEvent('otzaria-tag:refresh'));
  reply(true);
});
