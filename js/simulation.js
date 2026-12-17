// シミュレーションロジック。DOM / Canvas には一切触れない（描画とテストから独立させるため）。
// 生物は type を持つプレーンなオブジェクト。草食・捕食の違いは CONFIG の種別設定だけで表現する。
var Simulation = (function () {
  var nextId = 1;

  // history の1行の列（CSV の列順もこれ）。分析しやすいよう、個体数に加えて
  // 平均エネルギーと「前回の記録以降に起きた出来事の件数」を残す。
  var HISTORY_COLUMNS = [
    'step',
    'plant', 'herbivore', 'predator',
    'herbivoreEnergy', 'predatorEnergy',   // 生存個体の平均エネルギー
    'plantSpawned', 'plantEaten',
    'herbivoreBorn', 'herbivoreStarved', 'herbivoreEaten',
    'predatorBorn', 'predatorStarved',
  ];
  var EVENT_KEYS = HISTORY_COLUMNS.slice(6);

  function createWorld(config, seed) {
    if (seed === undefined) seed = Date.now();
    var world = {
      config: config,
      seed: seed,
      rand: createRandom(seed),
      steps: 0,
      plants: [],
      herbivores: [],
      predators: [],
      events: emptyEvents(),
      history: [],
    };
    var i;
    for (i = 0; i < config.initial.plant; i++) world.plants.push(makePlant(world));
    for (i = 0; i < config.initial.herbivore; i++) world.herbivores.push(makeAnimal(world, 'herbivore'));
    for (i = 0; i < config.initial.predator; i++) world.predators.push(makeAnimal(world, 'predator'));
    record(world);
    return world;
  }

  function makePlant(world, x, y) {
    var w = world.config.world;
    return {
      id: nextId++,
      type: 'plant',
      x: x === undefined ? world.rand() * w.width : x,
      y: y === undefined ? world.rand() * w.height : y,
      dead: false,
    };
  }

  function makeAnimal(world, type, x, y, energy) {
    var w = world.config.world;
    var spec = world.config[type];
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

  // 1ステップの処理順: 行動(移動・採食) → エネルギー消費/死亡判定 → 繁殖 → 死体除去 → 植物発生 → 記録
  // 死亡は dead フラグで表し、配列からの除去は最後にまとめて行う（ループ中に配列を変更しないため）。
  function step(world) {
    var newborns = [];
    actAll(world, world.herbivores, world.plants, world.predators, newborns);
    actAll(world, world.predators, world.herbivores, null, newborns);

    world.plants = alive(world.plants);
    world.herbivores = alive(world.herbivores);
    world.predators = alive(world.predators);
    for (var i = 0; i < newborns.length; i++) {
      var b = newborns[i];
      (b.type === 'herbivore' ? world.herbivores : world.predators).push(b);
    }

    spawnPlants(world);
    world.steps++;
    if (world.steps % world.config.history.every === 0) record(world);
  }

  // threats: 逃げる対象（草食動物にとっての捕食動物）。null なら逃げない。
  function actAll(world, animals, foods, threats, newborns) {
    for (var i = 0; i < animals.length; i++) {
      var a = animals[i];
      if (a.dead) continue; // このステップ中に捕食された個体は行動しない
      var spec = world.config[a.type];

      // 天敵が近くにいれば、餌より逃走を優先する。逃げ場がないと一方的に食べ尽くされて絶滅しやすいため。
      var threat = threats && spec.fleeRadius ? findNearest(a, threats, spec.fleeRadius) : null;
      var target = threat ? null : findNearest(a, foods, spec.vision);
      if (threat) {
        moveAway(a, threat, spec.speed);
      } else if (target) {
        moveToward(a, target, spec.speed);
        if (dist2(a, target) <= spec.eatRadius * spec.eatRadius) {
          target.dead = true;
          world.events[target.type + 'Eaten']++;
          a.energy = Math.min(spec.maxEnergy, a.energy + spec.gain);
        }
      } else {
        wander(world, a, spec.speed);
      }
      separate(world, a, animals, spec);
      clampToWorld(world, a);

      a.energy -= spec.energyCost;
      if (a.energy <= 0) {
        a.dead = true;
        world.events[a.type + 'Starved']++;
        continue;
      }

      if (a.energy >= spec.reproduceAt) {
        // 親のエネルギーを子と半分ずつ分ける（エネルギー保存）
        var half = a.energy / 2;
        a.energy = half;
        var child = makeAnimal(world, a.type, a.x + (world.rand() - 0.5) * 10, a.y + (world.rand() - 0.5) * 10, half);
        clampToWorld(world, child);
        newborns.push(child);
        world.events[a.type + 'Born']++;
      }
    }
  }

  // 視界内で最も近い生存個体を返す。個体数は数百規模なので全件探索で十分（KISS）。
  function findNearest(a, list, radius) {
    var best = null;
    var bestD = radius * radius;
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (t.dead) continue;
      var d = dist2(a, t);
      if (d <= bestD) {
        bestD = d;
        best = t;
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
      if (d === 0) {
        // 完全に同じ位置なら向きが決まらないので乱数で決める
        var t = world.rand() * Math.PI * 2;
        dx = Math.cos(t);
        dy = Math.sin(t);
        d = 1;
      }
      var push = (r - Math.sqrt(d2)) / r; // 近いほど強く (0〜1)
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

  function spawnPlants(world) {
    var p = world.config.plant;
    for (var i = 0; i < p.spawnPerStep; i++) {
      if (world.plants.length >= p.max) return;
      if (world.rand() < p.spawnChance) {
        world.plants.push(makePlant(world));
        world.events.plantSpawned++;
      }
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
    return {
      plant: world.plants.length,
      herbivore: world.herbivores.length,
      predator: world.predators.length,
    };
  }

  function emptyEvents() {
    var e = {};
    for (var i = 0; i < EVENT_KEYS.length; i++) e[EVENT_KEYS[i]] = 0;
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
    row.herbivoreEnergy = meanEnergy(world.herbivores);
    row.predatorEnergy = meanEnergy(world.predators);
    for (var i = 0; i < EVENT_KEYS.length; i++) row[EVENT_KEYS[i]] = world.events[EVENT_KEYS[i]];
    world.history.push(row);
    world.events = emptyEvents();
  }

  function historyToCsv(history) {
    var lines = [HISTORY_COLUMNS.join(',')];
    for (var i = 0; i < history.length; i++) {
      var row = history[i];
      lines.push(HISTORY_COLUMNS.map(function (k) {
        var v = row[k];
        return Number.isInteger(v) ? String(v) : v.toFixed(3);
      }).join(','));
    }
    return lines.join('\n') + '\n';
  }

  return {
    HISTORY_COLUMNS: HISTORY_COLUMNS,
    createWorld: createWorld,
    step: step,
    counts: counts,
    historyToCsv: historyToCsv,
    makePlant: makePlant,
    makeAnimal: makeAnimal,
  };
})();
