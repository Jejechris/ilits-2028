"use client";

import type { ComponentProps } from "react";
import Link, { useLinkStatus } from "next/link";

/**
 * Progress bar tipis di puncak viewport yang aktif otomatis saat transisi <Link>
 * sedang menunggu respons RSC, tanpa membungkus rute dalam Suspense LoadingBoundary.
 */
function LinkProgressBar() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span className="route-progress-bar" data-route-loading="true" aria-hidden="true" />;
}

/**
 * Tautan navigasi rute dinamis dengan prefetch={false} dan indikator progress bar tipis
 * berbasis useLinkStatus agar transisi halaman tetap halus tanpa nge-blank.
 */
export function RouteLink({ children, prefetch = false, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link prefetch={prefetch} {...props}>
      {children}
      <LinkProgressBar />
    </Link>
  );
}
