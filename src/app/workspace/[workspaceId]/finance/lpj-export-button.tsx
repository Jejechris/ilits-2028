"use client";

import { useEffect, useRef, useState } from "react";
import { ActionDropdown } from "@/components/ui/action-dropdown";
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
    <ActionDropdown
      label={downloaded ? "LPJ terunduh ✓" : "Ekspor LPJ"}
      variant="primary"
      items={[
        {
          id: "csv",
          label: "Unduh Rekap LPJ (.csv)",
          description: "Saldo, realisasi kategori, status transaksi, dan ringkasan RAB/SPJ.",
          onSelect: handleDownloadCsv,
        },
        {
          id: "print",
          label: "Cetak / Simpan PDF",
          description: "Format cetak bersih tanpa sidebar untuk lampiran LPJ resmi.",
          onSelect: () => window.print(),
        },
      ]}
    />
  );
}
