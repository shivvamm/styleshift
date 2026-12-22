"""Label vocabulary for the clothes-parsing model and our piece taxonomy.

We use `mattmdjaga/segformer_b2_clothes`, a SegFormer-B2 fine-tuned on the ATR
human-parsing dataset. It emits 18 classes, listed below in index order. That
gives us segmentation AND classification from a single model — no separate
classifier is needed.

ATR has no dedicated "outerwear" class (jackets and coats land in
"upper-clothes"), so for the MVP we treat upper-clothes as `top`.
"""

from __future__ import annotations

from typing import TypedDict

# Index -> ATR class name. Order matters: it must match the model's id2label.
ATR_LABELS: list[str] = [
    "background",     # 0
    "hat",            # 1
    "hair",           # 2
    "sunglasses",     # 3
    "upper-clothes",  # 4
    "skirt",          # 5
    "pants",          # 6
    "dress",          # 7
    "belt",           # 8
    "left-shoe",      # 9
    "right-shoe",     # 10
    "face",           # 11
    "left-leg",       # 12
    "right-leg",      # 13
    "left-arm",       # 14
    "right-arm",      # 15
    "bag",            # 16
    "scarf",          # 17
]


class Slot(TypedDict):
    slot: str        # our taxonomy: top | bottom | dress | outerwear | accessory | shoes
    display: str     # human name shown in the UI
    title: str       # default `title` we send to Clothsy (improves placement)


# Only real, wear-on-the-body garments we can try on. Face/skin/hair/limbs are
# deliberately absent: those pixels are discarded and never leave the server.
GARMENT_SLOTS: dict[str, Slot] = {
    "upper-clothes": {"slot": "top", "display": "Top", "title": "Top"},
    "dress": {"slot": "dress", "display": "Dress", "title": "Dress"},
    "pants": {"slot": "bottom", "display": "Trousers", "title": "Trousers"},
    "skirt": {"slot": "bottom", "display": "Skirt", "title": "Skirt"},
    "hat": {"slot": "accessory", "display": "Hat", "title": "Hat"},
    "bag": {"slot": "accessory", "display": "Bag", "title": "Bag"},
    "scarf": {"slot": "accessory", "display": "Scarf", "title": "Scarf"},
    "belt": {"slot": "accessory", "display": "Belt", "title": "Belt"},
    "sunglasses": {"slot": "accessory", "display": "Sunglasses", "title": "Sunglasses"},
    "left-shoe": {"slot": "shoes", "display": "Shoes", "title": "Shoes"},
    "right-shoe": {"slot": "shoes", "display": "Shoes", "title": "Shoes"},
}

# Which garment we default to when the look has several. A dress beats a top,
# because a dress already covers the upper body.
PRIMARY_PRIORITY: list[str] = ["dress", "upper-clothes", "pants", "skirt"]


def atr_index_to_label(index: int) -> str:
    if 0 <= index < len(ATR_LABELS):
        return ATR_LABELS[index]
    return "background"
