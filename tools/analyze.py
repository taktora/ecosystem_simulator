"""個体数推移 CSV の分析。

画面の「CSV保存」または tools/run.js が出力した CSV を読み、次を出力する。
  - 標準出力: ファイルごとの要約（個体数の統計、絶滅ステップ、振動の周期、捕食者の遅れ、出生・死亡率）
  - <CSV名>.png: 個体数・平均エネルギー・物質循環（死体と草の出入り）の推移グラフ
  - 複数ファイルを渡した場合: CSV と同じフォルダの summary.csv に要約を1行ずつまとめる

種の構成は CSV の列から読み取る（<種>Born 列がある種を動物、<種>Eaten 列がある種を個体数の列とみなす）。
そのため種を増減しても、このスクリプトは変更なしで動く。

使い方:
  python tools/analyze.py data/seed1.csv
  python tools/analyze.py "data/seed*.csv" --burn-in 0.2 --lag deer,wolf

依存: numpy, matplotlib（pandas は Windows のアプリ制御で DLL がブロックされる環境があるため使わない）
"""
import argparse
import csv
import glob
import os
import sys

import numpy as np

# 画面（js/renderer.js）と同じ色。知らない種は matplotlib の既定色になる。
COLORS = {
    "grass": "#3f9b4f", "corpse": "#6f5f52", "mouse": "#8e8e8e", "deer": "#e08a2e",
    "boar": "#6b4226", "wolf": "#d0453a", "decomposer": "#b3a57a",
}


def load(path):
    """CSV を (列名のリスト, {列名: numpy配列}) で返す。"""
    with open(path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        rows = list(reader)
        cols = reader.fieldnames
    if not rows:
        raise ValueError(f"{path}: データ行がありません")
    return cols, {k: np.array([float(r[k]) for r in rows]) for k in cols}


def species_of(cols):
    """(個体数の列, 動物の列) を CSV の列から決める。"""
    animals = [c[:-4] for c in cols if c.endswith("Born")]
    pops = [c for c in cols if c + "Eaten" in cols]
    return pops, animals


def extinction_step(step, counts):
    """最初に 0 になったステップ。絶滅していなければ None。"""
    idx = np.flatnonzero(counts == 0)
    return int(step[idx[0]]) if idx.size else None


def dominant_period(x, dt):
    """自己相関の最初の山から振動周期（ステップ）と、その山の高さ（0〜1、高いほど周期がはっきり）を返す。
    振動が見えなければ (None, None)。"""
    x = x - x.mean()
    if len(x) < 10 or not x.any():
        return None, None
    ac = np.correlate(x, x, mode="full")[len(x) - 1:]
    ac = ac / ac[0]
    # 一度負になってから最初の極大を周期とみなす
    neg = np.flatnonzero(ac < 0)
    if not neg.size:
        return None, None
    for k in range(neg[0] + 1, len(ac) - 1):
        if ac[k] >= ac[k - 1] and ac[k] >= ac[k + 1] and ac[k] > 0.1:
            return int(k * dt), round(float(ac[k]), 2)
    return None, None


def lag(prey, pred, dt, max_lag_steps=3000):
    """捕食者の増減が被食者から何ステップ遅れるか（相互相関が最大になる遅れ）と、その相関。"""
    a = prey - prey.mean()
    b = pred - pred.mean()
    if not a.any() or not b.any():
        return None, None
    best_k, best_r = 0, -2.0
    for k in range(0, min(len(a) - 10, int(max_lag_steps / dt)) + 1):
        r = np.corrcoef(a[: len(a) - k], b[k:])[0, 1]
        if r > best_r:
            best_k, best_r = k, r
    return int(best_k * dt), round(float(best_r), 2)


def summarize(path, burn_in, lag_pair):
    cols, d = load(path)
    pops, animals = species_of(cols)
    step = d["step"]
    dt = step[1] - step[0] if len(step) > 1 else 1
    start = int(len(step) * burn_in)  # 初期状態の影響を除くため先頭を捨てる
    s = {"file": os.path.basename(path), "steps": int(step[-1])}

    for sp in pops:
        x = d[sp][start:]
        s[f"{sp}_mean"] = round(float(x.mean()), 1)
        s[f"{sp}_std"] = round(float(x.std()), 1)
        s[f"{sp}_min"] = int(x.min())
        s[f"{sp}_max"] = int(x.max())
    for sp in animals:
        s[f"{sp}_extinct_at"] = extinction_step(step, d[sp])
        s[f"{sp}_period"], s[f"{sp}_period_ac"] = dominant_period(d[sp][start:], dt)

    prey, pred = lag_pair
    if prey in d and pred in d:
        s["lag_pair"] = f"{prey}->{pred}"
        s["lag"], s["lag_corr"] = lag(d[prey][start:], d[pred][start:], dt)

    # 100 ステップ・1 個体あたりの出生・餓死・被食（個体数で割って種の規模の違いをならす）
    span = (step[-1] - step[start]) / 100 or 1
    for sp in animals:
        mean_pop = d[sp][start:].mean() or 1
        for e in ["Born", "Starved", "Eaten"]:
            s[f"{sp}_{e.lower()}_rate"] = round(float(d[sp + e][start + 1:].sum() / span / mean_pop), 3)
    return s, cols, d


def smooth(x, w):
    return np.convolve(x, np.ones(w) / w, mode="same")


def plot(path, cols, d):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    pops, animals = species_of(cols)
    step = d["step"]
    fig, ax = plt.subplots(3, 1, figsize=(11, 10), sharex=True)

    for sp in pops:
        ax[0].plot(step, d[sp], color=COLORS.get(sp), label=sp, lw=1.1)
    # 種によって桁が違う（オオカミ十数頭と分解者数百）ので、少ない種も見えるよう対数に近い軸にする
    ax[0].set_yscale("symlog", linthresh=10)
    ax[0].set_ylabel("population (symlog)")
    ax[0].legend(loc="upper right", ncol=4, fontsize=8)

    for sp in animals:
        ax[1].plot(step, d[sp + "Energy"], color=COLORS.get(sp), label=sp, lw=0.9)
    ax[1].set_ylabel("mean energy")
    ax[1].legend(loc="upper right", ncol=5, fontsize=8)

    # 物質循環: 死体の発生・分解・朽ち、草の自然発生・肥料・被食
    w = max(1, len(step) // 200)  # 出来事の件数はばらつくので移動平均でならす
    for key, color, ls in [
        ("corpseCreated", COLORS["corpse"], "-"),
        ("corpseEaten", COLORS["decomposer"], "-"),
        ("corpseDecayed", COLORS["corpse"], ":"),
        ("grassSpawned", COLORS["grass"], ":"),
        ("grassFertilized", COLORS["grass"], "-"),
        ("grassEaten", COLORS["grass"], "--"),
    ]:
        if key in d:
            ax[2].plot(step, smooth(d[key], w), color=color, ls=ls, label=key, lw=1)
    ax[2].set_ylabel(f"events / record (avg of {w})")
    ax[2].set_xlabel("step")
    ax[2].legend(loc="upper right", fontsize=8, ncol=3)

    fig.suptitle(os.path.basename(path))
    fig.tight_layout()
    out = os.path.splitext(path)[0] + ".png"
    fig.savefig(out, dpi=100)
    plt.close(fig)
    return out


def print_summary(s, cols):
    pops, animals = species_of(cols)
    print(f"== {s['file']}  ({s['steps']} steps)")
    print(f"  {'':11s}{'mean':>7s}{'std':>7s}{'min':>6s}{'max':>6s}  {'extinct':>8s}  {'period(ac)':>12s}"
          f"  {'born':>6s}{'starved':>8s}{'eaten':>7s}  (rates: /100steps/individual)")
    for sp in pops:
        line = f"  {sp:11s}{s[sp + '_mean']:7.1f}{s[sp + '_std']:7.1f}{s[sp + '_min']:6d}{s[sp + '_max']:6d}"
        if sp in animals:
            period = f"{s[sp + '_period']}({s[sp + '_period_ac']})" if s[sp + "_period"] else "-"
            line += (f"  {str(s[sp + '_extinct_at'] or '-'):>8s}  {period:>12s}"
                     f"  {s[sp + '_born_rate']:6.3f}{s[sp + '_starved_rate']:8.3f}{s[sp + '_eaten_rate']:7.3f}")
        print(line)
    if "lag" in s:
        print(f"  lag {s['lag_pair']}: {s['lag']} steps (r={s['lag_corr']})"
              "  ※ac / r が小さい（目安 0.3 未満）と周期・遅れは曖昧")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", help="CSV ファイル（ワイルドカード可）")
    ap.add_argument("--burn-in", type=float, default=0.1, help="統計から除く先頭の割合（既定 0.1）")
    ap.add_argument("--lag", default="deer,wolf", help="遅れを調べる 被食者,捕食者 の組（既定 deer,wolf）")
    ap.add_argument("--no-plot", action="store_true", help="グラフを出力しない")
    args = ap.parse_args()

    paths = sorted({p for pattern in args.files for p in glob.glob(pattern)})
    if not paths:
        sys.exit("CSV が見つかりません: " + " ".join(args.files))

    rows = []
    for path in paths:
        s, cols, d = summarize(path, args.burn_in, args.lag.split(","))
        print_summary(s, cols)
        if not args.no_plot:
            print("  plot ->", plot(path, cols, d))
        rows.append(s)

    if len(rows) > 1:
        out = os.path.join(os.path.dirname(paths[0]) or ".", "summary.csv")
        with open(out, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        print("summary ->", out)


if __name__ == "__main__":
    main()
