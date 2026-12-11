"""Create a system flowchart for the PBL report."""
from pathlib import Path
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

OUT = Path(__file__).resolve().parent / "flowchart_system.png"

boxes = [
    (0.35, 0.88, "1. Data\nCHIRPS monthly rainfall + NOAA ONI"),
    (0.35, 0.74, "2. Preprocess\nRegrid 0.05°→0.25°, west-coast mask, SPI-3 target"),
    (0.35, 0.60, "3. Rolling-origin fold\nTrain on years < Y; test year Y; no leakage"),
    (0.02, 0.42, "Climatology\n(pred = 0)"),
    (0.22, 0.42, "Persistence\nlast SPI"),
    (0.42, 0.42, "ONI ridge\nlags × season"),
    (0.62, 0.42, "LSTM heads\nONI / PCA / rand-CNN / SSL-CNN"),
    (0.35, 0.26, "4. Score on held-out year\nACC, RMSE, MSESS vs climatology"),
    (0.35, 0.12, "5. Year-block bootstrap\n95% CI + paired SSL vs baselines"),
]

fig, ax = plt.subplots(figsize=(11, 13))
ax.set_xlim(0, 1)
ax.set_ylim(0, 1)
ax.axis("off")
ax.set_title("System Flow Chart: Phase-1 Seasonal SPI-3 Pipeline", fontsize=13, pad=8, fontweight="bold")

def draw(x, y, text, w=0.30, h=0.09, fc="#e8f1fb", ec="#1f4e79"):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.012,rounding_size=0.02",
                                linewidth=1.4, facecolor=fc, edgecolor=ec))
    ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=8.5, color="#1a1a1a")
    return x + w / 2, y

for x, y, t in boxes[:3]:
    draw(x, y, t, w=0.30, h=0.10)
for x, y, t in boxes[3:7]:
    draw(x, y, t, w=0.18, h=0.11, fc="#fff4e0")
for x, y, t in boxes[7:]:
    draw(x, y, t, w=0.30, h=0.10, fc="#e7f6e7", ec="#2e7d32")

def arrow(x1, y1, x2, y2):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle="-|>", mutation_scale=12,
                                 linewidth=1.2, color="#333"))

cx = 0.50
arrow(cx, 0.88, cx, 0.84)
arrow(cx, 0.74, cx, 0.70)
arrow(cx, 0.60, cx, 0.53)
for x in (0.11, 0.31, 0.51, 0.71):
    arrow(cx, 0.60, x, 0.53)
arrow(0.11, 0.42, cx, 0.36)
arrow(0.31, 0.42, cx, 0.36)
arrow(0.51, 0.42, cx, 0.36)
arrow(0.71, 0.42, cx, 0.36)
arrow(cx, 0.26, cx, 0.22)

ax.text(0.50, 0.035,
        "Decision: SSL-CNN is retained only if its MSESS CI vs ONI-ridge, LSTM-ONI,\n"
        "PCA and random-CNN all exclude zero on the positive side.",
        ha="center", va="center", fontsize=8, style="italic")

fig.tight_layout()
fig.savefig(OUT, dpi=160, bbox_inches="tight", facecolor="white")
plt.close()
print("wrote", OUT)
