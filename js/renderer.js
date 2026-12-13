// フィールド描画。world を読むだけで、状態は一切変更しない。
var COLORS = {
  background: '#f4f1e8',
  plant: '#3f9b4f',
  herbivore: '#3a78c2',
  predator: '#d0453a',
};

function renderWorld(ctx, world) {
  var cfg = world.config;
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, cfg.world.width, cfg.world.height);

  drawCircles(ctx, world.plants, cfg.plant.radius, COLORS.plant);
  drawAnimals(ctx, world.herbivores, cfg.herbivore, COLORS.herbivore);
  drawAnimals(ctx, world.predators, cfg.predator, COLORS.predator);
}

function drawCircles(ctx, list, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (var i = 0; i < list.length; i++) {
    ctx.moveTo(list[i].x + r, list[i].y);
    ctx.arc(list[i].x, list[i].y, r, 0, Math.PI * 2);
  }
  ctx.fill();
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
