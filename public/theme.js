// Applies the saved theme before first paint; Studio defaults to dark when no
// explicit choice was made. Mirrors src/ui/Appearance.tsx.
(function () {
  try {
    var saved = localStorage.getItem('photograph.theme');
    var theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
    document.documentElement.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#101112' : '#f3f4f5');
  } catch (error) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
