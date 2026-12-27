document.getElementById('refresh').addEventListener('click', async () => {
  const out = document.getElementById('out');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.sendMessage(tab.id, 'refresh');
    window.close(); // התוצאה מוצגת בפורום עצמו
  } catch (e) {
    out.textContent = 'צריך לעמוד על לשונית של פורום אוצריא, ולרענן אותה פעם אחת אחרי ההתקנה.';
  }
});
