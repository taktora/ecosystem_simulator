// 個体数推移の折れ線グラフ（外部ライブラリを使わず自前実装）。history を読むだけ。
var CHART_SERIES = ['plant', 'herbivore', 'predator'];

function renderChart(ctx, history, width, height) {
  var pad = { left: 40, right: 10, top: 10, bottom: 22 };
  var w = width - pad.left - pad.right;
  var h = height - pad.top - pad.bottom;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  if (history.length === 0) return;

  var max = 10;
  for (var i = 0; i < history.length; i++) {
    for (var s = 0; s < CHART_SERIES.length; s++) {
      max = Math.max(max, history[i][CHART_SERIES[s]]);
    }
  }
  max = niceCeil(max);

  // グリッドと目盛り
  ctx.strokeStyle = '#e3e3e3';
  ctx.fillStyle = '#777';
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  for (var g = 0; g <= 4; g++) {
    var gy = pad.top + h - (h * g) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, gy);
    ctx.lineTo(pad.left + w, gy);
    ctx.stroke();
    ctx.fillText(String((max * g) / 4), pad.left - 6, gy);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('step ' + history[0].step, pad.left, height - 6);
  ctx.textAlign = 'right';
  ctx.fillText('step ' + history[history.length - 1].step, pad.left + w, height - 6);

  // 系列
  var n = history.length;
  ctx.lineWidth = 2;
  for (s = 0; s < CHART_SERIES.length; s++) {
    var key = CHART_SERIES[s];
    ctx.strokeStyle = COLORS[key];
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      var x = pad.left + (n === 1 ? 0 : (w * i) / (n - 1));
      var y = pad.top + h - (h * history[i][key]) / max;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

// 目盛りが読みやすい値（1, 2, 5 × 10^n の4倍）に切り上げる
function niceCeil(v) {
  var step = v / 4;
  var p = Math.pow(10, Math.floor(Math.log10(step)));
  var m = step / p;
  var nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
  return nice * p * 4;
}
