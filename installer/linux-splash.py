#!/usr/bin/env python3
import os
import sys
import threading

try:
    import tkinter as tk
except Exception:
    sys.exit(1)

INSTALLER_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(INSTALLER_DIR, "assets")
HERO_PNG = os.path.join(ASSETS_DIR, "splash-hero.png")
SUITE_PNG = os.path.join(ASSETS_DIR, "splash-suite.png")
ICON_PNG = os.path.join(ASSETS_DIR, "restocash-icon.png")

root = tk.Tk()
root.title("Restocash ERP — Setup")
root.overrideredirect(True)
root.configure(bg="#0B121C")
root.attributes("-topmost", True)

WIDTH, HEIGHT = 820, 520
sx = (root.winfo_screenwidth() - WIDTH) // 2
sy = (root.winfo_screenheight() - HEIGHT) // 2
root.geometry(f"{WIDTH}x{HEIGHT}+{sx}+{sy}")

# Outer gold hairline frame
border = tk.Frame(root, bg="#C4A25F", padx=2, pady=2)
border.pack(fill="both", expand=True)

inner = tk.Frame(border, bg="#0B121C")
inner.pack(fill="both", expand=True)

# Splash image banner
banner_canvas = tk.Canvas(inner, width=816, height=360, bg="#0A101A", highlightthickness=0)
banner_canvas.pack(fill="x")

slides = []
for path in (HERO_PNG, SUITE_PNG):
    if os.path.exists(path):
        try:
            img = tk.PhotoImage(file=path)
            # Subsample slightly if wider than 816
            if img.width() > 820:
                img = img.subsample(max(1, img.width() // 816))
            slides.append(img)
        except Exception:
            pass

slide_idx = [0]
banner_img_id = [None]
if slides:
    banner_img_id[0] = banner_canvas.create_image(408, 180, image=slides[0], anchor="center")
else:
    banner_canvas.create_text(
        408, 165,
        text="RESTOCASH ERP",
        fill="#EACE92",
        font=("Sans", 32, "bold"),
    )
    banner_canvas.create_text(
        408, 215,
        text="Enterprise Hospitality & Financial Management Suite",
        fill="#CBD5E1",
        font=("Sans", 13),
    )

def rotate_slide():
    if len(slides) > 1 and banner_img_id[0] is not None:
        slide_idx[0] = (slide_idx[0] + 1) % len(slides)
        banner_canvas.itemconfig(banner_img_id[0], image=slides[slide_idx[0]])
        root.after(4200, rotate_slide)

if len(slides) > 1:
    root.after(4200, rotate_slide)

# Bottom control deck
deck = tk.Frame(inner, bg="#0D1521", height=156)
deck.pack(fill="both", expand=True)
deck.pack_propagate(False)

top_row = tk.Frame(deck, bg="#0D1521")
top_row.pack(fill="x", padx=24, pady=(18, 8))

icon_photo = None
if os.path.exists(ICON_PNG):
    try:
        raw_icon = tk.PhotoImage(file=ICON_PNG)
        icon_photo = raw_icon.subsample(max(1, raw_icon.width() // 60))
        tk.Label(top_row, image=icon_photo, bg="#0D1521").pack(side="left", padx=(0, 14))
    except Exception:
        pass

text_col = tk.Frame(top_row, bg="#0D1521")
text_col.pack(side="left", fill="x", expand=True)

tk.Label(
    text_col,
    text="RESTOCASH ERP  |  Linux Automated Installer",
    fg="#EACE92",
    bg="#0D1521",
    font=("Sans", 13, "bold"),
    anchor="w",
).pack(fill="x")

status_var = tk.StringVar(value="Preparing installation environment...")
tk.Label(
    text_col,
    textvariable=status_var,
    fg="#D4E0EE",
    bg="#0D1521",
    font=("Sans", 10),
    anchor="w",
).pack(fill="x", pady=(4, 0))

pct_var = tk.StringVar(value="5%")
tk.Label(
    top_row,
    textvariable=pct_var,
    fg="#34D399",
    bg="#0D1521",
    font=("Sans", 14, "bold"),
).pack(side="right")

# Gold progress bar
track = tk.Canvas(deck, width=768, height=12, bg="#1D293B", highlightthickness=0)
track.pack(padx=24, pady=(6, 8))
bar_rect = track.create_rectangle(0, 0, 38, 12, fill="#D4AF37", width=0)

tk.Label(
    deck,
    text="Offline-First Architecture  •  Automatic Cloud Sync  •  Desktop App Ready",
    fg="#94A3B8",
    bg="#0D1521",
    font=("Sans", 8),
    anchor="w",
).pack(fill="x", padx=24)

def update_progress(pct, msg):
    pct = max(0, min(100, int(pct)))
    pct_var.set(f"{pct}%")
    if msg:
        status_var.set(msg)
    track.coords(bar_rect, 0, 0, max(12, int((768 * pct) / 100)), 12)

def stdin_reader():
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        if line == "QUIT":
            root.after(0, root.destroy)
            return
        if "|" in line:
            p, m = line.split("|", 1)
            try:
                root.after(0, update_progress, int(p.strip()), m.strip())
            except Exception:
                pass
    root.after(300, root.destroy)

threading.Thread(target=stdin_reader, daemon=True).start()
root.mainloop()
