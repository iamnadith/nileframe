'use client';

import {
  createContext, useContext, useLayoutEffect, useState,
  type Dispatch, type ReactNode, type SetStateAction,
} from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { Plus, type LucideIcon } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { checkPathPrefix } from '@/app/path';
import { Button } from '@/components/ui/button';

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
const ActionsContext = createContext<Registration | undefined>(undefined);
const RegisterContext = createContext<Dispatch<SetStateAction<Registration | undefined>> | undefined>(undefined);

export default function AdminNavigationProvider({ children }: { children: ReactNode }) {
  const [registration, register] = useState<Registration>();
  return <RegisterContext.Provider value={register}>
    <ActionsContext.Provider value={registration}>{children}</ActionsContext.Provider>
  </RegisterContext.Provider>;
}

export function useRegisterAdminNavigationActions(path: string, actions: AdminNavigationAction[]) {
  const register = useContext(RegisterContext);
  useLayoutEffect(() => {
    if (!register) return;
    const owner = Symbol(path);
    register({ owner, path, actions });
    return () => register(current => current?.owner === owner ? undefined : current);
  }, [register, path, actions]);
}

export function useAdminNavigationActions() {
  const pathname = usePathname();
  const registration = useContext(ActionsContext);
  return registration && checkPathPrefix(pathname, registration.path) ? registration.actions : [];
}

function ActionButton({ action }: { action: AdminNavigationAction }) {
  const present = useIsPresent();
  const reducedMotion = useReducedMotion();
  const Icon = action.icon ?? Plus;
  return <motion.div className="shrink-0 overflow-hidden"
    initial={{ width: 0, opacity: 0 }} animate={{ width: 28, opacity: 1 }} exit={{ width: 0, opacity: 0 }}
    transition={{ duration: reducedMotion ? 0 : 0.18, ease: 'easeOut' }}>
    <Button variant="ghost" size="icon-sm" className="navigation-item rounded-lg"
      aria-label={action.label} title={action.label} disabled={!present || action.disabled}
      onClick={action.onClick}>
      <Icon strokeWidth={1.5} />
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
