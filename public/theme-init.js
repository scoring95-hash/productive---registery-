(function () {
  try {
    var raw = localStorage.getItem('productive_registry_state_v2');
    var chosen = 'calm';
    if (raw) {
      var parsed = JSON.parse(raw);
      var preset = parsed && parsed.settings && parsed.settings.designPreset;
      if (preset !== 'simple-mono-v7') {
        chosen = 'calm';
      } else {
        var t = parsed && parsed.settings && parsed.settings.theme;
        if (t === 'dark') t = 'night';
        if (t === 'light') t = 'paper';
        if (t === 'harbor') t = 'cyan';
        if (t === 'parchment') t = 'magenta';
        if (t === 'sage') t = 'lime';
        var valid = ['calm', 'paper', 'night', 'cyan', 'magenta', 'lime'];
        chosen = valid.indexOf(t) >= 0 ? t : 'calm';
      }
    }
    document.documentElement.setAttribute('data-theme', chosen);
    if (chosen === 'night') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    var metaColor = {
      calm: '#EBEBED',
      paper: '#F7F7F8',
      night: '#111113',
      cyan: '#ECEFF3',
      magenta: '#EFEEF2',
      lime: '#ECF0EE',
    };
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && metaColor[chosen]) meta.setAttribute('content', metaColor[chosen]);
  } catch (e) {}
})();
