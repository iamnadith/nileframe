'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const HeaderSlot = createContext<HTMLElement | null>(null);
const RegisterSlot = createContext<((element: HTMLDivElement | null) => void) | undefined>(undefined);

export default function AdminHeaderProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return <RegisterSlot.Provider value={setSlot}>
    <HeaderSlot.Provider value={slot}>{children}</HeaderSlot.Provider>
  </RegisterSlot.Provider>;
}

export const useAdminHeaderSlotRef = () => useContext(RegisterSlot);
export const useAdminHeaderSlot = () => useContext(HeaderSlot);

export function AdminNavigationDock({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot);
  const content = <div data-admin-navigation-content>{children}</div>;
  // Keep the source marker during docking so page spacing and entrance
  // animations remain stable. Portals retain the page's permission/action context.
  return <div data-admin-navigation hidden={Boolean(slot)}>
    {slot ? createPortal(content, slot) : content}
  </div>;
}
