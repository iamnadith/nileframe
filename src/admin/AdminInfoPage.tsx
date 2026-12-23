import Container from '@/components/Container';
import AppGrid from '@/components/AppGrid';
import { ComponentProps } from 'react';
import AdminInfoContentReady from './AdminInfoContentReady';

export default function AdminInfoPage({
  children,
  plain = false,
  ...props
}: Omit<ComponentProps<typeof AppGrid>, 'contentMain'> & { plain?: boolean }) {
  return (
    <AppGrid
      {...props}
      contentMain={
        plain ? <main className="admin-page w-full min-w-0 pb-8 pt-3 text-main">
          {children}
          <AdminInfoContentReady />
        </main> : <Container spaceChildren={false}>
          {children}
          <AdminInfoContentReady />
        </Container>}
    />
  );
}
