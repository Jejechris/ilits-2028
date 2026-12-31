"use client";

import { useEffect, useRef, useState } from "react";
import { buildLpjCsv, lpjFilename } from "@/modules/finance/lpj-export";
import type { DisbursementListResponse, FinanceDetail, Summary } from "@/modules/finance/types";

export function LpjExportActions({
  workspaceName,
  summary,
  detail,
  disbursements,
}: {
  workspaceName: string;
  summary: Summary;
  detail: FinanceDetail;
  disbursements?: DisbursementListResponse | null;
}) {
  const [downloaded, setDownloaded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  function handleDownloadCsv() {
    const csv = buildLpjCsv(workspaceName, summary, detail, new Date(), disbursements);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = lpjFilename(workspaceName);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setDownloaded(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setDownloaded(false);
      timerRef.current = null;
    }, 2400);
  }

  return (
    <div className="lpj-actions" role="group" aria-label="Ekspor laporan LPJ">
      <button type="button" className="primary" onClick={handleDownloadCsv}>
        {downloaded ? "CSV LPJ terunduh ✓" : "Unduh Rekap LPJ (.csv)"}
      </button>
      <button type="button" className="secondary" onClick={() => window.print()}>
        Cetak / Simpan PDF
      </button>
    </div>
  );
}
