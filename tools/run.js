// 画面なしでシミュレーションを回し、個体数推移を CSV に保存する（分析・比較用）。
// 画面と同じ js/ のロジックをそのまま読み込むので、結果は画面と一致する（同じシードなら同じ結果）。
//
//   node tools/run.js --seed 1 --steps 30000 --out data/seed1.csv
//   node tools/run.js --seed 1 --runs 10 --steps 30000      # seed 1〜10 をまとめて実行
//
// 引数:
//   --seed  N   乱数シード（既定 1）
//   --steps N   実行ステップ数（既定 30000）。動物がすべて絶滅したら早めに終了する
//   --runs  N   seed から連番で N 回実行する（既定 1）
//   --out   F   出力ファイル（runs が 1 のときのみ。既定 data/seed<seed>.csv）
var fs = require('fs'), path = require('path'), vm = require('vm');
var root = path.join(__dirname, '..');
['config.js', 'random.js', 'simulation.js'].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'));
});

function parseArgs(argv) {
  var opts = { seed: 1, steps: 30000, runs: 1, out: null };
  for (var i = 0; i < argv.length; i += 2) {
    var key = argv[i].replace(/^--/, '');
    if (!(key in opts)) throw new Error('unknown option: ' + argv[i]);
    opts[key] = key === 'out' ? argv[i + 1] : Number(argv[i + 1]);
  }
  return opts;
}

var opts = parseArgs(process.argv.slice(2));
fs.mkdirSync(path.join(root, 'data'), { recursive: true });

for (var r = 0; r < opts.runs; r++) {
  var seed = opts.seed + r;
  var world = Simulation.createWorld(CONFIG, seed);
  while (world.steps < opts.steps) {
    Simulation.step(world);
    // 動物がすべて絶滅したら早めに終了する
    if (CONFIG.animals.every(function (t) { return world.pop[t].length === 0; })) break;
  }
  var out = opts.out && opts.runs === 1 ? opts.out : path.join(root, 'data', 'seed' + seed + '.csv');
  fs.writeFileSync(out, Simulation.historyToCsv(world));
  var c = Simulation.counts(world);
  console.log('seed ' + seed + ': ' + world.steps + ' steps, final ' +
    Object.keys(c).map(function (k) { return k + '=' + c[k]; }).join(' ') + ' -> ' + path.relative(process.cwd(), out));
}
