"use client";

import { useEffect, useRef, useState } from "react";
import type { DocKind } from "@/modules/docs/types";

export interface ViewerTarget {
  title: string;
  kind: DocKind;
  externalUrl: string;
  previewUrl: string;
  editUrl?: string;
}

export function DocViewerModal({
  target,
  onClose,
}: {
  target: ViewerTarget | null;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"edit" | "preview">("preview");
  const [loading, setLoading] = useState(true);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!target) return;
    setMode(target.kind === "SPREADSHEET" && target.editUrl ? "edit" : "preview");
    setLoading(true);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target]);

  if (!target) return null;

  const iframeSrc =
    target.kind === "SPREADSHEET" && mode === "edit" && target.editUrl
      ? target.editUrl
      : target.previewUrl;

  const kindLabel =
    target.kind === "SPREADSHEET"
      ? "Google Sheets"
      : target.kind === "DRIVE_FOLDER"
        ? "Google Drive"
        : "Desain Canva";

  return (
    <div
      className="doc-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="doc-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Viewer ${target.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="doc-modal-header">
          <div className="doc-modal-title">
            <span className="docs-badge">{kindLabel}</span>
            <strong>{target.title}</strong>
          </div>

          <div className="doc-modal-actions">
            {target.kind === "SPREADSHEET" && target.editUrl && (
              <div className="doc-modal-switch" role="group" aria-label="Mode tampilan spreadsheet">
                <button
                  type="button"
                  className={mode === "edit" ? "primary" : "secondary"}
                  onClick={() => {
                    if (mode !== "edit") {
                      setMode("edit");
                      setLoading(true);
                    }
                  }}
                >
                  Full Editor
                </button>
                <button
                  type="button"
                  className={mode === "preview" ? "primary" : "secondary"}
                  onClick={() => {
                    if (mode !== "preview") {
                      setMode("preview");
                      setLoading(true);
                    }
                  }}
                >
                  Pratinjau Grid
                </button>
              </div>
            )}
            <a
              className="secondary"
              href={target.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Buka di tab baru ↗
            </a>
            <button type="button" className="plain-button doc-modal-close" onClick={onClose}>
              Tutup (Esc)
            </button>
          </div>
        </header>

        <div className="doc-modal-body">
          {loading && (
            <div className="doc-modal-loader" role="status">
              <span>Memuat {kindLabel}…</span>
            </div>
          )}
          <iframe
            key={iframeSrc}
            src={iframeSrc}
            title={`Pratinjau ${target.title}`}
            className="doc-modal-iframe"
            allow="clipboard-read; clipboard-write; fullscreen"
            onLoad={() => setLoading(false)}
          />
        </div>
      </div>
    </div>
  );
}
