import type { ReactNode } from "react";

export type AdminLayoutProps = {
  children: ReactNode;
};

export type NavbarSimpleProps = {
  onNavigate: () => void;
};
