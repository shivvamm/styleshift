"use client";

import { useEffect, useRef, useState } from "react";

interface UploaderProps {
  label: string;
  hint: string;
  previewUrl: string | null;
  onSelect: (file: File) => void;
  onSelectFiles?: (files: File[]) => void;
  onClear: () => void;
  /** Also accept an image pasted from the clipboard (for the "look" input). */
  pasteTarget?: boolean;
  multiple?: boolean;
  disabled?: boolean;
}

export default function Uploader({
  label,
  hint,
  previewUrl,
  onSelect,
  onSelectFiles,
  onClear,
  pasteTarget = false,
  multiple = false,
  disabled = false,
}: UploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);

  const emit = (files: File[]) => {
    if (files.length === 0) return;
    if (multiple) {
      if (onSelectFiles) onSelectFiles(files);
      else files.forEach(onSelect);
    } else {
      onSelect(files[0]);
    }
  };

  useEffect(() => {
    if (!pasteTarget || disabled) return;
    function handlePaste(event: ClipboardEvent) {
      const items = Array.from(event.clipboardData?.items ?? []).filter((i) =>
        i.type.startsWith("image/"),
      );
      const files = items.map((item) => item.getAsFile()).filter((f): f is File => Boolean(f));
      if (files.length > 0) {
        event.preventDefault();
        emit(multiple ? files : [files[0]]);
      }
    }
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [pasteTarget, disabled, onSelect, onSelectFiles, multiple]);

  if (previewUrl) {
    return (
      <div className="preview">
        {/* object URL from the user's own file — next/image can't take blob URLs */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={previewUrl} alt={`${label} preview`} />
        <button type="button" className="btn btn-sm remove" onClick={onClear}>
          Replace
        </button>
      </div>
    );
  }

  return (
    <label
      className={`dropzone${isOver ? " is-over" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setIsOver(false);
        const files = Array.from(event.dataTransfer.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (files.length > 0) emit(multiple ? files : [files[0]]);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png"
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length > 0) emit(multiple ? files : [files[0]]);
          event.target.value = "";
        }}
      />
      <strong>{label}</strong>
      <span>{hint}</span>
      <span>Click, drop {multiple ? "files" : "a file"}{pasteTarget ? ", or paste" : ""}.</span>
    </label>
  );
}
