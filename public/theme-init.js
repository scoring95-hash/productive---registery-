(function () {
  try {
    var raw = localStorage.getItem('productive_registry_state_v2');
    var chosen = 'night';
    if (raw) {
      var parsed = JSON.parse(raw);
      var preset = parsed && parsed.settings && parsed.settings.designPreset;
      if (preset !== 'obsidian-atelier-v8') {
        chosen = 'night';
      } else {
        var t = parsed && parsed.settings && parsed.settings.theme;
        if (t === 'dark') t = 'night';
        if (t === 'light') t = 'paper';
        if (t === 'harbor') t = 'cyan';
        if (t === 'parchment') t = 'magenta';
        if (t === 'sage') t = 'lime';
        var valid = ['calm', 'paper', 'night', 'cyan', 'magenta', 'lime'];
        chosen = valid.indexOf(t) >= 0 ? t : 'night';
      }
    }
    document.documentElement.setAttribute('data-theme', chosen);
    if (chosen === 'night' || chosen === 'magenta' || chosen === 'lime') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    var metaColor = {
      night: '#0A0B0D',
      calm: '#F4F3EF',
      paper: '#F7F2EA',
      cyan: '#F2EDE6',
      magenta: '#0A0F17',
      lime: '#09110D',
    };
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && metaColor[chosen]) meta.setAttribute('content', metaColor[chosen]);
  } catch (e) {}
})();
