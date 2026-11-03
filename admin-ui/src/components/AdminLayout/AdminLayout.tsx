import type { ReactNode } from "react";
import { AppShell, Burger, Group, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { NavbarSimple } from "../NavbarSimple/NavbarSimple";
import { AccountActions } from "../../auth/AdminAuth";

type AdminLayoutProps = {
  children: ReactNode;
};

export function AdminLayout({ children }: AdminLayoutProps) {
  const [opened, { toggle, close }] = useDisclosure();

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{ width: 300, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md">
          <Burger
            opened={opened}
            onClick={toggle}
            hiddenFrom="sm"
            size="sm"
            aria-label={opened ? "Close navigation" : "Open navigation"}
            aria-expanded={opened}
            aria-controls="admin-navbar"
          />
          <Text fw={600}>Wisconsin Civics Games</Text>
          <Group ml="auto">
            <AccountActions />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar id="admin-navbar">
        <NavbarSimple onNavigate={close} />
      </AppShell.Navbar>

      <AppShell.Main>{children}</AppShell.Main>
    </AppShell>
  );
}
