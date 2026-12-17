// シミュレーションの全パラメータ。生態系のバランス調整はここだけで行う。
// 種による違いはすべてこの表の値で表す（種ごとのクラスや if 分岐を増やさない）。
var CONFIG = {
  world: {
    width: 800,
    height: 560,
  },

  // 動物の種。行動する順番もこの並び（小さい被食者から先に動く）。
  animals: ['mouse', 'deer', 'boar', 'wolf', 'decomposer'],

  grass: {
    initial: 150,
    spawnChance: 0.833,   // 自然発生: 1試行あたりの発生確率
    spawnPerStep: 2,    // 自然発生: 1ステップあたりの試行回数
    max: 400,           // 草の上限数（肥料による発生も含む）
    radius: 3,
  },

  corpse: {
    decaySteps: 2000,   // 分解されないまま、このステップ数がたつと朽ちて消える
    radius: 3,
  },

  // 動物の共通項目:
  //   initial      初期個体数
  //   speed        移動速度 / vision 餌を探す半径 / eatRadius この距離まで近づくと食べる
  //   energyStart  初期エネルギー / energyCost 1ステップの消費 / maxEnergy 上限
  //   reproduceAt  このエネルギー以上で繁殖（親子で半分ずつ分ける）
  //   diet         食べるものと、1回で得るエネルギー
  //   fleeRadius   この距離に天敵（自分を diet に含む種）がいたら逃げる（0 で逃げない）
  //   separation   この距離より近い同種から離れる（0 で無効）
  //   leavesCorpse 餓死したときに死体を残すか（捕食された個体は食べられるので残さない）
  //   fertilize    死体を1つ食べるごとに周囲に生やす草の数（分解者のみ）
  species: {
    mouse: {
      initial: 60,
      speed: 1.0, vision: 35, eatRadius: 5,
      energyStart: 15, energyCost: 0.046, reproduceAt: 20, maxEnergy: 30,
      diet: { grass: 8.61 },
      fleeRadius: 19, separation: 5, leavesCorpse: true,
      radius: 3,
    },
    deer: {
      initial: 30,
      speed: 1.2, vision: 50, eatRadius: 6,
      energyStart: 40, energyCost: 0.163, reproduceAt: 70, maxEnergy: 100,
      diet: { grass: 13 },
      fleeRadius: 28, separation: 8, leavesCorpse: true,
      radius: 4,
    },
    boar: {
      initial: 12,
      speed: 1.15, vision: 50, eatRadius: 7,
      energyStart: 60, energyCost: 0.199, reproduceAt: 91, maxEnergy: 150,
      diet: { grass: 9.02, mouse: 29 },
      fleeRadius: 32, separation: 10, leavesCorpse: true,
      radius: 5,
    },
    wolf: {
      initial: 6,
      speed: 1.5, vision: 59, eatRadius: 7,
      energyStart: 80, energyCost: 0.362, reproduceAt: 140, maxEnergy: 200,
      diet: { deer: 40, boar: 56, mouse: 9.73 },   // ネズミは小さいので得るエネルギーが少ない
      fleeRadius: 0, separation: 12, leavesCorpse: true,
      radius: 6,
    },
    decomposer: {
      initial: 120,
      speed: 0.3, vision: 40, eatRadius: 4,
      energyStart: 25, energyCost: 0.01, reproduceAt: 40, maxEnergy: 60,
      diet: { corpse: 20 },
      fleeRadius: 0, separation: 4, leavesCorpse: false, // 分解者の死体を分解者が食べる閉じたループを避ける
      fertilize: 3,
      radius: 2,
    },
  },

  wander: {
    turnRate: 0.4,      // ランダム歩行時の向きの揺らぎ（ラジアン）
  },
  history: {
    every: 5,           // 何ステップごとに記録するか（全期間を保持し、CSV で出力できる）
    chartPoints: 600,   // グラフに描く直近の記録数
  },
};
