"use client";

import { useEffect, useRef } from "react";

export function FormNotice({ error, message, revision }: { error?: string; message?: string; revision?: number }) {
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error, revision]);

  if (error) return <p className="notice notice-error" ref={alert} tabIndex={-1} role="alert">{error}</p>;
  if (message) return <p className="notice notice-success" role="status">{message}</p>;
  return null;
}
