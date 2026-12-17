// シミュレーションロジック。DOM / Canvas には一切触れない（描画とテストから独立させるため）。
// 生物は type を持つプレーンなオブジェクト。種の違いは CONFIG.species の値（diet など）だけで表現する。
var Simulation = (function () {
  var nextId = 1;

  // world.pop のキー。草と死体は動かない物、それ以外は CONFIG.animals の動物。
  function populationKeys(config) {
    return ['grass', 'corpse'].concat(config.animals);
  }

  // history の1行の列（CSV の列順もこれ）。種の構成から自動で作る。
  //   <種>              個体数
  //   <動物>Energy      生存個体の平均エネルギー
  //   出来事の件数      前回の記録以降に起きた件数（記録ごとにリセット）
  function historyColumns(config) {
    var cols = ['step'].concat(populationKeys(config));
    config.animals.forEach(function (t) { cols.push(t + 'Energy'); });
    return cols.concat(eventKeys(config));
  }

  function eventKeys(config) {
    var keys = ['grassSpawned', 'grassFertilized', 'grassEaten', 'corpseCreated', 'corpseEaten', 'corpseDecayed'];
    config.animals.forEach(function (t) { keys.push(t + 'Born', t + 'Starved', t + 'Eaten'); });
    return keys;
  }

  // 天敵の表: 自分を diet に含む種の一覧。逃げる相手を diet から自動で決めるため。
  function predatorsOf(config) {
    var map = {};
    populationKeys(config).forEach(function (k) { map[k] = []; });
    config.animals.forEach(function (t) {
      Object.keys(config.species[t].diet).forEach(function (food) { map[food].push(t); });
    });
    return map;
  }

  function createWorld(config, seed) {
    if (seed === undefined) seed = Date.now();
    var world = {
      config: config,
      seed: seed,
      rand: createRandom(seed),
      steps: 0,
      pop: {},
      predators: predatorsOf(config),
      columns: historyColumns(config),
      eventKeys: eventKeys(config),
      events: null,
      history: [],
    };
    populationKeys(config).forEach(function (k) { world.pop[k] = []; });
    world.events = emptyEvents(world);

    for (var i = 0; i < config.grass.initial; i++) world.pop.grass.push(makeThing(world, 'grass'));
    // 初期個体のエネルギーは 50〜100% でばらつかせる。全員が同じだと、餌が少ないときに
    // 同じステップで一斉に餓死してしまうため。
    config.animals.forEach(function (t) {
      var spec = config.species[t];
      for (var j = 0; j < spec.initial; j++) {
        world.pop[t].push(makeAnimal(world, t, undefined, undefined, spec.energyStart * (0.5 + 0.5 * world.rand())));
      }
    });
    record(world);
    return world;
  }

  // 動かない物（草・死体）
  function makeThing(world, type, x, y) {
    var w = world.config.world;
    return {
      id: nextId++,
      type: type,
      x: x === undefined ? world.rand() * w.width : x,
      y: y === undefined ? world.rand() * w.height : y,
      age: 0,
      dead: false,
    };
  }

  function makeAnimal(world, type, x, y, energy) {
    var w = world.config.world;
    var spec = world.config.species[type];
    return {
      id: nextId++,
      type: type,
      x: x === undefined ? world.rand() * w.width : x,
      y: y === undefined ? world.rand() * w.height : y,
      angle: world.rand() * Math.PI * 2,
      energy: energy === undefined ? spec.energyStart : energy,
      dead: false,
    };
  }

  // 1ステップの処理順:
  //   動物が CONFIG.animals の順に行動（逃走/採食/歩行 → 分離 → エネルギー消費・餓死 → 繁殖）
  //   → 死亡・消費されたものを除去 → このステップに生じたもの（子・死体・肥料の草）を追加
  //   → 死体が朽ちる → 草の自然発生 → 記録
  // 死亡は dead フラグで表し、配列からの除去は最後にまとめて行う（ループ中に配列を変更しないため）。
  // 途中で生じたものは spawned に溜め、そのステップでは行動も消費もさせない。
  function step(world) {
    var spawned = [];
    var animals = world.config.animals;
    for (var i = 0; i < animals.length; i++) actAll(world, animals[i], spawned);

    var keys = populationKeys(world.config);
    for (i = 0; i < keys.length; i++) world.pop[keys[i]] = alive(world.pop[keys[i]]);
    addSpawned(world, spawned);

    decayCorpses(world);
    spawnGrass(world);
    world.steps++;
    if (world.steps % world.config.history.every === 0) record(world);
  }

  function actAll(world, type, spawned) {
    var spec = world.config.species[type];
    var list = world.pop[type];
    var foods = Object.keys(spec.diet).map(function (k) { return world.pop[k]; });
    var threats = world.predators[type].map(function (k) { return world.pop[k]; });

    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.dead) continue; // このステップ中に捕食された個体は行動しない

      // 天敵が近くにいれば、餌より逃走を優先する。逃げ場がないと一方的に食べ尽くされて絶滅しやすいため。
      var threat = spec.fleeRadius ? findNearest(a, threats, spec.fleeRadius) : null;
      var target = threat ? null : findNearest(a, foods, spec.vision);
      if (threat) {
        moveAway(a, threat, spec.speed);
      } else if (target) {
        moveToward(a, target, spec.speed);
        if (dist2(a, target) <= spec.eatRadius * spec.eatRadius) eat(world, a, target, spec, spawned);
      } else {
        wander(world, a, spec.speed);
      }
      separate(world, a, list, spec);
      clampToWorld(world, a);

      a.energy -= spec.energyCost;
      if (a.energy <= 0) {
        a.dead = true;
        world.events[type + 'Starved']++;
        if (spec.leavesCorpse) spawned.push(makeThing(world, 'corpse', a.x, a.y));
        continue;
      }

      if (a.energy >= spec.reproduceAt) {
        // 親のエネルギーを子と半分ずつ分ける（エネルギー保存）
        var half = a.energy / 2;
        a.energy = half;
        var child = makeAnimal(world, type, a.x + (world.rand() - 0.5) * 10, a.y + (world.rand() - 0.5) * 10, half);
        clampToWorld(world, child);
        spawned.push(child);
      }
    }
  }

  function eat(world, a, target, spec, spawned) {
    target.dead = true;
    world.events[target.type + 'Eaten']++;
    a.energy = Math.min(spec.maxEnergy, a.energy + spec.diet[target.type]);
    // 死体の分解: 肥料になって周囲に草が生える
    if (target.type === 'corpse' && spec.fertilize) {
      for (var k = 0; k < spec.fertilize; k++) {
        var g = makeThing(world, 'grass', target.x + (world.rand() - 0.5) * 30, target.y + (world.rand() - 0.5) * 30);
        clampToWorld(world, g);
        spawned.push(g);
      }
    }
  }

  // このステップに生じたものを追加し、種類ごとに件数を数える。
  // 草は上限を超えた分を捨てる（肥料の草も上限に含める）。
  function addSpawned(world, spawned) {
    for (var i = 0; i < spawned.length; i++) {
      var s = spawned[i];
      if (s.type === 'grass') {
        if (world.pop.grass.length >= world.config.grass.max) continue;
        world.events.grassFertilized++;
      } else if (s.type === 'corpse') {
        world.events.corpseCreated++;
      } else {
        world.events[s.type + 'Born']++;
      }
      world.pop[s.type].push(s);
    }
  }

  // 分解されなかった死体は朽ちて消える（分解者が絶滅しても死体が溜まり続けないように）
  function decayCorpses(world) {
    var limit = world.config.corpse.decaySteps;
    world.pop.corpse = world.pop.corpse.filter(function (c) {
      c.age++;
      if (c.age < limit) return true;
      world.events.corpseDecayed++;
      return false;
    });
  }

  function spawnGrass(world) {
    var g = world.config.grass;
    for (var i = 0; i < g.spawnPerStep; i++) {
      if (world.pop.grass.length >= g.max) return;
      if (world.rand() < g.spawnChance) {
        world.pop.grass.push(makeThing(world, 'grass'));
        world.events.grassSpawned++;
      }
    }
  }

  // 複数のリストから、半径内で最も近い生存個体を返す。
  // 個体数は数百規模なので全件探索で十分（KISS）。
  function findNearest(a, lists, radius) {
    var best = null;
    var bestD = radius * radius;
    for (var l = 0; l < lists.length; l++) {
      var list = lists[l];
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        if (t.dead) continue;
        var d = dist2(a, t);
        if (d <= bestD) {
          bestD = d;
          best = t;
        }
      }
    }
    return best;
  }

  function moveToward(a, t, speed) {
    var dx = t.x - a.x;
    var dy = t.y - a.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d === 0) return;
    a.angle = Math.atan2(dy, dx);
    var s = Math.min(speed, d); // 目標を通り過ぎない
    a.x += (dx / d) * s;
    a.y += (dy / d) * s;
  }

  function moveAway(a, t, speed) {
    var dx = a.x - t.x;
    var dy = a.y - t.y;
    a.angle = dx === 0 && dy === 0 ? a.angle : Math.atan2(dy, dx);
    a.x += Math.cos(a.angle) * speed;
    a.y += Math.sin(a.angle) * speed;
  }

  // 近すぎる同種から離れる（Boids の分離）。同じ獲物を追う・同じ天敵から逃げると
  // 移動が完全に一致して重なったまま離れなくなるため。押し出し量は speed までに抑え、
  // 追跡・逃走の動きを打ち消さないようにする。
  function separate(world, a, sameList, spec) {
    var r = spec.separation;
    if (!r) return;
    var px = 0, py = 0;
    for (var i = 0; i < sameList.length; i++) {
      var o = sameList[i];
      if (o === a || o.dead) continue;
      var dx = a.x - o.x;
      var dy = a.y - o.y;
      var d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      var d = Math.sqrt(d2);
      var push = (r - d) / r; // 近いほど強く (0〜1)
      if (d === 0) {
        // 完全に同じ位置なら向きが決まらないので乱数で決める
        var t = world.rand() * Math.PI * 2;
        dx = Math.cos(t);
        dy = Math.sin(t);
        d = 1;
      }
      px += (dx / d) * push;
      py += (dy / d) * push;
    }
    var len = Math.sqrt(px * px + py * py);
    if (len === 0) return;
    var s = Math.min(spec.speed, len * spec.speed);
    a.x += (px / len) * s;
    a.y += (py / len) * s;
  }

  function wander(world, a, speed) {
    a.angle += (world.rand() - 0.5) * 2 * world.config.wander.turnRate;
    a.x += Math.cos(a.angle) * speed;
    a.y += Math.sin(a.angle) * speed;
  }

  // 端は壁。はみ出したら押し戻し、向きを反転させて壁に張り付かないようにする。
  function clampToWorld(world, a) {
    var w = world.config.world;
    if (a.x < 0 || a.x > w.width) {
      a.x = Math.max(0, Math.min(w.width, a.x));
      a.angle = Math.PI - a.angle;
    }
    if (a.y < 0 || a.y > w.height) {
      a.y = Math.max(0, Math.min(w.height, a.y));
      a.angle = -a.angle;
    }
  }

  function alive(list) {
    return list.filter(function (e) { return !e.dead; });
  }

  function dist2(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return dx * dx + dy * dy;
  }

  function counts(world) {
    var c = {};
    populationKeys(world.config).forEach(function (k) { c[k] = world.pop[k].length; });
    return c;
  }

  function emptyEvents(world) {
    var e = {};
    world.eventKeys.forEach(function (k) { e[k] = 0; });
    return e;
  }

  function meanEnergy(list) {
    if (list.length === 0) return 0;
    var sum = 0;
    for (var i = 0; i < list.length; i++) sum += list[i].energy;
    return sum / list.length;
  }

  // 全期間を残す（分析用）。グラフは末尾だけを描く。出来事の件数は記録ごとにリセットする。
  function record(world) {
    var row = counts(world);
    row.step = world.steps;
    world.config.animals.forEach(function (t) { row[t + 'Energy'] = meanEnergy(world.pop[t]); });
    world.eventKeys.forEach(function (k) { row[k] = world.events[k]; });
    world.history.push(row);
    world.events = emptyEvents(world);
  }

  function historyToCsv(world) {
    var cols = world.columns;
    var lines = [cols.join(',')];
    for (var i = 0; i < world.history.length; i++) {
      var row = world.history[i];
      lines.push(cols.map(function (k) {
        var v = row[k];
        return Number.isInteger(v) ? String(v) : v.toFixed(3);
      }).join(','));
    }
    return lines.join('\n') + '\n';
  }

  return {
    populationKeys: populationKeys,
    historyColumns: historyColumns,
    createWorld: createWorld,
    step: step,
    counts: counts,
    historyToCsv: historyToCsv,
    makeThing: makeThing,
    makeAnimal: makeAnimal,
  };
})();
