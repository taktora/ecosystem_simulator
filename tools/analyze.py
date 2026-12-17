"""個体数推移 CSV の分析。

画面の「CSV保存」または tools/run.js が出力した CSV を読み、次を出力する。
  - 標準出力: ファイルごとの要約（個体数の統計、絶滅ステップ、振動の周期、捕食者の遅れ、出生・死亡率）
  - <CSV名>.png: 個体数・平均エネルギー・出生/死亡の推移グラフ
  - 複数ファイルを渡した場合: data/summary.csv に要約を1行ずつまとめる

使い方:
  python tools/analyze.py data/seed1.csv
  python tools/analyze.py data/*.csv --burn-in 0.2

依存: numpy, matplotlib（pandas は Windows のアプリ制御で DLL がブロックされる環境があるため使わない）
"""
import argparse
import csv
import glob
import os
import sys

import numpy as np

SPECIES = ["plant", "herbivore", "predator"]
COLORS = {"plant": "#3f9b4f", "herbivore": "#3a78c2", "predator": "#d0453a"}


def load(path):
    """CSV を {列名: numpy配列} で返す。"""
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        raise ValueError(f"{path}: データ行がありません")
    return {k: np.array([float(r[k]) for r in rows]) for k in rows[0]}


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


def predator_lag(prey, pred, dt, max_lag_steps=3000):
    """捕食者の増減が被食者から何ステップ遅れるか（相互相関が最大になる遅れ）。"""
    a = prey - prey.mean()
    b = pred - pred.mean()
    if not a.any() or not b.any():
        return None, None
    best_k, best_r = 0, -2.0
    for k in range(0, min(len(a) - 10, int(max_lag_steps / dt)) + 1):
        r = np.corrcoef(a[: len(a) - k], b[k:])[0, 1]
        if r > best_r:
            best_k, best_r = k, r
    return int(best_k * dt), float(best_r)


def summarize(path, burn_in):
    d = load(path)
    step = d["step"]
    dt = step[1] - step[0] if len(step) > 1 else 1
    start = int(len(step) * burn_in)  # 初期状態の影響を除くため先頭を捨てる
    s = {"file": os.path.basename(path), "steps": int(step[-1])}

    for sp in SPECIES:
        x = d[sp][start:]
        s[f"{sp}_mean"] = round(float(x.mean()), 1)
        s[f"{sp}_std"] = round(float(x.std()), 1)
        s[f"{sp}_min"] = int(x.min())
        s[f"{sp}_max"] = int(x.max())
    s["herbivore_extinct_at"] = extinction_step(step, d["herbivore"])
    s["predator_extinct_at"] = extinction_step(step, d["predator"])

    h, p = d["herbivore"][start:], d["predator"][start:]
    s["herbivore_period"], s["herbivore_period_ac"] = dominant_period(h, dt)
    s["predator_period"], s["predator_period_ac"] = dominant_period(p, dt)
    s["predator_lag"], s["lag_corr"] = predator_lag(h, p, dt)
    if s["lag_corr"] is not None:
        s["lag_corr"] = round(s["lag_corr"], 2)

    # 100 ステップ・1 個体あたりの出生・死亡（個体数で割って種の規模の違いをならす）
    span = (step[-1] - step[start]) / 100 or 1
    for sp, events in [("herbivore", ["Born", "Starved", "Eaten"]), ("predator", ["Born", "Starved"])]:
        mean_pop = d[sp][start:].mean() or 1
        for e in events:
            s[f"{sp}_{e.lower()}_rate"] = round(float(d[sp + e][start + 1:].sum() / span / mean_pop), 3)
    return s, d


def plot(path, d):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    step = d["step"]
    fig, ax = plt.subplots(3, 1, figsize=(10, 9), sharex=True)
    for sp in SPECIES:
        ax[0].plot(step, d[sp], color=COLORS[sp], label=sp, lw=1.2)
    ax[0].set_ylabel("population")
    ax[0].legend(loc="upper right")

    ax[1].plot(step, d["herbivoreEnergy"], color=COLORS["herbivore"], label="herbivore", lw=1)
    ax[1].plot(step, d["predatorEnergy"], color=COLORS["predator"], label="predator", lw=1)
    ax[1].set_ylabel("mean energy")
    ax[1].legend(loc="upper right")

    w = max(1, len(step) // 200)  # 出来事の件数はばらつくので移動平均でならす
    kernel = np.ones(w) / w
    for key, color, ls in [
        ("herbivoreBorn", COLORS["herbivore"], "-"),
        ("herbivoreEaten", COLORS["herbivore"], ":"),
        ("herbivoreStarved", COLORS["herbivore"], "--"),
        ("predatorBorn", COLORS["predator"], "-"),
        ("predatorStarved", COLORS["predator"], "--"),
    ]:
        ax[2].plot(step, np.convolve(d[key], kernel, mode="same"), color=color, ls=ls, label=key, lw=1)
    ax[2].set_ylabel(f"events / record (avg of {w})")
    ax[2].set_xlabel("step")
    ax[2].legend(loc="upper right", fontsize=8, ncol=2)

    fig.suptitle(os.path.basename(path))
    fig.tight_layout()
    out = os.path.splitext(path)[0] + ".png"
    fig.savefig(out, dpi=100)
    plt.close(fig)
    return out


def print_summary(s):
    print(f"== {s['file']}  ({s['steps']} steps)")
    for sp in SPECIES:
        print(f"  {sp:9s} mean {s[sp + '_mean']:7.1f}  std {s[sp + '_std']:6.1f}  "
              f"min {s[sp + '_min']:4d}  max {s[sp + '_max']:4d}")
    print(f"  extinct   herbivore {s['herbivore_extinct_at']}  predator {s['predator_extinct_at']}")
    print(f"  period    herbivore {s['herbivore_period']} (ac={s['herbivore_period_ac']})  "
          f"predator {s['predator_period']} (ac={s['predator_period_ac']}) steps  ※ac が小さいと周期は曖昧")
    print(f"  lag       predator follows herbivore by {s['predator_lag']} steps (r={s['lag_corr']})  ※r が小さいと遅れは曖昧")
    print(f"  rates /100steps/individual  herbivore born {s['herbivore_born_rate']} "
          f"starved {s['herbivore_starved_rate']} eaten {s['herbivore_eaten_rate']} | "
          f"predator born {s['predator_born_rate']} starved {s['predator_starved_rate']}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", help="CSV ファイル（ワイルドカード可）")
    ap.add_argument("--burn-in", type=float, default=0.1, help="統計から除く先頭の割合（既定 0.1）")
    ap.add_argument("--no-plot", action="store_true", help="グラフを出力しない")
    args = ap.parse_args()

    paths = sorted({p for pattern in args.files for p in glob.glob(pattern)})
    if not paths:
        sys.exit("CSV が見つかりません: " + " ".join(args.files))

    rows = []
    for path in paths:
        s, d = summarize(path, args.burn_in)
        print_summary(s)
        if not args.no_plot:
            print("  plot ->", plot(path, d))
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
