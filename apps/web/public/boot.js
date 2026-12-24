// Paints the chosen background before the app loads, so there is no flash of the wrong colour.
// A separate file (not inline) because the server's Content-Security-Policy blocks inline scripts.
try {
  var a = JSON.parse(localStorage.getItem('oa.appearance') || '{"mode":"system"}');
  var light = a.mode === 'light' || (a.mode === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.style.background = light ? '#f3f3f6' : a.mode === 'black' ? '#000000' : '#0f1013';
} catch (e) {}
