// フィールド描画。world を読むだけで、状態は一切変更しない。
// 色はグラフ・凡例と共通。分解者は背景に近い薄い色にして、目立ちすぎないようにする。
var COLORS = {
  background: '#f4f1e8',
  grass: '#3f9b4f',
  corpse: '#6f5f52',
  mouse: '#8e8e8e',
  deer: '#e08a2e',
  boar: '#6b4226',
  wolf: '#d0453a',
  decomposer: '#c9bd98',
};

function renderWorld(ctx, world) {
  var cfg = world.config;
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, cfg.world.width, cfg.world.height);

  // 下から: 分解者（背景に溶け込む）→ 草 → 死体 → 動物
  drawDots(ctx, world.pop.decomposer, cfg.species.decomposer.radius, COLORS.decomposer);
  drawDots(ctx, world.pop.grass, cfg.grass.radius, COLORS.grass);
  drawCorpses(ctx, world.pop.corpse, cfg.corpse);
  cfg.animals.forEach(function (t) {
    if (t !== 'decomposer') drawAnimals(ctx, world.pop[t], cfg.species[t], COLORS[t]);
  });
}

function drawDots(ctx, list, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (var i = 0; i < list.length; i++) {
    ctx.moveTo(list[i].x + r, list[i].y);
    ctx.arc(list[i].x, list[i].y, r, 0, Math.PI * 2);
  }
  ctx.fill();
}

// 死体は × 印。古くなる（朽ちる時期が近づく）ほど薄くする。
function drawCorpses(ctx, list, spec) {
  var r = spec.radius;
  ctx.strokeStyle = COLORS.corpse;
  ctx.lineWidth = 1.5;
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    ctx.globalAlpha = 0.9 - 0.7 * Math.min(1, c.age / spec.decaySteps);
    ctx.beginPath();
    ctx.moveTo(c.x - r, c.y - r);
    ctx.lineTo(c.x + r, c.y + r);
    ctx.moveTo(c.x + r, c.y - r);
    ctx.lineTo(c.x - r, c.y + r);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// 動物は向きのある三角形。エネルギーが少ないほど薄く描き、状態を目で追えるようにする。
function drawAnimals(ctx, list, spec, color) {
  var r = spec.radius;
  ctx.fillStyle = color;
  for (var i = 0; i < list.length; i++) {
    var a = list[i];
    ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, a.energy / spec.reproduceAt);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.angle);
    ctx.beginPath();
    ctx.moveTo(r * 1.6, 0);
    ctx.lineTo(-r, r);
    ctx.lineTo(-r, -r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
