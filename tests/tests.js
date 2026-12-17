// 主要ロジックのテスト。DOM に依存しない部分だけを対象にする。
// 最小限の自作ランナー（外部テストフレームワークに依存しないため）。
var TESTS = [];
function test(name, fn) { TESTS.push({ name: name, fn: fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function assertEq(a, b, msg) {
  if (a !== b) throw new Error((msg || 'not equal') + ': expected ' + b + ', got ' + a);
}
function assertNear(a, b, eps, msg) {
  if (Math.abs(a - b) > eps) throw new Error((msg || 'not near') + ': expected ' + b + ', got ' + a);
}

// CONFIG を複製し、初期個体数を 0 にした空の世界を作る（各テストで必要な個体だけを置くため）
function testConfig(overrides) {
  var c = JSON.parse(JSON.stringify(CONFIG));
  c.initial = { plant: 0, herbivore: 0, predator: 0 };
  c.plant.spawnChance = 0; // 植物の自然発生を止めて結果を予測可能にする
  if (overrides) overrides(c);
  return c;
}
function emptyWorld(overrides, seed) {
  return Simulation.createWorld(testConfig(overrides), seed === undefined ? 1 : seed);
}

test('乱数: 同じシードなら同じ系列になる', function () {
  var a = createRandom(42), b = createRandom(42);
  for (var i = 0; i < 100; i++) assertEq(a(), b());
});

test('乱数: 値は [0, 1) に収まる', function () {
  var r = createRandom(7);
  for (var i = 0; i < 10000; i++) {
    var v = r();
    assert(v >= 0 && v < 1, 'out of range: ' + v);
  }
});

test('初期化: 設定どおりの個体数で生成される', function () {
  var w = Simulation.createWorld(CONFIG, 1);
  var c = Simulation.counts(w);
  assertEq(c.plant, CONFIG.initial.plant);
  assertEq(c.herbivore, CONFIG.initial.herbivore);
  assertEq(c.predator, CONFIG.initial.predator);
  assertEq(w.history.length, 1, '初期状態が履歴に記録される');
});

test('エネルギー: 時間経過で energyCost ずつ減る', function () {
  var w = emptyWorld();
  var h = Simulation.makeAnimal(w, 'herbivore', 100, 100, 30);
  w.herbivores.push(h);
  Simulation.step(w);
  assertNear(h.energy, 30 - w.config.herbivore.energyCost, 1e-9);
});

test('死亡: エネルギーが 0 になると除去される', function () {
  var w = emptyWorld();
  var cost = w.config.herbivore.energyCost;
  w.herbivores.push(Simulation.makeAnimal(w, 'herbivore', 100, 100, cost * 0.5));
  w.predators.push(Simulation.makeAnimal(w, 'predator', 300, 300, w.config.predator.energyCost));
  Simulation.step(w);
  assertEq(w.herbivores.length, 0, '草食動物');
  assertEq(w.predators.length, 0, 'ちょうど 0 になった捕食動物');
});

test('採食: 草食動物が近くの植物を食べてエネルギーを得る', function () {
  var w = emptyWorld();
  var h = Simulation.makeAnimal(w, 'herbivore', 100, 100, 30);
  w.herbivores.push(h);
  w.plants.push(Simulation.makePlant(w, 102, 100));
  Simulation.step(w);
  assertEq(w.plants.length, 0, '植物が消える');
  assertNear(h.energy, 30 + w.config.herbivore.gain - w.config.herbivore.energyCost, 1e-9);
});

test('採食: エネルギーは maxEnergy を超えない', function () {
  var w = emptyWorld(function (c) { c.herbivore.reproduceAt = 1000; });
  var max = w.config.herbivore.maxEnergy;
  var h = Simulation.makeAnimal(w, 'herbivore', 100, 100, max - 1);
  w.herbivores.push(h);
  w.plants.push(Simulation.makePlant(w, 101, 100));
  Simulation.step(w);
  assertNear(h.energy, max - w.config.herbivore.energyCost, 1e-9);
});

test('探索: 視界内の植物へ近づく / 視界外は無視する', function () {
  var w = emptyWorld();
  var h = Simulation.makeAnimal(w, 'herbivore', 100, 100, 30);
  w.herbivores.push(h);
  w.plants.push(Simulation.makePlant(w, 130, 100)); // 視界 50 以内、食べる距離の外
  Simulation.step(w);
  assertNear(h.x, 100 + w.config.herbivore.speed, 1e-9, 'x 方向へ speed だけ進む');
  assertNear(h.y, 100, 1e-9);
  assertEq(w.plants.length, 1);
});

test('探索: 最も近い対象を選ぶ', function () {
  var w = emptyWorld();
  var h = Simulation.makeAnimal(w, 'herbivore', 100, 100, 30);
  w.herbivores.push(h);
  w.plants.push(Simulation.makePlant(w, 140, 100));
  w.plants.push(Simulation.makePlant(w, 100, 80));
  Simulation.step(w);
  assert(h.y < 100 && Math.abs(h.x - 100) < 1e-9, '近い方 (上) へ動く');
});

test('捕食: 捕食動物が草食動物を食べ、食べられた個体は行動しない', function () {
  var w = emptyWorld();
  var p = Simulation.makeAnimal(w, 'predator', 100, 100, 50);
  var h = Simulation.makeAnimal(w, 'herbivore', 104, 100, 30);
  w.predators.push(p);
  w.herbivores.push(h);
  Simulation.step(w);
  assertEq(w.herbivores.length, 0);
  assertNear(p.energy, 50 + w.config.predator.gain - w.config.predator.energyCost, 1e-9);
});

test('捕食: 1体の獲物を2体の捕食者が同時に食べることはない', function () {
  var w = emptyWorld();
  var p1 = Simulation.makeAnimal(w, 'predator', 100, 100, 50);
  var p2 = Simulation.makeAnimal(w, 'predator', 108, 100, 50);
  w.predators.push(p1, p2);
  w.herbivores.push(Simulation.makeAnimal(w, 'herbivore', 104, 100, 30));
  Simulation.step(w);
  var gained = [p1, p2].filter(function (p) { return p.energy > 50; }).length;
  assertEq(gained, 1, 'エネルギーを得たのは1体だけ');
});

test('逃走: 近くに捕食動物がいれば、餌より逃走を優先する', function () {
  var w = emptyWorld();
  var h = Simulation.makeAnimal(w, 'herbivore', 200, 200, 30);
  w.herbivores.push(h);
  w.plants.push(Simulation.makePlant(w, 215, 200));                   // 右に餌
  w.predators.push(Simulation.makeAnimal(w, 'predator', 190, 185, 50)); // 左上に天敵（距離 18、食べる距離の外）
  Simulation.step(w); // 草食動物は捕食動物より先に行動する
  assert(h.x > 200 && h.y > 200, '天敵と反対方向 (右下) へ逃げる: ' + h.x + ',' + h.y);
  assertEq(w.plants.length, 1, '逃走中は食べない');
});

test('分離: 同じ獲物を追う捕食動物が重ならない', function () {
  var w = emptyWorld();
  var p1 = Simulation.makeAnimal(w, 'predator', 100, 100, 100);
  var p2 = Simulation.makeAnimal(w, 'predator', 100, 100, 100); // 完全に同じ位置から開始
  w.predators.push(p1, p2);
  w.herbivores.push(Simulation.makeAnimal(w, 'herbivore', 160, 100, 1e6));
  w.config.herbivore.fleeRadius = 0; // 獲物は動かさない
  w.config.herbivore.speed = 0;
  for (var i = 0; i < 20; i++) Simulation.step(w);
  var d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
  assert(d > w.config.predator.radius, '離れている: ' + d);
});

test('分離: 同じ天敵から逃げる草食動物が重ならない', function () {
  var w = emptyWorld(function (c) { c.herbivore.reproduceAt = 1e9; c.herbivore.maxEnergy = 1e9; });
  var hs = [];
  for (var i = 0; i < 5; i++) hs.push(Simulation.makeAnimal(w, 'herbivore', 5, 5, 1e6));
  w.herbivores = hs;
  var p = Simulation.makeAnimal(w, 'predator', 14, 14, 1e6); // 角 (0,0) にいても逃走範囲内に留まる位置
  w.predators.push(p);
  w.config.predator.speed = 0;   // 天敵は動かさず、草食動物を角へ追い込む
  w.config.predator.eatRadius = 0;
  for (var s = 0; s < 60; s++) Simulation.step(w);
  for (var a = 0; a < hs.length; a++)
    for (var b = a + 1; b < hs.length; b++) {
      var d = Math.hypot(hs[a].x - hs[b].x, hs[a].y - hs[b].y);
      assert(d > 1, '重なっている: ' + a + ',' + b + ' d=' + d);
    }
});

test('分離: 押し出し量は speed を超えない', function () {
  var w = emptyWorld(function (c) { c.herbivore.vision = 0; c.wander.turnRate = 0; });
  var hs = [];
  for (var i = 0; i < 10; i++) hs.push(Simulation.makeAnimal(w, 'herbivore', 300, 300, 50));
  hs.forEach(function (h) { h.angle = 0; });
  w.herbivores = hs;
  Simulation.step(w);
  var maxMove = w.config.herbivore.speed * 2 + 1e-9; // 歩行 speed + 分離 speed
  hs.forEach(function (h) {
    assert(Math.hypot(h.x - 300, h.y - 300) <= maxMove, 'moved too far');
  });
});

test('繁殖: 閾値以上で子が生まれ、エネルギーが保存される', function () {
  var w = emptyWorld();
  var spec = w.config.herbivore;
  var start = spec.reproduceAt + 10;
  var h = Simulation.makeAnimal(w, 'herbivore', 200, 200, start);
  w.herbivores.push(h);
  Simulation.step(w);
  assertEq(w.herbivores.length, 2);
  var total = w.herbivores[0].energy + w.herbivores[1].energy;
  assertNear(total, start - spec.energyCost, 1e-9, '総エネルギー');
  assertNear(w.herbivores[0].energy, w.herbivores[1].energy, 1e-9, '半分ずつ');
});

test('繁殖: 閾値未満では繁殖しない', function () {
  var w = emptyWorld();
  w.herbivores.push(Simulation.makeAnimal(w, 'herbivore', 200, 200, w.config.herbivore.reproduceAt - 5));
  Simulation.step(w);
  assertEq(w.herbivores.length, 1);
});

test('繁殖: 生まれた子はそのステップでは行動しない', function () {
  var w = emptyWorld();
  var spec = w.config.herbivore;
  w.herbivores.push(Simulation.makeAnimal(w, 'herbivore', 200, 200, spec.reproduceAt * 2));
  Simulation.step(w);
  var child = w.herbivores[1];
  assertNear(child.energy, (spec.reproduceAt * 2 - spec.energyCost) / 2, 1e-9, '子はエネルギーを消費していない');
});

test('境界: 端からはみ出さない', function () {
  var w = emptyWorld();
  var W = w.config.world.width, H = w.config.world.height;
  for (var i = 0; i < 20; i++) {
    w.herbivores.push(Simulation.makeAnimal(w, 'herbivore', i % 2 ? 0 : W, i % 3 ? 0 : H, 1000));
  }
  w.config.herbivore.reproduceAt = 1e9;
  w.config.herbivore.maxEnergy = 1e9;
  for (var s = 0; s < 500; s++) Simulation.step(w);
  w.herbivores.forEach(function (h) {
    assert(h.x >= 0 && h.x <= W && h.y >= 0 && h.y <= H, 'out of bounds: ' + h.x + ',' + h.y);
  });
});

test('植物: 自然発生し、上限を超えない', function () {
  var w = emptyWorld(function (c) { c.plant.spawnChance = 1; c.plant.max = 50; });
  Simulation.step(w);
  assertEq(w.plants.length, w.config.plant.spawnPerStep, '1ステップで spawnPerStep 個');
  for (var i = 0; i < 100; i++) Simulation.step(w);
  assertEq(w.plants.length, 50);
});

test('履歴: history.every ごとに記録され、全期間を保持する', function () {
  var w = emptyWorld(function (c) { c.history.every = 2; });
  for (var i = 0; i < 4; i++) Simulation.step(w);
  assertEq(w.history.length, 3, '初期 + 2回');
  assertEq(w.history[2].step, 4);
  for (i = 0; i < 1000; i++) Simulation.step(w);
  assertEq(w.history.length, 503, '古い記録を捨てない');
  assertEq(w.history[0].step, 0);
});

test('履歴: 全列がそろい、出来事の件数は記録ごとにリセットされる', function () {
  var w = emptyWorld(function (c) { c.history.every = 1; });
  var h = Simulation.makeAnimal(w, 'herbivore', 100, 100, 30);
  w.herbivores.push(h);
  w.plants.push(Simulation.makePlant(w, 102, 100));
  Simulation.step(w);
  Simulation.step(w);
  Simulation.HISTORY_COLUMNS.forEach(function (k) {
    assert(typeof w.history[1][k] === 'number', '列がない: ' + k);
  });
  assertEq(w.history[1].plantEaten, 1, '1ステップ目に食べた');
  assertEq(w.history[2].plantEaten, 0, '次の記録ではリセット');
  assertNear(w.history[1].herbivoreEnergy, h.energy + w.config.herbivore.energyCost, 1e-9, '平均エネルギー');
});

test('履歴: 個体数の増減が出来事の件数と一致する', function () {
  var w = Simulation.createWorld(CONFIG, 5);
  for (var i = 0; i < 5000; i++) Simulation.step(w);
  for (var r = 1; r < w.history.length; r++) {
    var a = w.history[r - 1], b = w.history[r];
    assertEq(b.plant, a.plant + b.plantSpawned - b.plantEaten, 'plant @' + b.step);
    assertEq(b.herbivore, a.herbivore + b.herbivoreBorn - b.herbivoreStarved - b.herbivoreEaten, 'herbivore @' + b.step);
    assertEq(b.predator, a.predator + b.predatorBorn - b.predatorStarved, 'predator @' + b.step);
  }
});

test('CSV: ヘッダーと行数・値が履歴と一致する', function () {
  var w = Simulation.createWorld(CONFIG, 3);
  for (var i = 0; i < 50; i++) Simulation.step(w);
  var lines = Simulation.historyToCsv(w.history).trim().split('\n');
  assertEq(lines[0], Simulation.HISTORY_COLUMNS.join(','));
  assertEq(lines.length, w.history.length + 1);
  var last = lines[lines.length - 1].split(',');
  var row = w.history[w.history.length - 1];
  Simulation.HISTORY_COLUMNS.forEach(function (k, j) {
    assertNear(Number(last[j]), row[k], 0.001, k);
  });
});

test('CSV: 個体がいない時刻も平均エネルギーは 0 として出力される', function () {
  var w = emptyWorld();
  var csv = Simulation.historyToCsv(w.history);
  assert(csv.indexOf('NaN') === -1 && csv.indexOf('undefined') === -1, csv);
});

test('再現性: 同じシードなら同じ結果になる', function () {
  var a = Simulation.createWorld(CONFIG, 123);
  var b = Simulation.createWorld(CONFIG, 123);
  for (var i = 0; i < 300; i++) { Simulation.step(a); Simulation.step(b); }
  assertEq(JSON.stringify(Simulation.counts(a)), JSON.stringify(Simulation.counts(b)));
});

test('安定性: 長時間実行しても NaN や例外が出ない', function () {
  var w = Simulation.createWorld(CONFIG, 99);
  for (var i = 0; i < 5000; i++) Simulation.step(w);
  w.herbivores.concat(w.predators).forEach(function (a) {
    assert(isFinite(a.x) && isFinite(a.y) && isFinite(a.energy) && isFinite(a.angle), 'NaN in ' + a.id);
    assert(a.energy > 0, '生存個体のエネルギーは正');
  });
});

function runTests() {
  var results = [];
  for (var i = 0; i < TESTS.length; i++) {
    try {
      TESTS[i].fn();
      results.push({ name: TESTS[i].name, ok: true });
    } catch (e) {
      results.push({ name: TESTS[i].name, ok: false, error: e.message });
    }
  }
  return results;
}

// Node でも実行可能: node tests/tests.js（依存ファイルを読み込んでから実行）
if (typeof module !== 'undefined' && typeof window === 'undefined') {
  var fs = require('fs'), path = require('path'), vm = require('vm');
  ['config.js', 'random.js', 'simulation.js'].forEach(function (f) {
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'));
  });
  var res = runTests();
  res.forEach(function (r) { console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -- ' + r.error)); });
  var failed = res.filter(function (r) { return !r.ok; }).length;
  console.log(res.length - failed + '/' + res.length + ' passed');
  process.exitCode = failed ? 1 : 0;
}
