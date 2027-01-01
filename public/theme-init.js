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
    var finish = localStorage.getItem('productive_registry_finish_v1');
    if (finish === 'porcelain' || finish === 'hairline' || finish === 'frosted') {
      document.documentElement.setAttribute('data-finish', finish);
    }
    var depth = localStorage.getItem('productive_registry_depth_v1');
    if (depth === 'sculpted' || depth === 'immersive' || depth === 'flat') {
      document.documentElement.setAttribute('data-depth', depth);
    } else {
      document.documentElement.setAttribute('data-depth', 'sculpted');
    }
    var metaColor = {
      calm: '#F6F4F0',
      paper: '#F8F3EC',
      night: '#0B0B0E',
      cyan: '#F4F7FA',
      magenta: '#F7F4F4',
      lime: '#F2F4F2',
    };
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && metaColor[chosen]) meta.setAttribute('content', metaColor[chosen]);
  } catch (e) {}
})();
