#!/usr/bin/env python3
"""生成小程序内置图形资源（图标 / 占位图）。

不依赖字体：图形全部用几何形状绘制，避免不同设备字体缺字。
运行：python3 scripts/gen-assets.py
"""
import math
import os

from PIL import Image, ImageChops, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "miniprogram", "images")

MALE = (60, 110, 159, 255)      # #3C6E9F
FEMALE = (168, 92, 122, 255)    # #A85C7A
BG = (233, 234, 230, 255)       # #E9EAE6
INK = (201, 204, 196, 255)      # #C9CCC4
EYE = (255, 255, 255, 255)


def draw_male(size=96):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    w = max(4, size // 14)
    cx, cy, r = size * 0.42, size * 0.60, size * 0.26
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=MALE, width=w)
    # 箭头：从圆心指向右上
    x1, y1 = cx + r * 0.72, cy - r * 0.72
    x2, y2 = size * 0.88, size * 0.12
    d.line([x1, y1, x2, y2], fill=MALE, width=w)
    head = size * 0.16
    d.line([x2, y2, x2 - head, y2 + head * 0.15], fill=MALE, width=w)
    d.line([x2, y2, x2 - head * 0.15, y2 + head], fill=MALE, width=w)
    return img


def draw_female(size=96):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    w = max(4, size // 14)
    cx, cy, r = size * 0.50, size * 0.38, size * 0.26
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=FEMALE, width=w)
    d.line([cx, cy + r, cx, size * 0.90], fill=FEMALE, width=w)
    d.line([cx - size * 0.16, size * 0.74, cx + size * 0.16, size * 0.74], fill=FEMALE, width=w)
    return img


def draw_placeholder(size=600):
    img = Image.new("RGBA", (size, size), BG)
    d = ImageDraw.Draw(img)
    cx, cy = size / 2, size / 2
    # 猫头
    r = size * 0.20
    d.ellipse([cx - r, cy - r * 0.9, cx + r, cy + r * 1.1], fill=INK)
    # 两只耳朵
    ear = size * 0.10
    d.polygon([(cx - r * 0.85, cy - r * 0.55), (cx - r * 0.95, cy - r * 0.55 - ear),
               (cx - r * 0.25, cy - r * 0.75)], fill=INK)
    d.polygon([(cx + r * 0.85, cy - r * 0.55), (cx + r * 0.95, cy - r * 0.55 - ear),
               (cx + r * 0.25, cy - r * 0.75)], fill=INK)
    # 眼睛
    eye = size * 0.022
    for dx in (-0.42, 0.42):
        d.ellipse([cx + r * dx - eye, cy - eye, cx + r * dx + eye, cy + eye], fill=EYE)
    return img


WHITE = (255, 255, 255, 255)
PINK = (200, 90, 130, 255)      # #C85A82 「沉粉色」：点过赞的心
STAR_GRAY = (162, 169, 176, 255)  # #A2A9B0 未收藏的空心灰星（与 tabBar 未选中图标同灰）
STAR_YELLOW = (232, 179, 60, 255)  # #E8B33C 已收藏的实心黄星
ICON_GRAY = (162, 169, 176, 255)   # tabBar 未选中图标
ICON_GREEN = (7, 193, 96, 255)     # tabBar 选中图标（与 home-active 一致）
UNKNOWN_GRAY = (150, 158, 166, 255)  # #969EA6 性别未知图标


def _heart_mask(size):
    """爱心遮罩：两个圆 + 一个倒三角，全部用几何形状画，不依赖字体。"""
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    cx, cy = size * 0.5, size * 0.34
    r = size * 0.235
    for dx in (-0.92, 0.92):
        ox = cx + r * dx
        d.ellipse([ox - r, cy - r, ox + r, cy + r], fill=255)
    d.polygon(
        [(cx - r * 1.85, cy + r * 0.42), (cx + r * 1.85, cy + r * 0.42), (cx, size * 0.90)],
        fill=255,
    )
    return mask


def draw_heart(color, size=96):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.paste(color, mask=_heart_mask(size))
    return img


def draw_broken_heart(color, size=96):
    """心碎：爱心中间劈开一道锯齿裂缝（用遮罩相减，不画字）。"""
    mask = _heart_mask(size)
    gap = Image.new("L", (size, size), 255)
    d = ImageDraw.Draw(gap)
    w = max(3, int(size * 0.075))
    cx = size * 0.5
    zigzag = [
        (cx, size * 0.12),
        (cx - size * 0.09, size * 0.34),
        (cx + size * 0.09, size * 0.50),
        (cx - size * 0.07, size * 0.66),
        (cx + size * 0.03, size * 0.95),
    ]
    d.line(zigzag, fill=0, width=w, joint="curve")
    mask = ImageChops.multiply(mask, gap)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.paste(color, mask=mask)
    return img


def _star_points(size, outer=0.47, inner=0.205):
    """五角星顶点：10 个点交替内外半径，从正上方开始顺时针。"""
    cx, cy = size * 0.5, size * 0.52
    pts = []
    for i in range(10):
        r = size * (outer if i % 2 == 0 else inner)
        ang = math.radians(-90 + i * 36)
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    return pts


def draw_star(color, size=96, hollow=False):
    """收藏星：实心 = 已收藏，空心（描边）= 未收藏。"""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts = _star_points(size)
    if hollow:
        w = max(3, int(size * 0.07))
        d.line(pts + [pts[0]], fill=color, width=w, joint="curve")
    else:
        d.polygon(pts, fill=color)
    return img


def draw_stats_icon(color, size=48):
    """数据 tab 图标：三根圆角柱（柱状图），不带文字。"""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bar_w = size * 0.18
    gap = size * 0.10
    total = bar_w * 3 + gap * 2
    x = (size - total) / 2
    base = size * 0.86
    radius = size * 0.05
    for height in (size * 0.34, size * 0.52, size * 0.72):
        d.rounded_rectangle([x, base - height, x + bar_w, base], radius=radius, fill=color)
        x += bar_w + gap
    return img


def draw_ai_icon(color, size=48):
    """AI tab 图标：圆角对话气泡 + 右上角小星点（不依赖字体）。"""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 气泡主体
    left = size * 0.10
    top = size * 0.16
    right = size * 0.82
    bottom = size * 0.72
    radius = size * 0.20
    d.rounded_rectangle([left, top, right, bottom], radius=radius, fill=color)
    # 气泡尾巴（左下三角）
    d.polygon(
        [
            (size * 0.24, bottom - size * 0.02),
            (size * 0.20, size * 0.90),
            (size * 0.42, bottom - size * 0.02),
        ],
        fill=color,
    )
    # 右上角星点（挖空成负形）
    cx = size * 0.80
    cy = size * 0.20
    r = size * 0.11
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(0, 0, 0, 0))
    return img


def draw_unknown_sex(size=96):
    """性别未知：灰色问号（圆弧 + 短线 + 圆点，不依赖字体）。"""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    w = max(4, size // 14)
    cx = size * 0.5
    r = size * 0.215
    hook_cy = size * 0.34
    # 上半圆钩（从 9 点走到 3 点）
    d.arc([cx - r, hook_cy - r, cx + r, hook_cy + r], start=180, end=360, fill=UNKNOWN_GRAY, width=w)
    # 钩右侧向下收窄到中心
    d.line([cx + r, hook_cy, cx + r * 0.5, hook_cy + r * 1.1], fill=UNKNOWN_GRAY, width=w)
    d.line([cx + r * 0.5, hook_cy + r * 1.1, cx, hook_cy + r * 1.55], fill=UNKNOWN_GRAY, width=w)
    # 问号的点
    dot = r * 0.30
    dot_cy = hook_cy + r * 2.45
    d.ellipse([cx - dot, dot_cy - dot, cx + dot, dot_cy + dot], fill=UNKNOWN_GRAY)
    return img


def main():
    os.makedirs(OUT, exist_ok=True)
    draw_male().save(os.path.join(OUT, "sex-male.png"))
    draw_female().save(os.path.join(OUT, "sex-female.png"))
    draw_placeholder().save(os.path.join(OUT, "cat-placeholder.png"), optimize=True)
    draw_heart(WHITE).save(os.path.join(OUT, "like-heart.png"))
    draw_heart(PINK).save(os.path.join(OUT, "like-heart-active.png"))
    draw_broken_heart(WHITE).save(os.path.join(OUT, "unlike-heart.png"))

    # v2 新增：收藏星 / 性别未知 / 数据 tab 图标
    draw_star(STAR_GRAY, hollow=True).save(os.path.join(OUT, "favorite-star.png"))
    draw_star(STAR_YELLOW).save(os.path.join(OUT, "favorite-star-active.png"))
    draw_unknown_sex().save(os.path.join(OUT, "sex-unknown.png"))

    icons = os.path.join(OUT, "icons")
    os.makedirs(icons, exist_ok=True)
    draw_stats_icon(ICON_GRAY).save(os.path.join(icons, "stats.png"))
    draw_stats_icon(ICON_GREEN).save(os.path.join(icons, "stats-active.png"))
    draw_ai_icon(ICON_GRAY).save(os.path.join(icons, "ai.png"))
    draw_ai_icon(ICON_GREEN).save(os.path.join(icons, "ai-active.png"))

    for name in (
        "sex-male.png",
        "sex-female.png",
        "cat-placeholder.png",
        "like-heart.png",
        "like-heart-active.png",
        "unlike-heart.png",
        "favorite-star.png",
        "favorite-star-active.png",
        "sex-unknown.png",
        "icons/stats.png",
        "icons/stats-active.png",
        "icons/ai.png",
        "icons/ai-active.png",
    ):
        path = os.path.join(OUT, name)
        print(f"{name}: {os.path.getsize(path)} bytes")


if __name__ == "__main__":
    main()
