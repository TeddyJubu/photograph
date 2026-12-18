// Applies the saved or OS theme before first paint so dark users never see a
// light flash. Mirrors src/ui/Appearance.tsx.
(function () {
  try {
    var saved = localStorage.getItem('photograph.theme');
    var theme = saved === 'light' || saved === 'dark'
      ? saved
      : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#111110' : '#eeede9');
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
  }
})();
