"use client";

import { useActionState, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DocViewerModal, type ViewerTarget } from "@/components/doc-viewer-modal";
import { RouteLink } from "@/components/route-link";
import { EmptyState } from "@/components/ui/empty-state";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import {
  extractTaskDraftsFromRows,
  formatTaskDraftsChecklist,
  parseTabularSheetText,
} from "@/modules/copilot/sheet-tasks";
import { buildGoogleEditUrl, buildGoogleEmbedUrl } from "@/modules/docs/google-url";
import type { DocKind, DocPreviewResponse, DocResource } from "@/modules/docs/types";
import { archiveDocResourceAction, saveDocResourceAction, type DocActionState } from "./actions";

const initialState: DocActionState = { status: "idle", message: "" };

const kindLabel: Record<DocKind, string> = {
  DRIVE_FOLDER: "Folder Drive",
  SPREADSHEET: "Google Sheets",
  CANVA: "Desain Canva",
};

export function DocsExplorer({
  workspaceId,
  resources,
  subEvents,
  canManage,
  apiConfigured,
}: {
  workspaceId: string;
  resources: DocResource[];
  subEvents: Array<{ id: string; name: string }>;
  canManage: boolean;
  apiConfigured: boolean;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(resources[0]?.id ?? null);
  const [preview, setPreview] = useState<DocPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [showEmbed, setShowEmbed] = useState(false);
  const [filterKind, setFilterKind] = useState<"ALL" | DocKind>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [selectedKind, setSelectedKind] = useState<DocKind>("DRIVE_FOLDER");
  const [archiveNotice, setArchiveNotice] = useState<DocActionState>(initialState);
  const [modalTarget, setModalTarget] = useState<ViewerTarget | null>(null);
  const [pastedRowsText, setPastedRowsText] = useState("");
  const [draftCopied, setDraftCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  const previewAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastRefreshedRevisionRef = useRef(0);

  const handleCloseModal = useCallback(() => {
    setModalTarget(null);
  }, []);

  function openPopupModal(item: DocResource) {
    setModalTarget({
      title: item.title,
      kind: item.kind,
      externalUrl: item.url,
      previewUrl: buildGoogleEmbedUrl(item.kind, item.external_id),
      editUrl: buildGoogleEditUrl(item.kind, item.external_id),
    });
  }

  const boundSave = saveDocResourceAction.bind(null, workspaceId);
  const [saveState, saveAction, saving] = useActionState(boundSave, initialState);

  useEffect(() => {
    if (
      saveState.status === "success"
      && typeof saveState.revision === "number"
      && saveState.revision > lastRefreshedRevisionRef.current
    ) {
      lastRefreshedRevisionRef.current = saveState.revision;
      setSelectedKind("DRIVE_FOLDER");
      setAddDrawerOpen(false);
      startTransition(() => {
        router.refresh();
      });
    }
  }, [saveState.status, saveState.revision, router]);

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return resources.filter((item) => {
      if (filterKind !== "ALL" && item.kind !== filterKind) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q)
        || (item.note ?? "").toLowerCase().includes(q)
        || (item.sub_event ?? "").toLowerCase().includes(q)
        || kindLabel[item.kind].toLowerCase().includes(q)
      );
    });
  }, [filterKind, resources, deferredSearch]);

  const activeResource = useMemo(
    () => resources.find((item) => item.id === selectedId) ?? null,
    [resources, selectedId],
  );

  const sheetDrafts = useMemo(() => {
    if (!preview || preview.resource.kind !== "SPREADSHEET") return [];
    const sheetTitle = preview.sheet?.spreadsheetTitle || preview.resource.title;
    if (preview.sheet && preview.sheet.rows.length > 0) {
      return extractTaskDraftsFromRows(sheetTitle, preview.sheet.rows, 8);
    }
    if (pastedRowsText.trim()) {
      return extractTaskDraftsFromRows(sheetTitle, parseTabularSheetText(pastedRowsText), 8);
    }
    return [];
  }, [preview, pastedRowsText]);

  async function copySheetDrafts() {
    if (!preview || sheetDrafts.length === 0) return;
    const text = formatTaskDraftsChecklist(preview.sheet?.spreadsheetTitle || preview.resource.title, sheetDrafts);
    try {
      await navigator.clipboard.writeText(text);
      setDraftCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setDraftCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setDraftCopied(false);
    }
  }

  async function openPreview(resource: DocResource) {
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setSelectedId(resource.id);
    setPreview(null);
    setPreviewError(null);
    setShowEmbed(false);
    setPastedRowsText("");
    setDraftCopied(false);
    setLoading(true);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/docs/${resource.id}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const payload = (await response.json().catch(() => ({}))) as DocPreviewResponse & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setPreviewError(payload.error || "Pratinjau belum dapat dimuat.");
      } else {
        setPreview(payload);
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        return;
      }
      setPreviewError("Koneksi ke pratinjau dokumen terputus.");
    } finally {
      if (previewAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }

  function handleArchive(resourceId: string) {
    startTransition(async () => {
      try {
        const result = await archiveDocResourceAction(workspaceId, resourceId);
        setArchiveNotice(result);
        if (result.status === "success") {
          if (selectedId === resourceId) {
            setSelectedId(null);
            setPreview(null);
          }
          startTransition(() => {
            router.refresh();
          });
        }
      } catch {
        setArchiveNotice({
          status: "error",
          message: "Koneksi gagal saat mengarsipkan tautan dokumen.",
        });
      }
    });
  }

  return (
    <div className="docs-layout">
      {!apiConfigured && (
        <p className="docs-mode-note" role="status">
          Mode tautan &amp; embed langsung aktif.
          {canManage ? " Daftar berkas otomatis via Google API dapat diaktifkan pada konfigurasi server." : ""}
        </p>
      )}

      {saveState.status === "success" && (
        <p className="notice notice-success" role="status">
          {saveState.message}
        </p>
      )}

      {archiveNotice.status !== "idle" && (
        <p className={`notice ${archiveNotice.status === "error" ? "notice-error" : "notice-success"}`} role={archiveNotice.status === "error" ? "alert" : "status"}>
          {archiveNotice.message}
        </p>
      )}

      {/* Bar Pencarian + Filter 1-Baris + Primary CTA Tambah Tautan */}
      <div className="docs-filter-bar">
        <div className="docs-search-field">
          <label htmlFor="docs-search-input" className="sr-only">
            Cari dokumen, spreadsheet, atau desain Canva
          </label>
          <input
            id="docs-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul dokumen, sub-event, atau catatan…"
          />
        </div>

        <div className="docs-toolbar" role="group" aria-label="Filter sumber dokumen">
          {(["ALL", "DRIVE_FOLDER", "SPREADSHEET", "CANVA"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={filterKind === option ? "primary" : "secondary"}
              onClick={() => setFilterKind(option)}
              aria-pressed={filterKind === option}
            >
              {option === "ALL" ? `Semua (${resources.length})` : kindLabel[option]}
            </button>
          ))}
        </div>

        {canManage && (
          <button
            type="button"
            className="primary docs-add-cta"
            onClick={() => setAddDrawerOpen(true)}
          >
            + Tambah Tautan Dokumen
          </button>
        )}
      </div>

      {resources.length === 0 ? (
        <EmptyState
          icon="folder"
          title="Unit ini belum memiliki tautan dokumen"
          description="Tautkan Folder Google Drive, Mastersheet Rundown, atau desain Canva agar seluruh panitia selalu membuka versi terbaru yang sama."
          action={
            canManage ? (
              <button type="button" className="primary" onClick={() => setAddDrawerOpen(true)}>
                + Tambah Tautan Dokumen Pertama
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="docs-grid">
          <section aria-labelledby="docs-list-heading" className="docs-list-panel">
            <h2 id="docs-list-heading">Sumber terhubung ({filtered.length})</h2>
            {filtered.length === 0 ? (
              <EmptyState
                icon="document"
                title="Tidak ada dokumen yang cocok"
                description="Coba kata kunci pencarian lain atau pilih kategori Semua."
                action={
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setFilterKind("ALL");
                      setSearchQuery("");
                    }}
                  >
                    Reset Filter
                  </button>
                }
              />
            ) : (
              <ul className="docs-list">
                {filtered.map((item) => (
                  <li key={item.id} className={selectedId === item.id ? "docs-item docs-item-active cv-auto" : "docs-item cv-auto"}>
                    <div className="docs-item-meta">
                      <span className="docs-badge">{kindLabel[item.kind]}</span>
                      {item.sub_event && <span className="docs-scope">{item.sub_event}</span>}
                    </div>
                    <h3>{item.title}</h3>
                    {item.note && <p className="team-muted">{item.note}</p>}
                    <div className="docs-item-actions">
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => openPopupModal(item)}
                      >
                        Buka Popup Viewer
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => openPreview(item)}
                      >
                        Lihat pratinjau
                      </button>
                      <a className="plain-button" href={item.url} target="_blank" rel="noopener noreferrer">
                        Buka asli ↗
                      </a>
                      {canManage && (
                        <button
                          type="button"
                          className="plain-button team-danger"
                          disabled={isPending}
                          onClick={() => handleArchive(item.id)}
                        >
                          Arsipkan
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="docs-preview-heading" className="docs-preview-panel">
            <h2 id="docs-preview-heading">Pratinjau read-only</h2>
            {!activeResource && (
              <EmptyState
                icon="document"
                title="Pilih dokumen untuk pratinjau"
                description="Klik Lihat pratinjau atau Buka Popup Viewer pada salah satu folder Drive, Google Sheets, atau Canva di sebelah kiri."
              />
            )}
            {activeResource && !preview && !loading && !previewError && (
              <div className="docs-preview-empty">
                <p><strong>{activeResource.title}</strong> siap ditampilkan.</p>
                <div className="docs-item-actions">
                  <button type="button" className="primary" onClick={() => openPreview(activeResource)}>
                    Muat pratinjau
                  </button>
                  <button type="button" className="secondary" onClick={() => openPopupModal(activeResource)}>
                    Buka Popup Viewer
                  </button>
                </div>
              </div>
            )}
            {loading && (
              <div className="docs-preview-skeleton" role="status" aria-busy="true" aria-label="Memuat pratinjau dokumen">
                <span className="skeleton-bar skeleton-bar-lg" aria-hidden="true" />
                <span className="skeleton-bar skeleton-bar-md" aria-hidden="true" />
                <span className="skeleton-bar skeleton-bar-sm" aria-hidden="true" />
              </div>
            )}
            {previewError && <p className="notice notice-error" role="alert">{previewError}</p>}

            {preview && (
              <div className="docs-preview-content">
                <div className="docs-preview-head">
                  <div>
                    <strong>{preview.resource.title}</strong>
                    <p className="field-hint">
                      Sumber: {preview.source === "google_api" ? (preview.cached ? "Google API (cache)" : "Google API") : "Tautan embed"}
                    </p>
                  </div>
                  <div className="docs-item-actions">
                    <button type="button" className="secondary" onClick={() => setShowEmbed((prev) => !prev)}>
                      {showEmbed ? "Tutup embed" : "Tampilkan embed"}
                    </button>
                    <a className="secondary" href={preview.resource.url} target="_blank" rel="noopener noreferrer">
                      Buka asli ↗
                    </a>
                  </div>
                </div>

                {preview.message && <p className="notice notice-info">{preview.message}</p>}

                {preview.files && (
                  preview.files.length === 0 ? (
                    <p className="team-muted">Folder ini kosong atau tidak memiliki berkas publik.</p>
                  ) : (
                    <ul className="docs-file-list">
                      {preview.files.map((file) => (
                        <li key={file.id} className="docs-file-row">
                          <div>
                            <a href={file.webViewLink} target="_blank" rel="noopener noreferrer">{file.name}</a>
                            <p className="field-hint">{file.category} · {file.sizeLabel}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )
                )}

                {preview.sheet && (
                  <div className="docs-table-wrap">
                    <p className="field-hint">
                      {preview.sheet.spreadsheetTitle} ({preview.sheet.range})
                      {preview.sheet.truncated ? " — menampilkan 40 baris pertama." : ""}
                    </p>
                    {preview.sheet.headers.length === 0 ? (
                      <p className="team-muted">Rentang spreadsheet belum memiliki data.</p>
                    ) : (
                      <table className="docs-table">
                        <thead>
                          <tr>
                            {preview.sheet.headers.map((header, idx) => (
                              <th key={`${header}-${idx}`} scope="col">{header || `Kolom ${idx + 1}`}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {preview.sheet.rows.map((row, rowIdx) => (
                            <tr key={rowIdx}>
                              {preview.sheet!.headers.map((_, colIdx) => (
                                <td key={colIdx}>{row[colIdx] ?? ""}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {preview.resource.kind === "SPREADSHEET" && (
                  <div className="docs-drafts-card">
                    <div className="docs-drafts-head">
                      <div>
                        <strong>Ekstrak draft tugas dari rundown Sheet</strong>
                        <p className="field-hint">
                          Read-only tanpa auto-write ke Event Hub. Format kolom: Waktu · Kegiatan · Lokasi · PIC.
                        </p>
                      </div>
                      <div className="docs-item-actions">
                        {sheetDrafts.length > 0 && (
                          <button type="button" className="secondary" onClick={copySheetDrafts}>
                            {draftCopied ? "Checklist tersalin" : "Salin checklist"}
                          </button>
                        )}
                        {activeResource?.sub_event_id && (
                          <RouteLink
                            className="plain-button"
                            href={`/workspace/${workspaceId}/events/${activeResource.sub_event_id}`}
                          >
                            Buka Event Hub →
                          </RouteLink>
                        )}
                      </div>
                    </div>

                    {(!preview.sheet || preview.sheet.rows.length === 0) && (
                      <details className="docs-draft-paste">
                        <summary>Tempel baris dari Google Sheets (TSV/CSV) untuk ekstrak cepat</summary>
                        <div className="field">
                          <label htmlFor="sheet-paste-input">Salin baris rundown dari Google Sheets lalu tempel di sini</label>
                          <textarea
                            id="sheet-paste-input"
                            rows={4}
                            value={pastedRowsText}
                            onChange={(event) => setPastedRowsText(event.target.value)}
                            placeholder={"Waktu\tKegiatan\tLokasi\tPIC\n07:30\tBriefing Panitia\tGraha ITS\tAcara"}
                          />
                        </div>
                      </details>
                    )}

                    {sheetDrafts.length > 0 && (
                      <ul className="docs-draft-list">
                        {sheetDrafts.map((draft) => (
                          <li key={draft.id} className="docs-draft-item">
                            <span className="docs-badge">{draft.source}</span>
                            <div>
                              <strong>{draft.title}</strong>
                              <p className="field-hint">{draft.meta}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {(showEmbed || preview.source === "link_only") && (
                  <iframe
                    title={`Pratinjau ${preview.resource.title}`}
                    src={preview.embedUrl}
                    className="docs-embed"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SlideOverDrawer Tambah Tautan Dokumen */}
      <SlideOverDrawer
        open={canManage && addDrawerOpen}
        onClose={() => setAddDrawerOpen(false)}
        kicker="Vault Tautan Resmi"
        title="Tambah Tautan Dokumen"
        subtitle="Simpan tautan Google Drive, Sheets, atau Canva tanpa menduplikasi berkas asli."
      >
        <form action={saveAction} className="docs-form">
          {saveState.status === "error" && (
            <p className="notice notice-error" role="alert">
              {saveState.message}
            </p>
          )}
          <div className="field">
            <label htmlFor="doc-title">Judul</label>
            <input
              id="doc-title"
              name="title"
              required
              maxLength={120}
              defaultValue={saveState.values?.title ?? ""}
              placeholder="Mis. Master Rundown SF-01"
            />
          </div>
          <div className="field">
            <label htmlFor="doc-kind">Jenis sumber</label>
            <select
              id="doc-kind"
              name="kind"
              value={selectedKind}
              onChange={(event) => setSelectedKind(event.target.value as DocKind)}
            >
              <option value="DRIVE_FOLDER">Folder Google Drive</option>
              <option value="SPREADSHEET">Google Sheets</option>
              <option value="CANVA">Desain Canva</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="doc-url">Tautan sumber resmi</label>
            <input
              id="doc-url"
              name="url"
              type="url"
              required
              defaultValue={saveState.values?.url ?? ""}
              placeholder={
                selectedKind === "DRIVE_FOLDER"
                  ? "https://drive.google.com/drive/folders/..."
                  : selectedKind === "CANVA"
                    ? "https://www.canva.com/design/..."
                    : "https://docs.google.com/spreadsheets/d/..."
              }
            />
          </div>
          <div className="field">
            <label htmlFor="doc-sub-event">Sub-event (opsional)</label>
            <select
              key={saveState.values?.sub_event_id ?? ""}
              id="doc-sub-event"
              name="sub_event_id"
              defaultValue={saveState.values?.sub_event_id ?? ""}
            >
              <option value="">Seluruh workspace</option>
              {subEvents.map((event) => (
                <option key={event.id} value={event.id}>{event.name}</option>
              ))}
            </select>
          </div>
          {selectedKind === "SPREADSHEET" && (
            <div className="field">
              <label htmlFor="doc-range">Rentang baca default (opsional)</label>
              <input
                id="doc-range"
                name="sheet_range"
                maxLength={120}
                defaultValue={saveState.values?.sheet_range ?? ""}
                placeholder="A1:Z50"
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="doc-note">Catatan (opsional)</label>
            <textarea
              id="doc-note"
              name="note"
              rows={2}
              maxLength={500}
              defaultValue={saveState.values?.note ?? ""}
            />
          </div>
          <div className="docs-item-actions">
            <button type="submit" className="primary" disabled={saving}>
              {saving ? "Menyimpan..." : "Simpan Tautan"}
            </button>
            <button type="button" className="secondary" disabled={saving} onClick={() => setAddDrawerOpen(false)}>
              Batal
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      <DocViewerModal target={modalTarget} onClose={handleCloseModal} />
    </div>
  );
}
