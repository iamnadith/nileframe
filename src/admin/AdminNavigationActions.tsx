'use client';

import {
  createContext, useContext, useLayoutEffect, useState,
  type Dispatch, type ReactNode, type SetStateAction,
} from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { checkPathPrefix, PATH_ADMIN_USERS, PATH_ADMIN_WORKERS } from '@/app/path';
import { Button } from '@/components/ui/button';
import IconNavigationPlus from '@/components/icons/IconNavigationPlus';

export type AdminNavigationAction = {
  id: string;
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
};
type Registration = {
  owner: symbol;
  path: string;
  actions: AdminNavigationAction[];
};
type ActionPresentation = Pick<AdminNavigationAction, 'id' | 'label' | 'icon'>;
type NavigationState = {
  active?: Registration;
  known: Record<string, ActionPresentation[]>;
};
const ActionsContext = createContext<NavigationState>({ known: {} });
const RegisterContext = createContext<Dispatch<SetStateAction<NavigationState>> | undefined>(undefined);
const ADD_PAGES = [
  { path: PATH_ADMIN_WORKERS, label: 'Add worker' },
  { path: PATH_ADMIN_USERS, label: 'Add user' },
];
const waitForPage = () => {};

export default function AdminNavigationProvider({ children }: { children: ReactNode }) {
  const [registration, register] = useState<NavigationState>({ known: {} });
  return <RegisterContext.Provider value={register}>
    <ActionsContext.Provider value={registration}>{children}</ActionsContext.Provider>
  </RegisterContext.Provider>;
}

export function useRegisterAdminNavigationActions(path: string, actions: AdminNavigationAction[]) {
  const register = useContext(RegisterContext);
  useLayoutEffect(() => {
    if (!register) return;
    const owner = Symbol(path);
    register(current => ({
      active: { owner, path, actions },
      known: { ...current.known, [path]: actions.map(({ id, label, icon }) => ({ id, label, icon })) },
    }));
    // Preserve presentation across a streamed page handover, but release every
    // callback from the unmounted page. Pending controls cannot run stale actions.
    return () => register(current => current.active?.owner === owner ? { ...current, active: undefined } : current);
  }, [register, path, actions]);
}

export function useAdminNavigationActions() {
  const pathname = usePathname();
  const state = useContext(ActionsContext);
  if (state.active && checkPathPrefix(pathname, state.active.path)) return state.active.actions;
  const page = ADD_PAGES.find(({ path }) => checkPathPrefix(pathname, path));
  if (!page) return [];
  const pending = state.known[page.path] ?? [{ id: 'add', label: page.label }];
  return pending.map(action => ({ ...action, onClick: waitForPage, disabled: true }));
}

function ActionButton({ action }: { action: AdminNavigationAction }) {
  const present = useIsPresent();
  const reducedMotion = useReducedMotion();
  const Icon = action.icon;
  return <motion.div className="shrink-0 overflow-hidden"
    initial={{ width: 0, opacity: 0 }} animate={{ width: 28, opacity: 1 }} exit={{ width: 0, opacity: 0 }}
    transition={{ duration: reducedMotion ? 0 : 0.18, ease: 'easeOut' }}>
    <Button variant="ghost" size="icon-sm" className="navigation-item rounded-lg"
      aria-label={action.label} title={action.label} disabled={!present || action.disabled}
      onClick={action.onClick}>
      {Icon ? <Icon strokeWidth={1.5} /> : <IconNavigationPlus />}
    </Button>
  </motion.div>;
}

export function AdminNavigationButtons({ actions }: { actions: AdminNavigationAction[] }) {
  return <div data-admin-navigation-actions className="flex shrink-0 items-center">
    <AnimatePresence initial={false}>
      {actions.map(action => <ActionButton key={action.id} action={action} />)}
    </AnimatePresence>
  </div>;
}
