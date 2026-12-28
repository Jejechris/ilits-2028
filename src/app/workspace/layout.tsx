import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import { CommandPalette, TopbarNav } from "@/components/command-palette";
import { LogoutForm, PwaRegister } from "@/components/pwa-register";
import { RouteLink } from "@/components/route-link";
import { logout } from "./actions";
import "./workspace.css";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-frame">
      <a className="skip-link" href="#konten">Lewati ke konten</a>
      <header className="app-top">
        <div className="app-top-inner">
          <div className="app-top-left">
            <RouteLink href="/workspace" className="brand-link"><Brand /></RouteLink>
            <span className="header-sep" aria-hidden="true">/</span>
            <span className="header-context">Operasional Panitia</span>
          </div>
          <TopbarNav />
          <div className="app-top-right">
            <CommandPalette />
            <span className="header-status-chip"><span className="status-dot" aria-hidden="true" />ITS Terverifikasi</span>
            <RouteLink href="/setup-password" className="topbar-account-link">Akun &amp; Password</RouteLink>
            <LogoutForm action={logout} />
          </div>
        </div>
      </header>
      <PwaRegister />
      {children}
    </div>
  );
}
