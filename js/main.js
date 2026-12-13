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
    speed: document.getElementById('speed'),
    speedLabel: document.getElementById('speedLabel'),
    plant: document.getElementById('countPlant'),
    herbivore: document.getElementById('countHerbivore'),
    predator: document.getElementById('countPredator'),
    step: document.getElementById('stepCount'),
  };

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
  ui.speed.addEventListener('input', function () {
    speed = Number(ui.speed.value);
    ui.speedLabel.textContent = '×' + speed;
  });

  function draw() {
    renderWorld(fieldCtx, world);
    renderChart(chartCtx, world.history, chart.width, chart.height);
    var c = Simulation.counts(world);
    ui.plant.textContent = c.plant;
    ui.herbivore.textContent = c.herbivore;
    ui.predator.textContent = c.predator;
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
