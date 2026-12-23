'use client';

import { ReactNode } from 'react';

export default function AdminPageTransition({
  children,
}: {
  children: ReactNode
}) {
  return <div className={
    '[&>*]:animate-admin-content-in [&>*:has([data-admin-navigation])]:animate-none motion-reduce:[&>*]:animate-none'
  }>
    {children}
  </div>;
}
