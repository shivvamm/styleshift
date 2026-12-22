"use client";

import type { Piece } from "@/lib/types";

interface PiecePickerProps {
  pieces: Piece[];
  /** Piece ids in the order they will be applied, so the badge matches the chain. */
  selected: string[];
  onToggle: (pieceId: string) => void;
  showSource?: boolean;
}

function pieceId(piece: Piece): string {
  return piece.id ?? piece.label;
}

export default function PiecePicker({ pieces, selected, onToggle, showSource = false }: PiecePickerProps) {
  return (
    <div className="pieces">
      {pieces.map((piece) => {
        const id = pieceId(piece);
        const order = selected.indexOf(id);
        const isSelected = order !== -1;
        return (
          <button
            key={id}
            type="button"
            className={`piece${isSelected ? " is-selected" : ""}`}
            aria-pressed={isSelected}
            onClick={() => onToggle(id)}
          >
            <span className="thumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`data:image/png;base64,${piece.previewPng}`}
                alt={piece.display}
              />
              {isSelected && <span className="piece-order">{order + 1}</span>}
            </span>
            <span className="name">{piece.display}</span>
            <span className="meta">
              {Math.round(piece.coverage * 100)}% &middot; {piece.slot}
              {showSource && piece.sourceName ? ` · ${piece.sourceName}` : ""}
            </span>
          </button>
        );
      })}
    </div>
  );
}

