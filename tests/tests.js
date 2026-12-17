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
  c.grass.initial = 0;
  c.grass.spawnChance = 0; // 草の自然発生を止めて結果を予測可能にする
  c.animals.forEach(function (t) { c.species[t].initial = 0; });
  if (overrides) overrides(c);
  return c;
}
function emptyWorld(overrides, seed) {
  return Simulation.createWorld(testConfig(overrides), seed === undefined ? 1 : seed);
}
// 世界に1つ置いて返す。動物なら energy を指定できる。
function put(w, type, x, y, energy) {
  var e = w.config.species[type]
    ? Simulation.makeAnimal(w, type, x, y, energy)
    : Simulation.makeThing(w, type, x, y);
  w.pop[type].push(e);
  return e;
}
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// ---- 乱数・初期化 ----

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

test('初期化: 設定どおりの個体数で生成され、初期エネルギーは 50〜100% にばらつく', function () {
  var w = Simulation.createWorld(CONFIG, 1);
  var c = Simulation.counts(w);
  assertEq(c.grass, CONFIG.grass.initial);
  assertEq(c.corpse, 0);
  CONFIG.animals.forEach(function (t) {
    var spec = CONFIG.species[t];
    assertEq(c[t], spec.initial, t);
    w.pop[t].forEach(function (a) {
      assert(a.energy >= spec.energyStart * 0.5 && a.energy <= spec.energyStart, t + ' energy ' + a.energy);
    });
  });
  assertEq(w.history.length, 1, '初期状態が履歴に記録される');
});

// ---- エネルギーと死亡 ----

test('エネルギー: 時間経過で energyCost ずつ減る（全種）', function () {
  var w = emptyWorld();
  var as = CONFIG.animals.map(function (t, i) { return put(w, t, 100 + i * 100, 300, 10); });
  Simulation.step(w);
  as.forEach(function (a) { assertNear(a.energy, 10 - w.config.species[a.type].energyCost, 1e-9, a.type); });
});

test('死亡: 餓死すると除去され、その場に死体が残る', function () {
  var w = emptyWorld();
  var d = put(w, 'deer', 100, 100, w.config.species.deer.energyCost * 0.5);
  Simulation.step(w);
  assertEq(w.pop.deer.length, 0);
  assertEq(w.pop.corpse.length, 1);
  assertNear(w.pop.corpse[0].x, d.x, 1e-9);
  assertNear(w.pop.corpse[0].y, d.y, 1e-9);
});

test('死亡: leavesCorpse が false の種（分解者）は死体を残さない', function () {
  var w = emptyWorld();
  assertEq(w.config.species.decomposer.leavesCorpse, false);
  put(w, 'decomposer', 100, 100, 1e-9);
  Simulation.step(w);
  assertEq(w.pop.decomposer.length, 0);
  assertEq(w.pop.corpse.length, 0);
});

test('死亡: 捕食された個体は死体を残さない', function () {
  var w = emptyWorld();
  put(w, 'wolf', 100, 100, 50);
  put(w, 'deer', 103, 100, 30);
  Simulation.step(w);
  assertEq(w.pop.deer.length, 0);
  assertEq(w.pop.corpse.length, 0);
});

// ---- 食物連鎖 ----

test('食物: 各動物は diet にあるものだけを食べ、diet の値だけエネルギーを得る', function () {
  var types = Simulation.populationKeys(CONFIG);
  CONFIG.animals.forEach(function (eater) {
    types.forEach(function (food) {
      var w = emptyWorld();
      var spec = w.config.species[eater];
      if (food === eater) return;   // 同種は対象外
      var a = put(w, eater, 300, 300, 5);
      var foodSpec = w.config.species[food];
      // 餌側が動物なら、飢えず・繁殖もしないエネルギーにする（繁殖すると子で数が埋まり判定を誤るため）
      var f = put(w, food, 302, 300, foodSpec ? foodSpec.reproduceAt / 2 : undefined);
      Simulation.step(w);
      var eaten = f.dead;
      var gain = spec.diet[food];
      assertEq(eaten, gain !== undefined, eater + ' -> ' + food);
      if (gain !== undefined) assertNear(a.energy, Math.min(spec.maxEnergy, 5 + gain) - spec.energyCost, 1e-9, eater + ' gain ' + food);
    });
  });
});

test('食物: オオカミはネズミからはシカより少ないエネルギーしか得ない', function () {
  var diet = CONFIG.species.wolf.diet;
  assert(diet.mouse < diet.deer && diet.mouse < diet.boar);
});

test('探索: 食べられるもののうち最も近いものへ向かう', function () {
  var w = emptyWorld();
  var wolf = put(w, 'wolf', 300, 300, 50);
  put(w, 'deer', 360, 300, 1000);  // 右に遠い獲物
  put(w, 'mouse', 300, 270, 1000); // 上に近い獲物
  w.config.species.deer.speed = 0;
  w.config.species.mouse.speed = 0;
  Simulation.step(w);
  assert(wolf.y < 300 && Math.abs(wolf.x - 300) < 1e-9, '近いネズミ (上) へ動く: ' + wolf.x + ',' + wolf.y);
});

test('探索: 視界外の餌は無視する', function () {
  var w = emptyWorld(function (c) { c.wander.turnRate = 0; });
  var d = put(w, 'deer', 100, 100, 30);
  d.angle = 0;
  put(w, 'grass', 100, 100 + w.config.species.deer.vision + 5);
  Simulation.step(w);
  assertNear(d.y, 100, 1e-9, '草の方向 (下) へは動かない');
});

test('捕食: 1体の獲物を2体の捕食者が同時に食べることはない', function () {
  var w = emptyWorld();
  var p1 = put(w, 'wolf', 100, 100, 50);
  var p2 = put(w, 'wolf', 108, 100, 50);
  put(w, 'deer', 104, 100, 30);
  Simulation.step(w);
  var gained = [p1, p2].filter(function (p) { return p.energy > 50; }).length;
  assertEq(gained, 1, 'エネルギーを得たのは1体だけ');
});

// ---- 逃走（天敵は diet から自動で決まる） ----

test('逃走: 天敵（自分を食べる種）から逃げ、餌より逃走を優先する', function () {
  [['deer', 'wolf'], ['mouse', 'boar'], ['mouse', 'wolf'], ['boar', 'wolf']].forEach(function (pair) {
    var w = emptyWorld();
    var prey = put(w, pair[0], 200, 200, 10);
    put(w, 'grass', 205, 200);                                           // 右に餌
    put(w, pair[1], 200 - 8, 200 - 6, 1000).energy = 1000;               // 左上に天敵（距離 10）
    w.config.species[pair[1]].eatRadius = 0;                             // 捕食させない
    Simulation.step(w);
    assert(prey.x > 200 && prey.y > 200, pair[0] + ' は ' + pair[1] + ' から逃げる: ' + prey.x + ',' + prey.y);
    assertEq(w.pop.grass.length, 1, pair[0] + ' は逃走中に食べない');
  });
});

test('逃走: 自分を食べない種からは逃げない（シカとイノシシ）', function () {
  var w = emptyWorld(function (c) { c.wander.turnRate = 0; });
  var d = put(w, 'deer', 200, 200, 30);
  d.angle = Math.PI; // 左向き
  var b = put(w, 'boar', 190, 200, 30);
  b.angle = Math.PI;
  Simulation.step(w);
  assert(d.x < 200, 'シカは左（イノシシの方）へ歩き続ける: ' + d.x);
});

// ---- 分解と肥料 ----

test('分解: 分解者が死体を食べると、周囲に fertilize 本の草が生える', function () {
  var w = emptyWorld();
  var n = w.config.species.decomposer.fertilize;
  put(w, 'decomposer', 300, 300, 10);
  var c = put(w, 'corpse', 302, 300);
  Simulation.step(w);
  assertEq(w.pop.corpse.length, 0, '死体が消える');
  assertEq(w.pop.grass.length, n, '草が生える');
  w.pop.grass.forEach(function (g) { assert(dist(g, c) <= 22, '死体の近く: ' + dist(g, c)); });
  assertEq(w.events.grassFertilized, n);
});

test('分解: 肥料による草も上限を超えない', function () {
  var w = emptyWorld(function (c) { c.grass.max = 2; });
  put(w, 'decomposer', 300, 300, 10);
  put(w, 'corpse', 302, 300);
  Simulation.step(w);
  assertEq(w.pop.grass.length, 2);
});

test('分解: 分解されない死体は decaySteps で朽ちて消える', function () {
  var w = emptyWorld(function (c) { c.corpse.decaySteps = 10; });
  put(w, 'corpse', 300, 300);
  for (var i = 0; i < 9; i++) Simulation.step(w);
  assertEq(w.pop.corpse.length, 1, 'まだ残る');
  Simulation.step(w);
  assertEq(w.pop.corpse.length, 0, '朽ちる');
});

// ---- 繁殖 ----

test('繁殖: 閾値以上で子が生まれ、エネルギーが保存される（全種）', function () {
  CONFIG.animals.forEach(function (t) {
    var w = emptyWorld();
    var spec = w.config.species[t];
    var start = spec.reproduceAt + 1;
    put(w, t, 200, 200, start);
    Simulation.step(w);
    assertEq(w.pop[t].length, 2, t);
    assertNear(w.pop[t][0].energy + w.pop[t][1].energy, start - spec.energyCost, 1e-9, t + ' 総エネルギー');
  });
});

test('繁殖: 閾値未満では繁殖しない', function () {
  var w = emptyWorld();
  put(w, 'deer', 200, 200, w.config.species.deer.reproduceAt - 5);
  Simulation.step(w);
  assertEq(w.pop.deer.length, 1);
});

test('繁殖: 生まれた子はそのステップでは行動しない', function () {
  var w = emptyWorld();
  var spec = w.config.species.deer;
  put(w, 'deer', 200, 200, spec.reproduceAt * 1.2);
  Simulation.step(w);
  assertNear(w.pop.deer[1].energy, (spec.reproduceAt * 1.2 - spec.energyCost) / 2, 1e-9, '子はエネルギーを消費していない');
});

// ---- 移動 ----

test('境界: 端からはみ出さない', function () {
  var w = emptyWorld();
  var W = w.config.world.width, H = w.config.world.height;
  CONFIG.animals.forEach(function (t) {
    w.config.species[t].reproduceAt = 1e9;
    for (var i = 0; i < 6; i++) put(w, t, i % 2 ? 0 : W, i % 3 ? 0 : H, 1e6);
  });
  CONFIG.animals.forEach(function (t) { Object.keys(w.config.species[t].diet).forEach(function (f) { w.config.species[t].diet[f] = 0; }); });
  for (var s = 0; s < 300; s++) Simulation.step(w);
  CONFIG.animals.forEach(function (t) {
    w.pop[t].forEach(function (a) {
      assert(a.x >= 0 && a.x <= W && a.y >= 0 && a.y <= H, t + ' out of bounds: ' + a.x + ',' + a.y);
    });
  });
});

test('分離: 同じ獲物を追う捕食動物が重ならない', function () {
  var w = emptyWorld();
  var p1 = put(w, 'wolf', 100, 100, 100);
  var p2 = put(w, 'wolf', 100, 100, 100); // 完全に同じ位置から開始
  put(w, 'deer', 160, 100, 1e6);
  w.config.species.deer.speed = 0;
  w.config.species.deer.fleeRadius = 0;
  for (var i = 0; i < 20; i++) Simulation.step(w);
  assert(dist(p1, p2) > w.config.species.wolf.radius, '離れている: ' + dist(p1, p2));
});

test('分離: 同じ天敵から逃げるシカが重ならない', function () {
  var w = emptyWorld(function (c) { c.species.deer.reproduceAt = 1e9; c.species.deer.maxEnergy = 1e9; });
  var hs = [];
  for (var i = 0; i < 5; i++) hs.push(put(w, 'deer', 5, 5, 1e6));
  put(w, 'wolf', 14, 14, 1e6);       // 角 (0,0) にいても逃走範囲内に留まる位置
  w.config.species.wolf.speed = 0;   // 天敵は動かさず、シカを角へ追い込む
  w.config.species.wolf.eatRadius = 0;
  for (var s = 0; s < 60; s++) Simulation.step(w);
  for (var a = 0; a < hs.length; a++)
    for (var b = a + 1; b < hs.length; b++) assert(dist(hs[a], hs[b]) > 1, '重なっている: ' + a + ',' + b);
});

test('分離: 押し出し量は speed を超えない', function () {
  var w = emptyWorld(function (c) { c.species.deer.vision = 0; c.wander.turnRate = 0; });
  var hs = [];
  for (var i = 0; i < 10; i++) { var h = put(w, 'deer', 300, 300, 50); h.angle = 0; hs.push(h); }
  Simulation.step(w);
  var maxMove = w.config.species.deer.speed * 2 + 1e-9; // 歩行 speed + 分離 speed
  hs.forEach(function (h) { assert(Math.hypot(h.x - 300, h.y - 300) <= maxMove, 'moved too far'); });
});

// ---- 草 ----

test('草: 自然発生し、上限を超えない', function () {
  var w = emptyWorld(function (c) { c.grass.spawnChance = 1; c.grass.max = 50; });
  Simulation.step(w);
  assertEq(w.pop.grass.length, w.config.grass.spawnPerStep, '1ステップで spawnPerStep 本');
  for (var i = 0; i < 100; i++) Simulation.step(w);
  assertEq(w.pop.grass.length, 50);
});

// ---- 履歴・CSV ----

test('履歴: history.every ごとに記録され、全期間を保持する', function () {
  var w = emptyWorld(function (c) { c.history.every = 2; });
  for (var i = 0; i < 4; i++) Simulation.step(w);
  assertEq(w.history.length, 3, '初期 + 2回');
  assertEq(w.history[2].step, 4);
  for (i = 0; i < 1000; i++) Simulation.step(w);
  assertEq(w.history.length, 503, '古い記録を捨てない');
});

test('履歴: 全列がそろい、出来事の件数は記録ごとにリセットされる', function () {
  var w = emptyWorld(function (c) { c.history.every = 1; });
  var d = put(w, 'deer', 100, 100, 30);
  put(w, 'grass', 102, 100);
  Simulation.step(w);
  Simulation.step(w);
  Simulation.historyColumns(CONFIG).forEach(function (k) {
    assert(typeof w.history[1][k] === 'number', '列がない: ' + k);
  });
  assertEq(w.history[1].grassEaten, 1, '1ステップ目に食べた');
  assertEq(w.history[2].grassEaten, 0, '次の記録ではリセット');
  assertNear(w.history[1].deerEnergy, d.energy + w.config.species.deer.energyCost, 1e-9, '平均エネルギー');
});

test('履歴: 個体数の増減が出来事の件数と一致する（全種・死体・草）', function () {
  var w = Simulation.createWorld(CONFIG, 5);
  for (var i = 0; i < 5000; i++) Simulation.step(w);
  for (var r = 1; r < w.history.length; r++) {
    var a = w.history[r - 1], b = w.history[r];
    assertEq(b.grass, a.grass + b.grassSpawned + b.grassFertilized - b.grassEaten, 'grass @' + b.step);
    assertEq(b.corpse, a.corpse + b.corpseCreated - b.corpseEaten - b.corpseDecayed, 'corpse @' + b.step);
    CONFIG.animals.forEach(function (t) {
      assertEq(b[t], a[t] + b[t + 'Born'] - b[t + 'Starved'] - b[t + 'Eaten'], t + ' @' + b.step);
    });
  }
});

test('履歴: 死体の発生数は、死体を残す種の餓死数の合計と一致する', function () {
  var w = Simulation.createWorld(CONFIG, 6);
  var created = 0, starved = 0;
  for (var i = 0; i < 3000; i++) Simulation.step(w);
  w.history.forEach(function (row) {
    created += row.corpseCreated;
    CONFIG.animals.forEach(function (t) { if (CONFIG.species[t].leavesCorpse) starved += row[t + 'Starved']; });
  });
  assert(created > 0, '死体が発生している');
  assertEq(created, starved);
});

test('CSV: ヘッダーと行数・値が履歴と一致する', function () {
  var w = Simulation.createWorld(CONFIG, 3);
  for (var i = 0; i < 50; i++) Simulation.step(w);
  var lines = Simulation.historyToCsv(w).trim().split('\n');
  var cols = Simulation.historyColumns(CONFIG);
  assertEq(lines[0], cols.join(','));
  assertEq(lines.length, w.history.length + 1);
  var last = lines[lines.length - 1].split(',');
  var row = w.history[w.history.length - 1];
  cols.forEach(function (k, j) { assertNear(Number(last[j]), row[k], 0.001, k); });
});

test('CSV: 個体がいない時刻も平均エネルギーは 0 として出力される', function () {
  var csv = Simulation.historyToCsv(emptyWorld());
  assert(csv.indexOf('NaN') === -1 && csv.indexOf('undefined') === -1, csv);
});

// ---- 全体 ----

test('再現性: 同じシードなら同じ結果になる', function () {
  var a = Simulation.createWorld(CONFIG, 123);
  var b = Simulation.createWorld(CONFIG, 123);
  for (var i = 0; i < 300; i++) { Simulation.step(a); Simulation.step(b); }
  assertEq(JSON.stringify(Simulation.counts(a)), JSON.stringify(Simulation.counts(b)));
});

test('安定性: 長時間実行しても NaN や例外が出ない', function () {
  var w = Simulation.createWorld(CONFIG, 99);
  for (var i = 0; i < 5000; i++) Simulation.step(w);
  CONFIG.animals.forEach(function (t) {
    w.pop[t].forEach(function (a) {
      assert(isFinite(a.x) && isFinite(a.y) && isFinite(a.energy) && isFinite(a.angle), 'NaN in ' + t);
      assert(a.energy > 0, '生存個体のエネルギーは正');
    });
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
