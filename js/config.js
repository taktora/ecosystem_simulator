// シミュレーションの全パラメータ。生態系のバランス調整はここだけで行う。
var CONFIG = {
  world: {
    width: 800,
    height: 560,
  },
  initial: {
    plant: 120,
    herbivore: 40,
    predator: 8,
  },
  plant: {
    spawnChance: 0.9,   // 1ステップあたりに植物が1つ発生する確率
    spawnPerStep: 2,    // 1ステップの発生試行回数
    max: 400,           // 植物の上限数
    radius: 3,
  },
  herbivore: {
    speed: 1.2,
    vision: 50,         // 餌を探す半径
    eatRadius: 6,       // この距離まで近づくと食べる
    energyStart: 40,
    energyCost: 0.18,   // 1ステップあたりの消費
    reproduceAt: 70,    // このエネルギー以上で繁殖
    maxEnergy: 100,
    gain: 12,           // 植物1つから得るエネルギー
    fleeRadius: 26,     // この距離に捕食動物がいたら逃げる（0 で無効）
    separation: 8,      // この距離より近い同種から離れる（0 で無効）
    radius: 4,
  },
  predator: {
    speed: 1.5,
    vision: 80,
    eatRadius: 7,
    energyStart: 80,
    energyCost: 0.4,
    reproduceAt: 140,
    maxEnergy: 200,
    gain: 40,           // 草食動物1体から得るエネルギー
    separation: 12,
    radius: 6,
  },
  wander: {
    turnRate: 0.4,      // ランダム歩行時の向きの揺らぎ（ラジアン）
  },
  history: {
    every: 5,           // 何ステップごとに記録するか（全期間を保持し、CSV で出力できる）
    chartPoints: 600,   // グラフに描く直近の記録数
  },
};
