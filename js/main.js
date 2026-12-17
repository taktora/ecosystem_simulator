// つなぎ役: ループ制御と UI 入力。ロジックは Simulation、描画は renderWorld / renderChart に任せる。
(function () {
  var field = document.getElementById('field');
  var chart = document.getElementById('chart');
  var fieldCtx = field.getContext('2d');
  var chartCtx = chart.getContext('2d');
  field.width = CONFIG.world.width;
  field.height = CONFIG.world.height;

  var ui = {
    toggle: document.getElementById('toggle'),
    reset: document.getElementById('reset'),
    download: document.getElementById('download'),
    speed: document.getElementById('speed'),
    speedLabel: document.getElementById('speedLabel'),
    stats: document.getElementById('stats'),
    step: document.getElementById('stepCount'),
  };

  var LABELS = {
    grass: '草', corpse: '死体', mouse: 'ネズミ', deer: 'シカ',
    boar: 'イノシシ', wolf: 'オオカミ', decomposer: '分解者',
  };
  var keys = Simulation.populationKeys(CONFIG);
  var countEls = {};
  keys.forEach(function (k) {
    var div = document.createElement('div');
    div.className = 'stat';
    div.innerHTML = '<span class="dot" style="background:' + COLORS[k] + '"></span>' + LABELS[k] + ' <b>0</b>';
    ui.stats.appendChild(div);
    countEls[k] = div.querySelector('b');
  });

  var world = Simulation.createWorld(CONFIG);
  var paused = false;
  var speed = 1; // 1フレームあたりのステップ数

  ui.toggle.addEventListener('click', function () {
    paused = !paused;
    ui.toggle.textContent = paused ? '再開' : '一時停止';
  });
  ui.reset.addEventListener('click', function () {
    world = Simulation.createWorld(CONFIG);
    draw();
  });
  // 個体数推移の全履歴を CSV で保存する。ファイル名にシードとステップ数を入れ、
  // 同じ条件を tools/run.js で再現できるようにする。
  ui.download.addEventListener('click', function () {
    var csv = Simulation.historyToCsv(world);
    var blob = new Blob([csv], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ecosystem_seed' + world.seed + '_step' + world.steps + '.csv';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); // ダウンロード開始前に破棄しないよう遅らせる
  });
  ui.speed.addEventListener('input', function () {
    speed = Number(ui.speed.value);
    ui.speedLabel.textContent = '×' + speed;
  });

  function draw() {
    renderWorld(fieldCtx, world);
    renderChart(chartCtx, world.history.slice(-CONFIG.history.chartPoints), keys, chart.width, chart.height);
    var c = Simulation.counts(world);
    keys.forEach(function (k) { countEls[k].textContent = c[k]; });
    ui.step.textContent = world.steps;
  }

  // 速度変更は「1フレームに何ステップ進めるか」で表現する。描画との同期が単純になるため。
  function frame() {
    if (!paused) {
      for (var i = 0; i < speed; i++) Simulation.step(world);
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
